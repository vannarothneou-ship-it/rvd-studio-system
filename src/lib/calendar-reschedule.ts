import { upsert } from "@/components/rv/Crud";
import {
  addDays,
  documentKind,
  isInvoice,
  shortDate,
  updateProject,
  type CalendarEventRecord,
  type DB,
} from "@/lib/store";

export type CalendarRescheduleTarget =
  | {
      kind: "work";
      id: string;
      title: string;
      date: string;
      endDate: string;
    }
  | {
      kind: "studio";
      id: string;
      title: string;
      date: string;
      endDate: string;
    }
  | {
      kind: "event";
      id: string;
      title: string;
      date: string;
      endDate: string;
    }
  | {
      kind: "reminder";
      id: string;
      title: string;
      date: string;
    }
  | {
      kind: "invoice";
      id: string;
      title: string;
      date: string;
    }
  | {
      kind: "follow-up";
      id: string;
      title: string;
      date: string;
    };

function spanDaysBetween(startIso?: string, endIso?: string): number {
  if (!startIso || !endIso || endIso < startIso) return 0;
  const s = Date.parse(startIso + "T00:00:00Z");
  const e = Date.parse(endIso + "T00:00:00Z");
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.max(0, Math.round((e - s) / 86_400_000));
}

export function isCalendarIdReschedulable(eventId: string): boolean {
  return (
    eventId.startsWith("wt:") ||
    eventId.startsWith("prj:") ||
    eventId.startsWith("ev:") ||
    eventId.startsWith("rm:") ||
    eventId.startsWith("inv:")
  );
}

export function resolveRescheduleTargetById(
  db: DB,
  eventId: string,
  fallbackDate?: string,
): CalendarRescheduleTarget | null {
  if (eventId.startsWith("wt:")) {
    const task = (db.workTasks ?? []).find((t) => t.id === eventId.slice(3));
    if (!task) return null;
    const start = task.startDate || task.dueDate || fallbackDate || "";
    const due = task.dueDate && task.dueDate >= start ? task.dueDate : start;
    return {
      kind: "work",
      id: task.id,
      title: task.title || task.code,
      date: start,
      endDate: due,
    };
  }

  if (eventId.startsWith("prj:")) {
    const proj = db.projects.find((p) => p.id === eventId.slice(4));
    if (!proj) return null;
    const start = proj.start || proj.due || fallbackDate || "";
    const due = proj.due && proj.due >= start ? proj.due : start;
    return {
      kind: "studio",
      id: proj.id,
      title: proj.name || proj.code,
      date: start,
      endDate: due,
    };
  }

  if (eventId.startsWith("ev:")) {
    const evId = eventId.slice(3).split(":")[0];
    const ev = (db.events ?? []).find((e) => e.id === evId);
    if (!ev) return null;
    const start = ev.date || fallbackDate || "";
    const end = ev.endDate && ev.endDate >= start ? ev.endDate : start;
    return {
      kind: "event",
      id: ev.id,
      title: ev.title,
      date: start,
      endDate: end,
    };
  }

  if (eventId.startsWith("rm:")) {
    const rmId = eventId.slice(3).split(":")[0];
    const rm = (db.reminders ?? []).find((r) => r.id === rmId);
    if (!rm) return null;
    return {
      kind: "reminder",
      id: rm.id,
      title: rm.title,
      date: rm.date || fallbackDate || "",
    };
  }

  if (eventId.startsWith("inv:")) {
    const invId = eventId.slice(4);
    const inv = db.invoices.find((x) => x.id === invId);
    if (!inv) return null;
    if (isInvoice(inv)) {
      return {
        kind: "invoice",
        id: inv.id,
        title: `Invoice ${inv.no}`,
        date: inv.due || fallbackDate || "",
      };
    }
    const kind = documentKind(inv);
    if (kind === "Quotation" || kind === "Agreement") {
      return {
        kind: "follow-up",
        id: inv.id,
        title: `Follow-up ${inv.no}`,
        date: inv.followUp || fallbackDate || "",
      };
    }
  }

  return null;
}

export interface RescheduleResult {
  changed: boolean;
  message: string;
  apply: (db: DB) => DB;
  revert: (db: DB) => DB;
}

