import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Clock, Flame } from "lucide-react";
import { Glass } from "@/components/rv/ui";
import {
  addDays,
  invoiceView,
  isInvoice,
  today,
  type DB,
} from "@/lib/store";
import { cn } from "@/lib/utils";

interface HeatmapCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

const WEEKS = 14;
const DAYS_PER_WEEK = 7;

/**
 * Editorial Studio Delivery Health & Output Cadence Card
 * Combines a maydin.co-inspired dot-matrix activity heatmap (Signal Red intensity tiers)
 * with deterministic studio delivery & billing health metrics.
 */
export function StudioDeliveryHealthCard({
  db,
  className,
}: {
  db: DB;
  className?: string;
}) {
  const analytics = useMemo(() => {
    const refToday = today();
    const totalDays = WEEKS * DAYS_PER_WEEK;
    const startDate = addDays(refToday, -(totalDays - 1));
    const countsByDate = new Map<string, number>();

    const bump = (rawDate?: string) => {
      if (!rawDate) return;
      const iso = rawDate.slice(0, 10);
      if (iso < startDate || iso > refToday) return;
      countsByDate.set(iso, (countsByDate.get(iso) ?? 0) + 1);
    };

    // Count meaningful studio output events: delivered projects, completed work tasks, invoices & payments
    for (const p of db.projects) {
      if (p.delivered) bump(p.delivered);
      else if (p.status === "Delivered" || p.status === "Closed") bump(p.due);
    }
    for (const t of db.workTasks ?? []) {
      if (t.completedDate) bump(t.completedDate);
      else if (t.status === "Completed" || t.status === "Approved")
        bump(t.dueDate);
    }
    for (const pay of db.payments) {
      bump(pay.date);
    }
    for (const inv of db.invoices) {
      if (inv.sent) bump(inv.issue);
    }

    let maxDayCount = 0;
    let totalEvents = 0;
    for (const c of countsByDate.values()) {
      totalEvents += c;
      if (c > maxDayCount) maxDayCount = c;
    }

    const weeks: HeatmapCell[][] = [];
    for (let w = 0; w < WEEKS; w += 1) {
      const col: HeatmapCell[] = [];
      for (let d = 0; d < DAYS_PER_WEEK; d += 1) {
        const offset = w * DAYS_PER_WEEK + d;
        const iso = addDays(startDate, offset);
        const count = countsByDate.get(iso) ?? 0;
        const ratio = maxDayCount > 0 ? count / maxDayCount : 0;
        const level: 0 | 1 | 2 | 3 | 4 =
          count === 0
            ? 0
            : ratio <= 0.25
              ? 1
              : ratio <= 0.55
                ? 2
                : ratio <= 0.8
                  ? 3
                  : 4;
        col.push({ date: iso, count, level });
      }
      weeks.push(col);
    }

    // Active weekly streak (consecutive weeks with >= 1 studio event, ending this week)
    let activeWeeks = 0;
    for (let w = weeks.length - 1; w >= 0; w -= 1) {
      const weekSum = weeks[w]!.reduce((acc, cell) => acc + cell.count, 0);
      if (weekSum > 0) activeWeeks += 1;
      else break;
    }

    // Delivery health metrics
    const deliveredProjects = db.projects.filter(
      (p) => p.status === "Delivered" || p.status === "Closed",
    );
    const onTimeDelivered = deliveredProjects.filter(
      (p) => !p.due || !p.delivered || p.delivered <= p.due,
    ).length;
    const onTimePct =
      deliveredProjects.length > 0
        ? Math.round((onTimeDelivered / deliveredProjects.length) * 100)
        : 100;

    const inProduction = db.projects.filter(
      (p) => p.status === "In production",
    ).length;

    let overdueInvoices = 0;
    let openInvoices = 0;
    for (const doc of db.invoices) {
      if (!isInvoice(doc)) continue;
      const v = invoiceView(doc, db);
      if (v.status === "Overdue") overdueInvoices += 1;
      if (v.balance > 0.01 && v.status !== "Draft") openInvoices += 1;
    }

    return {
      weeks,
      totalEvents,
      maxDayCount,
      activeWeeks,
      onTimePct,
      deliveredCount: deliveredProjects.length,
      inProduction,
      openInvoices,
      overdueInvoices,
    };
  }, [db]);

  return (
    <Glass className={cn("flex flex-col justify-between gap-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold tracking-[-0.02em] text-foreground">
            Delivery &amp; output health
          </h3>
          <p className="mt-0.5 text-[0.75rem] text-muted-foreground">
            Last {WEEKS} weeks · studio cadence &amp; project SLA
          </p>
        </div>
        <div className="flex items-center gap-3 text-right">
          <div>
            <span className="label-mono block">Busiest day</span>
            <span className="font-num text-sm font-bold text-foreground">
              {analytics.maxDayCount}
            </span>
          </div>
          <div>
            <span className="label-mono block">Streak</span>
            <span className="font-num inline-flex items-center gap-1 text-sm font-bold text-accent-red">
              <Flame className="h-3.5 w-3.5" />
              {analytics.activeWeeks}w
            </span>
          </div>
        </div>
      </div>

      {/* Dot-matrix heatmap */}
      <div className="rounded-xl border border-border/70 bg-surface-2/40 p-3">
        <div className="mb-2 flex items-center justify-between text-[0.72rem]">
          <span className="font-num font-semibold text-foreground">
            {analytics.totalEvents}{" "}
            <span className="font-normal text-muted-foreground">
              studio milestones
            </span>
          </span>
          <div className="flex items-center gap-1 text-[0.65rem] text-muted-foreground">
            <span>Less</span>
            <span className="h-2.5 w-2.5 rounded-full bg-border/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent-red/25" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent-red/50" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent-red/75" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent-red" />
            <span>More</span>
          </div>
        </div>

        <div
          className="grid gap-1.5 overflow-x-auto pb-0.5"
          style={{
            gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))`,
          }}
          role="img"
          aria-label={`Studio output heatmap showing ${analytics.totalEvents} milestones over the last ${WEEKS} weeks`}
        >
          {analytics.weeks.map((col, wIdx) => (
            <div key={wIdx} className="flex flex-col items-center gap-1.5">
              {col.map((cell) => (
                <span
                  key={cell.date}
                  title={`${cell.date}: ${cell.count} ${cell.count === 1 ? "milestone" : "milestones"}`}
                  className={cn(
                    "h-2.5 w-2.5 rounded-full transition-transform hover:scale-125 sm:h-3 sm:w-3",
                    cell.level === 0 && "bg-border/70",
                    cell.level === 1 && "bg-accent-red/28",
                    cell.level === 2 && "bg-accent-red/52",
                    cell.level === 3 && "bg-accent-red/78",
                    cell.level === 4 && "bg-accent-red",
                  )}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Delivery health mini-table */}
      <div className="divide-y divide-border/65 text-xs">
        <div className="flex items-center justify-between py-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
            <span className="font-medium text-foreground">On-time delivery</span>
            <span className="text-[0.7rem] text-muted-foreground">
              {analytics.deliveredCount} delivered
            </span>
          </div>
          <span className="font-num font-bold text-positive">
            {analytics.onTimePct}%
          </span>
        </div>

        <div className="flex items-center justify-between py-2">
          <div className="flex items-center gap-2">
            <Clock className="h-3.5 w-3.5 text-accent-red" />
            <span className="font-medium text-foreground">In production</span>
          </div>
          <Link
            to="/projects"
            className="font-num inline-flex items-center gap-1 font-semibold text-foreground hover:text-accent-red"
          >
            {analytics.inProduction} active
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="font-medium text-foreground">
            Open &amp; overdue invoices
          </span>
          <Link
            to="/invoices"
            className={cn(
              "font-num inline-flex items-center gap-1 font-semibold",
              analytics.overdueInvoices > 0
                ? "text-destructive"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {analytics.openInvoices} open · {analytics.overdueInvoices} overdue
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </Glass>
  );
}
