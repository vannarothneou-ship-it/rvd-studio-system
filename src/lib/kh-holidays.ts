import bundledHolidaysJson from "@/data/kh-holidays.json";
import type { HolidayOverrideEntry, HolidayOverrides } from "@/lib/schemas";

export type HolidayKind = "kh-public" | "sel" | "popular";

export interface CalendarSpecialDay {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  khTitle?: string;
  kind: HolidayKind;
  detail?: string;
  isCustom?: boolean;
}

export interface BundledKhHolidayBundle {
  version: number;
  source: string;
  fixed: {
    id?: string;
    mmdd: string;
    title: string;
    khTitle: string;
    detail?: string;
  }[];
  movable: Record<
    string,
    {
      date: string;
      title: string;
      khTitle: string;
      detail?: string;
    }[]
  >;
}

const BUNDLED_HOLIDAYS = bundledHolidaysJson as BundledKhHolidayBundle;

export function getBundledKhHolidaysJson(): BundledKhHolidayBundle {
  return BUNDLED_HOLIDAYS;
}

const SYNODIC_MONTH_DAYS = 29.53058867;
// Reference astronomically known New Moon: 2000-01-06 18:14 UTC
const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);
const PHNOM_PENH_OFFSET_MS = 7 * 3600 * 1000;

