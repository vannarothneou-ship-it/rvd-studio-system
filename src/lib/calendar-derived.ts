import {
  buildSpecialDaysForYears,
  type CalendarSpecialDay,
} from "@/lib/kh-holidays";
import {
  formatOdoKm,
  getCarOdoStatus,
  getEventsForYear,
  getRemindersForYear,
} from "@/lib/reminders";
import {
  documentKind,
  invoiceView,
  isInvoice,
  money,
  normalizeWorkStage,
  today,
  type DB,
  type ReminderCategory,
} from "@/lib/store";

export type DerivedCalendarSource =
  | "task"
  | "milestone"
  | "invoice-due"
  | "follow-up"
  | "reminder"
  | "event"
  | "holiday";

export interface DerivedCalendarItem {
  id: string;
  source: DerivedCalendarSource;
  sourceId: string;
  title: string;
  subtitle: string;
  date: string;
  endDate: string;
  scope: "Studio" | "Personal" | "Work";
  overdue: boolean;
  completed: boolean;
  amountLabel?: string;
  reminderCategory?: ReminderCategory;
  projectId?: string;
  invoiceId?: string;
  specialDay?: CalendarSpecialDay;
}

export interface DerivedCalendarOptions {
  years?: number[];
  todayIso?: string;
  includeTasks?: boolean;
  includeProjectMilestones?: boolean;
  includeFinanceDue?: boolean;
  includeReminders?: boolean;
  includeEvents?: boolean;
  holidays?: {
    khHolidays: boolean;
    thngaiSel: boolean;
    popular: boolean;
  };
}

/**
 * Pure selector deriving all Calendar items from canonical ledger entities:
 * tasks, project milestones, invoice due dates (+ quotation follow-ups), reminders,
 * standalone calendar events, and Cambodia holidays.
 */
