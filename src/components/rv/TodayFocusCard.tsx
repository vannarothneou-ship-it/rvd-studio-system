import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { UNDO_DURATION_MS, showUndoToast } from "@/lib/undo";
import {
  ArrowRight,
  Bell,
  Briefcase,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  FileText,
  FolderKanban,
  Layers3,
} from "lucide-react";
import {
  getTodayActionQueue,
  type TodayActionItem,
} from "@/lib/ai-central-engine";
import {
  convertDocument,
  deletePayment,
  nextWorkStage,
  recordPayment,
  reconcileProjects,
  saveDocument,
  setDB,
  today,
  uid,
  updateProject,
  type DB,
  type WorkTask,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { type GlobalScope } from "@/lib/ui-store";

export function TodayFocusCard({
  db,
  globalScope,
  hideBalances = false,
  onOpenWorkTask,
  className,
}: {
  db: DB;
  globalScope: GlobalScope;
  hideBalances?: boolean;
  onOpenWorkTask?: (task: WorkTask) => void;
  className?: string;
}) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);

  const queue = useMemo(() => getTodayActionQueue(db), [db]);

  const filtered = useMemo(() => {
    if (globalScope === "All") return queue;
    if (globalScope === "Studio") {
      return queue.filter((item) => item.scope === "Studio");
    }
    return queue.filter((item) => item.scope === "Life");
  }, [queue, globalScope]);
  const visible = expanded ? filtered : filtered.slice(0, 5);

  const handlePayFull = (
    item: Extract<TodayActionItem, { kind: "invoice" }>,
  ) => {
    const payment = {
      id: uid(),
      invoiceId: item.invoiceId,
      date: today(),
      amount: item.balanceNative,
      currency: item.currency,
      method: "Bank transfer",
      reference: "Quick settle",
    };
    try {
      setDB((d) => recordPayment(d, payment));
      showUndoToast(
        `Paid ${item.title} (${item.metric})`,
        () => setDB((d) => deletePayment(d, payment.id)),
        { variant: "success" },
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not record payment",
      );
    }
  };

  const handleConvertQuote = (
    item: Extract<TodayActionItem, { kind: "quote" }>,
  ) => {
    const source = db.invoices.find((i) => i.id === item.invoiceId);
    if (!source) return;
    const prevInvoices = db.invoices;
    const prevProjects = db.projects;
    const prevClients = db.clients;
    const converted = convertDocument(
      source,
      "Invoice",
      db.invoices,
      today(),
      db.settings.dueDays || 28,
    );
    setDB((d) => saveDocument(d, converted));
    toast.success(`Created ${converted.no} from ${source.no}`, {
      duration: UNDO_DURATION_MS,
      action: {
        label: "Open",
        onClick: () =>
          navigate({ to: "/invoices/$id", params: { id: converted.id } }),
      },
      cancel: {
        label: "Undo",
        onClick: () =>
          setDB((d) =>
            reconcileProjects({
              ...d,
              invoices: prevInvoices,
              projects: prevProjects,
              clients: prevClients,
            }),
          ),
      },
    });
  };

  const handleCompleteWork = (
    item: Extract<TodayActionItem, { kind: "work" }>,
  ) => {
    const task = (db.workTasks ?? []).find((t) => t.id === item.taskId);
    if (!task) return;
    const prevTask = { ...task };
    const nextTask: WorkTask = {
      ...task,
      status: "Completed",
      completedDate: task.completedDate || today(),
    };
    setDB((d) => ({
      ...d,
      workTasks: (d.workTasks ?? []).map((t) =>
        t.id === task.id ? nextTask : t,
      ),
    }));
    showUndoToast(
      `Completed ${task.title || task.code}`,
      () =>
        setDB((d) => ({
          ...d,
          workTasks: (d.workTasks ?? []).map((t) =>
            t.id === prevTask.id ? prevTask : t,
          ),
        })),
      { variant: "success" },
    );
  };

  const handleAdvanceWork = (
    item: Extract<TodayActionItem, { kind: "work" }>,
  ) => {
    const task = (db.workTasks ?? []).find((t) => t.id === item.taskId);
    if (!task) return;
    const prevTask = { ...task };
    const nextStage = nextWorkStage(task);
    const nextTask: WorkTask = {
      ...task,
      status: nextStage,
      completedDate:
        nextStage === "Completed"
          ? task.completedDate || today()
          : task.completedDate,
    };
    setDB((d) => ({
      ...d,
      workTasks: (d.workTasks ?? []).map((t) =>
        t.id === task.id ? nextTask : t,
      ),
    }));
    showUndoToast(
      `Moved ${task.title || task.code} → ${nextStage}`,
      () =>
        setDB((d) => ({
          ...d,
          workTasks: (d.workTasks ?? []).map((t) =>
            t.id === prevTask.id ? prevTask : t,
          ),
        })),
      { variant: "success" },
    );
  };

  const handleMarkProjectDelivered = (
    item: Extract<TodayActionItem, { kind: "project" }>,
  ) => {
    const proj = db.projects.find((p) => p.id === item.projectId);
    if (!proj) return;
    const prev = { ...proj };
    setDB((d) =>
      updateProject(d, {
        ...proj,
        status: "Delivered",
        delivered: proj.delivered || today(),
      }),
    );
    showUndoToast(
      `Marked ${proj.name} as Delivered`,
      () => setDB((d) => updateProject(d, prev)),
      { variant: "success" },
    );
  };

  const handleDismissReminder = (
    item: Extract<TodayActionItem, { kind: "reminder" }>,
  ) => {
    const rem = (db.reminders ?? []).find((r) => r.id === item.reminderId);
    if (!rem) return;
    const prevDismissed = rem.dismissedForDate;
    setDB((d) => ({
      ...d,
      reminders: (d.reminders ?? []).map((r) =>
        r.id === rem.id ? { ...r, dismissedForDate: item.occurrenceDate } : r,
      ),
    }));
    showUndoToast(
      `Cleared "${rem.title}"`,
      () =>
        setDB((d) => ({
          ...d,
          reminders: (d.reminders ?? []).map((r) => {
            if (r.id !== rem.id) return r;
            if (prevDismissed) {
              return { ...r, dismissedForDate: prevDismissed };
            }
            const { dismissedForDate: _omit, ...rest } = r;
            return rest;
          }),
        })),
      { variant: "success" },
    );
  };

  const handleDismissEvent = (
    item: Extract<TodayActionItem, { kind: "event" }>,
  ) => {
    const ev = (db.events ?? []).find((e) => e.id === item.eventId);
    if (!ev) return;
    const prevDismissed = ev.dismissedForDate;
    setDB((d) => ({
      ...d,
      events: (d.events ?? []).map((e) =>
        e.id === ev.id ? { ...e, dismissedForDate: item.occurrenceDate } : e,
      ),
    }));
    showUndoToast(
      `Cleared "${ev.title}"`,
      () =>
        setDB((d) => ({
          ...d,
          events: (d.events ?? []).map((e) => {
            if (e.id !== ev.id) return e;
            if (prevDismissed) {
              return { ...e, dismissedForDate: prevDismissed };
            }
            const { dismissedForDate: _omit, ...rest } = e;
            return rest;
          }),
        })),
      { variant: "success" },
    );
  };

  if (filtered.length === 0) {
    return (
      <section className={cn("border-b border-border/70 pb-4", className)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-positive" />
            <p className="text-sm font-semibold text-foreground">
              You're clear for now
            </p>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              No overdue invoices, follow-ups or due alerts
            </span>
          </div>
          <Link
            to="/calendar"
            className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-accent-blue hover:underline"
          >
            Open calendar <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={cn("border-b border-border/70 pb-4", className)}>
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Priorities
            </p>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold leading-tight tracking-[-0.025em]">
                Needs attention
              </h2>
              <span className="font-num rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
                {filtered.length}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {globalScope === "All"
                ? "Studio, personal and work priorities"
                : globalScope === "Studio"
                  ? "Studio priorities and follow-ups"
                  : "Personal priorities and reminders"}
            </p>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="py-5 text-center text-xs text-muted-foreground">
          No pending items in{" "}
          {globalScope === "All" ? "your workspace" : globalScope}.
        </p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-2xl border border-white/10 bg-card/85 px-3 sm:px-4">
          {visible.map((item) => {
            const Icon =
              item.kind === "invoice" || item.kind === "quote"
                ? FileText
                : item.kind === "work"
                  ? Layers3
                  : item.kind === "project"
                    ? FolderKanban
                    : item.kind === "reminder"
                      ? Bell
                      : item.kind === "event"
                        ? CalendarDays
                        : Briefcase;

            const isOverdue =
              (item.kind === "invoice" &&
                Boolean(item.dueDate && item.dueDate < today())) ||
              (item.kind === "quote" && item.overdue);
            const urgencyClass =
              item.urgency === "critical"
                ? "text-destructive"
                : item.urgency === "high"
                  ? "text-accent-blue"
                  : "text-muted-foreground";

            return (
              <li
                key={item.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3 sm:flex-nowrap"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {item.kind === "work" ? (
                    <button
                      type="button"
                      onClick={() => handleCompleteWork(item)}
                      aria-label={`Complete ${item.title}`}
                      title="Mark completed"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-positive/15 hover:text-positive active:scale-95"
                    >
                      <Circle className="h-4.5 w-4.5" />
                    </button>
                  ) : (
                    <span
                      className={cn(
                        "grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border/70 bg-muted/60",
                        urgencyClass,
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    {item.kind === "invoice" || item.kind === "quote" ? (
                      <Link
                        to="/invoices/$id"
                        params={{ id: item.invoiceId }}
                        className="block truncate text-xs font-semibold text-foreground hover:text-accent-blue sm:text-sm"
                      >
                        {item.title}
                      </Link>
                    ) : item.kind === "work" ? (
                      <button
                        type="button"
                        onClick={() => {
                          const task = (db.workTasks ?? []).find(
                            (t) => t.id === item.taskId,
                          );
                          if (task && onOpenWorkTask) onOpenWorkTask(task);
                          else
                            navigate({
                              to: "/work",
                              search: { view: undefined },
                            });
                        }}
                        className="block w-full truncate text-left text-xs font-semibold text-foreground hover:text-accent-blue sm:text-sm"
                      >
                        {item.title}
                      </button>
                    ) : item.kind === "project" ? (
                      <Link
                        to="/projects"
                        className="block truncate text-xs font-semibold text-foreground hover:text-accent-blue sm:text-sm"
                      >
                        {item.title}
                      </Link>
                    ) : (
                      <Link
                        to="/calendar"
                        className="block truncate text-xs font-semibold text-foreground hover:text-accent-blue sm:text-sm"
                      >
                        {item.title}
                      </Link>
                    )}
                    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.7rem] text-muted-foreground">
                      <span
                        className={cn(
                          "font-num shrink-0 font-semibold tabular-nums",
                          urgencyClass,
                        )}
                      >
                        {hideBalances &&
                        (item.kind === "invoice" || item.kind === "quote")
                          ? "••••"
                          : item.metric}
                      </span>
                      {isOverdue ? (
                        <span className="shrink-0 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wide text-destructive">
                          Overdue
                        </span>
                      ) : null}
                      <span className="min-w-0">{item.subtitle}</span>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 pl-11 sm:pl-0">
                  {item.kind === "invoice" && (
                    <button
                      type="button"
                      onClick={() => handlePayFull(item)}
                      className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full border border-positive/45 bg-positive/15 px-3.5 text-xs font-semibold text-positive transition-colors hover:bg-positive hover:text-white active:scale-95"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Pay full
                    </button>
                  )}

                  {item.kind === "quote" &&
                    (item.readyToConvert ? (
                      <button
                        type="button"
                        onClick={() => handleConvertQuote(item)}
                        className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))] active:scale-95"
                      >
                        <span>→ Invoice</span>
                      </button>
                    ) : (
                      <Link
                        to="/invoices/$id"
                        params={{ id: item.invoiceId }}
                        className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full border border-border bg-secondary px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-2 active:scale-95"
                      >
                        Follow up
                      </Link>
                    ))}

                  {item.kind === "work" && (
                    <button
                      type="button"
                      onClick={() => handleAdvanceWork(item)}
                      className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full border border-accent-blue/35 bg-accent-blue/12 px-3.5 text-xs font-semibold text-accent-blue transition-colors hover:bg-accent-blue hover:text-white active:scale-95"
                    >
                      <span>{nextWorkStage({ status: item.stage })}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}

                  {item.kind === "project" && (
                    <button
                      type="button"
                      onClick={() => handleMarkProjectDelivered(item)}
                      className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full border border-accent-blue/35 bg-accent-blue/12 px-3.5 text-xs font-semibold text-accent-blue transition-colors hover:bg-accent-blue hover:text-white active:scale-95"
                    >
                      Delivered
                    </button>
                  )}

                  {item.kind === "reminder" && (
                    <button
                      type="button"
                      onClick={() => handleDismissReminder(item)}
                      className="inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-full border border-border bg-secondary px-3.5 text-xs font-medium text-foreground transition-colors hover:border-positive/45 hover:text-positive active:scale-95"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Done
                    </button>
                  )}

                  {item.kind === "event" && (
                    <button
                      type="button"
                      onClick={() => handleDismissEvent(item)}
                      className="inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-full border border-border bg-secondary px-3.5 text-xs font-medium text-foreground transition-colors hover:border-positive/45 hover:text-positive active:scale-95"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Ack
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {filtered.length > 5 && (
        <div className="mt-2.5 flex justify-end border-t border-border/60 pt-2">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-xs font-semibold text-accent-blue hover:underline"
          >
            {expanded
              ? "Show top 5 actions"
              : `Show all ${filtered.length} actions`}
          </button>
        </div>
      )}
    </section>
  );
}
