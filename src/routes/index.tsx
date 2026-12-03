import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { showUndoToast } from "@/lib/undo";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Layers3,
  Moon,
  PiggyBank,
  Plus,
  ScanLine,
  Users,
  Wallet,
} from "lucide-react";
import {
  Btn,
  F,
  Glass,
  PageHeader,
  Pill,
  Sel,
  SlideDrawer,
  SlidingTabs,
  Stat,
} from "@/components/rv/ui";
import { nextCode, upsert } from "@/components/rv/Crud";
import {
  AnimatedNumber,
  expenseItemIcon,
  incomeSourceIcon,
} from "@/components/rv/FinanceIcons";
import { StaggerItem, StaggerList } from "@/components/rv/MotionPrimitives";
import { SkeletonCard } from "@/components/rv/Skeletons";
import { TodayFocusCard } from "@/components/rv/TodayFocusCard";
import {
  CHART_LENS_OPTIONS,
  ChartModeCycleButton,
  type ChartLens,
  type ChartMode,
} from "@/lib/chart-options";

const LazyTrendChartCanvas = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.TrendChartCanvas,
  })),
);

const LazyCentralAiBrief = lazy(() =>
  import("@/components/rv/CentralAiBrief").then((m) => ({
    default: m.CentralAiBrief,
  })),
);

const LazyMoneyFlowSankeyCard = lazy(() =>
  import("@/components/rv/MoneyFlowSankey").then((m) => ({
    default: m.MoneyFlowSankeyCard,
  })),
);

const LazyDashboardCalendarCard = lazy(() =>
  import("@/components/rv/DashboardCalendar").then((m) => ({
    default: m.DashboardCalendarCard,
  })),
);

const LazyCategoryInspectorDrawer = lazy(() =>
  import("@/components/rv/FinanceVisuals").then((m) => ({
    default: m.CategoryInspectorDrawer,
  })),
);

const LazyDesignMediaUploader = lazy(() =>
  import("@/components/rv/DesignMediaTools").then((m) => ({
    default: m.DesignMediaUploader,
  })),
);

const LazyQuickExpenseDrawer = lazy(() =>
  import("@/components/rv/QuickTxDrawer").then((m) => ({
    default: m.QuickExpenseDrawer,
  })),
);

const LazyQuickIncomeDrawer = lazy(() =>
  import("@/components/rv/QuickTxDrawer").then((m) => ({
    default: m.QuickIncomeDrawer,
  })),
);

const LazyQuickStudioIncomeDrawer = lazy(() =>
  import("@/components/rv/QuickTxDrawer").then((m) => ({
    default: m.QuickStudioIncomeDrawer,
  })),
);

const LazyPaymentEditorDrawer = lazy(() =>
  import("@/components/rv/PaymentEditorDrawer").then((m) => ({
    default: m.PaymentEditorDrawer,
  })),
);

import { workProjectMeta } from "@/components/rv/workProjectColors";
import {
  EditableBentoGrid,
  type BentoWidgetDef,
} from "@/components/rv/BentoGrid";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { useReceiptScanner } from "@/components/rv/ReceiptScannerContext";
import { buildSpecialDaysForYears } from "@/lib/kh-holidays";
import {
  formatOdoKm,
  getCarOdoStatus,
  getDueCalendarEvents,
  getDueReminders,
} from "@/lib/reminders";
import {
  DEFAULT_WORK_PROJECTS,
  DESIGN_TYPES,
  PERSONAL_CATEGORIES,
  WORK_PIPELINE_STAGES,
  addDays,
  compactMoney,
  deletePayment,
  designOutputSummary,
  expenseAccount,
  getProjectHealth,
  invoiceView,
  isInvoice,
  isLinkedPaymentStudioIncome,
  money,
  normalizeWorkStage,
  periodBreakdownBars,
  personalSeries,
  recordToUSD,
  restorePayment,
  safeKhrRate,
  setDB,
  shortDate,
  today,
  uid,
  updatePayment,
  updateStudioIncome,
  useDB,
  workspaceBalances,
  type Account,
  type CashRange,
  type Expense,
  type Payment,
  type PersonalIncome,
  type ProjectHealthStatus,
  type StudioIncome,
  type WorkTask,
} from "@/lib/store";
import { useRememberedFilter, useUIStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Today · RothVan Ledger" },
      {
        name: "description",
        content:
          "Today's studio focus, unified calendar, cash flow, AI receipt scanner, and design work.",
      },
      { property: "og:title", content: "Today · RothVan Ledger" },
      {
        property: "og:description",
        content:
          "Today's studio focus, unified calendar, cash flow, AI receipt scanner, and design work.",
      },
      {
        property: "og:image",
        content: "https://rvd-studio-system.vercel.app/og-image.svg",
      },
      { property: "og:image:type", content: "image/svg+xml" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        name: "twitter:image",
        content: "https://rvd-studio-system.vercel.app/og-image.svg",
      },
    ],
  }),
  component: CommandDashboard,
});

const CASH_RANGES: { id: CashRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "1W" },
  { id: "6m", label: "6M" },
  { id: "12m", label: "12M" },
  { id: "all", label: "All" },
];
const CASH_RANGE_IDS: readonly CashRange[] = [
  "today",
  "week",
  "6m",
  "12m",
  "all",
];
const CHART_MODES: readonly ChartMode[] = ["area", "line", "bar"];
const CHART_LENSES: readonly ChartLens[] = [
  "flow",
  "net",
  "category",
  "method",
];
const HEALTH_FILTERS: readonly ("all" | ProjectHealthStatus)[] = [
  "all",
  "healthy",
  "at-risk",
  "delayed",
];

type FeedScope = "all" | "Studio" | "Personal" | "Work";

