import {
  addDays,
  today,
  type CalendarEventRecord,
  type CalendarReminder,
  type RecurrencePattern,
} from "@/lib/store";

export interface DueReminderAlert {
  reminder: CalendarReminder;
  occurrenceDate: string;
  daysUntil: number;
}

export interface DueCalendarEventAlert {
  event: CalendarEventRecord;
  occurrenceDate: string;
  daysUntil: number;
}

export interface OdoMaintenanceStatus {
  targetKm: number;
  currentKm?: number;
  remainingKm?: number;
  isDueByKm: boolean;
  isApproachingByKm: boolean;
  label: string;
}

function clampMonthDayForYear(year: number, mmdd: string): string {
  const [mmStr, ddStr] = mmdd.split("-");
  const mm = Number(mmStr) || 1;
  let dd = Number(ddStr) || 1;
  if (mm === 2 && dd === 29) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (!isLeap) dd = 28;
  }
  return `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function clampDayInMonth(
  year: number,
  month1To12: number,
  day: number,
): string {
  const maxD = daysInMonth(year, month1To12);
  const clamped = Math.min(Math.max(1, day), maxD);
  return `${year}-${String(month1To12).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function resolveRecurrence(item: {
  recurrence?: RecurrencePattern | undefined;
  repeatYearly?: boolean | undefined;
}): RecurrencePattern {
  if (item.recurrence) return item.recurrence;
  if (item.repeatYearly) return "yearly";
  return "none";
}

export function recurrenceLabel(pattern: RecurrencePattern): string {
  switch (pattern) {
    case "daily":
      return "Daily";
    case "weekly":
      return "Weekly";
    case "monthly":
      return "Monthly";
    case "yearly":
      return "Yearly";
    default:
      return "One-time";
  }
}

export function daysUntilIso(
  targetIso: string,
  refIso: string = today(),
): number {
  const t = Date.parse(targetIso + "T00:00:00Z");
  const r = Date.parse(refIso + "T00:00:00Z");
  if (!Number.isFinite(t) || !Number.isFinite(r)) return 9999;
  return Math.round((t - r) / 86400000);
}

/**
 * Expand all occurrence ISO dates for a start date & recurrence inside [rangeStartIso, rangeEndIso].
 */
export function expandOccurrencesInRange(
  startIso: string,
  recurrence: RecurrencePattern,
  rangeStartIso: string,
  rangeEndIso: string,
  maxOccurrences = 400,
): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso)) return [];
  if (rangeEndIso < rangeStartIso || rangeEndIso < startIso) return [];

  if (recurrence === "none") {
    return startIso >= rangeStartIso && startIso <= rangeEndIso
      ? [startIso]
      : [];
  }

  const out: string[] = [];

  if (recurrence === "daily") {
    let cur = startIso >= rangeStartIso ? startIso : rangeStartIso;
    while (cur <= rangeEndIso && out.length < maxOccurrences) {
      out.push(cur);
      cur = addDays(cur, 1);
    }
    return out;
  }

  if (recurrence === "weekly") {
    let cur = startIso;
    if (cur < rangeStartIso) {
      const gap = daysUntilIso(rangeStartIso, cur);
      const weeks = Math.floor(gap / 7);
      cur = addDays(cur, weeks * 7);
      while (cur < rangeStartIso) {
        cur = addDays(cur, 7);
      }
    }
    while (cur <= rangeEndIso && out.length < maxOccurrences) {
      out.push(cur);
      cur = addDays(cur, 7);
    }
    return out;
  }

  if (recurrence === "monthly") {
    const startYear = Number(startIso.slice(0, 4));
    const startMonth = Number(startIso.slice(5, 7));
    const anchorDay = Number(startIso.slice(8, 10));

    const rStartY = Number(rangeStartIso.slice(0, 4));
    const rStartM = Number(rangeStartIso.slice(5, 7));
    const rEndY = Number(rangeEndIso.slice(0, 4));
    const rEndM = Number(rangeEndIso.slice(5, 7));

    const startMonthIdx = startYear * 12 + (startMonth - 1);
    const rangeStartIdx = Math.max(startMonthIdx, rStartY * 12 + (rStartM - 1));
    const rangeEndIdx = rEndY * 12 + (rEndM - 1);

    for (
      let idx = rangeStartIdx;
      idx <= rangeEndIdx && out.length < maxOccurrences;
      idx++
    ) {
      const y = Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      const iso = clampDayInMonth(y, m, anchorDay);
      if (iso >= startIso && iso >= rangeStartIso && iso <= rangeEndIso) {
        out.push(iso);
      }
    }
    return out;
  }

  // yearly
  const mmdd = startIso.slice(5, 10);
  const startYear = Number(startIso.slice(0, 4));
  const rStartY = Math.max(startYear, Number(rangeStartIso.slice(0, 4)));
  const rEndY = Number(rangeEndIso.slice(0, 4));
  for (let y = rStartY; y <= rEndY && out.length < maxOccurrences; y++) {
    const iso = clampMonthDayForYear(y, mmdd);
    if (iso >= startIso && iso >= rangeStartIso && iso <= rangeEndIso) {
      out.push(iso);
    }
  }
  return out;
}