function msToPhnomPenhIso(ms: number): string {
  const local = new Date(ms + PHNOM_PENH_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, "0");
  const d = String(local.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Computes Khmer Buddhist offering days (ថ្ងៃសីល / Thngai Sel):
 * - ៨ កើត (8th Waxing / First Quarter)
 * - ១៥ កើត (15th Waxing / Full Moon)
 * - ៨ រោច (8th Waning / Last Quarter)
 * - ដាច់ខែ (New Moon)
 */
export function getThngaiSelDays(year: number): CalendarSpecialDay[] {
  const startMs = Date.UTC(year, 0, 1) - 10 * 86400 * 1000;
  const endMs = Date.UTC(year, 11, 31) + 10 * 86400 * 1000;
  const cycleMs = SYNODIC_MONTH_DAYS * 86400 * 1000;

  const firstK = Math.floor((startMs - REF_NEW_MOON_MS) / cycleMs) - 1;
  const lastK = Math.ceil((endMs - REF_NEW_MOON_MS) / cycleMs) + 1;

  const phases: {
    frac: number;
    khTitle: string;
    enTitle: string;
    detail: string;
  }[] = [
    {
      frac: 0,
      khTitle: "ថ្ងៃសីល (ដាច់ខែ)",
      enTitle: "Thngai Sel · New Moon",
      detail: "Khmer Buddhist Uposatha & offering day (New Moon)",
    },
    {
      frac: 0.25,
      khTitle: "ថ្ងៃសីល (៨ កើត)",
      enTitle: "Thngai Sel · 8th Waxing",
      detail: "Khmer Buddhist Uposatha & offering day (8th Waxing)",
    },
    {
      frac: 0.5,
      khTitle: "ថ្ងៃសីល (១៥ កើត)",
      enTitle: "Thngai Sel · Full Moon",
      detail: "Khmer Buddhist Uposatha & offering day (Full Moon / ពេញបូណ៌មី)",
    },
    {
      frac: 0.75,
      khTitle: "ថ្ងៃសីល (៨ រោច)",
      enTitle: "Thngai Sel · 8th Waning",
      detail: "Khmer Buddhist Uposatha & offering day (8th Waning)",
    },
  ];

  const out: CalendarSpecialDay[] = [];
  const seenDates = new Set<string>();

  for (let k = firstK; k <= lastK; k++) {
    for (const ph of phases) {
      const tMs = REF_NEW_MOON_MS + (k + ph.frac) * cycleMs;
      const iso = msToPhnomPenhIso(tMs);
      if (!iso.startsWith(`${year}-`) || seenDates.has(iso)) continue;
      seenDates.add(iso);
      out.push({
        id: `sel-${iso}`,
        date: iso,
        title: ph.khTitle,
        khTitle: ph.khTitle,
        kind: "sel",
        detail: `${ph.enTitle} — ${ph.detail}`,
      });
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function nthWeekdayOfMonth(
  year: number,
  month1: number,
  weekday: number,
  nth: number,
): string {
  const first = new Date(Date.UTC(year, month1 - 1, 1));
  const diff = (weekday - first.getUTCDay() + 7) % 7;
  const day = 1 + diff + (nth - 1) * 7;
  return `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function fullMoonInMonth(year: number, month1: number): string | null {
  const cycleMs = SYNODIC_MONTH_DAYS * 86400 * 1000;
  const targetStart = Date.UTC(year, month1 - 1, 1);
  const k0 = Math.floor((targetStart - REF_NEW_MOON_MS) / cycleMs) - 1;
  for (let k = k0; k <= k0 + 3; k++) {
    const fm = REF_NEW_MOON_MS + (k + 0.5) * cycleMs;
    const iso = msToPhnomPenhIso(fm);
    if (iso.startsWith(`${year}-${String(month1).padStart(2, "0")}`)) {
      return iso;
    }
  }
  return null;
}

function addIsoDays(iso: string, delta: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function clampCustomDateForYear(baseDate: string, year: number): string {
  const mmdd = baseDate.slice(5, 10);
  if (mmdd === "02-29") {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (!isLeap) return `${year}-02-28`;
  }
  return `${year}-${mmdd}`;
}

export function getBundledCambodiaHolidays(year: number): CalendarSpecialDay[] {
  const out: CalendarSpecialDay[] = BUNDLED_HOLIDAYS.fixed.map((h) => ({
    id: `kh-${year}-${h.mmdd}-${h.title.slice(0, 6)}`,
    date: `${year}-${h.mmdd}`,
    title: h.title,
    khTitle: h.khTitle,
    kind: "kh-public",
    detail: h.detail || `${h.khTitle} · ${h.title}`,
  }));

  const movable = BUNDLED_HOLIDAYS.movable[String(year)];
  if (movable) {
    for (const m of movable) {
      out.push({
        id: `kh-mov-${m.date}-${m.title.slice(0, 8)}`,
        date: m.date,
        title: m.title,
        khTitle: m.khTitle,
        kind: "kh-public",
        detail: m.detail || `${m.khTitle} · ${m.title}`,
      });
    }
  } else {
    // Lunar approximation fallback for future years not yet declared in JSON
    const visak = fullMoonInMonth(year, 5);
    if (visak) {
      out.push({
        id: `kh-visak-${visak}`,
        date: visak,
        title: "Visak Bochea",
        khTitle: "ពិធីបុណ្យវិសាខបូជា",
        kind: "kh-public",
      });
      out.push({
        id: `kh-plow-${visak}`,
        date: addIsoDays(visak, 4),
        title: "Royal Plowing Ceremony",
        khTitle: "ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល",
        kind: "kh-public",
      });
    }
    const wf = fullMoonInMonth(year, 11);
    if (wf) {
      [-1, 0, 1].forEach((offset, idx) => {
        out.push({
          id: `kh-wf-${year}-${idx}`,
          date: addIsoDays(wf, offset),
          title: `Water Festival Day ${idx + 1}`,
          khTitle: "ព្រះរាជពិធីបុណ្យអុំទូក",
          kind: "kh-public",
        });
      });
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function applyHolidayOverrides(
  days: CalendarSpecialDay[],
  years: number[],
  overrides?: HolidayOverrides,
  enabledKinds: {
    khHolidays: boolean;
    thngaiSel: boolean;
    popular: boolean;
  } = {
    khHolidays: true,
    thngaiSel: true,
    popular: true,
  },
): CalendarSpecialDay[] {
  if (!overrides) return days;

  const hiddenSet = new Set(overrides.hiddenIds ?? []);
  const customMap = new Map<string, HolidayOverrideEntry>();
  const extraCustoms: HolidayOverrideEntry[] = [];

  for (const entry of overrides.custom ?? []) {
    customMap.set(entry.id, entry);
  }

  const byId = new Map<string, CalendarSpecialDay>();

  for (const day of days) {
    if (hiddenSet.has(day.id)) continue;
    const override = customMap.get(day.id);
    if (override) {
      byId.set(day.id, {
        id: day.id,
        date: override.date,
        title: override.title,
        ...(override.khTitle ? { khTitle: override.khTitle } : {}),
        kind: override.kind,
        ...(override.detail ? { detail: override.detail } : {}),
        isCustom: true,
      });
      customMap.delete(day.id);
    } else {
      byId.set(day.id, day);
    }
  }

  for (const remaining of customMap.values()) {
    extraCustoms.push(remaining);
  }

  const matchesKind = (kind: HolidayKind): boolean => {
    if (kind === "kh-public") return enabledKinds.khHolidays;
    if (kind === "sel") return enabledKinds.thngaiSel;
    return enabledKinds.popular;
  };

  for (const entry of extraCustoms) {
    if (hiddenSet.has(entry.id) || !matchesKind(entry.kind)) continue;
    if (entry.repeatYearly) {
      for (const y of years) {
        const occDate = clampCustomDateForYear(entry.date, y);
        const occId = years.length === 1 ? entry.id : `${entry.id}:${y}`;
        if (hiddenSet.has(occId)) continue;
        byId.set(occId, {
          id: occId,
          date: occDate,
          title: entry.title,
          ...(entry.khTitle ? { khTitle: entry.khTitle } : {}),
          kind: entry.kind,
          ...(entry.detail ? { detail: entry.detail } : {}),
          isCustom: true,
        });
      }
    } else {
      const entryYear = Number(entry.date.slice(0, 4));
      if (years.includes(entryYear)) {
        byId.set(entry.id, {
          id: entry.id,
          date: entry.date,
          title: entry.title,
          ...(entry.khTitle ? { khTitle: entry.khTitle } : {}),
          kind: entry.kind,
          ...(entry.detail ? { detail: entry.detail } : {}),
          isCustom: true,
        });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getCambodiaHolidays(
  year: number,
  overrides?: HolidayOverrides,
): CalendarSpecialDay[] {
  const base = getBundledCambodiaHolidays(year);
  return applyHolidayOverrides(base, [year], overrides, {
    khHolidays: true,
    thngaiSel: false,
    popular: false,
  });
}

export function getPopularDays(year: number): CalendarSpecialDay[] {
  const days: { date: string; title: string; detail: string }[] = [
    {
      date: `${year}-02-14`,
      title: "Valentine's Day",
      detail: "Popular celebration & campaign day",
    },
    {
      date: nthWeekdayOfMonth(year, 5, 0, 2),
      title: "Mother's Day",
      detail: "2nd Sunday of May",
    },
    {
      date: `${year}-06-01`,
      title: "Children's Day",
      detail: "International Children's Day",
    },
    {
      date: nthWeekdayOfMonth(year, 6, 0, 3),
      title: "Father's Day",
      detail: "3rd Sunday of June",
    },
    {
      date: `${year}-10-31`,
      title: "Halloween",
      detail: "Popular seasonal event",
    },
    {
      date: addIsoDays(nthWeekdayOfMonth(year, 11, 4, 4), 1),
      title: "Black Friday",
      detail: "Major retail & promo campaign day",
    },
    {
      date: `${year}-12-25`,
      title: "Christmas Day",
      detail: "Popular global holiday",
    },
    {
      date: `${year}-12-31`,
      title: "New Year's Eve",
      detail: "Year-end celebration",
    },
  ];

  return days.map((d, idx) => ({
    id: `pop-${d.date}-${idx}`,
    date: d.date,
    title: d.title,
    kind: "popular",
    detail: d.detail,
  }));
}

export function buildSpecialDaysForYears(
  years: number[],
  toggles: { khHolidays: boolean; thngaiSel: boolean; popular: boolean },
  overrides?: HolidayOverrides,
): CalendarSpecialDay[] {
  const all: CalendarSpecialDay[] = [];
  for (const y of years) {
    if (toggles.khHolidays) all.push(...getBundledCambodiaHolidays(y));
    if (toggles.thngaiSel) all.push(...getThngaiSelDays(y));
    if (toggles.popular) all.push(...getPopularDays(y));
  }
  return applyHolidayOverrides(all, years, overrides, toggles);
}

export function parseCustomHolidayImportJson(
  rawText: string,
): HolidayOverrides {
  const parsed = JSON.parse(rawText) as unknown;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid holiday JSON format.");
  }
  const obj = parsed as Record<string, unknown>;

  // Support either { hiddenIds, custom } overrides format or { fixed, movable } export
  const custom: HolidayOverrideEntry[] = [];
  const hiddenIds = Array.isArray(obj["hiddenIds"])
    ? obj["hiddenIds"].filter(
        (x): x is string => typeof x === "string" && x.length > 0,
      )
    : [];

  if (Array.isArray(obj["custom"])) {
    for (const item of obj["custom"]) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const date = typeof rec["date"] === "string" ? rec["date"].trim() : "";
      const title = typeof rec["title"] === "string" ? rec["title"].trim() : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) continue;
      const kind: HolidayKind =
        rec["kind"] === "sel" || rec["kind"] === "popular"
          ? rec["kind"]
          : "kh-public";
      custom.push({
        id:
          typeof rec["id"] === "string" && rec["id"].trim()
            ? rec["id"].trim()
            : `kh-custom-${date}-${custom.length + 1}`,
        date,
        title,
        ...(typeof rec["khTitle"] === "string" && rec["khTitle"].trim()
          ? { khTitle: rec["khTitle"].trim() }
          : {}),
        ...(typeof rec["detail"] === "string" && rec["detail"].trim()
          ? { detail: rec["detail"].trim() }
          : {}),
        kind,
        ...(typeof rec["repeatYearly"] === "boolean"
          ? { repeatYearly: rec["repeatYearly"] }
          : {}),
      });
    }
  } else if (Array.isArray(obj["holidays"])) {
    for (const item of obj["holidays"]) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const date = typeof rec["date"] === "string" ? rec["date"].trim() : "";
      const title = typeof rec["title"] === "string" ? rec["title"].trim() : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) continue;
      custom.push({
        id:
          typeof rec["id"] === "string" && rec["id"].trim()
            ? rec["id"].trim()
            : `kh-custom-${date}-${custom.length + 1}`,
        date,
        title,
        ...(typeof rec["khTitle"] === "string" && rec["khTitle"].trim()
          ? { khTitle: rec["khTitle"].trim() }
          : {}),
        ...(typeof rec["detail"] === "string" && rec["detail"].trim()
          ? { detail: rec["detail"].trim() }
          : {}),
        kind:
          rec["kind"] === "sel" || rec["kind"] === "popular"
            ? rec["kind"]
            : "kh-public",
      });
    }
  } else {
    throw new Error(
      'Holiday JSON must contain a "custom" or "holidays" array.',
    );
  }

  return { hiddenIds, custom };
}
