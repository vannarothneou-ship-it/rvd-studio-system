import {
  buildSpecialDaysForYears,
  type CalendarSpecialDay,
} from "@/lib/kh-holidays";
import type { HolidayOverrides } from "@/lib/schemas";
import {
  formatOdoKm,
  getCarOdoStatus,
  resolveRecurrence,
} from "@/lib/reminders";
import {
  addDays,
  documentKind,
  invoiceView,
  isInvoice,
  money,
  normalizeWorkStage,
  today,
  type CalendarEventRecord,
  type DB,
  type RecurrencePattern,
} from "@/lib/store";

export interface BuildIcsOptions {
  calendarName?: string;
  includeWorkTasks?: boolean;
  includeProjects?: boolean;
  includeEvents?: boolean;
  includeInvoices?: boolean;
  includeReminders?: boolean;
  includeKhHolidays?: boolean;
  includeThngaiSel?: boolean;
  includePopularDays?: boolean;
  years?: number[];
  generatedAt?: Date;
}

const CRLF = "\r\n";

export function escapeIcsText(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/**
 * RFC 5545 section 3.1 line folding at 75 UTF-8 octets without splitting
 * multi-byte UTF-8 characters (such as Khmer script).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const maxBytes = chunks.length === 0 ? 75 : 74; // continuation line starts with 1 space byte
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      chunks.push(chunks.length === 0 ? current : ` ${current}`);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(chunks.length === 0 ? current : ` ${current}`);
  }
  return chunks.join(CRLF);
}

function isoToCompactDate(isoDate: string): string {
  return isoDate.replace(/-/g, "").slice(0, 8);
}

function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function rruleForPattern(pattern: RecurrencePattern): string | null {
  switch (pattern) {
    case "daily":
      return "FREQ=DAILY";
    case "weekly":
      return "FREQ=WEEKLY";
    case "monthly":
      return "FREQ=MONTHLY";
    case "yearly":
      return "FREQ=YEARLY";
    default:
      return null;
  }
}

function buildValarmLines(notifyDaysBefore: number, summary: string): string[] {
  const days = Math.max(0, Math.round(notifyDaysBefore));
  // For all-day events, DTSTART is 00:00 local; -PT0M triggers midnight or +PT9H triggers 09:00 AM same day,
  // and -P{N}DT-9H triggers at 09:00 AM N days before on iOS Apple Calendar.
  const trigger =
    days === 0
      ? "TRIGGER;RELATED=START:PT9H"
      : `TRIGGER;RELATED=START:-P${days}D`;
  return [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    foldIcsLine(`DESCRIPTION:${escapeIcsText(summary)}`),
    trigger,
    "END:VALARM",
  ];
}

function buildVEventLines(params: {
  uid: string;
  dtstamp: string;
  startDate: string;
  endDateInclusive?: string;
  summary: string;
  description?: string;
  categories?: string[];
  recurrence?: RecurrencePattern;
  notifyDaysBefore?: number;
  status?: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
}): string[] {
  const start = isoToCompactDate(params.startDate);
  const inclusiveEnd =
    params.endDateInclusive && params.endDateInclusive >= params.startDate
      ? params.endDateInclusive
      : params.startDate;
  const dtEndExclusive = isoToCompactDate(addDays(inclusiveEnd, 1));

  const lines: string[] = [
    "BEGIN:VEVENT",
    foldIcsLine(`UID:${params.uid}@rothvandesign.app`),
    `DTSTAMP:${params.dtstamp}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${dtEndExclusive}`,
    foldIcsLine(`SUMMARY:${escapeIcsText(params.summary)}`),
  ];

  if (params.description && params.description.trim()) {
    lines.push(
      foldIcsLine(`DESCRIPTION:${escapeIcsText(params.description.trim())}`),
    );
  }
  if (params.categories && params.categories.length > 0) {
    lines.push(
      foldIcsLine(
        `CATEGORIES:${params.categories.map((c) => escapeIcsText(c)).join(",")}`,
      ),
    );
  }
  if (params.status) {
    lines.push(`STATUS:${params.status}`);
  }
  const rrule = params.recurrence ? rruleForPattern(params.recurrence) : null;
  if (rrule) {
    lines.push(`RRULE:${rrule}`);
  }
  if (
    params.notifyDaysBefore !== undefined &&
    Number.isFinite(params.notifyDaysBefore) &&
    params.notifyDaysBefore >= 0
  ) {
    lines.push(...buildValarmLines(params.notifyDaysBefore, params.summary));
  }

  lines.push("END:VEVENT");
  return lines;
}

export function buildIcsFromDB(db: DB, options: BuildIcsOptions = {}): string {
  const {
    calendarName = "RothVan Studio & Life",
    includeWorkTasks = true,
    includeProjects = true,
    includeEvents = true,
    includeInvoices = true,
    includeReminders = true,
    includeKhHolidays = true,
    includeThngaiSel = true,
    includePopularDays = false,
    years,
    generatedAt = new Date(),
  } = options;

  const currentYear =
    Number(today().slice(0, 4)) || generatedAt.getUTCFullYear();
  const targetYears =
    years && years.length > 0
      ? years
      : [currentYear - 1, currentYear, currentYear + 1];
  const dtstamp = formatUtcTimestamp(generatedAt);

  const bodyLines: string[] = [];

  if (includeWorkTasks) {
    for (const task of db.workTasks ?? []) {
      const start = task.startDate || task.dueDate || task.completedDate;
      if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
      const end =
        task.dueDate && task.dueDate >= start
          ? task.dueDate
          : task.completedDate && task.completedDate >= start
            ? task.completedDate
            : start;
      const proj = (task.projectName || task.company || "Work").trim();
      const stage = normalizeWorkStage(task.status);
      const isDone = stage === "Completed";
      const descParts = [
        `Stage: ${stage}`,
        `Discipline: ${task.designType}`,
        task.artworkCount ? `Artworks: ${task.artworkCount}` : "",
        task.notes?.trim() || "",
      ].filter(Boolean);

      bodyLines.push(
        ...buildVEventLines({
          uid: `wt-${task.id}`,
          dtstamp,
          startDate: start,
          endDateInclusive: end,
          summary: `[${proj}] ${task.title || task.code}`,
          description: descParts.join("\n"),
          categories: ["Work", proj],
          status: "CONFIRMED",
          ...(isDone ? {} : { notifyDaysBefore: 1 }),
        }),
      );
    }
  }

  if (includeProjects) {
    const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
    for (const proj of db.projects) {
      const start = proj.start || proj.due || proj.delivered;
      if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
      const end =
        proj.due && proj.due >= start
          ? proj.due
          : proj.delivered && proj.delivered >= start
            ? proj.delivered
            : start;
      const clientName = clientMap.get(proj.clientId) ?? "Studio";
      const isDone = proj.status === "Delivered" || proj.status === "Closed";
      bodyLines.push(
        ...buildVEventLines({
          uid: `prj-${proj.id}`,
          dtstamp,
          startDate: start,
          endDateInclusive: end,
          summary: `[Studio] ${proj.name || proj.code} (${clientName})`,
          description: `Code: ${proj.code}\nClient: ${clientName}\nStatus: ${proj.status}`,
          categories: ["Studio", "Project"],
          status: "CONFIRMED",
          ...(isDone ? {} : { notifyDaysBefore: 2 }),
        }),
      );
    }
  }

  if (includeEvents) {
    const projMap = new Map(db.projects.map((p) => [p.id, p.name]));
    for (const ev of (db.events ?? []) as CalendarEventRecord[]) {
      if (!ev.date || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) continue;
      const linkedProject = ev.projectId
        ? projMap.get(ev.projectId)
        : undefined;
      const prefix =
        ev.kind === "milestone"
          ? "[Milestone] "
          : ev.kind === "deadline"
            ? "[Deadline] "
            : "";
      const descParts = [
        `Scope: ${ev.scope}`,
        `Type: ${ev.kind}`,
        linkedProject ? `Project: ${linkedProject}` : "",
        ev.notes?.trim() || "",
      ].filter(Boolean);

      bodyLines.push(
        ...buildVEventLines({
          uid: `ev-${ev.id}`,
          dtstamp,
          startDate: ev.date,
          ...(ev.endDate && ev.endDate >= ev.date
            ? { endDateInclusive: ev.endDate }
            : {}),
          summary: `${prefix}${ev.title}`,
          description: descParts.join("\n"),
          categories: [ev.scope, ev.kind],
          recurrence: resolveRecurrence(ev),
          notifyDaysBefore: ev.notifyDaysBefore ?? 1,
          status: "CONFIRMED",
        }),
      );
    }
  }

  if (includeInvoices) {
    const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
    const convertedSourceIds = new Set(
      db.invoices
        .filter((inv) => isInvoice(inv) && inv.sourceId)
        .map((inv) => inv.sourceId!),
    );

    for (const inv of db.invoices) {
      const clientName = clientMap.get(inv.clientId) ?? "Client";
      const docType = documentKind(inv);
      if (isInvoice(inv)) {
        const v = invoiceView(inv, db);
        if (v.status === "Draft" || v.balance <= 0.01 || !inv.due) continue;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(inv.due)) continue;
        const amt = money(v.balance, inv.currency);
        bodyLines.push(
          ...buildVEventLines({
            uid: `inv-${inv.id}`,
            dtstamp,
            startDate: inv.due,
            summary: `Invoice Due: ${inv.no} · ${clientName} (${amt})`,
            description: `Client: ${clientName}\nStatus: ${v.status}\nBalance due: ${amt}`,
            categories: ["Studio", "Invoice"],
            notifyDaysBefore: 1,
            status: "CONFIRMED",
          }),
        );
      } else if (
        (docType === "Quotation" || docType === "Agreement") &&
        inv.followUp &&
        /^\d{4}-\d{2}-\d{2}$/.test(inv.followUp) &&
        !convertedSourceIds.has(inv.id) &&
        inv.response !== "Declined"
      ) {
        const v = invoiceView(inv, db);
        bodyLines.push(
          ...buildVEventLines({
            uid: `fu-${inv.id}`,
            dtstamp,
            startDate: inv.followUp,
            summary: `Follow-up ${inv.no} · ${clientName}`,
            description: `${docType} (${money(v.total, inv.currency)})`,
            categories: ["Studio", "Follow-up"],
            notifyDaysBefore: 0,
            status: "CONFIRMED",
          }),
        );
      }
    }
  }

  if (includeReminders) {
    for (const rm of db.reminders ?? []) {
      if (!rm.date || !/^\d{4}-\d{2}-\d{2}$/.test(rm.date)) continue;
      const odoStatus = getCarOdoStatus(rm);
      const odoSuffix =
        rm.category === "car-odo" && rm.odoKm
          ? ` (${formatOdoKm(rm.odoKm)})`
          : "";
      const prefix =
        rm.category === "car-odo"
          ? "Car Service: "
          : rm.category === "birthday"
            ? "Birthday: "
            : "";
      const descParts = [
        `Category: ${rm.category}`,
        odoStatus ? odoStatus.label : "",
        rm.notes?.trim() || "",
      ].filter(Boolean);

      bodyLines.push(
        ...buildVEventLines({
          uid: `rm-${rm.id}`,
          dtstamp,
          startDate: rm.date,
          summary: `${prefix}${rm.title}${odoSuffix}`,
          description: descParts.join("\n"),
          categories: ["Reminder", rm.category],
          recurrence: resolveRecurrence(rm),
          notifyDaysBefore: rm.notifyDaysBefore ?? 0,
          status: "CONFIRMED",
        }),
      );
    }
  }

  if (includeKhHolidays || includeThngaiSel || includePopularDays) {
    const specials = buildSpecialDaysForYears(
      targetYears,
      {
        khHolidays: includeKhHolidays,
        thngaiSel: includeThngaiSel,
        popular: includePopularDays,
      },
      db.settings?.holidayOverrides,
    );
    for (const sp of specials) {
      bodyLines.push(...specialDayToVEvent(sp, dtstamp));
    }
  }

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RothVan Design//RothVan Studio Ledger//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(calendarName)}`),
    "X-WR-TIMEZONE:Asia/Phnom_Penh",
    ...bodyLines,
    "END:VCALENDAR",
    "",
  ].join(CRLF);
}

function specialDayToVEvent(sp: CalendarSpecialDay, dtstamp: string): string[] {
  const title =
    sp.khTitle && sp.khTitle !== sp.title
      ? `${sp.title} (${sp.khTitle})`
      : sp.title;
  return buildVEventLines({
    uid: `sp-${sp.id}`,
    dtstamp,
    startDate: sp.date,
    summary: title,
    ...(sp.detail ? { description: sp.detail } : {}),
    categories: [
      sp.kind === "kh-public"
        ? "Cambodia Holiday"
        : sp.kind === "sel"
          ? "Thngai Sel"
          : "Popular Day",
    ],
    status: "CONFIRMED",
  });
}

export function buildKhHolidaysSubscriptionIcs(
  opts: {
    includeKhHolidays?: boolean;
    includeThngaiSel?: boolean;
    includePopularDays?: boolean;
    years?: number[];
    generatedAt?: Date;
    holidayOverrides?: HolidayOverrides | undefined;
  } = {},
): string {
  const currentYear = new Date().getUTCFullYear();
  const targetYears = opts.years?.length
    ? opts.years
    : [currentYear - 1, currentYear, currentYear + 1, currentYear + 2];
  const dtstamp = formatUtcTimestamp(opts.generatedAt ?? new Date());
  const specials = buildSpecialDaysForYears(
    targetYears,
    {
      khHolidays: opts.includeKhHolidays ?? true,
      thngaiSel: opts.includeThngaiSel ?? true,
      popular: opts.includePopularDays ?? false,
    },
    opts.holidayOverrides,
  );

  const bodyLines = specials.flatMap((sp) => specialDayToVEvent(sp, dtstamp));

  const includeSel = opts.includeThngaiSel ?? true;
  const calTitle = includeSel
    ? "RothVan Cambodia Holidays & ថ្ងៃសីល"
    : "RothVan Cambodia Holidays";

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RothVan Design//Cambodia Holidays & Thngai Sel//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${calTitle}`),
    "X-WR-TIMEZONE:Asia/Phnom_Penh",
    "REFRESH-INTERVAL;VALUE=DURATION:P1D",
    "X-PUBLISHED-TTL:P1D",
    ...bodyLines,
    "END:VCALENDAR",
    "",
  ].join(CRLF);
}

export function downloadIcsFile(filename: string, icsContent: string): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  const blob = new Blob([icsContent], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".ics") ? filename : `${filename}.ics`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

export function getCalendarSubscriptionUrls(origin?: string): {
  httpsUrl: string;
  webcalUrl: string;
} {
  const base =
    origin ??
    (typeof window !== "undefined"
      ? window.location.origin
      : "https://localhost:3000");
  const httpsUrl = `${base.replace(/\/+$/, "")}/api/calendar.ics`;
  const webcalUrl = httpsUrl.replace(/^https?:\/\//i, "webcal://");
  return { httpsUrl, webcalUrl };
}
