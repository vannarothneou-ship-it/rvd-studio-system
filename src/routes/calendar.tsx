import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useMemo } from "react";
import { Bell, CalendarDays, Flag, Moon, Plus } from "lucide-react";
import { Btn, Glass, PageHeader } from "@/components/rv/ui";
import { SkeletonCard } from "@/components/rv/Skeletons";
import { buildSpecialDaysForYears } from "@/lib/kh-holidays";
import { getDueCalendarEvents, getDueReminders } from "@/lib/reminders";
import { shortDate, today, useDB } from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";

const LazyDashboardCalendarCard = lazy(() =>
  import("@/components/rv/DashboardCalendar").then((m) => ({
    default: m.DashboardCalendarCard,
  })),
);

export const Route = createFileRoute("/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar · RothVan Ledger" },
      {
        name: "description",
        content:
          "Unified studio deadlines, work tasks, bills, reminders, and Cambodia public holidays.",
      },
      { property: "og:title", content: "Calendar · RothVan Ledger" },
      {
        property: "og:description",
        content:
          "Unified studio deadlines, work tasks, bills, reminders, and Cambodia public holidays.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarPage,
});

function CalendarPage() {
  const db = useDB((d) => d);
  const scope = useUIStore((s) => s.scope);
  const openQuickAdd = useUIStore((s) => s.openQuickAdd);
  const todayIso = today();

  const dueReminders = useMemo(
    () => getDueReminders(db.reminders ?? [], todayIso),
    [db.reminders, todayIso],
  );

  const dueEvents = useMemo(
    () =>
      getDueCalendarEvents(db.events ?? [], todayIso).filter((ev) => {
        if (scope === "Personal") return ev.event.scope !== "Studio";
        if (scope === "Studio") return ev.event.scope !== "Personal";
        return true;
      }),
    [db.events, scope, todayIso],
  );

  const todaySpecial = useMemo(() => {
    const yr = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
    return buildSpecialDaysForYears([yr], {
      khHolidays: true,
      thngaiSel: true,
      popular: true,
    }).filter((d) => d.date === todayIso);
  }, [todayIso]);

  const totalAlerts = dueReminders.length + dueEvents.length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Calendar"
        action={
          <Btn
            type="button"
            variant="gold"
            onClick={() => openQuickAdd("reminder")}
          >
            <Plus className="h-4 w-4" />
            <span>Reminder</span>
          </Btn>
        }
      />

      {totalAlerts > 0 ? (
        <Glass className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
              <Bell className="h-4 w-4 text-primary" />
              <span>Due Alerts &amp; Milestones</span>
              <span className="font-num text-muted-foreground">
                · {totalAlerts}
              </span>
              {todaySpecial.map((sp) => (
                <span
                  key={sp.id}
                  className="inline-flex items-center gap-1 font-medium text-primary"
                >
                  {sp.kind === "sel" ? <Moon className="h-3.5 w-3.5" /> : null}·{" "}
                  {sp.title}
                </span>
              ))}
            </div>
            <span className="text-[0.7rem] text-muted-foreground">
              Scope: {scope}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {dueEvents.slice(0, 3).map((item) => (
              <div
                key={`ev-${item.event.id}-${item.occurrenceDate}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Flag className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">
                      {item.event.title}
                    </p>
                    <p className="font-num truncate text-[0.68rem] text-muted-foreground">
                      {item.event.scope} · {shortDate(item.occurrenceDate)}
                    </p>
                  </div>
                </div>
                <span className="font-num shrink-0 font-semibold text-primary">
                  {item.daysUntil === 0 ? "Today" : `${item.daysUntil}d`}
                </span>
              </div>
            ))}
            {dueReminders.slice(0, 6).map((item) => (
              <div
                key={`${item.reminder.id}-${item.occurrenceDate}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {item.reminder.title}
                  </p>
                  <p className="font-num truncate text-[0.68rem] text-muted-foreground">
                    {item.reminder.category} · {shortDate(item.occurrenceDate)}
                  </p>
                </div>
                <span className="font-num shrink-0 font-semibold text-primary">
                  {item.daysUntil === 0
                    ? "Today"
                    : item.daysUntil < 0
                      ? `${Math.abs(item.daysUntil)}d late`
                      : `${item.daysUntil}d`}
                </span>
              </div>
            ))}
          </div>
        </Glass>
      ) : (
        <Glass className="py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <CalendarDays className="h-4 w-4 text-primary" />
              <span className="font-semibold text-foreground">
                {shortDate(todayIso)}
              </span>
              {todaySpecial.map((sp) => (
                <span
                  key={sp.id}
                  className="inline-flex items-center gap-1 font-semibold text-primary"
                >
                  {sp.kind === "sel" ? <Moon className="h-3.5 w-3.5" /> : null}·{" "}
                  {sp.title}
                </span>
              ))}
              <span>· No urgent reminders this week · Scope: {scope}</span>
            </div>
            <button
              type="button"
              onClick={() => openQuickAdd("reminder")}
              className="inline-flex min-h-[36px] items-center gap-1 font-semibold text-primary hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              Add event or alert
            </button>
          </div>
        </Glass>
      )}

      <Suspense fallback={<SkeletonCard lines={6} />}>
        <LazyDashboardCalendarCard db={db} />
      </Suspense>
    </div>
  );
}