function CommandDashboard() {
  const db = useDB((d) => d);
  const navigate = useNavigate();
  const { openScanner } = useReceiptScanner();

  const hideBalances = useUIStore((s) => s.privacyHidden);
  const toggleHideBalances = useUIStore((s) => s.togglePrivacyHidden);
  const globalScope = useUIStore((s) => s.scope);

  const [cashRange, setCashRange] = useRememberedFilter<CashRange>(
    "home.cashRange",
    "today",
    CASH_RANGE_IDS,
  );
  const [cashMode, setCashMode] = useRememberedFilter<ChartMode>(
    "home.cashMode",
    "area",
    CHART_MODES,
  );
  const [cashLens, setCashLens] = useRememberedFilter<ChartLens>(
    "home.cashLens",
    "flow",
    CHART_LENSES,
  );
  const [feedScope, setFeedScope] = useState<FeedScope>(() =>
    globalScope === "Personal" || globalScope === "Studio"
      ? globalScope
      : "all",
  );
  useEffect(() => {
    setFeedScope(
      globalScope === "Personal" || globalScope === "Studio"
        ? globalScope
        : "all",
    );
  }, [globalScope]);
  const [feedExpanded, setFeedExpanded] = useState(false);
  const [healthFilter, setHealthFilter] = useRememberedFilter<
    "all" | ProjectHealthStatus
  >("home.healthFilter", "all", HEALTH_FILTERS);
  const [healthExpanded, setHealthExpanded] = useState(false);
  const [editingLayout, setEditingLayout] = useState(false);

  const [expenseDraft, setExpenseDraft] = useState<Expense | null>(null);
  const [incomeDraft, setIncomeDraft] = useState<PersonalIncome | null>(null);
  const [studioIncomeDraft, setStudioIncomeDraft] =
    useState<StudioIncome | null>(null);
  const [paymentDraft, setPaymentDraft] = useState<Payment | null>(null);
  const [workTaskDraft, setWorkTaskDraft] = useState<WorkTask | null>(null);
  const [inspectedCategory, setInspectedCategory] = useState<{
    account: Account;
    category: string;
  } | null>(null);

  const month = today().slice(0, 7);
  const bal = useMemo(() => workspaceBalances(db, month), [db, month]);
  const output = useMemo(() => designOutputSummary(db), [db]);

  const personalTrend = useMemo(
    () => personalSeries(db, cashRange === "all" ? "12m" : cashRange, month),
    [db, cashRange, month],
  );
  const breakdownBars = useMemo(
    () =>
      periodBreakdownBars(
        db,
        "Personal",
        cashRange,
        month,
        cashLens === "method" ? "method" : "category",
        "spending",
      ),
    [db, cashRange, month, cashLens],
  );

  const projectNames = useMemo(() => {
    const base = db.settings.workProjects?.length
      ? db.settings.workProjects
      : [...DEFAULT_WORK_PROJECTS];
    const extra = (db.workTasks ?? [])
      .map((t) => (t.projectName || t.company || "").trim())
      .filter(Boolean);
    return Array.from(new Set([...base, ...extra]));
  }, [db.settings.workProjects, db.workTasks]);

  const r = safeKhrRate(db.settings.khrRate);

  const studioActiveProjects = useMemo(
    () =>
      db.projects.filter(
        (p) =>
          p.status === "Inquiry" ||
          p.status === "Quoted" ||
          p.status === "In production",
      ).length,
    [db.projects],
  );

  const todaySchedule = useMemo(() => {
    const todayIso = today();
    const horizonIso = addDays(todayIso, 3);
    const year = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
    const specialToday = buildSpecialDaysForYears([year], {
      khHolidays: true,
      thngaiSel: true,
      popular: true,
    }).filter((d) => d.date === todayIso);

    const includeWork = globalScope !== "Studio";
    const includeStudio = globalScope !== "Personal";
    const includeLife = globalScope !== "Studio";

    const dueTasks = includeWork
      ? (db.workTasks ?? [])
          .filter((t) => {
            const d = t.dueDate || t.startDate || "";
            return (
              normalizeWorkStage(t.status) !== "Completed" &&
              d >= todayIso &&
              d <= horizonIso
            );
          })
          .slice(0, 4)
      : [];

    const dueProjects = includeStudio
      ? db.projects
          .filter(
            (p) =>
              p.status !== "Delivered" &&
              p.status !== "Paid" &&
              p.due >= todayIso &&
              p.due <= horizonIso,
          )
          .slice(0, 4)
      : [];

    const dueInvoices = includeStudio
      ? db.invoices
          .filter((inv) => {
            if (!isInvoice(inv) || !inv.due) return false;
            const v = invoiceView(inv, db);
            return (
              v.balance > 0.005 && inv.due >= todayIso && inv.due <= horizonIso
            );
          })
          .slice(0, 4)
      : [];

    const dueEvents = getDueCalendarEvents(db.events ?? [], todayIso).filter(
      (ev) => {
        if (globalScope === "Personal") return ev.event.scope !== "Studio";
        if (globalScope === "Studio") return ev.event.scope !== "Personal";
        return true;
      },
    );

    const dueReminders = includeLife
      ? getDueReminders(db.reminders ?? [], todayIso)
      : [];

    const odoAlert = includeLife
      ? (db.reminders ?? []).find((r) => {
          const st = getCarOdoStatus(r);
          return st !== null && (st.isDueByKm || st.isApproachingByKm);
        })
      : undefined;

    return {
      todayIso,
      specialToday,
      dueTasks,
      dueProjects,
      dueInvoices,
      dueEvents,
      dueReminders,
      odoAlert,
      totalUpcoming:
        dueTasks.length +
        dueProjects.length +
        dueInvoices.length +
        dueEvents.length +
        dueReminders.length,
    };
  }, [db, globalScope]);

  const projectHealthRows = useMemo(() => {
    const rank: Record<ProjectHealthStatus, number> = {
      delayed: 0,
      "at-risk": 1,
      healthy: 2,
    };
    const todayIso = today();
    return db.projects
      .map((p) => ({
        project: p,
        clientName:
          db.clients.find((c) => c.id === p.clientId)?.name ?? "No client",
        health: getProjectHealth(p, todayIso),
      }))
      .sort((a, b) => {
        if (rank[a.health.status] !== rank[b.health.status]) {
          return rank[a.health.status] - rank[b.health.status];
        }
        return (a.project.due || "9999-12-31").localeCompare(
          b.project.due || "9999-12-31",
        );
      });
  }, [db.projects, db.clients]);

  const healthCounts = useMemo(
    () => ({
      all: projectHealthRows.length,
      healthy: projectHealthRows.filter((x) => x.health.status === "healthy")
        .length,
      "at-risk": projectHealthRows.filter((x) => x.health.status === "at-risk")
        .length,
      delayed: projectHealthRows.filter((x) => x.health.status === "delayed")
        .length,
    }),
    [projectHealthRows],
  );

  const filteredHealthRows = useMemo(
    () =>
      healthFilter === "all"
        ? projectHealthRows
        : projectHealthRows.filter((x) => x.health.status === healthFilter),
    [projectHealthRows, healthFilter],
  );
  const visibleHealthRows = filteredHealthRows.slice(
    0,
    healthExpanded ? 24 : 6,
  );

  // Unified activity feed across Studio, Personal & Work
  const unifiedFeed = useMemo(() => {
    type FeedItem = {
      id: string;
      date: string;
      scope: "Studio" | "Personal" | "Work";
      title: string;
      sub: string;
      badge?: string;
      amount?: number;
      direction?: "in" | "out";
      expense?: Expense;
      income?: PersonalIncome;
      studioIncome?: StudioIncome;
      payment?: Payment;
      workTask?: WorkTask;
      invoiceId?: string;
    };

    const items: FeedItem[] = [];

    for (const p of db.payments) {
      const inv = db.invoices.find((i) => i.id === p.invoiceId);
      const client = db.clients.find((c) => c.id === inv?.clientId);
      items.push({
        id: `pay-${p.id}`,
        date: p.date,
        scope: "Studio",
        title: `${client?.name ?? "Client"} · ${inv?.no ?? "Payment"}`,
        sub: `${p.method}${p.status && p.status !== "Completed" ? ` · ${p.status}` : ""}${p.reference ? ` · ${p.reference}` : ""}`,
        amount: recordToUSD(p, r),
        direction: "in",
        payment: p,
        invoiceId: p.invoiceId,
      });
    }

    const paymentIds = new Set(db.payments.map((p) => p.id));
    for (const si of db.studioIncome ?? []) {
      if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
      items.push({
        id: `sinc-${si.id}`,
        date: si.date,
        scope: "Studio",
        title: si.description || si.source,
        sub: `${si.source} · ${si.method || si.accountMethod}`,
        amount: recordToUSD(si, r),
        direction: "in",
        studioIncome: si,
      });
    }

    for (const inc of db.personalIncome ?? []) {
      items.push({
        id: `inc-${inc.id}`,
        date: inc.date,
        scope: "Personal",
        title: inc.description || inc.source,
        sub: `${inc.source} · ${inc.accountMethod}`,
        amount: recordToUSD(inc, r),
        direction: "in",
        income: inc,
      });
    }

    for (const e of db.expenses) {
      const acc = expenseAccount(e);
      items.push({
        id: `exp-${e.id}`,
        date: e.date,
        scope: acc,
        title: e.description || e.vendor || e.category,
        sub: `${e.category}${e.vendor ? ` · ${e.vendor}` : ""}`,
        amount: -recordToUSD(e, r),
        direction: "out",
        expense: e,
      });
    }

    for (const wt of db.workTasks ?? []) {
      const dt = wt.completedDate || wt.dueDate || wt.startDate || today();
      items.push({
        id: `wt-${wt.id}`,
        date: dt,
        scope: "Work",
        title: `${wt.projectName || wt.company || "Work"} · ${wt.title}`,
        sub: `${wt.designType} · ${wt.artworkCount} pcs`,
        badge: wt.status,
        workTask: wt,
      });
    }

    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
  }, [
    db.payments,
    db.studioIncome,
    db.invoices,
    db.clients,
    db.personalIncome,
    db.expenses,
    db.workTasks,
    r,
  ]);

  const mask = (formatted: string) => (hideBalances ? "••••••" : formatted);

  const openNewExpense = () =>
    setExpenseDraft({
      id: uid(),
      date: today(),
      projectId: "",
      category: PERSONAL_CATEGORIES[0] ?? "Food",
      vendor: "Debit",
      description: "",
      amount: 0,
      currency: "USD",
      receipt: "",
      account: "Personal",
    });

  const openNewIncome = () =>
    setIncomeDraft({
      id: uid(),
      date: today(),
      source: "Salary",
      accountMethod: "Debit",
      description: "",
      amount: 0,
      currency: "USD",
    });

  const openNewWorkTask = (portfolioPreset = false) => {
    const d = today();
    setWorkTaskDraft({
      id: uid(),
      code: nextCode(
        "WRK-",
        (db.workTasks ?? []).map((t) => t.code),
        1,
      ),
      title: "",
      status: portfolioPreset ? "Completed" : "Design",
      designType: DESIGN_TYPES[0],
      artworkCount: 1,
      projectName: projectNames[0] ?? "DBG",
      company: projectNames[0] ?? "DBG",
      startDate: d,
      dueDate: d,
      completedDate: portfolioPreset ? d : "",
      conceptOnly: false,
      notes: "",
      media: [],
      featured: portfolioPreset,
    });
  };

  const showcaseWithMedia = useMemo(
    () =>
      output.items
        .filter((it) => it.media.some((m) => m.kind === "image" && m.dataUrl))
        .slice(0, 4),
    [output.items],
  );

  const cashTotals = useMemo(
    () => ({
      inVal: personalTrend.reduce((s, p) => s + p.personalIn, 0),
      outVal: personalTrend.reduce((s, p) => s + p.personalOut, 0),
      netVal: personalTrend.reduce((s, p) => s + p.net, 0),
    }),
    [personalTrend],
  );

  const isGrouped = cashLens === "category" || cashLens === "method";
  const chartRows = useMemo(
    () =>
      isGrouped
        ? breakdownBars
        : personalTrend.map((pt) => ({
            label: pt.label,
            fullDate: pt.fullDate,
            primary: cashLens === "net" ? pt.net : pt.personalIn,
            secondary: pt.personalOut,
            inCount: pt.inCount,
            count: pt.count,
          })),
    [isGrouped, breakdownBars, personalTrend, cashLens],
  );

  const primaryLabel =
    cashLens === "category"
      ? "Spending by category"
      : cashLens === "method"
        ? "Spending by card"
        : cashLens === "net"
          ? "Net cash flow"
          : "Personal income";
  const secondaryLabel = isGrouped ? "Income" : "Personal out";

  const filteredFeed = useMemo(
    () =>
      feedScope === "all"
        ? unifiedFeed
        : unifiedFeed.filter((it) => it.scope === feedScope),
    [unifiedFeed, feedScope],
  );
  const visibleFeed = useMemo(
    () => filteredFeed.slice(0, feedExpanded ? 24 : 8),
    [filteredFeed, feedExpanded],
  );

  const openFeedItem = (item: (typeof unifiedFeed)[number]) => {
    if (item.expense) setExpenseDraft(item.expense);
    else if (item.income) setIncomeDraft(item.income);
    else if (item.studioIncome) setStudioIncomeDraft(item.studioIncome);
    else if (item.payment) setPaymentDraft(item.payment);
    else if (item.workTask) setWorkTaskDraft(item.workTask);
    else if (item.invoiceId) {
      navigate({
        to: "/invoices/$id",
        params: { id: item.invoiceId },
      });
    }
  };

  const deleteFeedItem = (item: (typeof unifiedFeed)[number]) => {
    if (item.expense) {
      const removed = item.expense;
      setDB((d) => ({
        ...d,
        expenses: d.expenses.filter((x) => x.id !== removed.id),
      }));
      showUndoToast("Expense deleted", () =>
        setDB((d) => ({ ...d, expenses: upsert(d.expenses, removed) })),
      );
    } else if (item.income) {
      const removed = item.income;
      setDB((d) => ({
        ...d,
        personalIncome: (d.personalIncome ?? []).filter(
          (x) => x.id !== removed.id,
        ),
      }));
      showUndoToast("Income deleted", () =>
        setDB((d) => ({
          ...d,
          personalIncome: upsert(d.personalIncome ?? [], removed),
        })),
      );
    } else if (item.studioIncome) {
      const removed = item.studioIncome;
      setDB((d) => ({
        ...d,
        studioIncome: (d.studioIncome ?? []).filter((x) => x.id !== removed.id),
      }));
      showUndoToast("Studio income deleted", () =>
        setDB((d) => ({
          ...d,
          studioIncome: upsert(d.studioIncome ?? [], removed),
        })),
      );
    } else if (item.payment) {
      const removed = item.payment;
      setDB((d) => deletePayment(d, removed.id));
      showUndoToast("Client payment deleted", () =>
        setDB((d) => restorePayment(d, removed)),
      );
    } else if (item.workTask) {
      const removed = item.workTask;
      setDB((d) => ({
        ...d,
        workTasks: (d.workTasks ?? []).filter((x) => x.id !== removed.id),
      }));
      showUndoToast("Task deleted", () =>
        setDB((d) => ({
          ...d,
          workTasks: upsert(d.workTasks ?? [], removed),
        })),
      );
    }
  };

  const duplicateFeedItem = (item: (typeof unifiedFeed)[number]) => {
    if (item.expense) {
      const copy: Expense = {
        ...item.expense,
        id: uid(),
        description: item.expense.description
          ? `${item.expense.description} (Copy)`
          : item.expense.vendor || item.expense.category,
      };
      setDB((d) => ({ ...d, expenses: [copy, ...d.expenses] }));
      showUndoToast(
        "Duplicated expense",
        () =>
          setDB((d) => ({
            ...d,
            expenses: d.expenses.filter((x) => x.id !== copy.id),
          })),
        { variant: "success" },
      );
    } else if (item.income) {
      const copy: PersonalIncome = {
        ...item.income,
        id: uid(),
        description: item.income.description
          ? `${item.income.description} (Copy)`
          : item.income.source,
      };
      setDB((d) => ({
        ...d,
        personalIncome: [copy, ...(d.personalIncome ?? [])],
      }));
      showUndoToast(
        "Duplicated income",
        () =>
          setDB((d) => ({
            ...d,
            personalIncome: (d.personalIncome ?? []).filter(
              (x) => x.id !== copy.id,
            ),
          })),
        { variant: "success" },
      );
    } else if (item.studioIncome) {
      const copy: StudioIncome = {
        ...item.studioIncome,
        id: uid(),
        description: item.studioIncome.description
          ? `${item.studioIncome.description} (Copy)`
          : item.studioIncome.source,
      };
      setDB((d) => ({
        ...d,
        studioIncome: [copy, ...(d.studioIncome ?? [])],
      }));
      showUndoToast(
        "Duplicated studio income",
        () =>
          setDB((d) => ({
            ...d,
            studioIncome: (d.studioIncome ?? []).filter(
              (x) => x.id !== copy.id,
            ),
          })),
        { variant: "success" },
      );
    } else if (item.workTask) {
      const copy: WorkTask = {
        ...item.workTask,
        id: uid(),
        code: nextCode(
          "WRK-",
          (db.workTasks ?? []).map((t) => t.code),
          1,
          2,
        ),
        title: `${item.workTask.title || item.workTask.code} (Copy)`,
        status:
          normalizeWorkStage(item.workTask.status) === "Completed"
            ? "Design"
            : item.workTask.status,
        completedDate: "",
      };
      setDB((d) => ({
        ...d,
        workTasks: [copy, ...(d.workTasks ?? [])],
      }));
      showUndoToast(
        `Duplicated ${item.workTask.title || item.workTask.code}`,
        () =>
          setDB((d) => ({
            ...d,
            workTasks: (d.workTasks ?? []).filter((x) => x.id !== copy.id),
          })),
        { variant: "success" },
      );
    }
  };

  return (
    <>
      <PageHeader title="Today" owner={db.settings.ownerName} />

      <TodayFocusCard
        db={db}
        hideBalances={hideBalances}
        onOpenWorkTask={(task) => setWorkTaskDraft(task)}
        className="mb-5"
      />

      {/* Today on Your Calendar compact strip */}
      <div className="mb-4 rounded-2xl border border-border/80 bg-card/85 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <CalendarDays className="h-4 w-4 text-accent-blue" />
              <span className="font-num">
                {shortDate(todaySchedule.todayIso)}
              </span>
            </span>
            {todaySchedule.specialToday.map((sp) => (
              <span
                key={sp.id}
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent-blue"
              >
                {sp.kind === "sel" ? <Moon className="h-3.5 w-3.5" /> : null}·{" "}
                {sp.title}
              </span>
            ))}
            <span className="text-muted-foreground">
              ·{" "}
              {todaySchedule.totalUpcoming === 0
                ? "Clear schedule next 3 days"
                : `${todaySchedule.totalUpcoming} upcoming (${[
                    todaySchedule.dueTasks.length > 0
                      ? `${todaySchedule.dueTasks.length} work`
                      : "",
                    todaySchedule.dueProjects.length > 0
                      ? `${todaySchedule.dueProjects.length} project`
                      : "",
                    todaySchedule.dueEvents.length > 0
                      ? `${todaySchedule.dueEvents.length} milestone`
                      : "",
                    todaySchedule.dueInvoices.length > 0
                      ? `${todaySchedule.dueInvoices.length} invoice`
                      : "",
                    todaySchedule.dueReminders.length > 0
                      ? `${todaySchedule.dueReminders.length} alert`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(", ")})`}
            </span>
            {todaySchedule.odoAlert ? (
              <span className="font-num inline-flex items-center gap-1 font-semibold text-warning">
                <Car className="h-3.5 w-3.5" />
                {todaySchedule.odoAlert.title} (
                {formatOdoKm(todaySchedule.odoAlert.odoKm ?? 0)})
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void import("@/lib/ics").then(
                  ({ buildIcsFromDB, downloadIcsFile }) => {
                    const ok = downloadIcsFile(
                      "rothvan-schedule.ics",
                      buildIcsFromDB(db),
                    );
                    if (ok) toast.success("Exported .ics for Apple Calendar.");
                  },
                );
              }}
              className="ios-tap inline-flex min-h-[36px] items-center gap-1 rounded-full border border-border bg-secondary px-3 text-xs font-medium text-foreground hover:bg-surface-2"
              title="Download .ics for iPhone Calendar"
            >
              <Download className="h-3.5 w-3.5 text-accent-blue" />
              <span className="hidden sm:inline">.ics</span>
            </button>
            <Link
              to="/calendar"
              className="ios-tap inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-accent-blue hover:underline"
            >
              <span>Calendar</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Studio overview: operational signals first, personal finance in its own workspace below. */}
      <section className="rise mb-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="label-mono text-muted-foreground">Studio overview</p>
                <h2 className="mt-1 font-display text-xl font-semibold tracking-[-0.035em] sm:text-2xl">
                  Keep the important work moving.
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  A quick read on active projects, receivables and what is coming up.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleHideBalances}
                aria-label={hideBalances ? "Show balances" : "Hide balances"}
                aria-pressed={hideBalances}
                className="ios-tap inline-flex min-h-[38px] items-center gap-2 rounded-full border border-border bg-background px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {hideBalances ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                {hideBalances ? "Show amounts" : "Hide amounts"}
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="min-w-0 border-l-2 border-accent-blue pl-3">
                <p className="text-xs text-muted-foreground">Active projects</p>
                <p className="font-num mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {studioActiveProjects}
                </p>
                <p className="text-[0.7rem] text-muted-foreground">In your pipeline</p>
              </div>
              <div className="min-w-0 border-l-2 border-border pl-3">
                <p className="text-xs text-muted-foreground">Open receivables</p>
                <p className="font-num mt-1 truncate text-2xl font-semibold tracking-tight text-foreground">
                  {mask(compactMoney(bal.openAR))}
                </p>
                <p className="text-[0.7rem] text-muted-foreground">Awaiting payment</p>
              </div>
              <div className="min-w-0 border-l-2 border-border pl-3">
                <p className="text-xs text-muted-foreground">Work completed</p>
                <p className="font-num mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {output.workCompleted}
                </p>
                <p className="text-[0.7rem] text-muted-foreground">Portfolio tasks</p>
              </div>
              <div className="min-w-0 border-l-2 border-border pl-3">
                <p className="text-xs text-muted-foreground">Next 3 days</p>
                <p className="font-num mt-1 text-2xl font-semibold tracking-tight text-foreground">
                  {todaySchedule.totalUpcoming}
                </p>
                <p className="text-[0.7rem] text-muted-foreground">
                  {todaySchedule.totalUpcoming === 1 ? "Upcoming item" : "Upcoming items"}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[27rem] xl:shrink-0">
            <button
              type="button"
              onClick={() => openScanner("Personal")}
              className="ios-tap flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-primary px-3 py-2.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
            >
              <ScanLine className="h-4 w-4 shrink-0" />
              <span>Scan</span>
            </button>
            <button
              type="button"
              onClick={openNewExpense}
              className="ios-tap flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ArrowUpRight className="h-4 w-4 shrink-0" />
              <span>Expense</span>
            </button>
            <button
              type="button"
              onClick={openNewIncome}
              className="ios-tap flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <ArrowDownLeft className="h-4 w-4 shrink-0" />
              <span>Income</span>
            </button>
            <Link
              to="/invoices/$id"
              params={{ id: "new" }}
              className="ios-tap flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>Invoice</span>
            </Link>
          </div>
        </div>
      </section>

      {(() => {
        const homeWidgets: BentoWidgetDef[] = [
          {
            id: "workspaceCards",
            title: "Workspaces · Studio, Money & Work",
            defaultSpan: 12,
            render: () => (
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
                {/* 1. Studio Card */}
                <Glass className="flex flex-col justify-between gap-4 lg:col-span-7">
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Briefcase className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-lg font-semibold leading-tight tracking-[-0.025em]">
                            Studio
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            Clients, invoices &amp; projects
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/studio"
                        className="ios-tap inline-flex min-h-[36px] shrink-0 items-center gap-1 text-xs font-semibold text-accent-blue hover:underline"
                      >
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3.5">
                      <Stat
                        icon={ArrowDownLeft}
                        label="In"
                        value={mask(compactMoney(bal.studioInAll))}
                        fullValue={
                          hideBalances ? undefined : money(bal.studioInAll)
                        }
                        tone="pos"
                      />
                      <Stat
                        icon={ArrowUpRight}
                        label="Out"
                        value={mask(compactMoney(bal.studioOutAll))}
                        fullValue={
                          hideBalances ? undefined : money(bal.studioOutAll)
                        }
                      />
                      <Stat
                        icon={FileText}
                        label="A/R"
                        value={mask(compactMoney(bal.openAR))}
                        fullValue={hideBalances ? undefined : money(bal.openAR)}
                      />
                      <Stat
                        icon={FolderKanban}
                        label="Active"
                        value={String(studioActiveProjects)}
                      />
                    </div>
                  </div>

                  <div className="mt-auto flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        to="/invoices/$id"
                        params={{ id: "new" }}
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Invoice</span>
                      </Link>
                      <Link
                        to="/clients"
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground transition-colors hover:bg-surface-2"
                      >
                        <Users className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                        <span className="truncate">Clients</span>
                      </Link>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                      <span className="font-num truncate">
                        Net{" "}
                        {mask(compactMoney(bal.studioMonthNet, "USD", true))}
                      </span>
                      <Link
                        to="/projects"
                        className="shrink-0 font-medium text-accent-blue hover:underline"
                      >
                        Projects →
                      </Link>
                    </div>
                  </div>
                </Glass>

                {/* 2. Personal Money Card */}
                <Glass className="flex flex-col justify-between gap-4 lg:col-span-5">
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Wallet className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-lg font-semibold leading-tight tracking-[-0.025em]">
                            Personal Money
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            Debit, Credit &amp; daily spending
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/personal"
                        className="ios-tap inline-flex min-h-[36px] shrink-0 items-center gap-1 text-xs font-semibold text-accent-blue hover:underline"
                      >
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3.5">
                      <Stat
                        icon={Wallet}
                        label="Wallet"
                        value={mask(compactMoney(bal.personalBalance))}
                        fullValue={
                          hideBalances ? undefined : money(bal.personalBalance)
                        }
                        tone={bal.personalBalance >= 0 ? "pos" : "neg"}
                      />
                      <Stat
                        icon={ArrowDownLeft}
                        label="In (Mo)"
                        value={mask(compactMoney(bal.personalInMonth))}
                        fullValue={
                          hideBalances ? undefined : money(bal.personalInMonth)
                        }
                        tone={bal.personalInMonth > 0 ? "pos" : undefined}
                      />
                      <Stat
                        icon={ArrowUpRight}
                        label="Out (Mo)"
                        value={mask(compactMoney(bal.personalOutMonth))}
                        fullValue={
                          hideBalances ? undefined : money(bal.personalOutMonth)
                        }
                        tone="neg"
                      />
                      <Stat
                        icon={PiggyBank}
                        label="Goals"
                        value={mask(compactMoney(bal.personalGoalsSaved))}
                        fullValue={
                          hideBalances
                            ? undefined
                            : money(bal.personalGoalsSaved)
                        }
                      />
                    </div>
                  </div>

                  <div className="mt-auto flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={openNewExpense}
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Expense</span>
                      </button>
                      <button
                        type="button"
                        onClick={openNewIncome}
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground transition-colors hover:bg-surface-2"
                      >
                        <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-positive" />
                        <span className="truncate">Income</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                      <span className="font-num truncate">
                        Net{" "}
                        {mask(compactMoney(bal.personalMonthNet, "USD", true))}
                      </span>
                      <Link
                        to="/personal"
                        className="shrink-0 font-medium text-accent-blue hover:underline"
                      >
                        Cards &amp; Budget →
                      </Link>
                    </div>
                  </div>
                </Glass>

                {/* 3. Work & Portfolio Card */}
                <Glass
                  className="flex flex-col justify-between gap-4 lg:col-span-12"
                  delay={60}
                >
                  <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:gap-8">
                    <div className="flex items-center justify-between gap-2 lg:min-w-[220px]">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Layers3 className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-lg font-semibold leading-tight tracking-[-0.025em]">
                            Work &amp; Portfolio
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            Tasks, calendar &amp; artwork archive
                          </p>
                        </div>
                      </div>
                      <Link
                        to="/work"
                        className="ios-tap inline-flex min-h-[36px] shrink-0 items-center gap-1 text-xs font-semibold text-accent-blue hover:underline"
                      >
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3.5 sm:grid-cols-4 lg:flex-1 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <Stat
                        icon={CheckCircle2}
                        label="Done"
                        value={String(output.workCompleted)}
                        tone="pos"
                      />
                      <Stat
                        icon={Clock}
                        label="Active"
                        value={String(output.workActive)}
                      />
                      <Stat
                        icon={Layers3}
                        label="Art"
                        value={String(output.totalArtworks)}
                      />
                      <Stat
                        icon={ImageIcon}
                        label="Files"
                        value={String(output.mediaCount)}
                      />
                    </div>
                  </div>

                  <div className="mt-auto flex flex-col gap-3 lg:w-[280px]">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openNewWorkTask(false)}
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-[var(--primary-hover,var(--primary))]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Work Task</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openNewWorkTask(true)}
                        className="ios-tap inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground transition-colors hover:bg-surface-2"
                      >
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                        <span className="truncate">Portfolio</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                      <span className="font-num truncate">
                        {projectNames.slice(0, 3).join(" · ")}
                      </span>
                      <Link
                        to="/work"
                        className="shrink-0 font-medium text-accent-blue hover:underline"
                      >
                        Calendar &amp; Summary →
                      </Link>
                    </div>
                  </div>
                </Glass>
              </div>
            ),
          },
          {
            id: "cashFlow",
            title: "Cash Flow",
            defaultSpan: 7,
            render: () => (
              <div id="dashboard-cashflow" className="h-full scroll-mt-20">
                <Glass className="flex h-full flex-col justify-between">
                  <div>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-accent-blue">
                          <Activity className="h-4 w-4" />
                        </span>
                        <h2 className="truncate font-display text-base font-semibold leading-tight tracking-[-0.025em]">
                          {cashLens === "net"
                            ? "Net Flow"
                            : cashLens === "category"
                              ? "By Category"
                              : cashLens === "method"
                                ? "By Card"
                                : "Cash Flow"}
                        </h2>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <SlidingTabs
                          iconOnly
                          size="xs"
                          layoutGroup="dash-cf-lens"
                          value={cashLens}
                          onChange={setCashLens}
                          options={CHART_LENS_OPTIONS}
                        />
                        <ChartModeCycleButton
                          mode={cashMode}
                          onChange={setCashMode}
                        />
                      </div>
                    </div>

                    <div className="mb-3 flex items-center justify-end gap-2">
                      <SlidingTabs
                        size="xs"
                        tone="invert"
                        layoutGroup="dash-cf-range"
                        value={cashRange}
                        onChange={setCashRange}
                        options={CASH_RANGES}
                      />
                    </div>

                    <div className="mb-3 grid grid-cols-3 gap-3 border-y border-border/70 py-3">
                      <Stat
                        icon={ArrowDownLeft}
                        label="In"
                        value={mask(compactMoney(cashTotals.inVal))}
                        tone="pos"
                      />
                      <Stat
                        icon={ArrowUpRight}
                        label="Out"
                        value={mask(compactMoney(cashTotals.outVal))}
                        tone="neg"
                      />
                      <Stat
                        icon={Activity}
                        label="Net"
                        value={mask(
                          compactMoney(cashTotals.netVal, "USD", true),
                        )}
                        tone={cashTotals.netVal >= 0 ? "pos" : "neg"}
                      />
                    </div>
                  </div>

                  <Suspense
                    fallback={<SkeletonCard lines={3} className="h-[224px]" />}
                  >
                    <LazyTrendChartCanvas
                      mode={cashMode}
                      data={chartRows}
                      primaryKey="primary"
                      primaryName={primaryLabel}
                      secondaryKey="secondary"
                      secondaryName={secondaryLabel}
                      gradientId={`dash-cf-${cashLens}`}
                      isNetMetric={cashLens === "net"}
                      hideSecondary={cashLens !== "flow"}
                    />
                  </Suspense>
                </Glass>
              </div>
            ),
          },
          {
            id: "recentActivity",
            title: "Recent Activity",
            defaultSpan: 5,
            render: () => (
              <Glass className="flex h-full flex-col justify-between">
                <div>
                  <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-accent-blue">
                        <Clock className="h-4 w-4" />
                      </span>
                      <h2 className="truncate font-display text-base font-semibold leading-tight tracking-[-0.025em]">
                        Recent Activity
                      </h2>
                    </div>
                    <SlidingTabs
                      stretch
                      size="xs"
                      layoutGroup="dash-feed-scope"
                      className="w-full sm:w-auto"
                      value={feedScope}
                      onChange={(next) => {
                        setFeedScope(next);
                        setFeedExpanded(false);
                      }}
                      options={[
                        { id: "all", label: "All" },
                        { id: "Studio", label: "Studio" },
                        { id: "Personal", label: "Personal" },
                        { id: "Work", label: "Work" },
                      ]}
                    />
                  </div>

                  {visibleFeed.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No activity logged under {feedScope} yet.
                    </p>
                  ) : (
                    <StaggerList>
                      <ul className="divide-y divide-border/70">
                        {visibleFeed.map((item, idx) => {
                          const Icon = item.expense
                            ? expenseItemIcon(item.expense)
                            : item.income
                              ? incomeSourceIcon(item.income.source)
                              : item.studioIncome
                                ? Briefcase
                                : item.invoiceId
                                  ? Briefcase
                                  : CheckCircle2;

                          return (
                            <li key={item.id}>
                              <StaggerItem index={idx}>
                                <SwipeRow
                                  onEdit={
                                    item.expense ||
                                    item.income ||
                                    item.studioIncome ||
                                    item.workTask
                                      ? () => openFeedItem(item)
                                      : undefined
                                  }
                                  onDuplicate={
                                    item.expense ||
                                    item.income ||
                                    item.studioIncome ||
                                    item.workTask
                                      ? () => duplicateFeedItem(item)
                                      : undefined
                                  }
                                  onDelete={
                                    item.invoiceId
                                      ? undefined
                                      : () => deleteFeedItem(item)
                                  }
                                >
                                  <button
                                    type="button"
                                    onClick={() => openFeedItem(item)}
                                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-1.5 py-2.5 text-left transition-colors hover:bg-muted/60"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        className={cn(
                                          "grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-muted/80",
                                          item.direction === "in" &&
                                            "text-positive",
                                          item.direction === "out" &&
                                            "text-destructive",
                                          !item.direction && "text-accent-blue",
                                        )}
                                      >
                                        <Icon className="h-4 w-4" />
                                      </span>
                                      <div className="min-w-0">
                                        <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                                          {item.title}
                                        </p>
                                        <p className="truncate text-[0.7rem] text-muted-foreground">
                                          <span className="font-medium text-accent-blue">
                                            {item.scope}
                                          </span>{" "}
                                          · {item.sub} · {shortDate(item.date)}
                                        </p>
                                      </div>
                                    </div>
                                    {item.amount !== undefined ? (
                                      <span
                                        className={cn(
                                          "font-num shrink-0 text-xs font-bold sm:text-sm",
                                          item.direction === "in"
                                            ? "text-positive"
                                            : "text-destructive",
                                        )}
                                      >
                                        {hideBalances
                                          ? "••••"
                                          : money(item.amount, "USD", true)}
                                      </span>
                                    ) : item.badge ? (
                                      <Pill s={item.badge} />
                                    ) : null}
                                  </button>
                                </SwipeRow>
                              </StaggerItem>
                            </li>
                          );
                        })}
                      </ul>
                    </StaggerList>
                  )}
                </div>

                {filteredFeed.length > 8 && (
                  <div className="mt-3 flex justify-center border-t border-border/60 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setFeedExpanded((v) => !v)}
                      className="text-xs font-medium text-accent-blue hover:underline"
                    >
                      {feedExpanded
                        ? "Show less"
                        : `Show more (${filteredFeed.length - 8} more)`}
                    </button>
                  </div>
                )}
              </Glass>
            ),
          },
          {
            id: "moneyFlow",
            title: "Money Flow River",
            defaultSpan: 12,
            render: () => (
              <Suspense
                fallback={<SkeletonCard lines={4} className="h-[320px]" />}
              >
                <LazyMoneyFlowSankeyCard
                  db={db}
                  accountScope="all"
                  anchorMonth={month}
                  hideBalances={hideBalances}
                  onSelectCategory={(account, category) =>
                    setInspectedCategory({ account, category })
                  }
                  onQuickLog={(kind) =>
                    kind === "income" ? openNewIncome() : openNewExpense()
                  }
                  layoutIdPrefix="dash-money-flow"
                />
              </Suspense>
            ),
          },
          {
            id: "aiBrief",
            title: "Central AI Brief",
            defaultSpan: 12,
            render: () => (
              <Suspense
                fallback={<SkeletonCard lines={4} className="h-[340px]" />}
              >
                <LazyCentralAiBrief
                  db={db}
                  hideBalances={hideBalances}
                  onInspectCategory={(cat) =>
                    setInspectedCategory({ account: "Personal", category: cat })
                  }
                />
              </Suspense>
            ),
          },
          {
            id: "projectHealth",
            title: "Project Health",
            defaultSpan: 12,
            render: () => (
              <Glass className="h-full">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-accent-blue">
                      <FolderKanban className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-base font-semibold leading-tight tracking-[-0.025em]">
                        Project Health
                      </h2>
                      <p className="truncate text-[0.7rem] text-muted-foreground">
                        Status derived from active project deadlines
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setHealthFilter("all");
                        setHealthExpanded(false);
                      }}
                      className={cn(
                        "font-num inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        healthFilter === "all"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                      )}
                    >
                      <span>All</span>
                      <span>{healthCounts.all}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHealthFilter("healthy");
                        setHealthExpanded(false);
                      }}
                      className={cn(
                        "font-num inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        healthFilter === "healthy"
                          ? "border-positive/55 bg-positive/20 text-positive"
                          : "border-border bg-card text-muted-foreground hover:border-positive/40 hover:text-positive",
                      )}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-positive" />
                      <span>Healthy</span>
                      <span>{healthCounts.healthy}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHealthFilter("at-risk");
                        setHealthExpanded(false);
                      }}
                      className={cn(
                        "font-num inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        healthFilter === "at-risk"
                          ? "border-warning/55 bg-warning/20 text-warning"
                          : "border-border bg-card text-muted-foreground hover:border-warning/40 hover:text-warning",
                      )}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
                      <span>At risk</span>
                      <span>{healthCounts["at-risk"]}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHealthFilter("delayed");
                        setHealthExpanded(false);
                      }}
                      className={cn(
                        "font-num inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        healthFilter === "delayed"
                          ? "border-destructive/55 bg-destructive/20 text-destructive"
                          : "border-border bg-card text-muted-foreground hover:border-destructive/40 hover:text-destructive",
                      )}
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                      <span>Delayed</span>
                      <span>{healthCounts.delayed}</span>
                    </button>
                    <Link
                      to="/projects"
                      className="ios-tap ml-1 inline-flex min-h-[36px] items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-accent-blue hover:bg-surface-2"
                    >
                      Projects <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>

                {visibleHealthRows.length === 0 ? (
                  <p className="rounded-lg border border-border bg-muted/40 py-6 text-center text-xs text-muted-foreground">
                    No projects in{" "}
                    {healthFilter === "all" ? "your pipeline" : healthFilter}.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleHealthRows.map(
                      ({ project, clientName, health }) => (
                        <Link
                          key={project.id}
                          to="/projects"
                          className="ios-card-tap flex items-center justify-between gap-3 rounded-lg border border-border bg-secondary/40 p-3 hover:border-primary/50 hover:bg-secondary/75"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-num shrink-0 text-[0.68rem] text-muted-foreground">
                                {project.code}
                              </span>
                              <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                                {project.name || "Untitled project"}
                              </p>
                            </div>
                            <p className="mt-0.5 truncate text-[0.7rem] text-muted-foreground">
                              {clientName} ·{" "}
                              {project.due
                                ? `Due ${shortDate(project.due)}`
                                : "No due date"}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Pill s={health.label} />
                            <span
                              className={cn(
                                "font-num text-[0.68rem] font-medium",
                                health.status === "delayed"
                                  ? "text-destructive"
                                  : health.status === "at-risk"
                                    ? "text-warning"
                                    : "text-muted-foreground",
                              )}
                            >
                              {health.reason}
                            </span>
                          </div>
                        </Link>
                      ),
                    )}
                  </div>
                )}

                {filteredHealthRows.length > 6 && (
                  <div className="mt-3 flex justify-end border-t border-border/60 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setHealthExpanded((v) => !v)}
                      className="text-xs font-medium text-accent-blue hover:underline"
                    >
                      {healthExpanded
                        ? "Show fewer projects"
                        : `Show all ${filteredHealthRows.length} projects`}
                    </button>
                  </div>
                )}
              </Glass>
            ),
          },
          {
            id: "calendar",
            title: "Schedule & Holidays Calendar",
            defaultSpan: 12,
            render: () => (
              <Suspense
                fallback={<SkeletonCard lines={5} className="h-[360px]" />}
              >
                <LazyDashboardCalendarCard db={db} />
              </Suspense>
            ),
          },
          ...(showcaseWithMedia.length > 0
            ? [
                {
                  id: "portfolioShowcase",
                  title: "Portfolio Showcase",
                  defaultSpan: 12 as const,
                  render: () => (
                    <Glass className="h-full">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ImageIcon className="h-4 w-4 text-accent-blue" />
                          <h2 className="font-display text-base font-semibold tracking-[-0.025em]">
                            Portfolio Showcase
                          </h2>
                          <span className="font-num text-xs text-muted-foreground">
                            · {output.mediaCount} mockups
                          </span>
                        </div>
                        <Link
                          to="/work"
                          className="text-xs font-semibold text-accent-blue hover:underline"
                        >
                          Open Portfolio →
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {showcaseWithMedia.map((it) => {
                          const img = it.media.find(
                            (m) => m.kind === "image" && m.dataUrl,
                          );
                          return (
                            <Link
                              key={it.id}
                              to="/work"
                              className="ios-card-tap group overflow-hidden rounded-xl border border-border/80 bg-muted/35 hover:border-primary/45"
                            >
                              <div className="aspect-[16/10] bg-muted/70 p-2 light:bg-[#efece6]">
                                {img?.dataUrl && (
                                  <img
                                    src={img.dataUrl}
                                    alt={it.title}
                                    className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                                  />
                                )}
                              </div>
                              <div className="p-2.5">
                                <p className="truncate text-xs font-semibold text-foreground">
                                  {it.title}
                                </p>
                                <p className="truncate text-[0.68rem] text-muted-foreground">
                                  {it.projectGroup} · {it.designType}
                                </p>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </Glass>
                  ),
                },
              ]
            : []),
        ];

        return (
          <EditableBentoGrid
            pageKey="home-dashboard"
            widgets={homeWidgets}
            editing={editingLayout}
            onToggleEditing={() => setEditingLayout((v) => !v)}
            onDoneEditing={() => setEditingLayout(false)}
          />
        );
      })()}

      {/* Category Inspector Drawer with Interactive Timeline */}
      {inspectedCategory ? (
        <Suspense fallback={null}>
          <LazyCategoryInspectorDrawer
            db={db}
            account={inspectedCategory.account}
            category={inspectedCategory.category}
            month={month}
            onClose={() => setInspectedCategory(null)}
            onAddExpense={(acc, cat) => {
              setInspectedCategory(null);
              setExpenseDraft({
                id: uid(),
                date: today(),
                projectId: "",
                category: cat,
                vendor: "Debit",
                description: "",
                amount: 0,
                currency: "USD",
                receipt: "",
                account: acc,
              });
            }}
            onEditExpense={(exp) => {
              setInspectedCategory(null);
              setExpenseDraft(exp);
            }}
          />
        </Suspense>
      ) : null}

      {/* Fast-Tap Personal Expense Drawer */}
      {expenseDraft ? (
        <Suspense fallback={null}>
          <LazyQuickExpenseDrawer
            item={expenseDraft}
            onClose={() => setExpenseDraft(null)}
            onSave={(v) => {
              const acc = expenseAccount(v);
              setDB((d) => ({
                ...d,
                expenses: upsert(d.expenses, { ...v, account: acc }),
              }));
              toast.success(`${acc} expense saved.`);
            }}
            onDelete={
              db.expenses.some((e) => e.id === expenseDraft.id)
                ? (v) => {
                    const removed = db.expenses.find((e) => e.id === v.id) ?? v;
                    setDB((d) => ({
                      ...d,
                      expenses: d.expenses.filter((x) => x.id !== removed.id),
                    }));
                    showUndoToast("Expense deleted", () =>
                      setDB((d) => ({
                        ...d,
                        expenses: upsert(d.expenses, removed),
                      })),
                    );
                  }
                : undefined
            }
          />
        </Suspense>
      ) : null}

      {/* Fast-Tap Personal Income Drawer */}
      {incomeDraft ? (
        <Suspense fallback={null}>
          <LazyQuickIncomeDrawer
            item={incomeDraft}
            onClose={() => setIncomeDraft(null)}
            onSave={(v) => {
              setDB((d) => ({
                ...d,
                personalIncome: upsert(d.personalIncome ?? [], v),
              }));
              toast.success("Personal income recorded.");
            }}
            onDelete={
              (db.personalIncome ?? []).some((i) => i.id === incomeDraft.id)
                ? (v) => {
                    const removed =
                      (db.personalIncome ?? []).find((i) => i.id === v.id) ?? v;
                    setDB((d) => ({
                      ...d,
                      personalIncome: (d.personalIncome ?? []).filter(
                        (x) => x.id !== removed.id,
                      ),
                    }));
                    showUndoToast("Income entry deleted", () =>
                      setDB((d) => ({
                        ...d,
                        personalIncome: upsert(d.personalIncome ?? [], removed),
                      })),
                    );
                  }
                : undefined
            }
          />
        </Suspense>
      ) : null}

      {/* Unmatched Studio Income Drawer */}
      {studioIncomeDraft ? (
        <Suspense fallback={null}>
          <LazyQuickStudioIncomeDrawer
            item={studioIncomeDraft}
            onClose={() => setStudioIncomeDraft(null)}
            onSave={(v) => {
              setDB((d) => updateStudioIncome(d, v));
              toast.success("Studio income recorded.");
            }}
            onDelete={
              (db.studioIncome ?? []).some((i) => i.id === studioIncomeDraft.id)
                ? (v) => {
                    const removed =
                      (db.studioIncome ?? []).find((i) => i.id === v.id) ?? v;
                    setDB((d) => ({
                      ...d,
                      studioIncome: (d.studioIncome ?? []).filter(
                        (x) => x.id !== removed.id,
                      ),
                    }));
                    showUndoToast("Studio income entry deleted", () =>
                      setDB((d) => ({
                        ...d,
                        studioIncome: upsert(d.studioIncome ?? [], removed),
                      })),
                    );
                  }
                : undefined
            }
          />
        </Suspense>
      ) : null}

      {/* Client Payment Editor Drawer */}
      {paymentDraft
        ? (() => {
            const inv = db.invoices.find(
              (i) => i.id === paymentDraft.invoiceId,
            );
            const client = db.clients.find((c) => c.id === inv?.clientId);
            const invTotal = inv ? invoiceView(inv, db).total : 0;
            const otherPaid = inv
              ? db.payments
                  .filter(
                    (p) => p.invoiceId === inv.id && p.id !== paymentDraft.id,
                  )
                  .reduce((s, p) => s + p.amount, 0)
              : 0;
            return (
              <Suspense fallback={null}>
                <LazyPaymentEditorDrawer
                  payment={paymentDraft}
                  invoice={inv}
                  clientName={client?.name}
                  invoiceTotal={invTotal}
                  remainingWithoutSelf={
                    inv ? Math.max(0, invTotal - otherPaid) : 0
                  }
                  isExisting
                  onClose={() => setPaymentDraft(null)}
                  onSave={(nextPay) => {
                    try {
                      setDB((d) => updatePayment(d, nextPay));
                      toast.success("Payment & Studio Income updated.");
                    } catch (err) {
                      toast.error(
                        err instanceof Error
                          ? err.message
                          : "Unable to update payment.",
                      );
                    }
                  }}
                  onDelete={(removed) => {
                    setDB((d) => deletePayment(d, removed.id));
                    showUndoToast("Client payment deleted", () =>
                      setDB((d) => restorePayment(d, removed)),
                    );
                  }}
                />
              </Suspense>
            );
          })()
        : null}

      {/* Work Task & Portfolio Drawer */}
      <SlideDrawer
        open={Boolean(workTaskDraft)}
        onClose={() => setWorkTaskDraft(null)}
        title={
          workTaskDraft?.featured
            ? "Add Portfolio Work & Mockup"
            : "New Work Task"
        }
        subtitle="DBG · Connexion · OCIC · Portfolio"
        widthClass="max-w-lg"
      >
        {workTaskDraft && (
          <form
            className="grid grid-cols-2 gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!workTaskDraft.title.trim()) {
                toast.error("Enter a task or project title.");
                return;
              }
              const normalizedStage = normalizeWorkStage(workTaskDraft.status);
              const cleaned: WorkTask = {
                ...workTaskDraft,
                status: normalizedStage,
                company:
                  (workTaskDraft.projectName || workTaskDraft.company).trim() ||
                  "General",
                projectName:
                  (workTaskDraft.projectName || workTaskDraft.company).trim() ||
                  "General",
                artworkCount: Math.max(
                  1,
                  Number(workTaskDraft.artworkCount) || 1,
                ),
                completedDate:
                  normalizedStage === "Completed"
                    ? workTaskDraft.completedDate ||
                      workTaskDraft.dueDate ||
                      today()
                    : workTaskDraft.completedDate,
              };
              setDB((d) => ({
                ...d,
                workTasks: upsert(d.workTasks ?? [], cleaned),
              }));
              toast.success(`Saved "${cleaned.title}" to Work & Portfolio.`);
              setWorkTaskDraft(null);
            }}
          >
            <F label="Design title" className="col-span-2">
              <input
                className="field"
                placeholder="e.g. Connexion Launch Key Visual"
                value={workTaskDraft.title}
                onChange={(e) =>
                  setWorkTaskDraft({ ...workTaskDraft, title: e.target.value })
                }
                required
              />
            </F>

            <F label="Project / Company" className="col-span-2">
              <div className="flex flex-wrap gap-1.5 pb-1.5">
                {projectNames.map((name) => {
                  const active =
                    (workTaskDraft.projectName || workTaskDraft.company) ===
                    name;
                  const meta = workProjectMeta(name);
                  const ProjIcon = meta.icon;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() =>
                        setWorkTaskDraft({
                          ...workTaskDraft,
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
                className="field text-xs"
                placeholder="Or type custom project name…"
                value={workTaskDraft.projectName ?? ""}
                onChange={(e) =>
                  setWorkTaskDraft({
                    ...workTaskDraft,
                    projectName: e.target.value,
                    company: e.target.value,
                  })
                }
              />
            </F>

            <div className="col-span-2 space-y-2 rounded-xl border border-border bg-muted/35 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="label-mono">1-tap workflow stage</span>
                <button
                  type="button"
                  onClick={() =>
                    setWorkTaskDraft({
                      ...workTaskDraft,
                      conceptOnly: !workTaskDraft.conceptOnly,
                    })
                  }
                  className={cn(
                    "inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[0.7rem] font-semibold transition-colors",
                    workTaskDraft.conceptOnly
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Check
                    className={cn(
                      "h-3 w-3",
                      workTaskDraft.conceptOnly ? "opacity-100" : "opacity-35",
                    )}
                  />
                  <span>Concept only (skip production)</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WORK_PIPELINE_STAGES.map((stage) => {
                  const active =
                    normalizeWorkStage(workTaskDraft.status) === stage;
                  const skipped =
                    Boolean(workTaskDraft.conceptOnly) &&
                    stage === "Production";
                  return (
                    <button
                      key={stage}
                      type="button"
                      disabled={skipped}
                      onClick={() =>
                        setWorkTaskDraft({
                          ...workTaskDraft,
                          status: stage,
                          completedDate:
                            stage === "Completed"
                              ? workTaskDraft.completedDate || today()
                              : workTaskDraft.completedDate,
                        })
                      }
                      className={cn(
                        "inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : skipped
                            ? "cursor-not-allowed border-border/50 bg-muted/30 text-muted-foreground/45 line-through"
                            : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {stage === "Completed" && (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>{stage}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <F label="Design discipline" className="col-span-2">
              <Sel
                value={workTaskDraft.designType}
                onChange={(v) =>
                  setWorkTaskDraft({ ...workTaskDraft, designType: v })
                }
                options={[...DESIGN_TYPES]}
              />
            </F>

            <F label="Artworks (pcs)" className="col-span-1">
              <input
                type="number"
                min={1}
                className="field font-num"
                value={workTaskDraft.artworkCount}
                onChange={(e) =>
                  setWorkTaskDraft({
                    ...workTaskDraft,
                    artworkCount: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </F>

            <F label="Date" className="col-span-1">
              <input
                type="date"
                className="field font-num"
                value={
                  normalizeWorkStage(workTaskDraft.status) === "Completed"
                    ? workTaskDraft.completedDate || workTaskDraft.dueDate
                    : workTaskDraft.dueDate
                }
                onChange={(e) =>
                  setWorkTaskDraft({
                    ...workTaskDraft,
                    dueDate: e.target.value,
                    completedDate:
                      normalizeWorkStage(workTaskDraft.status) === "Completed"
                        ? e.target.value
                        : workTaskDraft.completedDate,
                  })
                }
              />
            </F>

            <div className="col-span-2 space-y-1.5">
              <span className="label-mono">
                Design mockups &amp; files (PNG / JPEG / PDF / AI / CAD or
                Ctrl+V)
              </span>
              <Suspense fallback={<SkeletonCard lines={2} />}>
                <LazyDesignMediaUploader
                  media={workTaskDraft.media}
                  onChange={(media) =>
                    setWorkTaskDraft({ ...workTaskDraft, media })
                  }
                />
              </Suspense>
            </div>

            <div className="col-span-2 mt-2 flex justify-between gap-2 border-t border-border/70 pt-3">
              <Btn
                type="button"
                onClick={() => {
                  setWorkTaskDraft(null);
                  navigate({ to: "/work" });
                }}
              >
                Open Work page
              </Btn>
              <div className="flex gap-2">
                <Btn type="button" onClick={() => setWorkTaskDraft(null)}>
                  Cancel
                </Btn>
                <Btn type="submit" variant="gold">
                  Save to Work
                </Btn>
              </div>
            </div>
          </form>
        )}
      </SlideDrawer>
    </>
  );
}