export function nextOccurrenceForPattern(
  startIso: string,
  recurrence: RecurrencePattern,
  refIso: string = today(),
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso)) return startIso;
  if (recurrence === "none") return startIso;
  if (startIso >= refIso) return startIso;

  if (recurrence === "daily") {
    return refIso;
  }

  if (recurrence === "weekly") {
    const gap = daysUntilIso(refIso, startIso);
    const weeks = Math.floor(gap / 7);
    let cand = addDays(startIso, weeks * 7);
    if (cand < refIso) cand = addDays(cand, 7);
    return cand;
  }

  if (recurrence === "monthly") {
    const anchorDay = Number(startIso.slice(8, 10)) || 1;
    const refY = Number(refIso.slice(0, 4));
    const refM = Number(refIso.slice(5, 7));
    const cand = clampDayInMonth(refY, refM, anchorDay);
    if (cand >= refIso) return cand;
    const nextIdx = refY * 12 + (refM - 1) + 1;
    return clampDayInMonth(
      Math.floor(nextIdx / 12),
      (nextIdx % 12) + 1,
      anchorDay,
    );
  }

  // yearly
  const mmdd = startIso.slice(5, 10);
  const refYear = Number(refIso.slice(0, 4)) || new Date().getFullYear();
  const candidate = clampMonthDayForYear(refYear, mmdd);
  if (candidate >= refIso) return candidate;
  return clampMonthDayForYear(refYear + 1, mmdd);
}

export function nextOccurrenceDate(
  reminder: CalendarReminder,
  refIso: string = today(),
): string {
  return nextOccurrenceForPattern(
    reminder.date,
    resolveRecurrence(reminder),
    refIso,
  );
}

export function getRemindersForYear(
  reminders: CalendarReminder[],
  year: number,
): { reminder: CalendarReminder; date: string }[] {
  const rangeStart = `${year}-01-01`;
  const rangeEnd = `${year}-12-31`;
  const out: { reminder: CalendarReminder; date: string }[] = [];
  for (const rm of reminders) {
    if (!rm.date) continue;
    const rec = resolveRecurrence(rm);
    const dates = expandOccurrencesInRange(rm.date, rec, rangeStart, rangeEnd);
    for (const date of dates) {
      out.push({ reminder: rm, date });
    }
  }
  return out;
}

export function getEventsForYear(
  events: CalendarEventRecord[],
  year: number,
): { event: CalendarEventRecord; date: string; endDate: string }[] {
  const rangeStart = `${year}-01-01`;
  const rangeEnd = `${year}-12-31`;
  const out: { event: CalendarEventRecord; date: string; endDate: string }[] =
    [];
  for (const ev of events) {
    if (!ev.date) continue;
    const rec = resolveRecurrence(ev);
    const spanDays =
      ev.endDate && ev.endDate >= ev.date
        ? Math.max(0, daysUntilIso(ev.endDate, ev.date))
        : 0;
    const dates = expandOccurrencesInRange(ev.date, rec, rangeStart, rangeEnd);
    for (const date of dates) {
      out.push({
        event: ev,
        date,
        endDate: spanDays > 0 ? addDays(date, spanDays) : date,
      });
    }
  }
  return out;
}

