import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import type {
  DateClickArg,
  EventResizeDoneArg,
} from "@fullcalendar/interaction";
import type {
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventDropArg,
  EventInput,
} from "@fullcalendar/core";
import {
  LazyFullCalendar,
  useIsDesktopMd,
} from "@/components/rv/LazyFullCalendar";
import {
  ArrowRight,
  Bell,
  Briefcase,
  Cake,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  Layers3,
  ListTodo,
  Moon,
  Pencil,
  Plus,
  Receipt,
  Repeat,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  BottomSheet,
  Btn,
  F,
  Glass,
  Modal,
  Pill,
  Sel,
  SlideDrawer,
  SlidingTabs,
} from "@/components/rv/ui";
import { nextCode, upsert } from "@/components/rv/Crud";
import { HolidayEditorModal } from "@/components/rv/HolidayEditorModal";
import {
  DesignMediaUploader,
  MediaLightboxViewer,
} from "@/components/rv/DesignMediaTools";
import {
  workProjectAccent,
  workProjectMeta,
  workTaskProjectName,
} from "@/components/rv/workProjectColors";
import {
  buildSpecialDaysForYears,
  type CalendarSpecialDay,
} from "@/lib/kh-holidays";
import {
  buildIcsFromDB,
  buildKhHolidaysSubscriptionIcs,
  downloadIcsFile,
  getCalendarSubscriptionUrls,
} from "@/lib/ics";
import {
  completeCarOdoService,
  formatOdoKm,
  getCarOdoStatus,
  getDueCalendarEvents,
  getDueReminders,
  getEventsForYear,
  getRemindersForYear,
  recurrenceLabel,
  resolveRecurrence,
  snoozeReminder,
} from "@/lib/reminders";
import {
  buildCalendarReschedulePatch,
  resolveRescheduleTargetById,
  type CalendarRescheduleTarget,
} from "@/lib/calendar-reschedule";
import { buildDerivedCalendarItems } from "@/lib/calendar-derived";
import {
  DEFAULT_WORK_PROJECTS,
  DESIGN_TYPES,
  PROJECT_STATUSES,
  WORK_PIPELINE_STAGES,
  addDays,
  nextWorkStage,
  normalizeWorkStage,
  projectDeleteBlocker,
  setDB,
  shortDate,
  today,
  uid,
  updateProject,
  type CalendarEventRecord,
  type CalendarReminder,
  type DB,
  type DesignMedia,
  type Project,
  type RecurrencePattern,
  type ReminderCategory,
  type ShowcaseWorkItem,
  type WorkTask,
} from "@/lib/store";
import { useRememberedFilter, useUIStore } from "@/lib/ui-store";
import { showUndoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";

type CalendarSourceScope = "all" | "work" | "studio" | "reminders";
type ScheduleViewMode = "calendar" | "agenda" | "board";
type CreateKind = "work" | "studio" | "event" | "reminder";
type RescheduleTarget = CalendarRescheduleTarget;

export interface HolidayToggleState {
  khHolidays: boolean;
  thngaiSel: boolean;
  popular: boolean;
  reminders: boolean;
  financeDue: boolean;
}

const HOLIDAY_TOGGLE_STORAGE_KEY = "rv-cal-holidays-v1";

function loadHolidayToggles(): HolidayToggleState {
  if (typeof window === "undefined") {
    return {
      khHolidays: true,
      thngaiSel: true,
      popular: false,
      reminders: true,
      financeDue: true,
    };
  }
  try {
    const raw = window.localStorage.getItem(HOLIDAY_TOGGLE_STORAGE_KEY);
    if (!raw) {
      return {
        khHolidays: true,
        thngaiSel: true,
        popular: false,
        reminders: true,
        financeDue: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<HolidayToggleState>;
    return {
      khHolidays: parsed.khHolidays ?? true,
      thngaiSel: parsed.thngaiSel ?? true,
      popular: parsed.popular ?? false,
      reminders: parsed.reminders ?? true,
      financeDue: parsed.financeDue ?? true,
    };
  } catch {
    return {
      khHolidays: true,
      thngaiSel: true,
      popular: false,
      reminders: true,
      financeDue: true,
    };
  }
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildMonthGrid(monthIso: string): string[] {
  const [yStr, mStr] = monthIso.split("-");
  const y = Number(yStr) || Number(today().slice(0, 4));
  const m = (Number(mStr) || 1) - 1;
  const first = new Date(Date.UTC(y, m, 1));
  const startDow = first.getUTCDay();
  const gridStart = new Date(Date.UTC(y, m, 1 - startDow));
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getTime() + i * 86400000);
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    cells.push(`${yy}-${mm}-${dd}`);
  }
  return cells;
}

function shiftMonth(monthIso: string, delta: number): string {
  const [yStr, mStr] = monthIso.split("-");
  const y = Number(yStr) || Number(today().slice(0, 4));
  const m = (Number(mStr) || 1) - 1;
  const d = new Date(Date.UTC(y, m + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const REMINDER_CATEGORIES: {
  id: ReminderCategory;
  label: string;
  icon: typeof Bell;
}[] = [
  { id: "car-odo", label: "Car ODO", icon: Car },
  { id: "birthday", label: "Birthday", icon: Cake },
  { id: "special", label: "Special Day", icon: Star },
  { id: "bill", label: "Bill", icon: Receipt },
  { id: "general", label: "Reminder", icon: Bell },
];

function reminderCategoryIcon(category: ReminderCategory) {
  return REMINDER_CATEGORIES.find((c) => c.id === category)?.icon ?? Bell;
}

const NOTIFY_DAY_OPTIONS = [0, 1, 3, 7, 14] as const;

const RECURRENCE_OPTIONS: { id: RecurrencePattern; label: string }[] = [
  { id: "none", label: "One-time" },
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
  { id: "yearly", label: "Yearly" },
];

export function DashboardCalendarCard({
  db,
  className,
}: {
  db: DB;
  className?: string;
}) {
  const navigate = useNavigate();
  const todayStr = today();
  const isDesktopMd = useIsDesktopMd();
  const globalScope = useUIStore((s) => s.scope);
  const [sourceScope, setSourceScope] = useState<CalendarSourceScope>(() =>
    globalScope === "Studio"
      ? "studio"
      : globalScope === "Personal"
        ? "reminders"
        : "all",
  );
  useEffect(() => {
    setSourceScope(
      globalScope === "Studio"
        ? "studio"
        : globalScope === "Personal"
          ? "reminders"
          : "all",
    );
  }, [globalScope]);

  const [viewMode, setViewMode] = useRememberedFilter<ScheduleViewMode>(
    "cal.viewMode",
    "calendar",
    ["calendar", "agenda", "board"],
  );
  const [calendarCollapsed, setCalendarCollapsed] = useState(false);
  const [holidayToggles, setHolidayToggles] = useState<HolidayToggleState>({
    khHolidays: true,
    thngaiSel: true,
    popular: false,
    reminders: true,
    financeDue: true,
  });
  const [visibleYear, setVisibleYear] = useState<number>(() =>
    Number(todayStr.slice(0, 4)),
  );
  const [mobileMonth, setMobileMonth] = useState<string>(() =>
    todayStr.slice(0, 7),
  );
  const [selectedMobileDate, setSelectedMobileDate] =
    useState<string>(todayStr);
  const [selectedSpecial, setSelectedSpecial] =
    useState<CalendarSpecialDay | null>(null);

  // Create / Edit drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<CreateKind>("work");
  const [workDraft, setWorkDraft] = useState<WorkTask | null>(null);
  const [projectDraft, setProjectDraft] = useState<Project | null>(null);
  const [eventDraft, setEventDraft] = useState<CalendarEventRecord | null>(
    null,
  );
  const [reminderDraft, setReminderDraft] = useState<CalendarReminder | null>(
    null,
  );

  // Mobile long-press / quick reschedule + iPhone .ics + Cambodia Holidays JSON modals
  const [rescheduleTarget, setRescheduleTarget] =
    useState<RescheduleTarget | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(todayStr);
  const [icsModalOpen, setIcsModalOpen] = useState(false);
  const [icsIncludeHolidays, setIcsIncludeHolidays] = useState(true);
  const [icsIncludeSel, setIcsIncludeSel] = useState(true);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);

  // Project / Group management state inside drawer
  const [managingGroups, setManagingGroups] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Media preview modal inside calendar
  const [mediaPreview, setMediaPreview] = useState<{
    item: ShowcaseWorkItem;
    mediaId: string;
  } | null>(null);

  useEffect(() => {
    setHolidayToggles(loadHolidayToggles());
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const toggleHolidayKind = (key: keyof HolidayToggleState) => {
    setHolidayToggles((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(
          HOLIDAY_TOGGLE_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const configuredGroups = useMemo(
    () =>
      db.settings.workProjects?.length
        ? db.settings.workProjects
        : [...DEFAULT_WORK_PROJECTS],
    [db.settings.workProjects],
  );

  const projectNames = useMemo(() => {
    const extra = (db.workTasks ?? [])
      .map((t) => (t.projectName || t.company || "").trim())
      .filter(Boolean);
    return Array.from(new Set([...configuredGroups, ...extra]));
  }, [configuredGroups, db.workTasks]);

  const specialDays = useMemo(
    () =>
      buildSpecialDaysForYears(
        [visibleYear - 1, visibleYear, visibleYear + 1],
        {
          khHolidays: holidayToggles.khHolidays,
          thngaiSel: holidayToggles.thngaiSel,
          popular: holidayToggles.popular,
        },
        db.settings.holidayOverrides,
      ),
    [
      visibleYear,
      holidayToggles.khHolidays,
      holidayToggles.thngaiSel,
      holidayToggles.popular,
      db.settings.holidayOverrides,
    ],
  );

  const specialDayMap = useMemo(() => {
    const map = new Map<string, CalendarSpecialDay>();
    for (const s of specialDays) map.set(s.id, s);
    return map;
  }, [specialDays]);

  const remindersList = useMemo(() => db.reminders ?? [], [db.reminders]);
  const calendarEventsList = useMemo(() => db.events ?? [], [db.events]);

  const dueAlerts = useMemo(
    () => getDueReminders(remindersList, todayStr),
    [remindersList, todayStr],
  );

  const dueEventAlerts = useMemo(
    () => getDueCalendarEvents(calendarEventsList, todayStr),
    [calendarEventsList, todayStr],
  );

  const reminderOccurrences = useMemo(() => {
    if (!holidayToggles.reminders && sourceScope !== "reminders") return [];
    const years = [visibleYear - 1, visibleYear, visibleYear + 1];
    return years.flatMap((y) => getRemindersForYear(remindersList, y));
  }, [remindersList, visibleYear, holidayToggles.reminders, sourceScope]);

  const eventOccurrences = useMemo(() => {
    const years = [visibleYear - 1, visibleYear, visibleYear + 1];
    return years.flatMap((y) => getEventsForYear(calendarEventsList, y));
  }, [calendarEventsList, visibleYear]);

  const dueFinanceItems = useMemo(() => {
    if (!holidayToggles.financeDue) return [];
    return buildDerivedCalendarItems(db, {
      years: [visibleYear],
      todayIso: todayStr,
      includeTasks: false,
      includeProjectMilestones: false,
      includeFinanceDue: true,
      includeReminders: false,
      includeEvents: false,
      holidays: { khHolidays: false, thngaiSel: false, popular: false },
    }).map((item) => ({
      id: item.id,
      invoiceId: item.invoiceId ?? item.sourceId,
      date: item.date,
      kind: (item.source === "invoice-due" ? "invoice" : "follow-up") as
        | "invoice"
        | "follow-up",
      overdue: item.overdue,
      title: item.title,
      subtitle: item.subtitle,
      amountLabel: item.amountLabel ?? "",
    }));
  }, [db, holidayToggles.financeDue, todayStr, visibleYear]);

  const events = useMemo<EventInput[]>(() => {
    const out: EventInput[] = [];

    if (sourceScope === "all" || sourceScope === "work") {
      for (const t of db.workTasks ?? []) {
        const start = t.startDate || t.dueDate || t.completedDate;
        if (!start) continue;
        const rawEnd =
          t.dueDate && t.dueDate >= start
            ? t.dueDate
            : t.completedDate && t.completedDate >= start
              ? t.completedDate
              : start;
        const proj = workTaskProjectName(t);
        const meta = workProjectMeta(proj);
        const accent = meta.accent;
        const prefix = proj ? `[${meta.shortCode}] ` : "";
        const done = normalizeWorkStage(t.status) === "Completed";
        const doneMark = done ? "✓ " : "";

        out.push({
          id: `wt:${t.id}`,
          title: `${doneMark}${prefix}${t.title || t.code}`,
          start,
          end: addDays(rawEnd, 1),
          allDay: true,
          backgroundColor: accent.calBg,
          borderColor: accent.calBorder,
          textColor: accent.calText,
          classNames: done ? ["opacity-75"] : [],
        });
      }
    }

    if (sourceScope === "all" || sourceScope === "studio") {
      for (const p of db.projects) {
        const start = p.start || p.due || p.delivered;
        if (!start) continue;
        const rawEnd =
          p.due && p.due >= start
            ? p.due
            : p.delivered && p.delivered >= start
              ? p.delivered
              : start;
        const client = db.clients.find((c) => c.id === p.clientId);
        const clientShort = client?.name ? client.name.split(" ")[0] : "Studio";
        const done = p.status === "Delivered" || p.status === "Closed";

        out.push({
          id: `prj:${p.id}`,
          title: `${done ? "✓ " : ""}[${clientShort}] ${p.name}`,
          start,
          end: addDays(rawEnd, 1),
          allDay: true,
          backgroundColor: done
            ? "oklch(0.68 0.13 155 / 38%)"
            : "color-mix(in oklch, var(--primary) 38%, transparent)",
          borderColor: done
            ? "oklch(0.68 0.13 155 / 78%)"
            : "color-mix(in oklch, var(--primary) 78%, transparent)",
          textColor: "var(--foreground)",
          classNames: ["fc-event-studio"],
        });
      }
    }

    if (sourceScope === "all" || sourceScope === "reminders") {
      for (const occ of reminderOccurrences) {
        const rm = occ.reminder;
        const odo =
          rm.category === "car-odo" && rm.odoKm
            ? ` · ${formatOdoKm(rm.odoKm)}`
            : "";
        const prefix =
          rm.category === "car-odo"
            ? "ODO "
            : rm.category === "birthday"
              ? "BDay "
              : "";
        out.push({
          id: `rm:${rm.id}:${occ.date}`,
          title: `${prefix}${rm.title}${odo}`,
          start: occ.date,
          allDay: true,
          editable: true,
          startEditable: true,
          durationEditable: false,
          classNames: ["fc-event-special", "fc-event-reminder"],
        });
      }
    }

    // Standalone events & project milestones from db.events
    for (const occ of eventOccurrences) {
      const ev = occ.event;
      const matchesScope =
        sourceScope === "all" ||
        (sourceScope === "studio" && ev.scope === "Studio") ||
        (sourceScope === "work" && ev.scope === "Work") ||
        (sourceScope === "reminders" && ev.scope === "Personal");
      if (!matchesScope) continue;
      const prefix =
        ev.kind === "milestone"
          ? "[Milestone] "
          : ev.kind === "deadline"
            ? "[Deadline] "
            : "";
      out.push({
        id: `ev:${ev.id}:${occ.date}`,
        title: `${prefix}${ev.title}`,
        start: occ.date,
        end: addDays(occ.endDate, 1),
        allDay: true,
        editable: true,
        startEditable: true,
        durationEditable: resolveRecurrence(ev) === "none",
        backgroundColor:
          ev.kind === "milestone"
            ? "oklch(0.68 0.14 290 / 28%)"
            : ev.scope === "Studio"
              ? "color-mix(in oklch, var(--primary) 32%, transparent)"
              : "oklch(0.68 0.14 210 / 26%)",
        borderColor:
          ev.kind === "milestone"
            ? "oklch(0.68 0.14 290 / 75%)"
            : "color-mix(in oklch, var(--primary) 72%, transparent)",
        textColor: "var(--foreground)",
        classNames: ["fc-event-studio"],
      });
    }

    if (sourceScope === "all" || sourceScope === "studio") {
      for (const item of dueFinanceItems) {
        out.push({
          id: item.id,
          title:
            item.kind === "invoice"
              ? `${item.title} (${item.amountLabel})`
              : item.title,
          start: item.date,
          allDay: true,
          editable: true,
          startEditable: true,
          durationEditable: false,
          backgroundColor: item.overdue
            ? "oklch(0.62 0.19 24 / 24%)"
            : "oklch(0.74 0.14 82 / 22%)",
          borderColor: item.overdue
            ? "oklch(0.62 0.19 24 / 75%)"
            : "oklch(0.74 0.14 82 / 70%)",
          textColor: "var(--foreground)",
          classNames: ["fc-event-studio"],
        });
      }
    }

    if (sourceScope !== "reminders") {
      for (const sp of specialDays) {
        const cls =
          sp.kind === "kh-public"
            ? "fc-event-kh"
            : sp.kind === "sel"
              ? "fc-event-sel"
              : "fc-event-pop";
        out.push({
          id: `sp:${sp.id}`,
          title: sp.title,
          start: sp.date,
          allDay: true,
          editable: false,
          startEditable: false,
          durationEditable: false,
          classNames: ["fc-event-special", cls],
        });
      }
    }

    return out;
  }, [
    db.workTasks,
    db.projects,
    db.clients,
    sourceScope,
    specialDays,
    reminderOccurrences,
    eventOccurrences,
    dueFinanceItems,
  ]);

  const counts = useMemo(() => {
    const workCount = (db.workTasks ?? []).filter(
      (t) => t.status !== "Completed",
    ).length;
    const studioCount = db.projects.filter(
      (p) =>
        p.status === "Inquiry" ||
        p.status === "Quoted" ||
        p.status === "In production",
    ).length;
    const remCount = remindersList.length;
    const evCount = calendarEventsList.length;
    return {
      all: workCount + studioCount + remCount + evCount,
      work: workCount,
      studio: studioCount,
      reminders: remCount,
    };
  }, [
    db.workTasks,
    db.projects,
    remindersList.length,
    calendarEventsList.length,
  ]);

  const upcomingSpecials = useMemo(() => {
    return specialDays.filter((s) => s.date >= todayStr).slice(0, 3);
  }, [specialDays, todayStr]);

  const makeBlankWorkTask = (startDate: string, dueDate: string): WorkTask => ({
    id: uid(),
    code: nextCode(
      "WRK-",
      (db.workTasks ?? []).map((t) => t.code),
      1,
    ),
    title: "",
    status: "Design",
    designType: DESIGN_TYPES[0],
    artworkCount: 1,
    projectName: projectNames[0] ?? "DBG",
    company: projectNames[0] ?? "DBG",
    startDate,
    dueDate,
    completedDate: "",
    conceptOnly: false,
    notes: "",
    media: [],
  });

  const makeBlankProject = (start: string, due: string): Project => ({
    id: uid(),
    code: nextCode(
      "PRJ-",
      db.projects.map((p) => p.code),
      1,
    ),
    clientId: db.clients[0]?.id ?? "",
    serviceId: db.services[0]?.id ?? "",
    name: "",
    status: "In production",
    start,
    due,
    delivered: "",
    quote: db.services[0]?.rate ?? 0,
    artworkCount: 1,
    media: [],
  });

  const makeBlankReminder = (date: string): CalendarReminder => ({
    id: uid(),
    title: "",
    date,
    category: "car-odo",
    notifyDaysBefore: 3,
    repeatYearly: false,
    recurrence: "none",
    notes: "",
    media: [],
  });

  const makeBlankEvent = (
    date: string,
    endDate: string,
  ): CalendarEventRecord => ({
    id: `ev-${uid()}`,
    title: "",
    date,
    ...(endDate > date ? { endDate } : {}),
    allDay: true,
    scope:
      globalScope === "Studio"
        ? "Studio"
        : globalScope === "Personal"
          ? "Personal"
          : "Work",
    kind: "event",
    recurrence: "none",
    notifyDaysBefore: 1,
    notes: "",
    createdAt: new Date().toISOString(),
  });

  const openCreateOnRange = (
    startDate: string,
    dueDate: string,
    defaultKind?: CreateKind,
  ) => {
    const end = dueDate >= startDate ? dueDate : startDate;
    const inferred: CreateKind =
      defaultKind ??
      (sourceScope === "studio"
        ? "studio"
        : sourceScope === "reminders"
          ? "reminder"
          : "work");
    setCreateKind(inferred);
    setWorkDraft(makeBlankWorkTask(startDate, end));
    setProjectDraft(makeBlankProject(startDate, end));
    setEventDraft(makeBlankEvent(startDate, end));
    setReminderDraft(makeBlankReminder(startDate));
    setManagingGroups(false);
    setCreateOpen(true);
  };

  const openEditWorkTask = (task: WorkTask) => {
    setCreateOpen(false);
    setProjectDraft(null);
    setEventDraft(null);
    setReminderDraft(null);
    setManagingGroups(false);
    setWorkDraft({ ...task, media: task.media ?? [] });
  };

  const openEditProject = (proj: Project) => {
    setCreateOpen(false);
    setWorkDraft(null);
    setEventDraft(null);
    setReminderDraft(null);
    setManagingGroups(false);
    setProjectDraft({ ...proj, media: proj.media ?? [] });
  };

  const openEditEvent = (ev: CalendarEventRecord) => {
    setCreateOpen(false);
    setWorkDraft(null);
    setProjectDraft(null);
    setReminderDraft(null);
    setManagingGroups(false);
    setEventDraft({ ...ev });
  };

  const openEditReminder = (rm: CalendarReminder) => {
    setCreateOpen(false);
    setWorkDraft(null);
    setProjectDraft(null);
    setEventDraft(null);
    setManagingGroups(false);
    setReminderDraft({
      ...rm,
      recurrence: resolveRecurrence(rm),
      media: rm.media ?? [],
    });
  };

  const handleDatesSet = (arg: DatesSetArg) => {
    const midMs = (arg.start.getTime() + arg.end.getTime()) / 2;
    const mid = new Date(midMs);
    const y = mid.getFullYear();
    if (y !== visibleYear) setVisibleYear(y);
  };

  const handleDateClick = (arg: DateClickArg) => {
    openCreateOnRange(arg.dateStr, arg.dateStr);
  };

  const handleSelect = (arg: DateSelectArg) => {
    const start = toIsoDate(arg.start);
    const inclusiveEnd = addDays(toIsoDate(arg.end), -1);
    openCreateOnRange(start, inclusiveEnd >= start ? inclusiveEnd : start);
  };

  const handleEventClick = (arg: EventClickArg) => {
    const id = arg.event.id;
    if (id.startsWith("sp:")) {
      const sp = specialDayMap.get(id.slice(3));
      if (sp) {
        setSelectedSpecial(sp);
        toast.message(sp.khTitle ? `${sp.khTitle} · ${sp.title}` : sp.title, {
          description: `${shortDate(sp.date)}${sp.detail ? ` — ${sp.detail}` : ""}`,
        });
      }
      return;
    }
    if (id.startsWith("wt:")) {
      const task = (db.workTasks ?? []).find((t) => t.id === id.slice(3));
      if (task) openEditWorkTask(task);
      return;
    }
    if (id.startsWith("prj:")) {
      const proj = db.projects.find((p) => p.id === id.slice(4));
      if (proj) openEditProject(proj);
      return;
    }
    if (id.startsWith("inv:")) {
      navigate({ to: "/invoices/$id", params: { id: id.slice(4) } });
      return;
    }
    if (id.startsWith("ev:")) {
      const evId = id.slice(3).split(":")[0];
      const ev = calendarEventsList.find((e) => e.id === evId);
      if (ev) openEditEvent(ev);
      return;
    }
    if (id.startsWith("rm:")) {
      const rmId = id.slice(3).split(":")[0];
      const rm = remindersList.find((r) => r.id === rmId);
      if (rm) openEditReminder(rm);
    }
  };

  const applyReschedule = (
    target: RescheduleTarget,
    newStart: string,
    newEnd?: string,
  ) => {
    const patch = buildCalendarReschedulePatch(db, target, newStart, newEnd);
    if (!patch || !patch.changed) return;
    setDB((d) => patch.apply(d));
    showUndoToast(patch.message, () => setDB((d) => patch.revert(d)));
  };

  const openReschedule = (target: RescheduleTarget) => {
    setRescheduleTarget(target);
    setRescheduleDate(target.date || todayStr);
  };

  const startLongPress = (target: RescheduleTarget) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      openReschedule(target);
      longPressTimerRef.current = null;
    }, 420);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleEventDrop = (arg: EventDropArg) => {
    const id = arg.event.id;
    if (id.startsWith("sp:") || !arg.event.start) {
      arg.revert();
      return;
    }
    const start = toIsoDate(arg.event.start);
    const rawDue = arg.event.end
      ? addDays(toIsoDate(arg.event.end), -1)
      : start;
    const due = rawDue >= start ? rawDue : start;
    const target = resolveRescheduleTargetById(db, id, start);
    if (!target) {
      arg.revert();
      return;
    }
    applyReschedule(target, start, due);
  };

  const handleEventResize = (arg: EventResizeDoneArg) => {
    const id = arg.event.id;
    if (
      id.startsWith("sp:") ||
      id.startsWith("rm:") ||
      id.startsWith("inv:") ||
      !arg.event.start
    ) {
      arg.revert();
      return;
    }
    const start = toIsoDate(arg.event.start);
    const rawDue = arg.event.end
      ? addDays(toIsoDate(arg.event.end), -1)
      : start;
    const due = rawDue >= start ? rawDue : start;
    const target = resolveRescheduleTargetById(db, id, start);
    if (!target) {
      arg.revert();
      return;
    }
    applyReschedule(target, start, due);
  };

  // One-tap status toggles & pipeline advance (fewer clicks!)
  const quickToggleWorkDone = (task: WorkTask) => {
    const nextDone = normalizeWorkStage(task.status) !== "Completed";
    const updated: WorkTask = {
      ...task,
      status: nextDone ? "Completed" : "Design",
      completedDate: nextDone ? todayStr : "",
    };
    setDB((d) => ({
      ...d,
      workTasks: upsert(d.workTasks ?? [], updated),
    }));
    showUndoToast(
      nextDone
        ? `Marked "${task.title || task.code}" Completed`
        : `Reopened "${task.title || task.code}"`,
      () =>
        setDB((d) => ({
          ...d,
          workTasks: upsert(d.workTasks ?? [], task),
        })),
      { variant: "success" },
    );
  };

  const quickAdvanceWorkStage = (task: WorkTask) => {
    const nextStage = nextWorkStage(task);
    const updated: WorkTask = {
      ...task,
      status: nextStage,
      completedDate:
        nextStage === "Completed"
          ? task.completedDate || todayStr
          : task.completedDate,
    };
    setDB((d) => ({
      ...d,
      workTasks: upsert(d.workTasks ?? [], updated),
    }));
    showUndoToast(
      `"${task.title || task.code}" → ${nextStage}`,
      () =>
        setDB((d) => ({
          ...d,
          workTasks: upsert(d.workTasks ?? [], task),
        })),
      { variant: "success" },
    );
  };

  const quickToggleProjectDone = (proj: Project) => {
    const isDone = proj.status === "Delivered" || proj.status === "Closed";
    const nextStatus = isDone ? "In production" : "Delivered";
    setDB((d) =>
      updateProject(d, {
        ...proj,
        status: nextStatus,
        delivered: isDone ? proj.delivered : proj.delivered || todayStr,
      }),
    );
    showUndoToast(
      isDone ? `Reopened "${proj.name}"` : `Marked "${proj.name}" Delivered`,
      () => setDB((d) => updateProject(d, proj)),
      { variant: "success" },
    );
  };

  const dismissReminderAlert = (
    rm: CalendarReminder,
    occurrenceDate: string,
  ) => {
    setDB((d) => ({
      ...d,
      reminders: upsert(d.reminders ?? [], {
        ...rm,
        dismissedForDate: occurrenceDate,
      }),
    }));
    showUndoToast(
      `Dismissed "${rm.title}" alert for ${shortDate(occurrenceDate)}.`,
      () =>
        setDB((d) => ({
          ...d,
          reminders: upsert(d.reminders ?? [], rm),
        })),
    );
  };

  const snoozeReminderAlert = (rm: CalendarReminder, days = 1) => {
    const next = snoozeReminder(rm, days, todayStr);
    setDB((d) => ({
      ...d,
      reminders: upsert(d.reminders ?? [], next),
    }));
    showUndoToast(`Snoozed "${rm.title || "Reminder"}" +${days}d.`, () =>
      setDB((d) => ({
        ...d,
        reminders: upsert(d.reminders ?? [], rm),
      })),
    );
  };

  const completeOdoAlert = (rm: CalendarReminder) => {
    const next = completeCarOdoService(rm, undefined, todayStr);
    setDB((d) => ({
      ...d,
      reminders: upsert(d.reminders ?? [], next),
    }));
    showUndoToast(
      `Logged "${rm.title || "Car ODO"}" service · next ${formatOdoKm(next.odoKm)}.`,
      () =>
        setDB((d) => ({
          ...d,
          reminders: upsert(d.reminders ?? [], rm),
        })),
      { variant: "success" },
    );
  };

  // Project / Group management helpers
  const addWorkGroup = () => {
    const clean = newGroupName.trim();
    if (!clean) return;
    if (projectNames.some((g) => g.toLowerCase() === clean.toLowerCase())) {
      toast.error("Project group already exists.");
      return;
    }
    setDB((d) => ({
      ...d,
      settings: {
        ...d.settings,
        workProjects: Array.from(new Set([...configuredGroups, clean])),
      },
    }));
    if (workDraft) {
      setWorkDraft({ ...workDraft, projectName: clean, company: clean });
    }
    setNewGroupName("");
    toast.success(`Added group "${clean}".`);
  };

  const commitRenameGroup = (oldName: string) => {
    const nextName = renameValue.trim();
    setRenamingGroup(null);
    if (!nextName || nextName === oldName) return;
    setDB((d) => {
      const base = d.settings.workProjects?.length
        ? d.settings.workProjects
        : [...DEFAULT_WORK_PROJECTS];
      const nextGroups = Array.from(
        new Set(base.map((g) => (g === oldName ? nextName : g))),
      );
      if (!nextGroups.includes(nextName)) nextGroups.push(nextName);
      return {
        ...d,
        settings: { ...d.settings, workProjects: nextGroups },
        workTasks: (d.workTasks ?? []).map((t) =>
          (t.projectName || t.company) === oldName
            ? { ...t, projectName: nextName, company: nextName }
            : t,
        ),
      };
    });
    if (workDraft && (workDraft.projectName || workDraft.company) === oldName) {
      setWorkDraft({ ...workDraft, projectName: nextName, company: nextName });
    }
    toast.success(`Renamed "${oldName}" to "${nextName}".`);
  };

  const deleteWorkGroup = (name: string) => {
    const prevGroups = configuredGroups;
    setDB((d) => {
      const base = d.settings.workProjects?.length
        ? d.settings.workProjects
        : [...DEFAULT_WORK_PROJECTS];
      const nextGroups = base.filter((g) => g !== name);
      return {
        ...d,
        settings: {
          ...d.settings,
          workProjects: nextGroups.length ? nextGroups : ["General"],
        },
      };
    });
    showUndoToast(`Removed group "${name}".`, () =>
      setDB((d) => ({
        ...d,
        settings: { ...d.settings, workProjects: prevGroups },
      })),
    );
  };

  // Mobile calendar day cells + agenda data
  const mobileMonthCells = useMemo(
    () => buildMonthGrid(mobileMonth),
    [mobileMonth],
  );

  const mobileMonthLabel = useMemo(() => {
    const [yStr, mStr] = mobileMonth.split("-");
    const y = Number(yStr) || Number(todayStr.slice(0, 4));
    const m = (Number(mStr) || 1) - 1;
    return new Date(Date.UTC(y, m, 1)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [mobileMonth, todayStr]);

  const mobileDayMarkers = useMemo(() => {
    const map = new Map<
      string,
      {
        work: number;
        studio: number;
        event: number;
        reminder: number;
        invoice: number;
        kh: boolean;
        sel: boolean;
        pop: boolean;
      }
    >();
    const touch = (date: string) => {
      let cur = map.get(date);
      if (!cur) {
        cur = {
          work: 0,
          studio: 0,
          event: 0,
          reminder: 0,
          invoice: 0,
          kh: false,
          sel: false,
          pop: false,
        };
        map.set(date, cur);
      }
      return cur;
    };

    for (const cellDate of mobileMonthCells) {
      if (sourceScope === "all" || sourceScope === "work") {
        for (const t of db.workTasks ?? []) {
          const s = t.startDate || t.dueDate || t.completedDate;
          const e =
            t.dueDate && s && t.dueDate >= s
              ? t.dueDate
              : t.completedDate && s && t.completedDate >= s
                ? t.completedDate
                : s;
          if (s && e && cellDate >= s && cellDate <= e) {
            touch(cellDate).work += 1;
          }
        }
      }
      if (sourceScope === "all" || sourceScope === "studio") {
        for (const p of db.projects) {
          const s = p.start || p.due || p.delivered;
          const e =
            p.due && s && p.due >= s
              ? p.due
              : p.delivered && s && p.delivered >= s
                ? p.delivered
                : s;
          if (s && e && cellDate >= s && cellDate <= e) {
            touch(cellDate).studio += 1;
          }
        }
      }
      for (const occ of eventOccurrences) {
        const ev = occ.event;
        const matchesScope =
          sourceScope === "all" ||
          (sourceScope === "studio" && ev.scope === "Studio") ||
          (sourceScope === "work" && ev.scope === "Work") ||
          (sourceScope === "reminders" && ev.scope === "Personal");
        if (matchesScope && cellDate >= occ.date && cellDate <= occ.endDate) {
          touch(cellDate).event += 1;
        }
      }
    }

    if (sourceScope === "all" || sourceScope === "studio") {
      for (const item of dueFinanceItems) {
        touch(item.date).invoice += 1;
      }
    }

    if (sourceScope === "all" || sourceScope === "reminders") {
      for (const occ of reminderOccurrences) {
        touch(occ.date).reminder += 1;
      }
    }

    if (sourceScope !== "reminders") {
      for (const sp of specialDays) {
        const cur = touch(sp.date);
        if (sp.kind === "kh-public") cur.kh = true;
        else if (sp.kind === "sel") cur.sel = true;
        else cur.pop = true;
      }
    }

    return map;
  }, [
    mobileMonthCells,
    db.workTasks,
    db.projects,
    sourceScope,
    dueFinanceItems,
    reminderOccurrences,
    eventOccurrences,
    specialDays,
  ]);

  const selectedAgenda = useMemo(() => {
    const d = selectedMobileDate;
    const work =
      sourceScope === "all" || sourceScope === "work"
        ? (db.workTasks ?? []).filter((t) => {
            const s = t.startDate || t.dueDate || t.completedDate;
            const e =
              t.dueDate && s && t.dueDate >= s
                ? t.dueDate
                : t.completedDate && s && t.completedDate >= s
                  ? t.completedDate
                  : s;
            return Boolean(s && e && d >= s && d <= e);
          })
        : [];
    const studio =
      sourceScope === "all" || sourceScope === "studio"
        ? db.projects.filter((p) => {
            const s = p.start || p.due || p.delivered;
            const e =
              p.due && s && p.due >= s
                ? p.due
                : p.delivered && s && p.delivered >= s
                  ? p.delivered
                  : s;
            return Boolean(s && e && d >= s && d <= e);
          })
        : [];
    const calEvents = eventOccurrences
      .filter((occ) => {
        const ev = occ.event;
        const matchesScope =
          sourceScope === "all" ||
          (sourceScope === "studio" && ev.scope === "Studio") ||
          (sourceScope === "work" && ev.scope === "Work") ||
          (sourceScope === "reminders" && ev.scope === "Personal");
        return matchesScope && d >= occ.date && d <= occ.endDate;
      })
      .map((occ) => occ.event);
    const finance =
      sourceScope === "all" || sourceScope === "studio"
        ? dueFinanceItems.filter((item) => item.date === d)
        : [];
    const reminders =
      sourceScope === "all" || sourceScope === "reminders"
        ? reminderOccurrences.filter((o) => o.date === d).map((o) => o.reminder)
        : [];
    const specials =
      sourceScope !== "reminders"
        ? specialDays.filter((sp) => sp.date === d)
        : [];
    return { work, studio, calEvents, finance, reminders, specials };
  }, [
    selectedMobileDate,
    sourceScope,
    db.workTasks,
    db.projects,
    dueFinanceItems,
    reminderOccurrences,
    eventOccurrences,
    specialDays,
  ]);

  // 30-day chronological Agenda timeline (for mobile & desktop Agenda view)
  const agendaGroups = useMemo(() => {
    const startWindow = addDays(todayStr, -14);
    const endWindow = addDays(todayStr, 35);
    type AgendaEntry =
      | { id: string; date: string; kind: "work"; task: WorkTask }
      | { id: string; date: string; kind: "studio"; project: Project }
      | { id: string; date: string; kind: "event"; event: CalendarEventRecord }
      | {
          id: string;
          date: string;
          kind: "finance";
          finance: (typeof dueFinanceItems)[number];
        }
      | {
          id: string;
          date: string;
          kind: "reminder";
          reminder: CalendarReminder;
        }
      | {
          id: string;
          date: string;
          kind: "special";
          special: CalendarSpecialDay;
        };

    const entries: AgendaEntry[] = [];

    if (sourceScope === "all" || sourceScope === "work") {
      for (const task of db.workTasks ?? []) {
        const d = task.dueDate || task.startDate || task.completedDate;
        if (!d) continue;
        const done = normalizeWorkStage(task.status) === "Completed";
        if (d >= todayStr ? d <= endWindow : !done && d >= startWindow) {
          entries.push({ id: `ag-wt-${task.id}`, date: d, kind: "work", task });
        }
      }
    }

    if (sourceScope === "all" || sourceScope === "studio") {
      for (const project of db.projects) {
        const d = project.due || project.start || project.delivered;
        if (!d) continue;
        const done =
          project.status === "Delivered" || project.status === "Closed";
        if (d >= todayStr ? d <= endWindow : !done && d >= startWindow) {
          entries.push({
            id: `ag-prj-${project.id}`,
            date: d,
            kind: "studio",
            project,
          });
        }
      }
      for (const finance of dueFinanceItems) {
        if (
          finance.overdue ||
          (finance.date >= todayStr && finance.date <= endWindow)
        ) {
          entries.push({
            id: `ag-${finance.id}`,
            date: finance.date,
            kind: "finance",
            finance,
          });
        }
      }
    }

    for (const occ of eventOccurrences) {
      const ev = occ.event;
      const matchesScope =
        sourceScope === "all" ||
        (sourceScope === "studio" && ev.scope === "Studio") ||
        (sourceScope === "work" && ev.scope === "Work") ||
        (sourceScope === "reminders" && ev.scope === "Personal");
      if (matchesScope && occ.date >= todayStr && occ.date <= endWindow) {
        entries.push({
          id: `ag-ev-${ev.id}-${occ.date}`,
          date: occ.date,
          kind: "event",
          event: ev,
        });
      }
    }

    if (sourceScope === "all" || sourceScope === "reminders") {
      for (const occ of reminderOccurrences) {
        if (occ.date >= todayStr && occ.date <= endWindow) {
          entries.push({
            id: `ag-rm-${occ.reminder.id}-${occ.date}`,
            date: occ.date,
            kind: "reminder",
            reminder: occ.reminder,
          });
        }
      }
    }

    if (sourceScope !== "reminders") {
      for (const special of specialDays) {
        if (special.date >= todayStr && special.date <= endWindow) {
          entries.push({
            id: `ag-sp-${special.id}`,
            date: special.date,
            kind: "special",
            special,
          });
        }
      }
    }

    const byDate = new Map<string, AgendaEntry[]>();
    for (const entry of entries) {
      const list = byDate.get(entry.date);
      if (list) list.push(entry);
      else byDate.set(entry.date, [entry]);
    }

    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, items]) => ({ date, items }));
  }, [
    todayStr,
    sourceScope,
    db.workTasks,
    db.projects,
    dueFinanceItems,
    eventOccurrences,
    reminderOccurrences,
    specialDays,
  ]);

  const clientOpts = useMemo(
    () => db.clients.map((c) => ({ value: c.id, label: c.name })),
    [db.clients],
  );
  const serviceOpts = useMemo(
    () => db.services.map((s) => ({ value: s.id, label: s.name })),
    [db.services],
  );

  const isEditingWork = !createOpen && Boolean(workDraft);
  const isEditingProject = !createOpen && Boolean(projectDraft);
  const isEditingEvent = !createOpen && Boolean(eventDraft);
  const isEditingReminder = !createOpen && Boolean(reminderDraft);
  const drawerOpen =
    createOpen ||
    isEditingWork ||
    isEditingProject ||
    isEditingEvent ||
    isEditingReminder;

  const closeDrawer = () => {
    setCreateOpen(false);
    setWorkDraft(null);
    setProjectDraft(null);
    setEventDraft(null);
    setReminderDraft(null);
    setManagingGroups(false);
    setRenamingGroup(null);
  };

  const drawerTitle = createOpen
    ? "Add to Calendar"
    : isEditingWork
      ? "Edit Work Task"
      : isEditingProject
        ? "Edit Studio Project"
        : isEditingEvent
          ? eventDraft?.kind === "milestone"
            ? "Edit Milestone"
            : "Edit Event"
          : "Edit Reminder";

  const drawerSubtitle = createOpen
    ? "Task, studio project, milestone/event, car ODO, or birthday"
    : isEditingWork
      ? (workDraft?.code ?? "Work Task")
      : isEditingProject
        ? (projectDraft?.code ?? "Studio Project")
        : isEditingEvent
          ? `${eventDraft?.scope ?? "Work"} · ${eventDraft?.kind ?? "event"}`
          : reminderDraft?.category === "car-odo"
            ? "Car ODO Maintenance"
            : "Calendar Reminder";

  const previewMediaFile = (mediaList: DesignMedia[], item: DesignMedia) => {
    setMediaPreview({
      item: {
        id: "cal-preview",
        code: drawerSubtitle,
        title: drawerTitle,
        subtitle: "",
        projectGroup: "",
        source: isEditingProject ? "studio" : "work",
        designType: "Attachment",
        artworkCount: mediaList.length,
        status: "Current",
        completed: false,
        featured: false,
        date: todayStr,
        notes: "",
        media: mediaList,
      },
      mediaId: item.id,
    });
  };

  return (
    <Glass className={cn("overflow-hidden", className)}>
      {/* Top Toolbar: Title, Source Tabs, View Switcher, Eye Toggle, Quick Add */}
      <div className="mb-3 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-primary">
              <CalendarDays className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-bold leading-tight sm:text-lg">
                Schedule
              </h2>
              <p className="truncate text-[0.7rem] text-muted-foreground">
                Work · Projects · Invoices · Reminders
              </p>
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            <SlidingTabs
              size="xs"
              layoutGroup="dash-cal-scope"
              className="no-scrollbar max-w-full overflow-x-auto"
              value={sourceScope}
              onChange={setSourceScope}
              options={[
                { id: "all", label: "All", badge: counts.all },
                {
                  id: "work",
                  label: "Work",
                  icon: Layers3,
                  badge: counts.work,
                },
                {
                  id: "studio",
                  label: "Studio",
                  icon: Briefcase,
                  badge: counts.studio,
                },
                {
                  id: "reminders",
                  label: "Alerts",
                  icon: Bell,
                  badge: counts.reminders,
                },
              ]}
            />
            <SlidingTabs
              iconOnly
              size="xs"
              layoutGroup="dash-cal-view-mode"
              value={viewMode}
              onChange={(next) => {
                setViewMode(next);
                if (calendarCollapsed) setCalendarCollapsed(false);
              }}
              options={[
                { id: "calendar", label: "Calendar", icon: CalendarDays },
                { id: "agenda", label: "Agenda", icon: ListTodo },
                { id: "board", label: "Board", icon: Columns3 },
              ]}
            />
            <button
              type="button"
              onClick={() => setIcsModalOpen(true)}
              aria-label="Export or subscribe iPhone Calendar (.ics)"
              title="Export or subscribe iPhone Calendar (.ics)"
              className="inline-flex h-[36px] shrink-0 items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/45"
            >
              <Download className="h-3.5 w-3.5 text-primary" />
              <span className="hidden sm:inline">.ics</span>
            </button>
            <button
              type="button"
              onClick={() => setCalendarCollapsed((v) => !v)}
              aria-label={
                calendarCollapsed ? "Show schedule view" : "Hide schedule view"
              }
              title={
                calendarCollapsed ? "Show schedule view" : "Hide schedule view"
              }
              className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
            >
              {calendarCollapsed ? (
                <Eye className="h-4 w-4" />
              ) : (
                <EyeOff className="h-4 w-4" />
              )}
            </button>
            <Btn
              type="button"
              variant="gold"
              onClick={() =>
                openCreateOnRange(
                  selectedMobileDate || todayStr,
                  selectedMobileDate || todayStr,
                )
              }
              className="min-h-[36px] shrink-0 px-3 py-1 text-xs sm:min-h-[36px]"
            >
              <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Add</span>
            </Btn>
          </div>
        </div>

        {/* Toggle Chips for KH Holidays, ថ្ងៃសីល, Popular, Reminders + Upcoming Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/55 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleHolidayKind("khHolidays")}
              aria-pressed={holidayToggles.khHolidays}
              title="Cambodia Public Holidays"
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[0.7rem] font-semibold transition-all active:scale-95",
                holidayToggles.khHolidays
                  ? "border-rose-500/50 bg-rose-500/20 text-rose-200 light:text-rose-800"
                  : "border-border bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              <Flag className="h-3 w-3 shrink-0" />
              <span>KH Holidays</span>
            </button>

            <button
              type="button"
              onClick={() => toggleHolidayKind("thngaiSel")}
              aria-pressed={holidayToggles.thngaiSel}
              title="Khmer Buddhist Offering Days (ថ្ងៃសីល)"
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[0.7rem] font-semibold transition-all active:scale-95",
                holidayToggles.thngaiSel
                  ? "border-primary/50 bg-primary/20 text-primary"
                  : "border-border bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              <Moon className="h-3 w-3 shrink-0" />
              <span>ថ្ងៃសីល</span>
            </button>

            <button
              type="button"
              onClick={() => toggleHolidayKind("popular")}
              aria-pressed={holidayToggles.popular}
              title="International & Seasonal Popular Days"
              className={cn(
                "inline-flex min-h-[36px] items-center gap-1 rounded-md border px-2.5 py-1 text-[0.7rem] font-semibold transition-all active:scale-95 md:min-h-[30px]",
                holidayToggles.popular
                  ? "border-sky-500/50 bg-sky-500/20 text-sky-200 light:text-sky-800"
                  : "border-border bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              <Star className="h-3 w-3 shrink-0" />
              <span>Popular</span>
            </button>

            <button
              type="button"
              onClick={() => toggleHolidayKind("reminders")}
              aria-pressed={holidayToggles.reminders}
              title="Car ODO, Birthday & Special Day Reminders"
              className={cn(
                "inline-flex min-h-[36px] items-center gap-1 rounded-md border px-2.5 py-1 text-[0.7rem] font-semibold transition-all active:scale-95 md:min-h-[30px]",
                holidayToggles.reminders
                  ? "border-positive/50 bg-positive/20 text-positive"
                  : "border-border bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              <Bell className="h-3 w-3 shrink-0" />
              <span>Reminders</span>
            </button>

            <button
              type="button"
              onClick={() => toggleHolidayKind("financeDue")}
              aria-pressed={holidayToggles.financeDue}
              title="Invoice Due Dates & Quotation Follow-ups"
              className={cn(
                "inline-flex min-h-[36px] items-center gap-1 rounded-md border px-2.5 py-1 text-[0.7rem] font-semibold transition-all active:scale-95 md:min-h-[30px]",
                holidayToggles.financeDue
                  ? "border-amber-500/50 bg-amber-500/20 text-amber-300 light:text-amber-900"
                  : "border-border bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              <Receipt className="h-3 w-3 shrink-0" />
              <span>Invoices</span>
            </button>

            <button
              type="button"
              onClick={() => setHolidayModalOpen(true)}
              title="Edit bundled Cambodia Holidays JSON or add custom dates"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-1 text-[0.7rem] font-semibold text-foreground transition-colors hover:border-primary/45 md:min-h-[30px]"
            >
              <Pencil className="h-3 w-3 shrink-0 text-primary" />
              <span>Holidays JSON</span>
            </button>
          </div>

          {upcomingSpecials.length > 0 && (
            <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
              {upcomingSpecials.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSelectedSpecial(sp)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-[0.68rem] text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      sp.kind === "kh-public"
                        ? "bg-rose-400"
                        : sp.kind === "sel"
                          ? "bg-primary"
                          : "bg-sky-400",
                    )}
                  />
                  <span className="font-num font-medium text-foreground/90">
                    {shortDate(sp.date)}
                  </span>
                  <span className="max-w-[130px] truncate">{sp.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pre-Event & Overdue Popup Alert Banner (Car ODO, Birthdays, Special Days) */}
      {(dueAlerts.length > 0 || dueEventAlerts.length > 0) && (
        <div className="mb-3 space-y-2">
          {dueAlerts.map((alert) => {
            const Icon = reminderCategoryIcon(alert.reminder.category);
            const odoStatus = getCarOdoStatus(alert.reminder);
            const isOverdue =
              alert.daysUntil < 0 || Boolean(odoStatus?.isDueByKm);
            const timingLabel =
              alert.daysUntil < 0
                ? `${Math.abs(alert.daysUntil)}d overdue`
                : alert.daysUntil === 0
                  ? "Today"
                  : alert.daysUntil === 1
                    ? "Tomorrow"
                    : `In ${alert.daysUntil} days`;
            const odoLabel =
              alert.reminder.category === "car-odo"
                ? formatOdoKm(alert.reminder.odoKm)
                : "";
            return (
              <div
                key={`${alert.reminder.id}:${alert.occurrenceDate}`}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs",
                  isOverdue
                    ? "border-destructive/50 bg-destructive/12"
                    : "border-emerald-500/45 bg-emerald-500/12",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className={cn(
                      "grid h-8 w-8 shrink-0 place-items-center rounded-xl border",
                      isOverdue
                        ? "border-destructive/40 bg-destructive/20 text-destructive"
                        : "border-emerald-500/40 bg-emerald-500/20 text-emerald-300 light:text-emerald-800",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-foreground">
                        {alert.reminder.title || "Reminder"}
                      </span>
                      <span
                        className={cn(
                          "font-num rounded-md px-2 py-0.5 text-[0.65rem] font-bold",
                          isOverdue
                            ? "bg-destructive/25 text-destructive"
                            : "bg-emerald-500/25 text-emerald-200 light:text-emerald-900",
                        )}
                      >
                        {timingLabel}
                      </span>
                      {odoLabel && (
                        <span className="font-num rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 text-[0.65rem] font-semibold text-primary">
                          ODO {odoLabel}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[0.7rem] text-muted-foreground">
                      {shortDate(alert.occurrenceDate)}
                      {odoStatus ? ` · ${odoStatus.label}` : ""}
                      {alert.reminder.notes ? ` · ${alert.reminder.notes}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {alert.reminder.category === "car-odo" && (
                    <button
                      type="button"
                      onClick={() => completeOdoAlert(alert.reminder)}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-positive/45 bg-positive/15 px-2.5 py-1 text-[0.68rem] font-semibold text-positive transition-colors hover:bg-positive/25 md:min-h-[32px]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Service Done</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => snoozeReminderAlert(alert.reminder, 1)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-border bg-card/80 px-2.5 py-1 text-[0.68rem] font-semibold text-foreground transition-colors hover:border-primary/60 md:min-h-[32px]"
                  >
                    <RotateCcw className="h-3 w-3 text-muted-foreground" />
                    <span>+1d</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditReminder(alert.reminder)}
                    className="min-h-[44px] rounded-lg border border-border bg-card/80 px-2.5 py-1 text-[0.68rem] font-semibold text-foreground transition-colors hover:border-primary/60 md:min-h-[32px]"
                  >
                    {alert.reminder.category === "car-odo"
                      ? "Update ODO"
                      : "Edit"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dismissReminderAlert(alert.reminder, alert.occurrenceDate)
                    }
                    aria-label={`Dismiss ${alert.reminder.title}`}
                    className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground md:h-8 md:w-8"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {dueEventAlerts.slice(0, 3).map((alert) => {
            const isOverdue = alert.daysUntil < 0;
            const timingLabel =
              alert.daysUntil < 0
                ? `${Math.abs(alert.daysUntil)}d overdue`
                : alert.daysUntil === 0
                  ? "Today"
                  : alert.daysUntil === 1
                    ? "Tomorrow"
                    : `In ${alert.daysUntil} days`;
            return (
              <div
                key={`ev:${alert.event.id}:${alert.occurrenceDate}`}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs",
                  isOverdue
                    ? "border-destructive/45 bg-destructive/10"
                    : "border-primary/40 bg-primary/10",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-primary/40 bg-primary/20 text-primary">
                    <Flag className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-foreground">
                        {alert.event.title}
                      </span>
                      <span
                        className={cn(
                          "font-num rounded-md px-2 py-0.5 text-[0.65rem] font-bold",
                          isOverdue
                            ? "bg-destructive/25 text-destructive"
                            : "bg-primary/20 text-primary",
                        )}
                      >
                        {timingLabel}
                      </span>
                    </div>
                    <p className="truncate text-[0.7rem] text-muted-foreground">
                      {alert.event.scope} · {alert.event.kind} ·{" "}
                      {shortDate(alert.occurrenceDate)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditEvent(alert.event)}
                    className="min-h-[44px] rounded-lg border border-border bg-card/80 px-2.5 py-1 text-[0.68rem] font-semibold text-foreground transition-colors hover:border-primary/60 md:min-h-[32px]"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    aria-label={`Dismiss ${alert.event.title}`}
                    onClick={() =>
                      setDB((d) => ({
                        ...d,
                        events: upsert(d.events ?? [], {
                          ...alert.event,
                          dismissedForDate: alert.occurrenceDate,
                        }),
                      }))
                    }
                    className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground md:h-8 md:w-8"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Special Day Banner */}
      {selectedSpecial && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-primary/35 bg-primary/10 px-3 py-2 text-xs">
          <div className="min-w-0">
            <p className="truncate font-semibold text-foreground">
              {selectedSpecial.khTitle
                ? `${selectedSpecial.khTitle} · ${selectedSpecial.title}`
                : selectedSpecial.title}
            </p>
            <p className="truncate text-[0.72rem] text-muted-foreground">
              <span className="font-num font-medium text-primary">
                {shortDate(selectedSpecial.date)}
              </span>
              {selectedSpecial.detail ? ` — ${selectedSpecial.detail}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedSpecial(null)}
            aria-label="Dismiss holiday notice"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {calendarCollapsed ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3 py-2.5 text-xs text-muted-foreground">
          <span>
            Schedule view is hidden ({counts.work} work · {counts.studio} studio
            · {counts.reminders} alerts)
          </span>
          <button
            type="button"
            onClick={() => setCalendarCollapsed(false)}
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            <Eye className="h-3.5 w-3.5" />
            Show
          </button>
        </div>
      ) : viewMode === "board" ? (
        <div className="space-y-4">
          {(sourceScope === "all" || sourceScope === "work") && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Work pipeline ({(db.workTasks ?? []).length})
                </p>
                <button
                  type="button"
                  onClick={() => openCreateOnRange(todayStr, todayStr, "work")}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add task
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                {WORK_PIPELINE_STAGES.map((stage) => {
                  const stageTasks = (db.workTasks ?? []).filter(
                    (t) => normalizeWorkStage(t.status) === stage,
                  );
                  return (
                    <div
                      key={stage}
                      className="flex min-h-[150px] flex-col rounded-xl border border-border bg-muted/30 p-2.5"
                    >
                      <div className="mb-2 flex items-center justify-between gap-1.5 border-b border-border/60 pb-1.5">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {stage}
                        </span>
                        <span className="font-num rounded-md bg-secondary px-1.5 py-0.5 text-[0.65rem] text-muted-foreground">
                          {stageTasks.length}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col gap-1.5">
                        {stageTasks.length === 0 ? (
                          <p className="py-4 text-center text-[0.68rem] text-muted-foreground/75">
                            Empty
                          </p>
                        ) : (
                          stageTasks.map((task) => {
                            const proj = workTaskProjectName(task);
                            const meta = workProjectMeta(proj);
                            const ProjIcon = meta.icon;
                            const isDone = stage === "Completed";
                            const nextStage = nextWorkStage(task);
                            return (
                              <div
                                key={task.id}
                                className="rounded-lg border border-border bg-card p-2 transition-colors hover:border-primary/45"
                              >
                                <button
                                  type="button"
                                  onClick={() => openEditWorkTask(task)}
                                  className="w-full text-left"
                                >
                                  <div className="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
                                    <ProjIcon
                                      className="h-3 w-3 shrink-0"
                                      style={{ color: meta.accent.dot }}
                                    />
                                    <span className="font-num font-semibold text-foreground/85">
                                      {meta.shortCode}
                                    </span>
                                    {task.conceptOnly && (
                                      <span className="rounded bg-primary/15 px-1 text-[0.6rem] text-primary">
                                        Concept
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-xs font-semibold text-foreground">
                                    {task.title || task.code}
                                  </p>
                                </button>
                                <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-border/50 pt-1.5">
                                  <span className="font-num text-[0.64rem] text-muted-foreground">
                                    {task.dueDate
                                      ? shortDate(task.dueDate)
                                      : "No date"}
                                  </span>
                                  {!isDone ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        quickAdvanceWorkStage(task)
                                      }
                                      title={`Advance to ${nextStage}`}
                                      className="inline-flex items-center gap-0.5 rounded-md border border-primary/35 bg-primary/12 px-1.5 py-0.5 text-[0.64rem] font-semibold text-primary hover:bg-primary hover:text-primary-foreground"
                                    >
                                      <span>{nextStage}</span>
                                      <ArrowRight className="h-2.5 w-2.5" />
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 text-[0.64rem] font-medium text-positive">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Done
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(sourceScope === "all" || sourceScope === "studio") && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Studio projects ({db.projects.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openCreateOnRange(todayStr, todayStr, "studio")
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add project
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {db.projects.slice(0, 8).map((proj) => {
                  const done =
                    proj.status === "Delivered" || proj.status === "Closed";
                  const clientName =
                    db.clients.find((c) => c.id === proj.clientId)?.name ??
                    "Studio";
                  return (
                    <div
                      key={proj.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => openEditProject(proj)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-foreground">
                          {proj.name || proj.code}
                        </p>
                        <p className="truncate text-[0.68rem] text-muted-foreground">
                          {clientName} ·{" "}
                          {proj.due ? shortDate(proj.due) : "No due date"}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => quickToggleProjectDone(proj)}
                        className="shrink-0"
                        title={done ? "Reopen project" : "Mark Delivered"}
                      >
                        <Pill s={proj.status} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(sourceScope === "all" || sourceScope === "reminders") &&
            remindersList.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Reminders &amp; alerts ({remindersList.length})
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openCreateOnRange(todayStr, todayStr, "reminder")
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <Plus className="h-3 w-3" /> Add reminder
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {remindersList.map((rm) => {
                    const Icon = reminderCategoryIcon(rm.category);
                    const odoText =
                      rm.category === "car-odo" ? formatOdoKm(rm.odoKm) : "";
                    return (
                      <button
                        key={rm.id}
                        type="button"
                        onClick={() => openEditReminder(rm)}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5 text-left transition-colors hover:border-primary/45"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Icon className="h-4 w-4 shrink-0 text-positive" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {rm.title}
                            </p>
                            <p className="font-num truncate text-[0.68rem] text-muted-foreground">
                              {shortDate(rm.date)}
                              {odoText ? ` · ODO ${odoText}` : ""}
                            </p>
                          </div>
                        </div>
                        <span className="font-num shrink-0 text-[0.66rem] text-muted-foreground">
                          {rm.notifyDaysBefore === 0
                            ? "Same day"
                            : `${rm.notifyDaysBefore}d prior`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
        </div>
      ) : viewMode === "agenda" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Next 35 days &amp; open items · Hold or tap reschedule on any item
            </span>
            <button
              type="button"
              onClick={() => setIcsModalOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-primary hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Sync with iPhone Calendar
            </button>
          </div>

          {agendaGroups.length === 0 ? (
            <div className="rounded-xl border border-border bg-muted/20 py-8 text-center text-xs text-muted-foreground">
              Nothing scheduled in the next 35 days under {sourceScope}.
            </div>
          ) : (
            <div className="divide-y divide-border/70 rounded-xl border border-border bg-muted/20">
              {agendaGroups.map((group) => {
                const isToday = group.date === todayStr;
                const isOverdueGroup = group.date < todayStr;
                return (
                  <div key={group.date} className="p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p
                        className={cn(
                          "font-num text-xs font-bold",
                          isToday
                            ? "text-primary"
                            : isOverdueGroup
                              ? "text-destructive"
                              : "text-foreground",
                        )}
                      >
                        {isToday
                          ? `Today · ${shortDate(group.date)}`
                          : group.date === addDays(todayStr, 1)
                            ? `Tomorrow · ${shortDate(group.date)}`
                            : isOverdueGroup
                              ? `Overdue · ${shortDate(group.date)}`
                              : shortDate(group.date)}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          openCreateOnRange(group.date, group.date)
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {group.items.map((entry) => {
                        if (entry.kind === "special") {
                          const sp = entry.special;
                          return (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/45 px-2.5 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-foreground">
                                  {sp.khTitle
                                    ? `${sp.khTitle} · ${sp.title}`
                                    : sp.title}
                                </p>
                                <p className="truncate text-[0.68rem] text-muted-foreground">
                                  {sp.kind === "kh-public"
                                    ? "Cambodia Holiday"
                                    : sp.kind === "sel"
                                      ? "Thngai Sel"
                                      : "Popular Day"}
                                  {sp.detail ? ` · ${sp.detail}` : ""}
                                </p>
                              </div>
                            </div>
                          );
                        }

                        if (entry.kind === "finance") {
                          const f = entry.finance;
                          const resTarget = resolveRescheduleTargetById(
                            db,
                            f.id,
                            f.date,
                          );
                          return (
                            <div
                              key={entry.id}
                              onTouchStart={() =>
                                resTarget && startLongPress(resTarget)
                              }
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-left text-xs"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  navigate({
                                    to: "/invoices/$id",
                                    params: { id: f.invoiceId },
                                  })
                                }
                                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <Receipt
                                    className={cn(
                                      "h-4 w-4 shrink-0",
                                      f.overdue
                                        ? "text-destructive"
                                        : "text-amber-400",
                                    )}
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-foreground">
                                      {f.title}
                                    </p>
                                    <p className="truncate text-[0.68rem] text-muted-foreground">
                                      {f.subtitle}
                                    </p>
                                  </div>
                                </div>
                                <span className="font-num shrink-0 font-bold text-foreground">
                                  {f.amountLabel}
                                </span>
                              </button>
                              {resTarget && (
                                <button
                                  type="button"
                                  aria-label={`Reschedule ${f.title}`}
                                  onClick={() => openReschedule(resTarget)}
                                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground md:h-10 md:w-10"
                                >
                                  <CalendarClock className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          );
                        }

                        if (entry.kind === "reminder") {
                          const rm = entry.reminder;
                          const Icon = reminderCategoryIcon(rm.category);
                          const odoStatus = getCarOdoStatus(rm);
                          const rec = resolveRecurrence(rm);
                          const resTarget: RescheduleTarget = {
                            kind: "reminder",
                            id: rm.id,
                            title: rm.title,
                            date: rm.date,
                          };
                          return (
                            <div
                              key={entry.id}
                              onTouchStart={() => startLongPress(resTarget)}
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-positive/35 bg-positive/10 px-2.5 py-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => openEditReminder(rm)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <Icon className="h-4 w-4 shrink-0 text-positive" />
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground">
                                    {rm.title}
                                  </p>
                                  <p className="font-num truncate text-[0.68rem] text-muted-foreground">
                                    {rm.category}
                                    {rec !== "none"
                                      ? ` · ${recurrenceLabel(rec)}`
                                      : ""}
                                    {odoStatus ? ` · ${odoStatus.label}` : ""}
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                aria-label={`Reschedule ${rm.title}`}
                                onClick={() => openReschedule(resTarget)}
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                              >
                                <CalendarClock className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        }

                        if (entry.kind === "event") {
                          const ev = entry.event;
                          const rec = resolveRecurrence(ev);
                          const resTarget: RescheduleTarget = {
                            kind: "event",
                            id: ev.id,
                            title: ev.title,
                            date: ev.date,
                            endDate: ev.endDate ?? ev.date,
                          };
                          return (
                            <div
                              key={entry.id}
                              onTouchStart={() => startLongPress(resTarget)}
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => openEditEvent(ev)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <Flag className="h-4 w-4 shrink-0 text-primary" />
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-foreground">
                                    {ev.title}
                                  </p>
                                  <p className="truncate text-[0.68rem] text-muted-foreground">
                                    {ev.scope} · {ev.kind}
                                    {rec !== "none"
                                      ? ` · ${recurrenceLabel(rec)}`
                                      : ""}
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                aria-label={`Reschedule ${ev.title}`}
                                onClick={() => openReschedule(resTarget)}
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                              >
                                <CalendarClock className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        }

                        if (entry.kind === "studio") {
                          const proj = entry.project;
                          const done =
                            proj.status === "Delivered" ||
                            proj.status === "Closed";
                          const resTarget: RescheduleTarget = {
                            kind: "studio",
                            id: proj.id,
                            title: proj.name,
                            date: proj.start || proj.due,
                            endDate: proj.due || proj.start,
                          };
                          return (
                            <div
                              key={entry.id}
                              onTouchStart={() => startLongPress(resTarget)}
                              onTouchEnd={cancelLongPress}
                              onTouchMove={cancelLongPress}
                              className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => quickToggleProjectDone(proj)}
                                aria-label={
                                  done
                                    ? `Reopen ${proj.name}`
                                    : `Complete ${proj.name}`
                                }
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-accent"
                              >
                                {done ? (
                                  <CheckCircle2 className="h-4 w-4 text-positive" />
                                ) : (
                                  <Circle className="h-4 w-4 text-primary" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditProject(proj)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <p
                                  className={cn(
                                    "truncate font-semibold text-foreground",
                                    done && "line-through opacity-65",
                                  )}
                                >
                                  {proj.name}
                                </p>
                                <p className="truncate text-[0.68rem] text-muted-foreground">
                                  Studio · {proj.status}
                                </p>
                              </button>
                              <button
                                type="button"
                                aria-label={`Reschedule ${proj.name}`}
                                onClick={() => openReschedule(resTarget)}
                                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                              >
                                <CalendarClock className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        }

                        const task = entry.task;
                        const stage = normalizeWorkStage(task.status);
                        const done = stage === "Completed";
                        const proj = workTaskProjectName(task);
                        const meta = workProjectMeta(proj);
                        const resTarget: RescheduleTarget = {
                          kind: "work",
                          id: task.id,
                          title: task.title || task.code,
                          date: task.startDate || task.dueDate,
                          endDate: task.dueDate || task.startDate || "",
                        };
                        return (
                          <div
                            key={entry.id}
                            onTouchStart={() => startLongPress(resTarget)}
                            onTouchEnd={cancelLongPress}
                            onTouchMove={cancelLongPress}
                            className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => quickToggleWorkDone(task)}
                              aria-label={
                                done
                                  ? `Reopen ${task.title || task.code}`
                                  : `Complete ${task.title || task.code}`
                              }
                              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-accent"
                            >
                              {done ? (
                                <CheckCircle2 className="h-4 w-4 text-positive" />
                              ) : (
                                <Circle className="h-4 w-4 text-muted-foreground" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditWorkTask(task)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <p
                                className={cn(
                                  "truncate font-semibold text-foreground",
                                  done && "line-through opacity-65",
                                )}
                              >
                                {task.title || task.code}
                              </p>
                              <p className="truncate text-[0.68rem] text-muted-foreground">
                                {proj ? `${meta.shortCode} · ` : ""}
                                {stage}
                              </p>
                            </button>
                            <button
                              type="button"
                              aria-label={`Reschedule ${task.title || task.code}`}
                              onClick={() => openReschedule(resTarget)}
                              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                              <CalendarClock className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : !isDesktopMd ? (
        /* Mobile Responsive Touch Calendar + Selected Day Agenda (< 768px) */
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  const next = shiftMonth(mobileMonth, -1);
                  setMobileMonth(next);
                  setVisibleYear(Number(next.slice(0, 4)));
                }}
                className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-secondary text-foreground active:scale-95"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => {
                  const next = shiftMonth(mobileMonth, 1);
                  setMobileMonth(next);
                  setVisibleYear(Number(next.slice(0, 4)));
                }}
                className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-secondary text-foreground active:scale-95"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMonth(todayStr.slice(0, 7));
                  setVisibleYear(Number(todayStr.slice(0, 4)));
                  setSelectedMobileDate(todayStr);
                }}
                className="min-h-[36px] rounded-lg border border-border bg-secondary px-3 text-xs font-semibold text-foreground active:scale-95"
              >
                Today
              </button>
            </div>
            <p className="font-display text-sm font-bold text-foreground">
              {mobileMonthLabel}
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
            <div className="grid grid-cols-7 border-b border-border bg-muted/35 py-2 text-center text-[0.64rem] font-semibold uppercase tracking-wider text-muted-foreground">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((wd) => (
                <span key={wd}>{wd}</span>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {mobileMonthCells.map((cellDate) => {
                const inMonth = cellDate.startsWith(mobileMonth);
                const isToday = cellDate === todayStr;
                const isSelected = cellDate === selectedMobileDate;
                const marks = mobileDayMarkers.get(cellDate);
                return (
                  <button
                    key={cellDate}
                    type="button"
                    onClick={() => setSelectedMobileDate(cellDate)}
                    className={cn(
                      "relative flex min-h-[46px] flex-col items-center justify-between border-b border-r border-border/45 px-1 py-1.5 transition-colors",
                      !inMonth && "opacity-40",
                      isSelected
                        ? "bg-primary/20 ring-1 ring-inset ring-primary"
                        : isToday
                          ? "bg-accent/70"
                          : "hover:bg-muted/50",
                    )}
                  >
                    <span
                      className={cn(
                        "font-num text-xs font-semibold leading-none",
                        isToday ? "text-primary" : "text-foreground",
                      )}
                    >
                      {Number(cellDate.slice(8, 10))}
                    </span>

                    <span className="flex flex-wrap items-center justify-center gap-0.5">
                      {marks && marks.work > 0 && (
                        <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                      )}
                      {marks && marks.studio > 0 && (
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      )}
                      {marks && marks.event > 0 && (
                        <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
                      )}
                      {marks && marks.invoice > 0 && (
                        <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
                      )}
                      {marks && marks.reminder > 0 && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      )}
                      {marks && marks.kh && (
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                      )}
                      {marks && marks.sel && (
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                      )}
                      {marks && marks.pop && (
                        <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Mobile Agenda */}
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div>
                <p className="font-num text-xs font-bold text-foreground">
                  {shortDate(selectedMobileDate)}
                  {selectedMobileDate === todayStr ? " · Today" : ""}
                </p>
                <p className="text-[0.68rem] text-muted-foreground">
                  {selectedAgenda.work.length +
                    selectedAgenda.studio.length +
                    selectedAgenda.calEvents.length +
                    selectedAgenda.finance.length +
                    selectedAgenda.reminders.length +
                    selectedAgenda.specials.length}{" "}
                  item(s) · Hold any item to reschedule
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    openCreateOnRange(
                      selectedMobileDate,
                      selectedMobileDate,
                      "reminder",
                    )
                  }
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-positive/40 bg-positive/15 px-3 text-[0.7rem] font-semibold text-positive"
                >
                  <Bell className="h-3 w-3" />
                  <span>+ Alert</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openCreateOnRange(selectedMobileDate, selectedMobileDate)
                  }
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-primary px-3 text-[0.7rem] font-semibold text-primary-foreground"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {selectedAgenda.specials.length === 0 &&
            selectedAgenda.reminders.length === 0 &&
            selectedAgenda.calEvents.length === 0 &&
            selectedAgenda.finance.length === 0 &&
            selectedAgenda.work.length === 0 &&
            selectedAgenda.studio.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted-foreground">
                Free day — tap + Add or + Alert to schedule.
              </p>
            ) : (
              <div className="space-y-1.5">
                {selectedAgenda.finance.map((item) => {
                  const resTarget = resolveRescheduleTargetById(
                    db,
                    item.id,
                    item.date,
                  );
                  return (
                    <div
                      key={item.id}
                      onTouchStart={() =>
                        resTarget && startLongPress(resTarget)
                      }
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                        item.overdue
                          ? "border-destructive/45 bg-destructive/12 text-foreground"
                          : "border-amber-500/40 bg-amber-500/12 text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            to: "/invoices/$id",
                            params: { id: item.invoiceId },
                          })
                        }
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Receipt
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              item.overdue
                                ? "text-destructive"
                                : "text-amber-400",
                            )}
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {item.title}
                            </p>
                            <p className="truncate text-[0.68rem] text-muted-foreground">
                              {item.subtitle}
                            </p>
                          </div>
                        </div>
                        <span className="font-num shrink-0 text-[0.68rem] font-bold text-foreground">
                          {item.amountLabel}
                        </span>
                      </button>
                      {resTarget && (
                        <button
                          type="button"
                          aria-label={`Reschedule ${item.title}`}
                          onClick={() => openReschedule(resTarget)}
                          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          <CalendarClock className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {selectedAgenda.specials.map((sp) => (
                  <div
                    key={sp.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs",
                      sp.kind === "kh-public"
                        ? "border-rose-500/45 bg-rose-500/15 text-rose-100 light:text-rose-900"
                        : sp.kind === "sel"
                          ? "border-primary/45 bg-primary/15 text-foreground"
                          : "border-sky-500/45 bg-sky-500/15 text-sky-100 light:text-sky-900",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {sp.khTitle ? `${sp.khTitle} · ${sp.title}` : sp.title}
                      </p>
                      {sp.detail && (
                        <p className="truncate text-[0.68rem] opacity-80">
                          {sp.detail}
                        </p>
                      )}
                    </div>
                  </div>
                ))}

                {selectedAgenda.calEvents.map((ev) => {
                  const rec = resolveRecurrence(ev);
                  const resTarget: RescheduleTarget = {
                    kind: "event",
                    id: ev.id,
                    title: ev.title,
                    date: ev.date,
                    endDate: ev.endDate ?? ev.date,
                  };
                  return (
                    <div
                      key={ev.id}
                      onTouchStart={() => startLongPress(resTarget)}
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-2 text-xs text-foreground"
                    >
                      <button
                        type="button"
                        onClick={() => openEditEvent(ev)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <Flag className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{ev.title}</p>
                          <p className="truncate text-[0.68rem] text-muted-foreground">
                            {ev.scope} · {ev.kind}
                            {rec !== "none" ? ` · ${recurrenceLabel(rec)}` : ""}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Reschedule ${ev.title}`}
                        onClick={() => openReschedule(resTarget)}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <CalendarClock className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}

                {selectedAgenda.reminders.map((rm) => {
                  const Icon = reminderCategoryIcon(rm.category);
                  const odoText =
                    rm.category === "car-odo" ? formatOdoKm(rm.odoKm) : "";
                  const resTarget: RescheduleTarget = {
                    kind: "reminder",
                    id: rm.id,
                    title: rm.title,
                    date: rm.date,
                  };
                  return (
                    <div
                      key={rm.id}
                      onTouchStart={() => startLongPress(resTarget)}
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-positive/40 bg-positive/12 px-2.5 py-2 text-left text-xs text-foreground"
                    >
                      <button
                        type="button"
                        onClick={() => openEditReminder(rm)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-positive" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{rm.title}</p>
                          {(odoText || rm.notes) && (
                            <p className="font-num truncate text-[0.68rem] opacity-80">
                              {[odoText, rm.notes].filter(Boolean).join(" · ")}
                            </p>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Reschedule ${rm.title}`}
                        onClick={() => openReschedule(resTarget)}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <CalendarClock className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}

                {selectedAgenda.work.map((task) => {
                  const stage = normalizeWorkStage(task.status);
                  const done = stage === "Completed";
                  const proj = workTaskProjectName(task);
                  const meta = workProjectMeta(proj);
                  const ProjIcon = meta.icon;
                  const resTarget: RescheduleTarget = {
                    kind: "work",
                    id: task.id,
                    title: task.title || task.code,
                    date: task.startDate || task.dueDate,
                    endDate: task.dueDate || task.startDate || "",
                  };
                  return (
                    <div
                      key={task.id}
                      onTouchStart={() => startLongPress(resTarget)}
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => quickToggleWorkDone(task)}
                        aria-label={
                          done
                            ? `Reopen ${task.title || task.code}`
                            : `Complete ${task.title || task.code}`
                        }
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-accent"
                      >
                        {done ? (
                          <CheckCircle2 className="h-4 w-4 text-positive" />
                        ) : (
                          <Circle className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditWorkTask(task)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={cn(
                            "truncate font-semibold text-foreground",
                            done && "line-through opacity-65",
                          )}
                        >
                          {task.title || task.code}
                        </p>
                        <p className="flex items-center gap-1.5 truncate text-[0.68rem] text-muted-foreground">
                          <ProjIcon
                            className="h-3 w-3 shrink-0"
                            style={{ color: meta.accent.dot }}
                          />
                          <span>
                            {proj ? `${meta.shortCode} · ` : ""}
                            {stage}
                          </span>
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Reschedule ${task.title || task.code}`}
                        onClick={() => openReschedule(resTarget)}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <CalendarClock className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}

                {selectedAgenda.studio.map((proj) => {
                  const done =
                    proj.status === "Delivered" || proj.status === "Closed";
                  const resTarget: RescheduleTarget = {
                    kind: "studio",
                    id: proj.id,
                    title: proj.name,
                    date: proj.start || proj.due,
                    endDate: proj.due || proj.start,
                  };
                  return (
                    <div
                      key={proj.id}
                      onTouchStart={() => startLongPress(resTarget)}
                      onTouchEnd={cancelLongPress}
                      onTouchMove={cancelLongPress}
                      className="flex min-h-[44px] items-center gap-2 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => quickToggleProjectDone(proj)}
                        aria-label={
                          done ? `Reopen ${proj.name}` : `Complete ${proj.name}`
                        }
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-accent"
                      >
                        {done ? (
                          <CheckCircle2 className="h-4 w-4 text-positive" />
                        ) : (
                          <Circle className="h-4 w-4 text-primary" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditProject(proj)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={cn(
                            "truncate font-semibold text-foreground",
                            done && "line-through opacity-65",
                          )}
                        >
                          {proj.name}
                        </p>
                        <p className="truncate text-[0.68rem] text-muted-foreground">
                          Studio · {proj.status}
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Reschedule ${proj.name}`}
                        onClick={() => openReschedule(resTarget)}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <CalendarClock className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Desktop Interactive FullCalendar (>= 768px) */
        <div className="project-calendar">
          <LazyFullCalendar
            initialView="dayGridMonth"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "",
            }}
            height="auto"
            editable
            selectable
            selectMirror
            eventStartEditable
            eventDurationEditable
            eventLongPressDelay={260}
            dayMaxEvents={3}
            events={events}
            datesSet={handleDatesSet}
            dateClick={handleDateClick}
            select={handleSelect}
            eventClick={handleEventClick}
            eventDrop={handleEventDrop}
            eventResize={handleEventResize}
          />
        </div>
      )}

      {/* Create / Edit Work Task, Studio Project, Event / Milestone, or Reminder Drawer */}
      <SlideDrawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={drawerTitle}
        subtitle={drawerSubtitle}
        widthClass="max-w-lg"
      >
        {createOpen && (
          <div className="mb-4">
            <SlidingTabs
              size="xs"
              layoutGroup="cal-create-kind"
              className="no-scrollbar max-w-full overflow-x-auto"
              value={createKind}
              onChange={setCreateKind}
              options={[
                { id: "work", label: "Work Task", icon: Layers3 },
                { id: "studio", label: "Project", icon: Briefcase },
                { id: "event", label: "Milestone", icon: Flag },
                { id: "reminder", label: "Reminder", icon: Bell },
              ]}
            />
          </div>
        )}

        {/* WORK TASK FORM */}
        {(isEditingWork || (createOpen && createKind === "work")) &&
          workDraft && (
            <form
              className="grid grid-cols-2 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!workDraft.title.trim()) {
                  toast.error("Enter a task title.");
                  return;
                }
                const proj =
                  (workDraft.projectName || workDraft.company).trim() ||
                  "General";
                const stage = normalizeWorkStage(workDraft.status);
                const cleaned: WorkTask = {
                  ...workDraft,
                  status: stage,
                  projectName: proj,
                  company: proj,
                  artworkCount: Math.max(
                    1,
                    Number(workDraft.artworkCount) || 1,
                  ),
                  completedDate:
                    stage === "Completed"
                      ? workDraft.completedDate ||
                        workDraft.dueDate ||
                        workDraft.startDate ||
                        todayStr
                      : workDraft.completedDate,
                };
                setDB((d) => ({
                  ...d,
                  workTasks: upsert(d.workTasks ?? [], cleaned),
                }));
                toast.success(`Saved "${cleaned.title}" to calendar.`);
                closeDrawer();
              }}
            >
              {/* 1-tap pipeline stage + concept-only toggle */}
              <div className="col-span-2 space-y-2 rounded-xl border border-border bg-muted/35 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="label-mono">Pipeline stage (1-tap)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setWorkDraft({
                        ...workDraft,
                        conceptOnly: !workDraft.conceptOnly,
                      })
                    }
                    className={cn(
                      "inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.7rem] font-semibold transition-colors",
                      workDraft.conceptOnly
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Check
                      className={cn(
                        "h-3 w-3",
                        workDraft.conceptOnly ? "opacity-100" : "opacity-35",
                      )}
                    />
                    <span>Concept only (skip production)</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {WORK_PIPELINE_STAGES.map((st) => {
                    const active = normalizeWorkStage(workDraft.status) === st;
                    const skipped =
                      Boolean(workDraft.conceptOnly) && st === "Production";
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={skipped}
                        onClick={() =>
                          setWorkDraft({
                            ...workDraft,
                            status: st,
                            completedDate:
                              st === "Completed"
                                ? workDraft.completedDate || todayStr
                                : workDraft.completedDate,
                          })
                        }
                        className={cn(
                          "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-all active:scale-95",
                          active
                            ? st === "Completed"
                              ? "border-positive/60 bg-positive/20 text-positive"
                              : "border-primary bg-primary text-primary-foreground"
                            : skipped
                              ? "cursor-not-allowed border-border/50 bg-muted/30 text-muted-foreground/45 line-through"
                              : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {st === "Completed" && (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>{st}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <F label="Task title" className="col-span-2">
                <input
                  className="field"
                  placeholder="e.g. Connexion Promo Banner"
                  value={workDraft.title}
                  onChange={(e) =>
                    setWorkDraft({ ...workDraft, title: e.target.value })
                  }
                  required
                />
              </F>

              {/* Project / Group with inline Add / Rename / Delete Editor */}
              <div className="col-span-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="label-mono">Project / Group</span>
                  <button
                    type="button"
                    onClick={() => {
                      setManagingGroups((v) => !v);
                      setRenamingGroup(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-0.5 text-[0.68rem] font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  >
                    {managingGroups ? (
                      <>
                        <Check className="h-3 w-3 text-positive" />
                        <span>Done</span>
                      </>
                    ) : (
                      <>
                        <Pencil className="h-3 w-3" />
                        <span>Edit groups</span>
                      </>
                    )}
                  </button>
                </div>

                {!managingGroups ? (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {projectNames.map((name) => {
                        const active =
                          (workDraft.projectName || workDraft.company) === name;
                        const meta = workProjectMeta(name);
                        const ProjIcon = meta.icon;
                        return (
                          <button
                            key={name}
                            type="button"
                            onClick={() =>
                              setWorkDraft({
                                ...workDraft,
                                projectName: name,
                                company: name,
                              })
                            }
                            className={cn(
                              "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <ProjIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>{name}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input
                      className="field text-base sm:text-xs"
                      placeholder="Or type custom project name…"
                      value={workDraft.projectName ?? ""}
                      onChange={(e) =>
                        setWorkDraft({
                          ...workDraft,
                          projectName: e.target.value,
                          company: e.target.value,
                        })
                      }
                    />
                  </>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-border bg-muted/30 p-3">
                    <div className="flex gap-1.5">
                      <input
                        className="field py-1.5 text-base sm:text-xs"
                        placeholder="New project group (e.g. Personal, Client X)…"
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addWorkGroup();
                          }
                        }}
                      />
                      <Btn
                        type="button"
                        variant="gold"
                        onClick={addWorkGroup}
                        className="shrink-0 px-3 py-1 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </Btn>
                    </div>
                    <div className="space-y-1">
                      {configuredGroups.map((grp) => (
                        <div
                          key={grp}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-2.5 py-1.5 text-xs"
                        >
                          {renamingGroup === grp ? (
                            <div className="flex flex-1 items-center gap-1.5">
                              <input
                                className="field py-1 text-base sm:text-xs"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => commitRenameGroup(grp)}
                                className="rounded-lg bg-primary px-2 py-1 text-[0.7rem] font-semibold text-primary-foreground"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="truncate font-medium text-foreground">
                                {grp}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Rename ${grp}`}
                                  onClick={() => {
                                    setRenamingGroup(grp);
                                    setRenameValue(grp);
                                  }}
                                  className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${grp}`}
                                  onClick={() => deleteWorkGroup(grp)}
                                  className="rounded-lg p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <F label="Design discipline" className="col-span-2 sm:col-span-1">
                <Sel
                  value={workDraft.designType}
                  onChange={(v) =>
                    setWorkDraft({ ...workDraft, designType: v })
                  }
                  options={[...DESIGN_TYPES]}
                />
              </F>

              <F label="Artworks" className="col-span-2 sm:col-span-1">
                <input
                  type="number"
                  min={1}
                  className="field font-num"
                  value={workDraft.artworkCount}
                  onChange={(e) =>
                    setWorkDraft({
                      ...workDraft,
                      artworkCount: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              </F>

              <F label="Start date" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={workDraft.startDate ?? ""}
                  onChange={(e) =>
                    setWorkDraft({
                      ...workDraft,
                      startDate: e.target.value,
                      dueDate:
                        workDraft.dueDate && workDraft.dueDate < e.target.value
                          ? e.target.value
                          : workDraft.dueDate,
                    })
                  }
                />
              </F>

              <F label="Due date" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={workDraft.dueDate}
                  onChange={(e) =>
                    setWorkDraft({ ...workDraft, dueDate: e.target.value })
                  }
                />
              </F>

              <F label="Notes & brief" className="col-span-2">
                <textarea
                  rows={2}
                  className="field"
                  placeholder="Optional brief or deliverable details…"
                  value={workDraft.notes}
                  onChange={(e) =>
                    setWorkDraft({ ...workDraft, notes: e.target.value })
                  }
                />
              </F>

              <div className="col-span-2">
                <p className="label-mono mb-1.5">
                  Brief files (Image / PDF / AI / CAD or Ctrl+V)
                </p>
                <DesignMediaUploader
                  compact
                  media={workDraft.media ?? []}
                  onChange={(media) => setWorkDraft({ ...workDraft, media })}
                  onPreview={(m) => previewMediaFile(workDraft.media ?? [], m)}
                />
              </div>

              <div className="col-span-2 mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                <div className="flex items-center gap-1.5">
                  {isEditingWork && (
                    <Btn
                      type="button"
                      variant="danger"
                      onClick={() => {
                        const removed =
                          (db.workTasks ?? []).find(
                            (x) => x.id === workDraft.id,
                          ) ?? workDraft;
                        setDB((d) => ({
                          ...d,
                          workTasks: (d.workTasks ?? []).filter(
                            (x) => x.id !== removed.id,
                          ),
                        }));
                        showUndoToast(
                          `Deleted "${removed.title || removed.code || "task"}"`,
                          () =>
                            setDB((d) => ({
                              ...d,
                              workTasks: upsert(d.workTasks ?? [], removed),
                            })),
                        );
                        closeDrawer();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Btn>
                  )}
                  {isEditingWork && workDraft.status !== "Completed" && (
                    <Btn
                      type="button"
                      onClick={() => {
                        quickToggleWorkDone(workDraft);
                        closeDrawer();
                      }}
                      className="border-positive/40 bg-positive/15 text-positive hover:bg-positive/25"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Done
                    </Btn>
                  )}
                </div>
                <div className="flex gap-2">
                  <Btn type="button" onClick={closeDrawer}>
                    Cancel
                  </Btn>
                  <Btn type="submit" variant="gold">
                    Save task
                  </Btn>
                </div>
              </div>
            </form>
          )}

        {/* STUDIO PROJECT FORM */}
        {(isEditingProject || (createOpen && createKind === "studio")) &&
          projectDraft && (
            <form
              className="grid grid-cols-2 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!projectDraft.name.trim()) {
                  toast.error("Enter a project name.");
                  return;
                }
                if (
                  projectDraft.start &&
                  projectDraft.due &&
                  projectDraft.due < projectDraft.start
                ) {
                  toast.error("Due date cannot be before start date.");
                  return;
                }
                setDB((d) =>
                  updateProject(d, {
                    ...projectDraft,
                    quote: Number(projectDraft.quote) || 0,
                  }),
                );
                toast.success(`Saved project "${projectDraft.name}".`);
                closeDrawer();
              }}
            >
              <div className="col-span-2">
                <p className="label-mono mb-1.5">Quick status (1-tap)</p>
                <div className="flex flex-wrap gap-1.5">
                  {["In production", "Delivered", "Closed", "Quoted"].map(
                    (st) => {
                      const active = projectDraft.status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() =>
                            setProjectDraft({
                              ...projectDraft,
                              status: st,
                              delivered:
                                st === "Delivered" || st === "Closed"
                                  ? projectDraft.delivered || todayStr
                                  : projectDraft.delivered,
                            })
                          }
                          className={cn(
                            "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-all active:scale-95",
                            active
                              ? st === "Delivered" || st === "Closed"
                                ? "border-positive/60 bg-positive/20 text-positive"
                                : "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {(st === "Delivered" || st === "Closed") && (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>{st}</span>
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              <F label="Project name" className="col-span-2">
                <input
                  className="field"
                  placeholder="e.g. Brand Identity System"
                  value={projectDraft.name}
                  onChange={(e) =>
                    setProjectDraft({ ...projectDraft, name: e.target.value })
                  }
                  required
                />
              </F>

              <F label="Client" className="col-span-2 sm:col-span-1">
                <Sel
                  value={projectDraft.clientId}
                  onChange={(v) =>
                    setProjectDraft({ ...projectDraft, clientId: v })
                  }
                  options={clientOpts}
                  placeholder="Select client…"
                />
              </F>

              <F label="Service" className="col-span-2 sm:col-span-1">
                <Sel
                  value={projectDraft.serviceId}
                  onChange={(v) => {
                    const svc = db.services.find((s) => s.id === v);
                    setProjectDraft({
                      ...projectDraft,
                      serviceId: v,
                      quote:
                        projectDraft.quote > 0
                          ? projectDraft.quote
                          : (svc?.rate ?? 0),
                    });
                  }}
                  options={serviceOpts}
                  placeholder="Select service…"
                />
              </F>

              <F label="All statuses" className="col-span-1">
                <Sel
                  value={projectDraft.status}
                  onChange={(v) =>
                    setProjectDraft({ ...projectDraft, status: v })
                  }
                  options={[...PROJECT_STATUSES]}
                />
              </F>

              <F label="Quote (USD)" className="col-span-1">
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="field font-num"
                  value={projectDraft.quote}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      quote: Number(e.target.value) || 0,
                    })
                  }
                />
              </F>

              <F label="Start date" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={projectDraft.start}
                  onChange={(e) =>
                    setProjectDraft({
                      ...projectDraft,
                      start: e.target.value,
                      due:
                        projectDraft.due && projectDraft.due < e.target.value
                          ? e.target.value
                          : projectDraft.due,
                    })
                  }
                />
              </F>

              <F label="Due date" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={projectDraft.due}
                  onChange={(e) =>
                    setProjectDraft({ ...projectDraft, due: e.target.value })
                  }
                />
              </F>

              <div className="col-span-2">
                <p className="label-mono mb-1.5">
                  Brief image / PDF attachments
                </p>
                <DesignMediaUploader
                  compact
                  media={projectDraft.media ?? []}
                  onChange={(media) =>
                    setProjectDraft({ ...projectDraft, media })
                  }
                  onPreview={(m) =>
                    previewMediaFile(projectDraft.media ?? [], m)
                  }
                />
              </div>

              <div className="col-span-2 mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                <div className="flex items-center gap-1.5">
                  {isEditingProject && (
                    <Btn
                      type="button"
                      variant="danger"
                      onClick={() => {
                        const blocker = projectDeleteBlocker(
                          db,
                          projectDraft.id,
                        );
                        if (blocker) {
                          toast.error(blocker);
                          return;
                        }
                        const removed =
                          db.projects.find((x) => x.id === projectDraft.id) ??
                          projectDraft;
                        setDB((d) => ({
                          ...d,
                          projects: d.projects.filter(
                            (x) => x.id !== removed.id,
                          ),
                        }));
                        showUndoToast(
                          `Deleted project "${removed.name || removed.code || "project"}"`,
                          () => setDB((d) => updateProject(d, removed)),
                        );
                        closeDrawer();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Btn>
                  )}
                  {isEditingProject &&
                    projectDraft.status !== "Delivered" &&
                    projectDraft.status !== "Closed" && (
                      <Btn
                        type="button"
                        onClick={() => {
                          quickToggleProjectDone(projectDraft);
                          closeDrawer();
                        }}
                        className="border-positive/40 bg-positive/15 text-positive hover:bg-positive/25"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Delivered
                      </Btn>
                    )}
                </div>
                <div className="flex gap-2">
                  <Btn type="button" onClick={closeDrawer}>
                    Cancel
                  </Btn>
                  <Btn type="submit" variant="gold">
                    Save project
                  </Btn>
                </div>
              </div>
            </form>
          )}

        {/* EVENT / MILESTONE FORM */}
        {(isEditingEvent || (createOpen && createKind === "event")) &&
          eventDraft && (
            <form
              className="grid grid-cols-2 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!eventDraft.title.trim()) {
                  toast.error("Enter an event or milestone title.");
                  return;
                }
                if (
                  eventDraft.endDate &&
                  eventDraft.endDate < eventDraft.date
                ) {
                  toast.error("End date cannot be before start date.");
                  return;
                }
                const cleaned: CalendarEventRecord = {
                  ...eventDraft,
                  title: eventDraft.title.trim(),
                  dismissedForDate: "",
                  notifyDaysBefore: Math.max(
                    0,
                    Number(eventDraft.notifyDaysBefore) || 0,
                  ),
                };
                setDB((d) => ({
                  ...d,
                  events: upsert(d.events ?? [], cleaned),
                }));
                toast.success(
                  `Saved "${cleaned.title}" (${shortDate(cleaned.date)}).`,
                );
                closeDrawer();
              }}
            >
              <F label="Title" className="col-span-2">
                <input
                  className="field"
                  placeholder="e.g. Client Brand Reveal or Print Deadline"
                  value={eventDraft.title}
                  onChange={(e) =>
                    setEventDraft({ ...eventDraft, title: e.target.value })
                  }
                  required
                />
              </F>

              <F label="Type" className="col-span-1">
                <Sel
                  value={eventDraft.kind}
                  onChange={(v) =>
                    setEventDraft({
                      ...eventDraft,
                      kind: v as CalendarEventRecord["kind"],
                    })
                  }
                  options={[
                    { value: "event", label: "Event" },
                    { value: "milestone", label: "Milestone" },
                    { value: "deadline", label: "Deadline" },
                  ]}
                />
              </F>

              <F label="Scope" className="col-span-1">
                <Sel
                  value={eventDraft.scope}
                  onChange={(v) =>
                    setEventDraft({
                      ...eventDraft,
                      scope: v as CalendarEventRecord["scope"],
                    })
                  }
                  options={[
                    { value: "Work", label: "Work" },
                    { value: "Studio", label: "Studio" },
                    { value: "Personal", label: "Personal" },
                  ]}
                />
              </F>

              <F label="Start date" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={eventDraft.date}
                  onChange={(e) =>
                    setEventDraft({
                      ...eventDraft,
                      date: e.target.value,
                      ...(eventDraft.endDate &&
                      eventDraft.endDate < e.target.value
                        ? { endDate: e.target.value }
                        : {}),
                    })
                  }
                  required
                />
              </F>

              <F label="End date (optional)" className="col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={eventDraft.endDate ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      const { endDate: _drop, ...rest } = eventDraft;
                      setEventDraft(rest);
                    } else {
                      setEventDraft({ ...eventDraft, endDate: val });
                    }
                  }}
                />
              </F>

              <F label="Linked project" className="col-span-2">
                <Sel
                  value={eventDraft.projectId ?? ""}
                  onChange={(v) => {
                    if (!v) {
                      const { projectId: _drop, ...rest } = eventDraft;
                      setEventDraft(rest);
                    } else {
                      setEventDraft({ ...eventDraft, projectId: v });
                    }
                  }}
                  options={[
                    { value: "", label: "No linked project" },
                    ...db.projects.map((p) => ({
                      value: p.id,
                      label: `${p.code} · ${p.name}`,
                    })),
                  ]}
                />
              </F>

              <div className="col-span-2">
                <p className="label-mono mb-1.5">Recurrence</p>
                <div className="flex flex-wrap gap-1.5">
                  {RECURRENCE_OPTIONS.map((opt) => {
                    const active = resolveRecurrence(eventDraft) === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setEventDraft({ ...eventDraft, recurrence: opt.id })
                        }
                        className={cn(
                          "min-h-[34px] rounded-lg border px-3 text-xs font-semibold transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="col-span-2">
                <p className="label-mono mb-1.5">Popup alert before event</p>
                <div className="flex flex-wrap gap-1.5">
                  {NOTIFY_DAY_OPTIONS.map((days) => {
                    const active = (eventDraft.notifyDaysBefore ?? 1) === days;
                    return (
                      <button
                        key={days}
                        type="button"
                        onClick={() =>
                          setEventDraft({
                            ...eventDraft,
                            notifyDaysBefore: days,
                          })
                        }
                        className={cn(
                          "font-num min-h-[34px] rounded-lg border px-3 text-xs font-semibold transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {days === 0 ? "Same day" : `${days}d before`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <F label="Notes" className="col-span-2">
                <textarea
                  rows={2}
                  className="field"
                  placeholder="Optional details, location, or deliverable checklist…"
                  value={eventDraft.notes}
                  onChange={(e) =>
                    setEventDraft({ ...eventDraft, notes: e.target.value })
                  }
                />
              </F>

              <div className="col-span-2 mt-2 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                {isEditingEvent ? (
                  <Btn
                    type="button"
                    variant="danger"
                    onClick={() => {
                      const removed =
                        (db.events ?? []).find((x) => x.id === eventDraft.id) ??
                        eventDraft;
                      setDB((d) => ({
                        ...d,
                        events: (d.events ?? []).filter(
                          (x) => x.id !== removed.id,
                        ),
                      }));
                      showUndoToast(`Deleted "${removed.title}"`, () =>
                        setDB((d) => ({
                          ...d,
                          events: upsert(d.events ?? [], removed),
                        })),
                      );
                      closeDrawer();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Btn>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <Btn type="button" onClick={closeDrawer}>
                    Cancel
                  </Btn>
                  <Btn type="submit" variant="gold">
                    Save
                  </Btn>
                </div>
              </div>
            </form>
          )}

        {/* REMINDER / CAR ODO / BIRTHDAY FORM */}
        {(isEditingReminder || (createOpen && createKind === "reminder")) &&
          reminderDraft && (
            <form
              className="grid grid-cols-2 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!reminderDraft.title.trim()) {
                  toast.error("Enter a reminder title.");
                  return;
                }
                const rec = resolveRecurrence(reminderDraft);
                const cleaned: CalendarReminder = {
                  ...reminderDraft,
                  title: reminderDraft.title.trim(),
                  recurrence: rec,
                  repeatYearly: rec === "yearly",
                  dismissedForDate: "",
                  ...(reminderDraft.category === "car-odo" &&
                  reminderDraft.odoKm
                    ? { odoKm: Math.max(0, Number(reminderDraft.odoKm) || 0) }
                    : {}),
                  ...(reminderDraft.category === "car-odo" &&
                  reminderDraft.currentOdoKm !== undefined
                    ? {
                        currentOdoKm: Math.max(
                          0,
                          Number(reminderDraft.currentOdoKm) || 0,
                        ),
                      }
                    : {}),
                };
                if (cleaned.category !== "car-odo") {
                  delete cleaned.odoKm;
                  delete cleaned.currentOdoKm;
                }
                setDB((d) => ({
                  ...d,
                  reminders: upsert(d.reminders ?? [], cleaned),
                }));
                toast.success(
                  `Saved reminder "${cleaned.title}" (${shortDate(cleaned.date)}).`,
                );
                closeDrawer();
              }}
            >
              <div className="col-span-2">
                <p className="label-mono mb-1.5">Reminder category</p>
                <div className="flex flex-wrap gap-1.5">
                  {REMINDER_CATEGORIES.map((cat) => {
                    const Icon = cat.icon;
                    const active = reminderDraft.category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          const nextRec =
                            cat.id === "birthday"
                              ? "yearly"
                              : cat.id === "bill" &&
                                  resolveRecurrence(reminderDraft) === "none"
                                ? "monthly"
                                : resolveRecurrence(reminderDraft);
                          setReminderDraft({
                            ...reminderDraft,
                            category: cat.id,
                            recurrence: nextRec,
                            repeatYearly: nextRec === "yearly",
                          });
                        }}
                        className={cn(
                          "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-all active:scale-95",
                          active
                            ? "border-positive/60 bg-positive/20 text-positive"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <F label="Title" className="col-span-2">
                <input
                  className="field"
                  placeholder={
                    reminderDraft.category === "car-odo"
                      ? "e.g. Prius 2012 Engine Oil & Filter"
                      : reminderDraft.category === "birthday"
                        ? "e.g. Kid's Birthday"
                        : "e.g. Car Registration / Insurance Renewal"
                  }
                  value={reminderDraft.title}
                  onChange={(e) =>
                    setReminderDraft({
                      ...reminderDraft,
                      title: e.target.value,
                    })
                  }
                  required
                />
              </F>

              <F label="Event date" className="col-span-2 sm:col-span-1">
                <input
                  type="date"
                  className="field font-num"
                  value={reminderDraft.date}
                  onChange={(e) =>
                    setReminderDraft({ ...reminderDraft, date: e.target.value })
                  }
                  required
                />
              </F>

              <F label="Repeat" className="col-span-2 sm:col-span-1">
                <Sel
                  value={resolveRecurrence(reminderDraft)}
                  onChange={(v) => {
                    const rec = v as RecurrencePattern;
                    setReminderDraft({
                      ...reminderDraft,
                      recurrence: rec,
                      repeatYearly: rec === "yearly",
                    });
                  }}
                  options={RECURRENCE_OPTIONS.map((o) => ({
                    value: o.id,
                    label: o.label,
                  }))}
                />
              </F>

              {reminderDraft.category === "car-odo" && (
                <>
                  <F label="Service due ODO (km)" className="col-span-1">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step={100}
                        className="field font-num"
                        placeholder="80000"
                        value={reminderDraft.odoKm ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!raw) {
                            const { odoKm: _drop, ...rest } = reminderDraft;
                            setReminderDraft(rest);
                          } else {
                            setReminderDraft({
                              ...reminderDraft,
                              odoKm: Number(raw),
                            });
                          }
                        }}
                      />
                      <button
                        type="button"
                        title="Add 5,000 km for next service"
                        onClick={() =>
                          setReminderDraft({
                            ...reminderDraft,
                            odoKm: (reminderDraft.odoKm ?? 0) + 5000,
                          })
                        }
                        className="font-num shrink-0 rounded-lg border border-border bg-secondary px-2 py-2 text-[0.7rem] font-semibold text-primary hover:border-primary/50"
                      >
                        +5k
                      </button>
                    </div>
                  </F>
                  <F label="Current ODO (km)" className="col-span-1">
                    <input
                      type="number"
                      min={0}
                      step={100}
                      className="field font-num"
                      placeholder="79500"
                      value={reminderDraft.currentOdoKm ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          const { currentOdoKm: _drop, ...rest } =
                            reminderDraft;
                          setReminderDraft(rest);
                        } else {
                          setReminderDraft({
                            ...reminderDraft,
                            currentOdoKm: Number(raw),
                          });
                        }
                      }}
                    />
                  </F>
                </>
              )}

              <div className="col-span-2">
                <p className="label-mono mb-1.5">Popup alert before event</p>
                <div className="flex flex-wrap gap-1.5">
                  {NOTIFY_DAY_OPTIONS.map((days) => {
                    const active = reminderDraft.notifyDaysBefore === days;
                    return (
                      <button
                        key={days}
                        type="button"
                        onClick={() =>
                          setReminderDraft({
                            ...reminderDraft,
                            notifyDaysBefore: days,
                          })
                        }
                        className={cn(
                          "font-num min-h-[32px] rounded-lg border px-3 text-xs font-semibold transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {days === 0 ? "Same day" : `${days}d before`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <F label="Notes & maintenance log" className="col-span-2">
                <textarea
                  rows={2}
                  className="field"
                  placeholder="Service garage, oil grade, gift idea, or renewal ref…"
                  value={reminderDraft.notes}
                  onChange={(e) =>
                    setReminderDraft({
                      ...reminderDraft,
                      notes: e.target.value,
                    })
                  }
                />
              </F>

              <div className="col-span-2">
                <p className="label-mono mb-1.5">Attach photo or PDF</p>
                <DesignMediaUploader
                  compact
                  media={reminderDraft.media ?? []}
                  onChange={(media) =>
                    setReminderDraft({ ...reminderDraft, media })
                  }
                  onPreview={(m) =>
                    previewMediaFile(reminderDraft.media ?? [], m)
                  }
                />
              </div>

              <div className="col-span-2 mt-2 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                {isEditingReminder ? (
                  <Btn
                    type="button"
                    variant="danger"
                    onClick={() => {
                      const removed =
                        (db.reminders ?? []).find(
                          (x) => x.id === reminderDraft.id,
                        ) ?? reminderDraft;
                      setDB((d) => ({
                        ...d,
                        reminders: (d.reminders ?? []).filter(
                          (x) => x.id !== removed.id,
                        ),
                      }));
                      showUndoToast(
                        `Deleted reminder "${removed.title || "reminder"}"`,
                        () =>
                          setDB((d) => ({
                            ...d,
                            reminders: upsert(d.reminders ?? [], removed),
                          })),
                      );
                      closeDrawer();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </Btn>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <Btn type="button" onClick={closeDrawer}>
                    Cancel
                  </Btn>
                  <Btn type="submit" variant="gold">
                    Save reminder
                  </Btn>
                </div>
              </div>
            </form>
          )}
      </SlideDrawer>

      {/* Mobile Long-Press / Quick Reschedule BottomSheet */}
      <BottomSheet
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Reschedule"
        subtitle={rescheduleTarget?.title}
      >
        {rescheduleTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Today", date: todayStr },
                { label: "Tomorrow", date: addDays(todayStr, 1) },
                {
                  label: "+1 day",
                  date: addDays(rescheduleTarget.date || todayStr, 1),
                },
                {
                  label: "+1 week",
                  date: addDays(rescheduleTarget.date || todayStr, 7),
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    applyReschedule(rescheduleTarget, preset.date);
                    setRescheduleTarget(null);
                  }}
                  className="min-h-[44px] rounded-xl border border-border bg-secondary px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/50"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-end gap-2">
              <F label="Pick exact date" className="flex-1">
                <input
                  type="date"
                  className="field font-num h-11 text-base sm:text-sm"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                />
              </F>
              <Btn
                type="button"
                variant="gold"
                onClick={() => {
                  applyReschedule(rescheduleTarget, rescheduleDate);
                  setRescheduleTarget(null);
                }}
                className="h-11 px-4"
              >
                Move
              </Btn>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* iPhone Calendar (.ics) Export & Subscription Modal */}
      <Modal
        open={icsModalOpen}
        onClose={() => setIcsModalOpen(false)}
        title="iPhone Calendar (.ics)"
      >
        <div className="space-y-4 text-xs">
          <p className="text-muted-foreground">
            Export tasks, studio milestones, invoice due dates, birthdays, and
            car ODO service reminders with Apple Calendar pop-up alerts, or
            subscribe to the live Cambodia Holidays &amp; ថ្ងៃសីល feed.
          </p>

          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={icsIncludeHolidays}
                onChange={(e) => setIcsIncludeHolidays(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span className="font-medium text-foreground">
                Include Cambodia Public Holidays
              </span>
            </label>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={icsIncludeSel}
                onChange={(e) => setIcsIncludeSel(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span className="font-medium text-foreground">
                Include ថ្ងៃសីល offering days
              </span>
            </label>
          </div>

          <div className="space-y-2">
            <Btn
              type="button"
              variant="gold"
              className="min-h-[44px] w-full justify-center py-2.5"
              onClick={() => {
                const ics = buildIcsFromDB(db, {
                  includeKhHolidays: icsIncludeHolidays,
                  includeThngaiSel: icsIncludeSel,
                  includePopularDays: holidayToggles.popular,
                });
                downloadIcsFile(`rothvan-schedule-${todayStr}.ics`, ics);
                toast.success(
                  "Downloaded .ics file — open it in iPhone Calendar.",
                );
              }}
            >
              <Download className="h-4 w-4" />
              Download Full Schedule (.ics)
            </Btn>
            <Btn
              type="button"
              className="min-h-[44px] w-full justify-center py-2.5"
              onClick={() => {
                const ics = buildKhHolidaysSubscriptionIcs({
                  includeKhHolidays: icsIncludeHolidays,
                  includeThngaiSel: icsIncludeSel,
                  includePopularDays: holidayToggles.popular,
                  holidayOverrides: db.settings.holidayOverrides,
                });
                downloadIcsFile(`rothvan-kh-holidays-${todayStr}.ics`, ics);
                toast.success("Downloaded Cambodia Holidays & ថ្ងៃសីល (.ics).");
              }}
            >
              <Flag className="h-4 w-4 text-primary" />
              Download KH Holidays &amp; ថ្ងៃសីល (.ics)
            </Btn>
          </div>

          <div className="space-y-2 border-t border-border/70 pt-3">
            <p className="font-semibold text-foreground">
              Subscribe to Cambodia Holidays &amp; ថ្ងៃសីល
            </p>
            <p className="text-[0.72rem] text-muted-foreground">
              Subscribes iPhone Calendar to automatic annual updates via WebCal:
            </p>
            {(() => {
              const { httpsUrl, webcalUrl } = getCalendarSubscriptionUrls();
              return (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={webcalUrl}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary/45 bg-primary/15 px-3 text-xs font-semibold text-primary hover:bg-primary/25"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Subscribe on iPhone
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(httpsUrl);
                        toast.success("Copied calendar subscription URL.");
                      }
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-semibold text-foreground hover:border-primary/45"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy URL
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      </Modal>

      <HolidayEditorModal
        open={holidayModalOpen}
        onClose={() => setHolidayModalOpen(false)}
        year={visibleYear}
        db={db}
      />

      <MediaLightboxViewer
        item={mediaPreview?.item ?? null}
        initialMediaId={mediaPreview?.mediaId}
        onClose={() => setMediaPreview(null)}
      />
    </Glass>
  );
}