export function buildCalendarReschedulePatch(
  db: DB,
  target: CalendarRescheduleTarget,
  newStart: string,
  newEnd?: string,
): RescheduleResult | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newStart)) return null;

  if (target.kind === "work") {
    const task = (db.workTasks ?? []).find((t) => t.id === target.id);
    if (!task) return null;
    const prev = { ...task };
    const span = spanDaysBetween(task.startDate, task.dueDate);
    const due = newEnd && newEnd >= newStart ? newEnd : addDays(newStart, span);
    const nextTask = {
      ...task,
      startDate: newStart,
      dueDate: due,
      completedDate: task.status === "Completed" ? due : task.completedDate,
    };
    return {
      changed:
        prev.startDate !== nextTask.startDate ||
        prev.dueDate !== nextTask.dueDate,
      message: `Moved "${task.title || task.code}" to ${shortDate(newStart)}.`,
      apply: (cur) => ({
        ...cur,
        workTasks: upsert(cur.workTasks ?? [], nextTask),
      }),
      revert: (cur) => ({
        ...cur,
        workTasks: upsert(cur.workTasks ?? [], prev),
      }),
    };
  }

  if (target.kind === "studio") {
    const proj = db.projects.find((p) => p.id === target.id);
    if (!proj) return null;
    const prev = { ...proj };
    const span = spanDaysBetween(proj.start, proj.due);
    const due = newEnd && newEnd >= newStart ? newEnd : addDays(newStart, span);
    const nextProj = { ...proj, start: newStart, due };
    return {
      changed: prev.start !== nextProj.start || prev.due !== nextProj.due,
      message: `Moved "${proj.name}" to ${shortDate(newStart)}.`,
      apply: (cur) => updateProject(cur, nextProj),
      revert: (cur) => updateProject(cur, prev),
    };
  }

  if (target.kind === "event") {
    const ev = (db.events ?? []).find((e) => e.id === target.id);
    if (!ev) return null;
    const prev = { ...ev };
    const span = spanDaysBetween(ev.date, ev.endDate);
    const end =
      newEnd && newEnd >= newStart
        ? newEnd
        : span > 0
          ? addDays(newStart, span)
          : undefined;
    const updated: CalendarEventRecord = {
      ...ev,
      date: newStart,
      dismissedForDate: "",
      ...(end ? { endDate: end } : {}),
    };
    if (!end) delete updated.endDate;
    return {
      changed: prev.date !== updated.date || prev.endDate !== updated.endDate,
      message: `Moved "${ev.title}" to ${shortDate(newStart)}.`,
      apply: (cur) => ({
        ...cur,
        events: upsert(cur.events ?? [], updated),
      }),
      revert: (cur) => ({
        ...cur,
        events: upsert(cur.events ?? [], prev),
      }),
    };
  }

  if (target.kind === "reminder") {
    const rm = (db.reminders ?? []).find((r) => r.id === target.id);
    if (!rm) return null;
    const prev = { ...rm };
    const updated = {
      ...rm,
      date: newStart,
      dismissedForDate: "",
    };
    return {
      changed: prev.date !== updated.date,
      message: `Moved "${rm.title}" to ${shortDate(newStart)}.`,
      apply: (cur) => ({
        ...cur,
        reminders: upsert(cur.reminders ?? [], updated),
      }),
      revert: (cur) => ({
        ...cur,
        reminders: upsert(cur.reminders ?? [], prev),
      }),
    };
  }

  if (target.kind === "invoice" || target.kind === "follow-up") {
    const inv = db.invoices.find((x) => x.id === target.id);
    if (!inv) return null;
    const prev = { ...inv };
    const nextInv =
      target.kind === "invoice"
        ? { ...inv, due: newStart }
        : { ...inv, followUp: newStart };
    return {
      changed:
        target.kind === "invoice"
          ? prev.due !== nextInv.due
          : prev.followUp !== nextInv.followUp,
      message:
        target.kind === "invoice"
          ? `Updated ${inv.no} due date to ${shortDate(newStart)}.`
          : `Updated ${inv.no} follow-up to ${shortDate(newStart)}.`,
      apply: (cur) => ({
        ...cur,
        invoices: upsert(cur.invoices, nextInv),
      }),
      revert: (cur) => ({
        ...cur,
        invoices: upsert(cur.invoices, prev),
      }),
    };
  }

  return null;
}