export function getCarOdoStatus(
  rm: Pick<CalendarReminder, "category" | "odoKm" | "currentOdoKm">,
): OdoMaintenanceStatus | null {
  if (rm.category !== "car-odo" || !rm.odoKm || rm.odoKm <= 0) return null;
  const targetKm = Math.round(rm.odoKm);
  const currentKm =
    rm.currentOdoKm !== undefined &&
    Number.isFinite(rm.currentOdoKm) &&
    rm.currentOdoKm >= 0
      ? Math.round(rm.currentOdoKm)
      : undefined;

  if (currentKm === undefined) {
    return {
      targetKm,
      isDueByKm: false,
      isApproachingByKm: false,
      label: `Target ${targetKm.toLocaleString("en-US")} km`,
    };
  }
  const remainingKm = targetKm - currentKm;
  const isDueByKm = remainingKm <= 0;
  const isApproachingByKm = remainingKm > 0 && remainingKm <= 500;
  const label = isDueByKm
    ? `Service due (${Math.abs(remainingKm).toLocaleString("en-US")} km over ${targetKm.toLocaleString("en-US")} km)`
    : `${remainingKm.toLocaleString("en-US")} km left to ${targetKm.toLocaleString("en-US")} km`;

  return {
    targetKm,
    currentKm,
    remainingKm,
    isDueByKm,
    isApproachingByKm,
    label,
  };
}

const OVERDUE_LOOKBACK_DAYS = 30;

export function getDueReminders(
  reminders: CalendarReminder[],
  refIso: string = today(),
): DueReminderAlert[] {
  const out: DueReminderAlert[] = [];
  for (const rm of reminders) {
    if (!rm.date) continue;
    const occ = nextOccurrenceDate(rm, refIso);
    if (rm.dismissedForDate === occ) continue;
    const days = daysUntilIso(occ, refIso);
    const windowDays = Math.max(0, Number(rm.notifyDaysBefore) || 0);
    const odoStatus = getCarOdoStatus(rm);
    const dueByKm = Boolean(
      odoStatus && (odoStatus.isDueByKm || odoStatus.isApproachingByKm),
    );
    const inDateWindow =
      days >= -OVERDUE_LOOKBACK_DAYS && days <= windowDays;
    if (inDateWindow || dueByKm) {
      out.push({ reminder: rm, occurrenceDate: occ, daysUntil: days });
    }
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function getDueCalendarEvents(
  events: CalendarEventRecord[],
  refIso: string = today(),
): DueCalendarEventAlert[] {
  const out: DueCalendarEventAlert[] = [];
  for (const ev of events) {
    if (!ev.date) continue;
    const rec = resolveRecurrence(ev);
    const occ = nextOccurrenceForPattern(ev.date, rec, refIso);
    if (ev.dismissedForDate === occ) continue;
    const days = daysUntilIso(occ, refIso);
    const windowDays = Math.max(0, Number(ev.notifyDaysBefore) || 0);
    if (days >= -OVERDUE_LOOKBACK_DAYS && days <= windowDays) {
      out.push({ event: ev, occurrenceDate: occ, daysUntil: days });
    }
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function snoozeReminder(
  rm: CalendarReminder,
  days: number,
  refIso: string = today(),
): CalendarReminder {
  const cleanDays = Math.max(1, Math.round(days));
  const rec = resolveRecurrence(rm);
  if (rec !== "none") {
    const occ = nextOccurrenceDate(rm, refIso);
    return {
      ...rm,
      dismissedForDate: occ,
    };
  }
  const anchor = rm.date && rm.date > refIso ? rm.date : refIso;
  return {
    ...rm,
    date: addDays(anchor, cleanDays),
    dismissedForDate: "",
  };
}

export function completeCarOdoService(
  rm: CalendarReminder,
  servicedKm?: number,
  refIso: string = today(),
): CalendarReminder {
  const current =
    servicedKm !== undefined && Number.isFinite(servicedKm) && servicedKm > 0
      ? Math.round(servicedKm)
      : Math.round(rm.currentOdoKm || rm.odoKm || 0);
  const step = Math.max(500, Math.round(rm.intervalKm || 5000));
  const nextTargetKm = current > 0 ? current + step : (rm.odoKm ?? step);
  return {
    ...rm,
    ...(current > 0 ? { currentOdoKm: current } : {}),
    odoKm: nextTargetKm,
    intervalKm: step,
    date: addDays(refIso, 180),
    dismissedForDate: "",
  };
}

export function formatOdoKm(odoKm?: number): string {
  if (odoKm === undefined || !Number.isFinite(odoKm) || odoKm <= 0) return "";
  return `${Math.round(odoKm).toLocaleString("en-US")} km`;
}