export function buildDerivedCalendarItems(
  db: DB,
  options: DerivedCalendarOptions = {},
): DerivedCalendarItem[] {
  const todayIso = options.todayIso ?? today();
  const refYear = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
  const years =
    options.years && options.years.length > 0
      ? options.years
      : [refYear - 1, refYear, refYear + 1];

  const includeTasks = options.includeTasks ?? true;
  const includeProjectMilestones = options.includeProjectMilestones ?? true;
  const includeFinanceDue = options.includeFinanceDue ?? true;
  const includeReminders = options.includeReminders ?? true;
  const includeEvents = options.includeEvents ?? true;
  const holidayToggles = options.holidays ?? {
    khHolidays: true,
    thngaiSel: true,
    popular: false,
  };

  const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
  const items: DerivedCalendarItem[] = [];

  if (includeTasks) {
    for (const t of db.workTasks ?? []) {
      const start = t.startDate || t.dueDate || t.completedDate;
      if (!start) continue;
      const endDate =
        t.dueDate && t.dueDate >= start
          ? t.dueDate
          : t.completedDate && t.completedDate >= start
            ? t.completedDate
            : start;
      const done = normalizeWorkStage(t.status) === "Completed";
      const overdue = !done && Boolean(t.dueDate && t.dueDate < todayIso);
      const proj = (t.projectName || t.company || "").trim();
      items.push({
        id: `wt:${t.id}`,
        source: "task",
        sourceId: t.id,
        title: t.title || t.code,
        subtitle: proj ? `${proj} · ${t.status}` : t.status,
        date: start,
        endDate,
        scope: "Work",
        overdue,
        completed: done,
      });
    }
  }

  if (includeProjectMilestones) {
    for (const p of db.projects) {
      const start = p.start || p.due || p.delivered;
      if (!start) continue;
      const endDate =
        p.due && p.due >= start
          ? p.due
          : p.delivered && p.delivered >= start
            ? p.delivered
            : start;
      const clientName = clientMap.get(p.clientId) ?? "Studio";
      const completed = p.status === "Delivered" || p.status === "Closed";
      const overdue =
        !completed && p.status !== "Lost" && Boolean(p.due && p.due < todayIso);
      items.push({
        id: `prj:${p.id}`,
        source: "milestone",
        sourceId: p.id,
        title: p.name,
        subtitle: `${clientName} · ${p.status}`,
        date: start,
        endDate,
        scope: "Studio",
        overdue,
        completed,
        projectId: p.id,
      });
    }
  }

  if (includeFinanceDue) {
    const convertedSourceIds = new Set(
      db.invoices
        .filter((inv) => isInvoice(inv) && inv.sourceId)
        .map((inv) => inv.sourceId!),
    );
    for (const inv of db.invoices) {
      const clientName = clientMap.get(inv.clientId) ?? "Client";
      const clientShort = clientName.split(" ")[0] || "Client";
      const docType = documentKind(inv);
      if (isInvoice(inv)) {
        const v = invoiceView(inv, db);
        if (v.status === "Draft" || v.balance <= 0.01 || !inv.due) continue;
        const overdue = v.status === "Overdue" || inv.due < todayIso;
        const amt = money(v.balance, inv.currency);
        items.push({
          id: `inv:${inv.id}`,
          source: "invoice-due",
          sourceId: inv.id,
          title: `${overdue ? "Overdue" : "Due"} ${inv.no} · ${clientShort}`,
          subtitle: `${clientName} · ${amt} due`,
          date: inv.due,
          endDate: inv.due,
          scope: "Studio",
          overdue,
          completed: false,
          amountLabel: amt,
          invoiceId: inv.id,
        });
      } else if (
        (docType === "Quotation" || docType === "Agreement") &&
        inv.followUp &&
        !convertedSourceIds.has(inv.id) &&
        inv.response !== "Declined"
      ) {
        const v = invoiceView(inv, db);
        const amt = money(v.total, inv.currency);
        items.push({
          id: `inv:${inv.id}`,
          source: "follow-up",
          sourceId: inv.id,
          title: `Follow-up ${inv.no} · ${clientShort}`,
          subtitle: `${docType} · ${clientName}`,
          date: inv.followUp,
          endDate: inv.followUp,
          scope: "Studio",
          overdue: inv.followUp <= todayIso,
          completed: inv.response === "Accepted",
          amountLabel: amt,
          invoiceId: inv.id,
        });
      }
    }
  }

  if (includeReminders) {
    const reminders = db.reminders ?? [];
    for (const y of years) {
      for (const occ of getRemindersForYear(reminders, y)) {
        const rm = occ.reminder;
        const odoStatus = getCarOdoStatus(rm);
        const odoDetail =
          rm.category === "car-odo" && rm.odoKm
            ? ` · ${formatOdoKm(rm.odoKm)}`
            : "";
        items.push({
          id: `rm:${rm.id}:${occ.date}`,
          source: "reminder",
          sourceId: rm.id,
          title: `${rm.title}${odoDetail}`,
          subtitle: odoStatus?.label || rm.notes || rm.category,
          date: occ.date,
          endDate: occ.date,
          scope: "Personal",
          overdue:
            Boolean(odoStatus?.isDueByKm) ||
            (occ.date < todayIso && rm.dismissedForDate !== occ.date),
          completed: rm.dismissedForDate === occ.date,
          reminderCategory: rm.category,
        });
      }
    }
  }

  if (includeEvents) {
    const events = db.events ?? [];
    for (const y of years) {
      for (const occ of getEventsForYear(events, y)) {
        const ev = occ.event;
        items.push({
          id: `ev:${ev.id}:${occ.date}`,
          source: ev.kind === "milestone" ? "milestone" : "event",
          sourceId: ev.id,
          title: ev.title,
          subtitle: ev.notes || ev.kind,
          date: occ.date,
          endDate: occ.endDate,
          scope: ev.scope,
          overdue: occ.endDate < todayIso && ev.dismissedForDate !== occ.date,
          completed: ev.dismissedForDate === occ.date,
          ...(ev.projectId ? { projectId: ev.projectId } : {}),
        });
      }
    }
  }

  const specials = buildSpecialDaysForYears(
    years,
    holidayToggles,
    db.settings?.holidayOverrides,
  );
  for (const sp of specials) {
    items.push({
      id: `sp:${sp.id}`,
      source: "holiday",
      sourceId: sp.id,
      title: sp.title,
      subtitle: sp.detail ?? sp.khTitle ?? "Holiday",
      date: sp.date,
      endDate: sp.date,
      scope: "Personal",
      overdue: false,
      completed: false,
      specialDay: sp,
    });
  }

  return items.sort((a, b) => a.date.localeCompare(b.date));
}
