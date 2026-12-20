import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  Eye,
  EyeOff,
  Layers,
  PiggyBank,
  Plus,
  Search,
  Sparkles,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { SkeletonCard } from "@/components/rv/Skeletons";
import { VirtualList } from "@/components/rv/VirtualList";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { parseQuickCommand } from "@/lib/ai-central-engine";
import { showUndoToast } from "@/lib/undo";
import {
  Btn,
  Empty,
  Glass,
  PageHeader,
  SlidingTabs,
  Stat,
} from "@/components/rv/ui";
import { upsert } from "@/components/rv/Crud";
import {
  AnimatedNumber,
  BudgetShelf,
  CategoryInspectorDrawer,
  GoalPlannerDrawer,
  GoalRingCard,
  categoryIcon,
  expenseItemIcon,
  incomeSourceIcon,
} from "@/components/rv/FinanceVisuals";
import {
  BreakdownPieCard,
  CHART_LENS_OPTIONS,
  CardSpendingChartCard,
  ChartModeCycleButton,
  PeriodBarPulseCard,
  SparklineWithDates,
  TrendChartCanvas,
  type ChartLens,
  type ChartMode,
} from "@/components/rv/LazyCharts";
import {
  EditLayoutButton,
  EditableBentoGrid,
  type BentoWidgetDef,
} from "@/components/rv/BentoGrid";
import { MonthPicker } from "@/components/rv/MonthPicker";
import {
  MonthlyGroupHeader,
  MonthlyLedgerToolbar,
} from "@/components/rv/MonthlyLedgerControls";
const LazyCentralAiBrief = lazy(() =>
  import("@/components/rv/CentralAiBrief").then((m) => ({
    default: m.CentralAiBrief,
  })),
);
import {
  FinanceAnalyticsPanel,
  TraceNumbersDrawer,
  type TraceViewPayload,
} from "@/components/rv/FinanceAnalyticsPanel";
import {
  TransferDrawer,
  makeDefaultTransfer,
} from "@/components/rv/TransferDrawer";

const LazyMoneyFlowSankeyCard = lazy(() =>
  import("@/components/rv/MoneyFlowSankey").then((m) => ({
    default: m.MoneyFlowSankeyCard,
  })),
);
import { PaymentEditorDrawer } from "@/components/rv/PaymentEditorDrawer";
import {
  QuickExpenseDrawer,
  QuickIncomeDrawer,
  QuickStudioIncomeDrawer,
} from "@/components/rv/QuickTxDrawer";
import { WorkspaceBalanceCard } from "@/components/rv/WorkspaceBalanceCard";
import {
  WorkflowComponentBoundary,
  WorkflowRouteError,
} from "@/components/rv/WorkflowErrorBoundary";
import {
  buildScopeSummaryTrace,
  type FinanceScope,
} from "@/lib/finance-engine";
import { useRememberedFilter, useUIStore } from "@/lib/ui-store";
import {
  EXPENSE_CATEGORIES,
  PERSONAL_CATEGORIES,
  PERSONAL_INCOME_SOURCES,
  cashFlowSeries,
  categoryTotals,
  collectLedgerMonths,
  compactMoney,
  deletePayment,
  expenseAccount,
  formatMonthShort,
  goalAccount,
  groupLedgerRowsByMonth,
  invoiceView,
  isInvoice,
  isLinkedPaymentStudioIncome,
  money,
  periodBreakdownBars,
  personalCategoryTotals,
  personalIncomeSourceTotals,
  personalIncomeTotal,
  personalSeries,
  recordToUSD,
  resolveExpenseSubCategory,
  restorePayment,
  safeKhrRate,
  saveExpense,
  setDB,
  shortDate,
  stampFxSnapshot,
  today,
  uid,
  updatePayment,
  updateStudioIncome,
  useDB,
  workspaceBalances,
  type Account,
  type AccountTransfer,
  type CashRange,
  type Currency,
  type Expense,
  type Goal,
  type Payment,
  type PersonalIncome,
  type PersonalRange,
  type StudioIncome,
} from "@/lib/store";
import { cn } from "@/lib/utils";

const RECENT_ROWS = 6;

export const Route = createFileRoute("/personal")({
  head: () => ({
    meta: [
      { title: "Personal Money · Income & Spending" },
      {
        name: "description",
        content:
          "Personal income, daily spending, debit vs credit card tracking, budget jars, and saving goals.",
      },
      { property: "og:title", content: "Personal Money · Income & Spending" },
      {
        property: "og:description",
        content:
          "Personal income, daily spending, debit vs credit card tracking, budget jars, and saving goals.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PersonalPage,
  errorComponent: WorkflowRouteError,
});

const PERSONAL_RANGES: { id: PersonalRange; label: string; desc: string }[] = [
  { id: "today", label: "Today", desc: "today" },
  { id: "week", label: "1W", desc: "last 7 days" },
  { id: "1m", label: "1M", desc: "this month" },
  { id: "6m", label: "6M", desc: "last 6 months" },
  { id: "12m", label: "12M", desc: "last 12 months" },
];

type LedgerView = "all" | "spending" | "income";
type CombinedPersFilter =
  | "all"
  | "studio"
  | "personal"
  | "transfer"
  | "income"
  | "expense";
const PERSONAL_RANGE_IDS: readonly PersonalRange[] = [
  "today",
  "week",
  "1m",
  "6m",
  "12m",
];
const STUDIO_RANGE_IDS: readonly CashRange[] = [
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
const LEDGER_VIEWS: readonly LedgerView[] = ["all", "spending", "income"];
const COMBINED_FILTERS: readonly CombinedPersFilter[] = [
  "all",
  "studio",
  "personal",
  "transfer",
  "income",
  "expense",
];
const BOOL_FLAGS: readonly ("0" | "1")[] = ["0", "1"];

function PersonalPage() {
  const db = useDB((d) => d);
  const location = useLocation();
  const r = safeKhrRate(db.settings.khrRate);
  const globalScope = useUIStore((s) => s.scope);
  const setGlobalScope = useUIStore((s) => s.setScope);
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const togglePrivacyHidden = useUIStore((s) => s.togglePrivacyHidden);

  useEffect(() => {
    const rawSearch =
      typeof location.searchStr === "string"
        ? location.searchStr
        : typeof window !== "undefined"
          ? window.location.search
          : "";
    const params = new URLSearchParams(rawSearch);
    const s = params.get("scope")?.toLowerCase();
    if (s === "studio") setGlobalScope("Studio");
    else if (s === "personal") setGlobalScope("Personal");
    else if (s === "all" || s === "combined") setGlobalScope("All");
  }, [location.searchStr, setGlobalScope]);

  const moneyScope: FinanceScope =
    globalScope === "Personal"
      ? "Personal"
      : globalScope === "Studio"
        ? "Studio"
        : "Combined";
  const setMoneyScope = useCallback(
    (next: FinanceScope) => {
      setGlobalScope(next === "Combined" ? "All" : next);
    },
    [setGlobalScope],
  );

  const maskMoney = useCallback(
    (n: number, cur: Currency = "USD", signed = false) =>
      privacyHidden ? "••••" : money(n, cur, signed),
    [privacyHidden],
  );
  const maskCompact = useCallback(
    (n: number, cur: Currency = "USD", signed = false) =>
      privacyHidden ? "••••" : compactMoney(n, cur, signed),
    [privacyHidden],
  );

  const [personalRange, setPersonalRange] = useRememberedFilter<PersonalRange>(
    "pers.range",
    "today",
    PERSONAL_RANGE_IDS,
  );
  const [studioRange, setStudioRange] = useRememberedFilter<CashRange>(
    "pers.studioRange",
    "12m",
    STUDIO_RANGE_IDS,
  );
  const [chartMode, setChartMode] = useRememberedFilter<ChartMode>(
    "pers.chartMode",
    "area",
    CHART_MODES,
  );
  const [chartLens, setChartLens] = useRememberedFilter<ChartLens>(
    "pers.chartLens",
    "flow",
    CHART_LENSES,
  );
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [ledgerView, setLedgerView] = useRememberedFilter<LedgerView>(
    "pers.ledgerView",
    "all",
    LEDGER_VIEWS,
  );
  const [ledgerMonth, setLedgerMonth] = useRememberedFilter<string>(
    "pers.ledgerMonth",
    "all",
  );
  const [groupByMonthFlag, setGroupByMonthFlag] = useRememberedFilter<
    "0" | "1"
  >("pers.groupByMonth", "1", BOOL_FLAGS);
  const groupByMonth = groupByMonthFlag === "1";
  const setGroupByMonth = useCallback(
    (next: boolean | ((g: boolean) => boolean)) => {
      const resolved = typeof next === "function" ? next(groupByMonth) : next;
      setGroupByMonthFlag(resolved ? "1" : "0");
    },
    [groupByMonth, setGroupByMonthFlag],
  );
  const [catFilter, setCatFilter] = useRememberedFilter<string>(
    "pers.catFilter",
    "All",
  );
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 180);
  const [quickText, setQuickText] = useState("");
  const [visibleCount, setVisibleCount] = useState(RECENT_ROWS);
  const [studioVisibleCount, setStudioVisibleCount] = useState(RECENT_ROWS);
  const [combinedVisibleCount, setCombinedVisibleCount] = useState(RECENT_ROWS);
  const [combinedFilter, setCombinedFilter] =
    useRememberedFilter<CombinedPersFilter>(
      "pers.combinedFilter",
      "all",
      COMBINED_FILTERS,
    );
  const [combinedQuery, setCombinedQuery] = useState("");
  const debouncedCombinedQuery = useDebouncedValue(combinedQuery, 180);
  const [editingLayout, setEditingLayout] = useState(false);
  const [inspectedCategory, setInspectedCategory] = useState<{
    account: Account;
    category: string;
  } | null>(null);
  const [expenseDraft, setExpenseDraft] = useState<Expense | null>(null);
  const [incomeDraft, setIncomeDraft] = useState<PersonalIncome | null>(null);
  const [studioIncomeDraft, setStudioIncomeDraft] =
    useState<StudioIncome | null>(null);
  const [paymentDraft, setPaymentDraft] = useState<Payment | null>(null);
  const [goalDraft, setGoalDraft] = useState<Goal | null>(null);
  const [transferDraft, setTransferDraft] = useState<AccountTransfer | null>(
    null,
  );
  const [tracePayload, setTracePayload] = useState<TraceViewPayload | null>(
    null,
  );

  const parsedQuick = useMemo(() => {
    if (!quickText.trim()) return null;
    const p = parseQuickCommand(quickText, db);
    return p && (p.kind === "expense" || p.kind === "income") ? p : null;
  }, [quickText, db]);

  const submitQuickPersonal = useCallback(() => {
    if (!parsedQuick) return;
    if (parsedQuick.kind === "expense") {
      const id = uid();
      const d = parsedQuick.data;
      const item: Expense = stampFxSnapshot(
        {
          id,
          date: d.date,
          projectId: "",
          category: d.category,
          subCategory: d.subCategory,
          vendor: d.vendor,
          description: d.description,
          amount: d.amount,
          currency: d.currency,
          receipt: "",
          account: "Personal",
        },
        safeKhrRate(db.settings.khrRate),
        false,
      );
      setDB((prev) => ({ ...prev, expenses: [item, ...prev.expenses] }));
      setQuickText("");
      toast.success(
        `Logged ${money(-item.amount, item.currency)} · ${item.category}`,
        {
          action: {
            label: "Undo",
            onClick: () =>
              setDB((prev) => ({
                ...prev,
                expenses: prev.expenses.filter((x) => x.id !== id),
              })),
          },
        },
      );
      return;
    }
    const id = uid();
    const d = parsedQuick.data;
    const inc: PersonalIncome = stampFxSnapshot(
      {
        id,
        date: d.date,
        source: d.source,
        accountMethod: d.accountMethod,
        description: d.description,
        amount: d.amount,
        currency: d.currency,
      },
      safeKhrRate(db.settings.khrRate),
      false,
    );
    setDB((prev) => ({
      ...prev,
      personalIncome: [inc, ...(prev.personalIncome ?? [])],
    }));
    setQuickText("");
    toast.success(
      `Logged +${money(inc.amount, inc.currency)} · ${inc.source}`,
      {
        action: {
          label: "Undo",
          onClick: () =>
            setDB((prev) => ({
              ...prev,
              personalIncome: (prev.personalIncome ?? []).filter(
                (x) => x.id !== id,
              ),
            })),
        },
      },
    );
  }, [parsedQuick, db.settings.khrRate]);

  const monthLabel = new Date(month + "-01T00:00:00Z").toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );

  const pPts = useMemo(
    () => personalSeries(db, personalRange, month),
    [db, personalRange, month],
  );
  const pAgg = useMemo(
    () => personalCategoryTotals(db, personalRange, month),
    [db, personalRange, month],
  );
  const incAgg = useMemo(
    () => personalIncomeSourceTotals(db, personalRange, month),
    [db, personalRange, month],
  );

  const personalInRangeTotal = useMemo(
    () => pPts.reduce((s, x) => s + x.personalIn, 0),
    [pPts],
  );
  const personalOutRangeTotal = useMemo(
    () => pPts.reduce((s, x) => s + x.personalOut, 0),
    [pPts],
  );
  const personalNetRange = personalInRangeTotal - personalOutRangeTotal;
  const personalAvgSpend = personalOutRangeTotal / pAgg.monthsCount;

  const personalInThisMonth = useMemo(
    () => personalIncomeTotal(db, month),
    [db, month],
  );
  const personalGoals = useMemo(
    () => db.goals.filter((g) => goalAccount(g) === "Personal"),
    [db.goals],
  );
  const personalSavedTotal = personalGoals.reduce((s, g) => s + g.current, 0);
  const personalTargetTotal = personalGoals.reduce((s, g) => s + g.target, 0);

  const chartData = useMemo(() => {
    let runNet = 0;
    return pPts.map((x) => {
      runNet += x.personalIn - x.personalOut;
      return {
        ...x,
        sparkValue: personalInRangeTotal > 0 ? runNet : x.personalOut,
      };
    });
  }, [pPts, personalInRangeTotal]);

  const breakdownBars = useMemo(
    () =>
      periodBreakdownBars(
        db,
        "Personal",
        personalRange,
        month,
        chartLens === "method" ? "method" : "category",
        "spending",
      ),
    [db, personalRange, month, chartLens],
  );

  const openNewExpense = useCallback(
    (category?: string, targetAccount: Account = "Personal") => {
      const catList =
        targetAccount === "Studio" ? EXPENSE_CATEGORIES : PERSONAL_CATEGORIES;
      setExpenseDraft({
        id: uid(),
        date: today().startsWith(month) ? today() : pAgg.anchorDay,
        projectId: "",
        category:
          category && catList.includes(category)
            ? category
            : (catList[0] ?? (targetAccount === "Studio" ? "Other" : "Food")),
        vendor: targetAccount === "Studio" ? "Bank transfer" : "Debit",
        description: "",
        amount: 0,
        currency: "USD",
        receipt: "",
        account: targetAccount,
      });
    },
    [month, pAgg.anchorDay],
  );

  const openNewIncome = useCallback(
    (source?: string) => {
      setIncomeDraft({
        id: uid(),
        date: today().startsWith(month) ? today() : pAgg.anchorDay,
        source: source ?? "Salary",
        accountMethod: "Debit",
        description: "",
        amount: 0,
        currency: "USD",
      });
    },
    [month, pAgg.anchorDay],
  );

  const openNewStudioIncome = useCallback(() => {
    setStudioIncomeDraft({
      id: uid(),
      date: today().startsWith(month) ? today() : `${month}-01`,
      source: "Retainer",
      accountMethod: "Bank Transfer",
      method: "Bank Transfer",
      description: "",
      amount: 0,
      currency: "USD",
      reference: "",
    });
  }, [month]);

  const openNewGoal = (targetAccount: Account = "Personal") => {
    setGoalDraft({
      id: uid(),
      name: "",
      kind: "manual",
      target: targetAccount === "Studio" ? 5000 : 2000,
      current: 0,
      account: targetAccount,
      cadence: "monthly",
      contributionAmount: 100,
      targetDate: "",
      contributions: [],
    });
  };

  const openScopeTrace = useCallback(() => {
    const audit = buildScopeSummaryTrace(db, moneyScope);
    setTracePayload({
      title: `${moneyScope} Balance Audit`,
      subtitle: `Every transaction contributing to ${moneyScope.toLowerCase()} cash`,
      items: audit.items,
      summary: {
        inflowsUSD: audit.inflowsUSD,
        outflowsUSD: audit.outflowsUSD,
        netTransferDeltaUSD: audit.netTransferDeltaUSD,
        totalUSD: audit.liquidBalanceUSD,
      },
    });
  }, [db, moneyScope]);

  const balances = useMemo(() => workspaceBalances(db, month), [db, month]);
  const studioPts = useMemo(
    () => cashFlowSeries(db, studioRange, month),
    [db, studioRange, month],
  );
  const studioCats = useMemo(
    () => categoryTotals(db, "Studio", month),
    [db, month],
  );
  const studioCatsFallback = useMemo(
    () =>
      studioCats.length > 0 ? studioCats : categoryTotals(db, "Studio", ""),
    [db, studioCats],
  );
  const studioGoals = useMemo(
    () => db.goals.filter((g) => goalAccount(g) === "Studio"),
    [db.goals],
  );

  const studioLedgerRows = useMemo(() => {
    const invMap = new Map(db.invoices.map((i) => [i.id, i]));
    const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
    const rows: (
      | {
          kind: "payment";
          id: string;
          date: string;
          title: string;
          sub: string;
          usd: number;
          invoiceId: string;
          payment: Payment;
        }
      | {
          kind: "studioIncome";
          id: string;
          date: string;
          title: string;
          sub: string;
          usd: number;
          studioIncome: StudioIncome;
        }
      | {
          kind: "expense";
          id: string;
          date: string;
          title: string;
          sub: string;
          usd: number;
          rawAmount: number;
          currency: Currency;
          expense: Expense;
        }
    )[] = [
      ...db.payments
        .filter((p) => {
          const inv = invMap.get(p.invoiceId);
          return inv ? isInvoice(inv) : true;
        })
        .map((p) => {
          const inv = invMap.get(p.invoiceId);
          const cname = inv ? clientMap.get(inv.clientId) : undefined;
          return {
            kind: "payment" as const,
            id: `pay-${p.id}`,
            date: p.date,
            title: `${cname ?? "Client"} · ${inv?.no ?? "Invoice"}`,
            sub: `${p.method}${p.reference ? ` · ${p.reference}` : ""}`,
            usd: recordToUSD(p, r),
            invoiceId: p.invoiceId,
            payment: p,
          };
        }),
      ...(db.studioIncome ?? [])
        .filter(
          (si) =>
            !isLinkedPaymentStudioIncome(
              si,
              new Set(db.payments.map((p) => p.id)),
            ),
        )
        .map((si) => ({
          kind: "studioIncome" as const,
          id: `sinc-${si.id}`,
          date: si.date,
          title: si.description || si.source,
          sub: `${si.source} · ${si.method || si.accountMethod}`,
          usd: recordToUSD(si, r),
          studioIncome: si,
        })),
      ...db.expenses
        .filter((e) => expenseAccount(e) === "Studio")
        .map((e) => ({
          kind: "expense" as const,
          id: `exp-${e.id}`,
          date: e.date,
          title: e.description || e.vendor || e.category,
          sub: `${e.category} · ${resolveExpenseSubCategory(e)}${e.vendor ? ` · ${e.vendor}` : ""}`,
          usd: recordToUSD(e, r),
          rawAmount: e.amount,
          currency: e.currency,
          expense: e,
        })),
    ];

    const sq = debouncedQuery.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (ledgerMonth !== "all" && !row.date.startsWith(ledgerMonth)) {
          return false;
        }
        if (sq) {
          const hay = `${row.title} ${row.sub}`.toLowerCase();
          if (!hay.includes(sq)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    db.payments,
    db.studioIncome,
    db.expenses,
    db.invoices,
    db.clients,
    ledgerMonth,
    debouncedQuery,
    r,
  ]);

  const combinedLedgerRows = useMemo(() => {
    const invMap = new Map(db.invoices.map((i) => [i.id, i]));
    const clientMap = new Map(db.clients.map((c) => [c.id, c.name]));
    const rows: {
      id: string;
      date: string;
      scope: "Studio" | "Personal" | "Transfer";
      direction: "income" | "expense" | "transfer";
      title: string;
      sub: string;
      usd: number;
      expense?: Expense;
      personalIncome?: PersonalIncome;
      studioIncome?: StudioIncome;
      payment?: Payment;
      transfer?: AccountTransfer;
    }[] = [
      ...db.payments
        .filter((p) => {
          const inv = invMap.get(p.invoiceId);
          return inv ? isInvoice(inv) : true;
        })
        .map((p) => {
          const inv = invMap.get(p.invoiceId);
          return {
            id: `pay-${p.id}`,
            date: p.date,
            scope: "Studio" as const,
            direction: "income" as const,
            title: `${(inv ? clientMap.get(inv.clientId) : undefined) ?? "Client"} · ${inv?.no ?? "Invoice"}`,
            sub: `${p.method}${p.reference ? ` · ${p.reference}` : ""}`,
            usd: recordToUSD(p, r),
            payment: p,
          };
        }),
      ...(db.studioIncome ?? [])
        .filter(
          (si) =>
            !isLinkedPaymentStudioIncome(
              si,
              new Set(db.payments.map((p) => p.id)),
            ),
        )
        .map((si) => ({
          id: `sinc-${si.id}`,
          date: si.date,
          scope: "Studio" as const,
          direction: "income" as const,
          title: si.description || si.source,
          sub: `${si.source} · ${si.method || si.accountMethod}`,
          usd: recordToUSD(si, r),
          studioIncome: si,
        })),
      ...(db.personalIncome ?? []).map((pi) => ({
        id: `pinc-${pi.id}`,
        date: pi.date,
        scope: "Personal" as const,
        direction: "income" as const,
        title: pi.description || pi.source,
        sub: `${pi.source} · ${pi.accountMethod}`,
        usd: recordToUSD(pi, r),
        personalIncome: pi,
      })),
      ...db.expenses.map((e) => ({
        id: `exp-${e.id}`,
        date: e.date,
        scope: expenseAccount(e),
        direction: "expense" as const,
        title: e.description || e.vendor || e.category,
        sub: `${e.category} · ${resolveExpenseSubCategory(e)}${e.vendor ? ` · ${e.vendor}` : ""}`,
        usd: recordToUSD(e, r),
        expense: e,
      })),
      ...(db.transfers ?? []).map((tr) => ({
        id: `tr-${tr.id}`,
        date: tr.date,
        scope: "Transfer" as const,
        direction: "transfer" as const,
        title: `${tr.fromScope} ${tr.fromAccount} → ${tr.toScope} ${tr.toAccount}`,
        sub: tr.note || "Internal transfer ($0 P&L net)",
        usd: recordToUSD(tr, r),
        transfer: tr,
      })),
    ];

    const cq = debouncedCombinedQuery.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (combinedFilter === "studio" && row.scope !== "Studio") return false;
        if (combinedFilter === "personal" && row.scope !== "Personal") {
          return false;
        }
        if (combinedFilter === "transfer" && row.direction !== "transfer") {
          return false;
        }
        if (combinedFilter === "income" && row.direction !== "income") {
          return false;
        }
        if (combinedFilter === "expense" && row.direction !== "expense") {
          return false;
        }
        if (cq) {
          const hay = `${row.title} ${row.sub} ${row.scope}`.toLowerCase();
          if (!hay.includes(cq)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    db.payments,
    db.studioIncome,
    db.personalIncome,
    db.expenses,
    db.transfers,
    db.invoices,
    db.clients,
    combinedFilter,
    debouncedCombinedQuery,
    r,
  ]);

  const q = debouncedQuery.trim().toLowerCase();

  type LedgerRow =
    | {
        kind: "expense";
        id: string;
        date: string;
        title: string;
        sub: string;
        categoryOrSource: string;
        usd: number;
        rawAmount: number;
        currency: Expense["currency"];
        expense: Expense;
      }
    | {
        kind: "income";
        id: string;
        date: string;
        title: string;
        sub: string;
        categoryOrSource: string;
        usd: number;
        rawAmount: number;
        currency: PersonalIncome["currency"];
        income: PersonalIncome;
      };

  const personalLedgerMonths = useMemo(() => {
    const dates = [
      ...db.expenses
        .filter((e) => expenseAccount(e) === "Personal")
        .map((e) => e.date),
      ...(db.personalIncome ?? []).map((i) => i.date),
    ];
    return collectLedgerMonths(dates, month);
  }, [db.expenses, db.personalIncome, month]);

  const ledgerRows = useMemo<LedgerRow[]>(() => {
    const matchesMonthFilter = (date: string) => {
      if (ledgerMonth !== "all") return date.startsWith(ledgerMonth);
      return true;
    };

    const outRows: LedgerRow[] =
      ledgerView === "income"
        ? []
        : db.expenses
            .filter((e) => expenseAccount(e) === "Personal")
            .filter((e) =>
              q && ledgerMonth === "all" ? true : matchesMonthFilter(e.date),
            )
            .map((e) => ({
              kind: "expense" as const,
              id: `exp-${e.id}`,
              date: e.date,
              title: e.description || e.vendor || e.category,
              sub: `${e.category} · ${resolveExpenseSubCategory(e)}${e.vendor ? ` · ${e.vendor}` : ""}`,
              categoryOrSource: e.category,
              usd: recordToUSD(e, r),
              rawAmount: e.amount,
              currency: e.currency,
              expense: e,
            }));

    const inRows: LedgerRow[] =
      ledgerView === "spending"
        ? []
        : (db.personalIncome ?? [])
            .filter((inc) =>
              q && ledgerMonth === "all" ? true : matchesMonthFilter(inc.date),
            )
            .map((inc) => ({
              kind: "income" as const,
              id: `inc-${inc.id}`,
              date: inc.date,
              title: inc.description || inc.source,
              sub: `${inc.source}${inc.accountMethod ? ` · ${inc.accountMethod}` : ""}`,
              categoryOrSource: inc.source,
              usd: recordToUSD(inc, r),
              rawAmount: inc.amount,
              currency: inc.currency,
              income: inc,
            }));

    return [...inRows, ...outRows]
      .filter((row) => {
        if (catFilter !== "All" && row.categoryOrSource !== catFilter) {
          return false;
        }
        if (q) {
          const hay =
            `${row.title} ${row.sub} ${row.categoryOrSource}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    db.expenses,
    db.personalIncome,
    ledgerView,
    ledgerMonth,
    catFilter,
    q,
    r,
  ]);

  const ledgerTotals = useMemo(() => {
    let incomeUSD = 0;
    let expenseUSD = 0;
    for (const row of ledgerRows) {
      if (row.kind === "income") incomeUSD += row.usd;
      else expenseUSD += row.usd;
    }
    return {
      incomeUSD,
      expenseUSD,
      netUSD: incomeUSD - expenseUSD,
    };
  }, [ledgerRows]);

  const effectiveLimit =
    ledgerMonth !== "all" ? Math.max(visibleCount, 40) : visibleCount;
  const visibleRows = ledgerRows.slice(0, effectiveLimit);
  const groupedVisibleRows = useMemo(
    () =>
      groupLedgerRowsByMonth(
        visibleRows,
        (row) => (row.kind === "income" ? row.usd : 0),
        (row) => (row.kind === "expense" ? row.usd : 0),
      ),
    [visibleRows],
  );

  const deleteLedgerRow = useCallback((row: LedgerRow) => {
    if (row.kind === "income") {
      const item = row.income;
      setDB((d) => ({
        ...d,
        personalIncome: (d.personalIncome ?? []).filter(
          (x) => x.id !== item.id,
        ),
      }));
      showUndoToast("Income deleted", () =>
        setDB((d) => ({
          ...d,
          personalIncome: upsert(d.personalIncome ?? [], item),
        })),
      );
    } else {
      const item = row.expense;
      setDB((d) => ({
        ...d,
        expenses: d.expenses.filter((x) => x.id !== item.id),
      }));
      showUndoToast("Expense deleted", () =>
        setDB((d) => ({ ...d, expenses: upsert(d.expenses, item) })),
      );
    }
  }, []);

  const editLedgerRow = useCallback((row: LedgerRow) => {
    if (row.kind === "income") setIncomeDraft(row.income);
    else setExpenseDraft(row.expense);
  }, []);

  const duplicateLedgerRow = useCallback((row: LedgerRow) => {
    if (row.kind === "income") {
      const copy: PersonalIncome = {
        ...row.income,
        id: uid(),
        description: row.income.description
          ? `${row.income.description} (Copy)`
          : row.income.source,
      };
      setDB((d) => ({
        ...d,
        personalIncome: upsert(d.personalIncome ?? [], copy),
      }));
      showUndoToast(
        "Duplicated personal income",
        () =>
          setDB((d) => ({
            ...d,
            personalIncome: (d.personalIncome ?? []).filter(
              (x) => x.id !== copy.id,
            ),
          })),
        { variant: "success" },
      );
    } else {
      const copy: Expense = {
        ...row.expense,
        id: uid(),
        description: row.expense.description
          ? `${row.expense.description} (Copy)`
          : row.expense.vendor || row.expense.category,
      };
      setDB((d) => ({ ...d, expenses: upsert(d.expenses, copy) }));
      showUndoToast(
        "Duplicated expense",
        () =>
          setDB((d) => ({
            ...d,
            expenses: d.expenses.filter((x) => x.id !== copy.id),
          })),
        { variant: "success" },
      );
    }
  }, []);

  const filterOptions =
    ledgerView === "income"
      ? PERSONAL_INCOME_SOURCES
      : ledgerView === "spending"
        ? PERSONAL_CATEGORIES
        : Array.from(
            new Set([...PERSONAL_CATEGORIES, ...PERSONAL_INCOME_SOURCES]),
          );

  const widgets = useMemo<BentoWidgetDef[]>(
    () => [
      {
        id: "personalSummary",
        title: "Personal cash balance",
        defaultSpan: 5,
        render: () => (
          <Glass className="flex h-full flex-col justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-primary">
                  <Wallet className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-bold leading-tight">
                    Personal Net Cash
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {personalRange === "1m" ? monthLabel : pAgg.scopeLabel}
                  </p>
                </div>
              </div>
              <p
                className={cn(
                  "font-num mt-2 text-3xl font-extrabold sm:text-4xl",
                  personalNetRange < 0 && "text-destructive",
                  personalNetRange > 0 && "text-positive",
                )}
              >
                {privacyHidden ? (
                  "••••"
                ) : (
                  <AnimatedNumber value={personalNetRange} />
                )}
              </p>
              <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
                Personal income received minus personal spending
              </p>
              <SparklineWithDates
                data={chartData.map((x) => ({
                  label: x.label,
                  fullDate: x.fullDate,
                  v: x.sparkValue,
                  inn: x.personalIn,
                  out: x.personalOut,
                  count: x.count + x.inCount,
                }))}
                gradientId="pers-sp"
                valueLabel={
                  personalInRangeTotal > 0 ? "Cumulative net" : "Spend"
                }
              />
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-border/70 pt-3.5">
              <Stat
                label="Income"
                value={maskCompact(personalInRangeTotal)}
                fullValue={maskMoney(personalInRangeTotal)}
                tone={personalInRangeTotal > 0 ? "pos" : undefined}
              />
              <Stat
                label="Spending"
                value={maskCompact(personalOutRangeTotal)}
                fullValue={maskMoney(personalOutRangeTotal)}
              />
              <Stat
                label="Saved goals"
                tone="pos"
                value={maskCompact(personalSavedTotal)}
                fullValue={`${maskMoney(personalSavedTotal)} / ${maskMoney(personalTargetTotal)}`}
              />
            </div>
          </Glass>
        ),
      },
      {
        id: "personalFlowChart",
        title: "Cash Flow",
        defaultSpan: 7,
        render: () => {
          const isGrouped = chartLens === "category" || chartLens === "method";
          return (
            <Glass delay={80} className="flex h-full flex-col justify-between">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-primary">
                      <Activity className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-base font-bold leading-tight">
                        {chartLens === "net"
                          ? "Net Flow"
                          : chartLens === "category"
                            ? "By Category"
                            : chartLens === "method"
                              ? "By Card"
                              : "Cash Flow"}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {pAgg.scopeLabel}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <SlidingTabs
                      iconOnly
                      size="xs"
                      tone="invert"
                      layoutGroup="pers-chart-lens"
                      value={chartLens}
                      onChange={setChartLens}
                      options={CHART_LENS_OPTIONS}
                    />
                    <ChartModeCycleButton
                      mode={chartMode}
                      onChange={setChartMode}
                    />
                  </div>
                </div>

                <div className="mb-3 grid grid-cols-3 gap-3 border-y border-border/70 py-3">
                  <Stat
                    icon={ArrowDownLeft}
                    label="In"
                    value={maskCompact(personalInRangeTotal)}
                    fullValue={maskMoney(personalInRangeTotal)}
                    tone={personalInRangeTotal > 0 ? "pos" : undefined}
                  />
                  <Stat
                    icon={ArrowUpRight}
                    label="Out"
                    value={maskCompact(personalOutRangeTotal)}
                    fullValue={maskMoney(personalOutRangeTotal)}
                  />
                  <Stat
                    icon={Activity}
                    label={
                      personalRange === "today" || personalRange === "week"
                        ? "Net"
                        : "Avg / mo"
                    }
                    value={maskCompact(
                      personalRange === "today" || personalRange === "week"
                        ? personalNetRange
                        : personalAvgSpend,
                      "USD",
                      personalRange === "today" || personalRange === "week",
                    )}
                    fullValue={maskMoney(
                      personalRange === "today" || personalRange === "week"
                        ? personalNetRange
                        : personalAvgSpend,
                      "USD",
                      personalRange === "today" || personalRange === "week",
                    )}
                    tone={
                      personalRange === "today" || personalRange === "week"
                        ? personalNetRange >= 0
                          ? "pos"
                          : "neg"
                        : undefined
                    }
                  />
                </div>
              </div>

              {isGrouped ? (
                <TrendChartCanvas
                  mode={chartMode}
                  data={breakdownBars}
                  primaryKey="primary"
                  primaryName="Spending"
                  secondaryKey="secondary"
                  secondaryName="Income"
                  gradientId="pers-cf-grouped"
                  hideSecondary={chartLens === "category"}
                  xInterval={0}
                />
              ) : chartLens === "net" ? (
                <TrendChartCanvas
                  mode={chartMode}
                  data={chartData}
                  primaryKey="net"
                  primaryName="Net flow"
                  secondaryKey="personalOut"
                  secondaryName="Spending"
                  gradientId="pers-cf-net"
                  isNetMetric
                  hideSecondary
                  xInterval={personalRange === "1m" ? 4 : 0}
                />
              ) : (
                <TrendChartCanvas
                  mode={chartMode}
                  data={chartData}
                  primaryKey="personalIn"
                  primaryName="Personal income"
                  secondaryKey="personalOut"
                  secondaryName="Personal spending"
                  gradientId="pers-cf"
                  xInterval={personalRange === "1m" ? 4 : 0}
                />
              )}
            </Glass>
          );
        },
      },
      {
        id: "personalLedger",
        title: "Personal income & spending ledger",
        defaultSpan: 12,
        render: () => {
          const renderRow = (row: LedgerRow) => {
            const Icon =
              row.kind === "income"
                ? incomeSourceIcon(row.income.source)
                : expenseItemIcon(row.expense);
            return (
              <li key={row.id}>
                <SwipeRow
                  onDelete={() => deleteLedgerRow(row)}
                  onDuplicate={() => duplicateLedgerRow(row)}
                  onEdit={() => editLedgerRow(row)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (row.kind === "income") {
                        setIncomeDraft(row.income);
                      } else {
                        setExpenseDraft(row.expense);
                      }
                    }}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-muted"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-muted",
                          row.kind === "income"
                            ? "text-positive"
                            : "text-primary",
                        )}
                      >
                        {row.kind === "income" ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <span className="truncate">{row.title}</span>
                        </p>
                        <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                          {row.kind === "income" && (
                            <Icon className="h-3 w-3 shrink-0 text-positive" />
                          )}
                          <span className="truncate">
                            {shortDate(row.date)} · {row.sub}
                          </span>
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "font-num flex items-center gap-1 text-sm font-semibold",
                        row.kind === "income"
                          ? "text-positive"
                          : "text-destructive",
                      )}
                    >
                      {row.kind === "income" ? (
                        <>
                          {privacyHidden
                            ? "••••"
                            : `+${money(row.rawAmount, row.currency)}`}
                        </>
                      ) : (
                        <>
                          <ArrowUpRight className="hidden h-3 w-3 sm:inline" />
                          {privacyHidden
                            ? "••••"
                            : money(-row.rawAmount, row.currency)}
                        </>
                      )}
                    </span>
                  </button>
                </SwipeRow>
              </li>
            );
          };

          return (
            <Glass delay={220}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="label-mono">
                    Personal money ledger ·{" "}
                    {q
                      ? `matching "${query}"`
                      : ledgerMonth === "all"
                        ? "All months"
                        : formatMonthShort(ledgerMonth)}
                    {catFilter !== "All" ? ` · ${catFilter}` : ""}
                  </p>
                  <p className="font-num mt-0.5 text-xs text-muted-foreground">
                    {ledgerRows.length}{" "}
                    {ledgerRows.length === 1 ? "entry" : "entries"}
                    {ledgerTotals.incomeUSD > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="font-semibold text-positive">
                          {privacyHidden
                            ? "••••"
                            : `+${money(ledgerTotals.incomeUSD)}`}
                        </span>
                      </>
                    )}
                    {ledgerTotals.expenseUSD > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="font-semibold text-destructive">
                          {maskMoney(-ledgerTotals.expenseUSD)}
                        </span>
                      </>
                    )}
                    {ledgerTotals.incomeUSD > 0 &&
                      ledgerTotals.expenseUSD > 0 && (
                        <>
                          {" "}
                          · Net{" "}
                          <span
                            className={cn(
                              "font-semibold",
                              ledgerTotals.netUSD >= 0
                                ? "text-positive"
                                : "text-destructive",
                            )}
                          >
                            {maskMoney(ledgerTotals.netUSD, "USD", true)}
                          </span>
                        </>
                      )}
                  </p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                  <SlidingTabs
                    stretch
                    size="xs"
                    layoutGroup="pers-ledger-view"
                    className="w-full sm:w-auto"
                    value={ledgerView}
                    onChange={(v) => {
                      setLedgerView(v);
                      setCatFilter("All");
                      setVisibleCount(RECENT_ROWS);
                    }}
                    options={[
                      { id: "all", label: "All" },
                      { id: "spending", label: "Spending" },
                      { id: "income", label: "Income" },
                    ]}
                  />
                  <div className="relative min-w-0 flex-1 sm:flex-none">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setVisibleCount(RECENT_ROWS);
                      }}
                      placeholder="Search note, card, source…"
                      className="field w-full py-1.5 pl-8 text-base sm:w-52 sm:text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                    <Btn
                      type="button"
                      onClick={() => openNewIncome()}
                      className="w-full justify-center px-3 py-1.5 text-xs whitespace-nowrap sm:w-auto sm:shrink-0"
                    >
                      <Plus className="h-3 w-3" />
                      Income
                    </Btn>
                    <Btn
                      type="button"
                      variant="gold"
                      onClick={() => openNewExpense()}
                      className="w-full justify-center px-3 py-1.5 text-xs whitespace-nowrap sm:w-auto sm:shrink-0"
                    >
                      <Plus className="h-3 w-3" />
                      Spending
                    </Btn>
                  </div>
                </div>
              </div>

              <MonthlyLedgerToolbar
                months={personalLedgerMonths}
                selectedMonth={ledgerMonth}
                onSelectMonth={(next) => {
                  setLedgerMonth(next);
                  setVisibleCount(RECENT_ROWS);
                }}
                groupByMonth={groupByMonth}
                onToggleGroupByMonth={() => setGroupByMonth((g) => !g)}
                className="mb-3"
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitQuickPersonal();
                }}
                className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-muted/35 p-2"
              >
                <Sparkles className="ml-1 h-3.5 w-3.5 shrink-0 text-primary" />
                <input
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder='Quick log: "$4.50 iced latte", "20000r ptt fuel", "+$450 freelance"…'
                  aria-label="Quick log personal expense or income"
                  className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground sm:text-xs"
                />
                {parsedQuick && (
                  <span
                    className={cn(
                      "font-num shrink-0 text-[0.7rem] font-semibold",
                      parsedQuick.kind === "income"
                        ? "text-positive"
                        : "text-foreground",
                    )}
                  >
                    {parsedQuick.kind === "income"
                      ? `+${money(parsedQuick.data.amount, parsedQuick.data.currency)} · ${parsedQuick.data.source}`
                      : `${money(-parsedQuick.data.amount, parsedQuick.data.currency)} · ${parsedQuick.data.category} / ${parsedQuick.data.subCategory}`}
                  </span>
                )}
                <Btn
                  type="submit"
                  variant="gold"
                  disabled={!parsedQuick}
                  className="min-h-[34px] shrink-0 px-3 py-1 text-xs disabled:opacity-40"
                >
                  Log
                </Btn>
              </form>

              <div className="no-scrollbar mb-3 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:pb-0">
                <button
                  type="button"
                  onClick={() => {
                    setCatFilter("All");
                    setVisibleCount(RECENT_ROWS);
                  }}
                  className={cn(
                    "min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors",
                    catFilter === "All"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                  )}
                >
                  All
                </button>
                {filterOptions.map((c) => {
                  const Icon = PERSONAL_INCOME_SOURCES.includes(
                    c as (typeof PERSONAL_INCOME_SOURCES)[number],
                  )
                    ? incomeSourceIcon(c)
                    : categoryIcon(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCatFilter(catFilter === c ? "All" : c);
                        setVisibleCount(RECENT_ROWS);
                      }}
                      className={cn(
                        "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors",
                        catFilter === c
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-secondary text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{c}</span>
                    </button>
                  );
                })}
              </div>

              {visibleRows.length === 0 ? (
                <Empty>
                  {ledgerView === "income"
                    ? `No personal income recorded${ledgerMonth !== "all" ? ` in ${formatMonthShort(ledgerMonth)}` : ""} — tap + Income to log salary, draw, or side pay.`
                    : `No personal entries match this filter${ledgerMonth !== "all" ? ` in ${formatMonthShort(ledgerMonth)}` : ""}.`}
                </Empty>
              ) : (
                <>
                  {groupByMonth ? (
                    <div className="space-y-3">
                      {groupedVisibleRows.map((grp) => (
                        <div key={grp.month} className="space-y-1.5">
                          <MonthlyGroupHeader
                            month={grp.month}
                            label={grp.label}
                            count={grp.rows.length}
                            incomeUSD={grp.incomeUSD}
                            expenseUSD={grp.expenseUSD}
                            netUSD={grp.netUSD}
                            showIncome={ledgerView !== "spending"}
                            showExpense={ledgerView !== "income"}
                            activeFilterMonth={ledgerMonth}
                            onSelectMonth={(next) => {
                              setLedgerMonth(next);
                              setVisibleCount(RECENT_ROWS);
                            }}
                          />
                          <ul className="divide-y divide-border/75">
                            {grp.rows.map(renderRow)}
                          </ul>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <VirtualList
                      items={visibleRows}
                      getKey={(row) => row.id}
                      estimateItemHeight={66}
                      virtualizeThreshold={24}
                      maxContainerHeight={560}
                      className="divide-y divide-border"
                      rawItems
                      renderItem={renderRow}
                    />
                  )}

                  {ledgerRows.length > effectiveLimit && (
                    <div className="mt-3 flex justify-center gap-2">
                      <Btn
                        onClick={() =>
                          setVisibleCount(
                            Math.min(ledgerRows.length, effectiveLimit + 20),
                          )
                        }
                        className="gap-1.5 px-4 py-1.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Show more ({ledgerRows.length - visibleRows.length}{" "}
                        left)
                      </Btn>
                      <Btn
                        onClick={() => setVisibleCount(ledgerRows.length)}
                        className="gap-1.5 px-4 py-1.5 text-xs"
                      >
                        Show all ({ledgerRows.length})
                      </Btn>
                    </div>
                  )}
                  {visibleCount > RECENT_ROWS &&
                    ledgerRows.length > RECENT_ROWS &&
                    visibleRows.length >= ledgerRows.length && (
                      <div className="mt-3 flex justify-center">
                        <Btn
                          onClick={() => setVisibleCount(RECENT_ROWS)}
                          className="gap-1.5 px-4 py-1.5 text-xs"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                          Show recent {RECENT_ROWS} only
                        </Btn>
                      </div>
                    )}
                </>
              )}
            </Glass>
          );
        },
      },
      {
        id: "cardSpend",
        title: "Card spending · Debit vs Credit",
        defaultSpan: 12,
        render: () => (
          <CardSpendingChartCard
            db={db}
            month={month}
            range={personalRange}
            onRangeChange={(next) => {
              setPersonalRange(next);
              setVisibleCount(RECENT_ROWS);
            }}
            layoutIdPrefix="pers-card-spend"
          />
        ),
      },
      {
        id: "personalMoneyFlow",
        title: "Personal money flow river",
        defaultSpan: 12,
        render: () => (
          <WorkflowComponentBoundary name="personal_money_flow">
            <Suspense fallback={<SkeletonCard lines={4} className="h-[320px]" />}>
              <LazyMoneyFlowSankeyCard
                db={db}
                accountScope="Personal"
                anchorMonth={month}
                hideBalances={privacyHidden}
                onSelectCategory={(acc, cat) =>
                  setInspectedCategory({ account: acc, category: cat })
                }
                onQuickLog={(kind) =>
                  kind === "income" ? openNewIncome() : openNewExpense()
                }
                layoutIdPrefix="pers-money-flow"
              />
            </Suspense>
          </WorkflowComponentBoundary>
        ),
      },
      {
        id: "personalPie",
        title: "Personal spending & income breakdown",
        defaultSpan: 6,
        render: () => (
          <BreakdownPieCard
            db={db}
            account="Personal"
            personalItems={pAgg.items}
            studioItems={[]}
            personalIncomeItems={incAgg}
            scopeLabel={pAgg.scopeLabel}
            dateSet={pAgg.dateSet}
            monthSet={pAgg.monthSet}
            onSelectCategory={(acc, cat) =>
              setInspectedCategory({ account: acc, category: cat })
            }
            onEmptyAction={(m) =>
              m === "income" ? openNewIncome() : openNewExpense()
            }
          />
        ),
      },
      {
        id: "personalPulse",
        title: "Personal spending pulse",
        defaultSpan: 6,
        render: () => {
          const pulseData =
            personalRange === "1m"
              ? chartData.filter((d) => d.personalOut > 0).slice(-7)
              : chartData.slice(-7);
          const pulseTitle =
            personalRange === "today"
              ? "Today spending by slot"
              : personalRange === "week"
                ? "7-day spending pulse"
                : personalRange === "1m"
                  ? "Active spending days"
                  : "Monthly spending bars";
          return (
            <PeriodBarPulseCard
              title={pulseTitle}
              subtitle={`Comparison across ${pAgg.scopeLabel}`}
              data={pulseData.length > 0 ? pulseData : chartData.slice(-7)}
              valueKey="personalOut"
            />
          );
        },
      },
      {
        id: "personalJars",
        title: "Personal budget jars",
        defaultSpan: 12,
        render: () => (
          <div>
            {pAgg.items.length === 0 ? (
              <Glass>
                <Empty>
                  No personal expenses recorded in {pAgg.scopeLabel}.
                </Empty>
              </Glass>
            ) : (
              <BudgetShelf
                db={db}
                account="Personal"
                month={month}
                monthLabel={pAgg.scopeLabel}
                items={pAgg.items}
                limitScale={pAgg.monthsCount}
                selectedCategory={
                  inspectedCategory?.account === "Personal"
                    ? inspectedCategory.category
                    : null
                }
                onSelectCategory={(cat) =>
                  setInspectedCategory({ account: "Personal", category: cat })
                }
              />
            )}
          </div>
        ),
      },
      {
        id: "personalGoals",
        title: "Personal saving goals",
        defaultSpan: 12,
        render: () => (
          <Glass delay={180}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PiggyBank className="h-4 w-4 text-primary" />
                <p className="label-mono">Personal saving goals</p>
              </div>
              <Btn
                onClick={() => openNewGoal("Personal")}
                className="px-3 py-1 text-xs whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3" />
                Add saving goal
              </Btn>
            </div>

            {personalGoals.length === 0 ? (
              <Empty>No personal saving goals yet.</Empty>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {personalGoals.map((g, idx) => (
                  <GoalRingCard
                    key={g.id}
                    goal={g}
                    current={g.current}
                    delay={idx * 60}
                    onEdit={() => setGoalDraft(g)}
                    onQuickAdd={(amt) => {
                      setDB((d) => ({
                        ...d,
                        goals: d.goals.map((x) =>
                          x.id === g.id
                            ? {
                                ...x,
                                current: x.current + amt,
                                contributions: [
                                  {
                                    id: uid(),
                                    date: today(),
                                    amount: amt,
                                    cadence: x.cadence ?? "monthly",
                                    note: "Quick add",
                                  },
                                  ...(x.contributions ?? []),
                                ],
                              }
                            : x,
                        ),
                      }));
                      toast.success(`Added +$${amt} to ${g.name}`);
                    }}
                  />
                ))}
              </div>
            )}
          </Glass>
        ),
      },
    ],
    [
      personalRange,
      monthLabel,
      pAgg,
      personalNetRange,
      chartData,
      breakdownBars,
      chartLens,
      personalInRangeTotal,
      personalOutRangeTotal,
      personalSavedTotal,
      personalTargetTotal,
      chartMode,
      personalAvgSpend,
      db,
      incAgg,
      month,
      inspectedCategory,
      personalGoals,
      q,
      query,
      catFilter,
      ledgerRows,
      ledgerTotals,
      personalLedgerMonths,
      ledgerMonth,
      groupByMonth,
      ledgerView,
      filterOptions,
      visibleRows,
      groupedVisibleRows,
      effectiveLimit,
      visibleCount,
      openNewExpense,
      openNewIncome,
      deleteLedgerRow,
      duplicateLedgerRow,
      editLedgerRow,
      quickText,
      parsedQuick,
      submitQuickPersonal,
      privacyHidden,
      maskMoney,
      maskCompact,
      setChartMode,
      setChartLens,
      setGroupByMonth,
      setCatFilter,
      setLedgerView,
      setLedgerMonth,
      setPersonalRange,
    ],
  );

  return (
    <>
      <PageHeader
        title={
          moneyScope === "Personal"
            ? "Personal Money"
            : moneyScope === "Studio"
              ? "Studio Money"
              : "Combined Money"
        }
        subtitle={
          moneyScope === "Personal"
            ? "Daily spending, card breakdown, budgets, and savings goals"
            : moneyScope === "Studio"
              ? "Studio cash inflows, operating costs, and net liquidity"
              : "Unified personal and studio balances, flows, and transfers"
        }
        owner={db.settings.ownerName}
        action={
          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
            {moneyScope === "Personal" && (
              <EditLayoutButton
                editing={editingLayout}
                onToggle={() => setEditingLayout((e) => !e)}
              />
            )}
            <Btn
              type="button"
              onClick={openScopeTrace}
              className="whitespace-nowrap px-3"
            >
              Trace
            </Btn>
            <Btn
              type="button"
              onClick={() =>
                setTransferDraft(
                  makeDefaultTransfer(
                    moneyScope === "Personal" ? "Personal" : "Studio",
                  ),
                )
              }
              className="whitespace-nowrap px-3"
            >
              <ArrowLeftRight className="h-4 w-4 text-primary" />
              Transfer
            </Btn>
            <Btn
              type="button"
              onClick={() =>
                moneyScope === "Studio"
                  ? openNewStudioIncome()
                  : openNewIncome()
              }
              className="flex-1 justify-center whitespace-nowrap sm:flex-none"
            >
              <Plus className="h-4 w-4 text-positive" />
              Income
            </Btn>
            <Btn
              type="button"
              variant="gold"
              onClick={() =>
                openNewExpense(
                  undefined,
                  moneyScope === "Studio" ? "Studio" : "Personal",
                )
              }
              className="flex-1 justify-center whitespace-nowrap sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              Expense
            </Btn>
          </div>
        }
      />

      {/* Unified Money Scope Switch (Synced with Global Header — never mixes Personal & Studio silently) */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SlidingTabs
          stretch
          size="sm"
          layoutGroup="money-scope-switch"
          className="w-full sm:w-auto sm:min-w-[300px]"
          value={moneyScope}
          onChange={(next) => {
            setMoneyScope(next);
            setVisibleCount(RECENT_ROWS);
            setStudioVisibleCount(RECENT_ROWS);
            setCombinedVisibleCount(RECENT_ROWS);
          }}
          options={[
            { id: "Personal", label: "Personal", icon: Wallet },
            { id: "Studio", label: "Studio", icon: Briefcase },
            { id: "Combined", label: "Combined", icon: Layers },
          ]}
        />
        <MonthPicker
          className="w-full justify-between sm:w-auto"
          value={month}
          onChange={(next) => {
            setMonth(next);
            setLedgerMonth(next);
            if (personalRange === "today") {
              setPersonalRange("1m");
            }
            setVisibleCount(RECENT_ROWS);
            setStudioVisibleCount(RECENT_ROWS);
            setCombinedVisibleCount(RECENT_ROWS);
          }}
        />
      </div>

      {moneyScope === "Personal" ? (
        <div className="space-y-4">
          <WorkspaceBalanceCard workspace="personal" />

          <Suspense fallback={<SkeletonCard lines={4} className="h-[340px]" />}>
            <LazyCentralAiBrief
              db={db}
              hideBalances={privacyHidden}
              defaultTab="pace"
              onInspectCategory={(cat) =>
                setInspectedCategory({ account: "Personal", category: cat })
              }
            />
          </Suspense>

          <EditableBentoGrid
            pageKey="personal-money"
            widgets={widgets}
            editing={editingLayout}
            onToggleEditing={() => setEditingLayout((e) => !e)}
            onDoneEditing={() => setEditingLayout(false)}
          />

          <WorkflowComponentBoundary name="personal_finance_analytics">
            <FinanceAnalyticsPanel
              db={db}
              scope="Personal"
              privacyHidden={privacyHidden}
              onNewTransfer={(acc) =>
                setTransferDraft(makeDefaultTransfer(acc ?? "Personal"))
              }
              onEditTransfer={(tr) => setTransferDraft(tr)}
              onEditExpense={(exp) => setExpenseDraft(exp)}
              onOpenTrace={setTracePayload}
            />
          </WorkflowComponentBoundary>
        </div>
      ) : moneyScope === "Studio" ? (
        <div className="space-y-4">
          <WorkspaceBalanceCard workspace="studio" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              RothVan Design Studio cash, invoices, and project expenses only
            </p>
            <SlidingTabs
              size="xs"
              tone="invert"
              layoutGroup="money-studio-range"
              value={studioRange}
              onChange={setStudioRange}
              options={[
                { id: "today", label: "Today" },
                { id: "week", label: "1W" },
                { id: "6m", label: "6M" },
                { id: "12m", label: "12M" },
                { id: "all", label: "All" },
              ]}
            />
          </div>

          <WorkflowComponentBoundary name="studio_money_flow">
            <Suspense fallback={<SkeletonCard lines={4} className="h-[320px]" />}>
              <LazyMoneyFlowSankeyCard
                db={db}
                accountScope="Studio"
                anchorMonth={month}
                hideBalances={privacyHidden}
                onSelectCategory={(acc, cat) =>
                  setInspectedCategory({ account: acc, category: cat })
                }
                onQuickLog={(kind) =>
                  kind === "income"
                    ? openNewStudioIncome()
                    : openNewExpense(undefined, "Studio")
                }
                layoutIdPrefix="money-studio-flow"
              />
            </Suspense>
          </WorkflowComponentBoundary>

          <Glass>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold sm:text-lg">
                  Studio Cash Flow ({studioRange.toUpperCase()})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Client collections vs studio operating and project costs
                </p>
              </div>
              <ChartModeCycleButton mode={chartMode} onChange={setChartMode} />
            </div>
            <TrendChartCanvas
              mode={chartMode}
              data={studioPts}
              primaryKey="inn"
              primaryName="Studio cash in"
              secondaryKey="out"
              secondaryName="Studio out"
              gradientId="money-studio-cf"
            />
          </Glass>

          {/* Studio Ledger (default 6 rows + Privacy Eye + Swipe actions + Undo) */}
          <Glass>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="label-mono">
                  Studio Ledger ·{" "}
                  {ledgerMonth === "all"
                    ? "All months"
                    : formatMonthShort(ledgerMonth)}
                </p>
                <p className="font-num mt-0.5 text-xs text-muted-foreground">
                  {studioLedgerRows.length}{" "}
                  {studioLedgerRows.length === 1 ? "entry" : "entries"}
                </p>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <div className="relative min-w-0 flex-1 sm:flex-none">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setStudioVisibleCount(RECENT_ROWS);
                    }}
                    placeholder="Search client, vendor…"
                    className="field w-full py-1.5 pl-8 text-base sm:w-52 sm:text-xs"
                  />
                </div>
                <Btn
                  type="button"
                  onClick={openNewStudioIncome}
                  className="px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3 w-3 text-positive" />
                  Studio income
                </Btn>
                <Btn
                  type="button"
                  variant="gold"
                  onClick={() => openNewExpense(undefined, "Studio")}
                  className="px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3 w-3" />
                  Studio cost
                </Btn>
              </div>
            </div>

            {studioLedgerRows.length === 0 ? (
              <Empty>No studio transactions match this filter.</Empty>
            ) : (
              <>
                <VirtualList
                  items={studioLedgerRows.slice(0, studioVisibleCount)}
                  getKey={(row) => row.id}
                  estimateItemHeight={66}
                  virtualizeThreshold={24}
                  maxContainerHeight={560}
                  className="divide-y divide-border/75"
                  renderItem={(row) => {
                    if (row.kind === "payment") {
                      const pay = row.payment;
                      return (
                        <SwipeRow
                          onEdit={() => setPaymentDraft(pay)}
                          onDelete={() => {
                            setDB((d) => deletePayment(d, pay.id));
                            showUndoToast("Payment deleted", () =>
                              setDB((d) => restorePayment(d, pay)),
                            );
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setPaymentDraft(pay)}
                            className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-muted"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-muted text-positive">
                                <ArrowDownLeft className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {row.title}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {shortDate(row.date)} · {row.sub}
                                </p>
                              </div>
                            </div>
                            <span className="font-num shrink-0 text-sm font-semibold text-positive">
                              {privacyHidden ? "••••" : `+${money(row.usd)}`}
                            </span>
                          </button>
                        </SwipeRow>
                      );
                    }
                    if (row.kind === "studioIncome") {
                      const si = row.studioIncome;
                      return (
                        <SwipeRow
                          onEdit={() => setStudioIncomeDraft(si)}
                          onDuplicate={() => {
                            const copy: StudioIncome = {
                              ...si,
                              id: uid(),
                              description: si.description
                                ? `${si.description} (Copy)`
                                : si.source,
                            };
                            setDB((d) => ({
                              ...d,
                              studioIncome: upsert(d.studioIncome ?? [], copy),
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
                          }}
                          onDelete={() => {
                            setDB((d) => ({
                              ...d,
                              studioIncome: (d.studioIncome ?? []).filter(
                                (x) => x.id !== si.id,
                              ),
                            }));
                            showUndoToast("Studio income deleted", () =>
                              setDB((d) => ({
                                ...d,
                                studioIncome: upsert(d.studioIncome ?? [], si),
                              })),
                            );
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setStudioIncomeDraft(si)}
                            className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-muted"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-muted text-positive">
                                <ArrowDownLeft className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {row.title}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {shortDate(row.date)} · {row.sub}
                                </p>
                              </div>
                            </div>
                            <span className="font-num shrink-0 text-sm font-semibold text-positive">
                              {privacyHidden ? "••••" : `+${money(row.usd)}`}
                            </span>
                          </button>
                        </SwipeRow>
                      );
                    }
                    const exp = row.expense;
                    const Icon = expenseItemIcon(exp);
                    return (
                      <SwipeRow
                        onEdit={() => setExpenseDraft(exp)}
                        onDuplicate={() => {
                          const copy: Expense = {
                            ...exp,
                            id: uid(),
                            description: exp.description
                              ? `${exp.description} (Copy)`
                              : exp.vendor || exp.category,
                          };
                          setDB((d) => ({
                            ...d,
                            expenses: saveExpense(d, copy).expenses,
                          }));
                          showUndoToast(
                            "Duplicated studio expense",
                            () =>
                              setDB((d) => ({
                                ...d,
                                expenses: d.expenses.filter(
                                  (x) => x.id !== copy.id,
                                ),
                              })),
                            { variant: "success" },
                          );
                        }}
                        onDelete={() => {
                          setDB((d) => ({
                            ...d,
                            expenses: d.expenses.filter((x) => x.id !== exp.id),
                          }));
                          showUndoToast("Studio expense deleted", () =>
                            setDB((d) => ({
                              ...d,
                              expenses: upsert(d.expenses, exp),
                            })),
                          );
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setExpenseDraft(exp)}
                          className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-muted"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-muted text-primary">
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {row.title}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {shortDate(row.date)} · {row.sub}
                              </p>
                            </div>
                          </div>
                          <span className="font-num shrink-0 text-sm font-semibold text-destructive">
                            {privacyHidden
                              ? "••••"
                              : money(-row.rawAmount, row.currency)}
                          </span>
                        </button>
                      </SwipeRow>
                    );
                  }}
                />
                {studioLedgerRows.length > studioVisibleCount && (
                  <div className="mt-3 flex justify-center gap-2">
                    <Btn
                      type="button"
                      onClick={() =>
                        setStudioVisibleCount((n) =>
                          Math.min(studioLedgerRows.length, n + 12),
                        )
                      }
                      className="px-4 py-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Show more ({studioLedgerRows.length -
                        studioVisibleCount}{" "}
                      left)
                    </Btn>
                    <Btn
                      type="button"
                      onClick={() =>
                        setStudioVisibleCount(studioLedgerRows.length)
                      }
                      className="px-4 py-1.5 text-xs"
                    >
                      Show all ({studioLedgerRows.length})
                    </Btn>
                  </div>
                )}
                {studioVisibleCount > RECENT_ROWS &&
                  studioLedgerRows.length > RECENT_ROWS &&
                  studioVisibleCount >= studioLedgerRows.length && (
                    <div className="mt-3 flex justify-center">
                      <Btn
                        type="button"
                        onClick={() => setStudioVisibleCount(RECENT_ROWS)}
                        className="px-4 py-1.5 text-xs"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Show recent {RECENT_ROWS} only
                      </Btn>
                    </div>
                  )}
              </>
            )}
          </Glass>

          {studioCatsFallback.length > 0 && (
            <BudgetShelf
              db={db}
              account="Studio"
              month={month}
              monthLabel={
                studioCats.length > 0 ? monthLabel : "All studio months"
              }
              items={studioCatsFallback}
              selectedCategory={
                inspectedCategory?.account === "Studio"
                  ? inspectedCategory.category
                  : null
              }
              onSelectCategory={(cat) =>
                setInspectedCategory({ account: "Studio", category: cat })
              }
            />
          )}

          <Glass>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="label-mono">Studio goals ({studioGoals.length})</p>
              <Btn
                type="button"
                onClick={() => openNewGoal("Studio")}
                className="px-3 py-1 text-xs"
              >
                <Plus className="h-3 w-3" />
                Add studio goal
              </Btn>
            </div>
            {studioGoals.length === 0 ? (
              <Empty>No studio goals yet.</Empty>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {studioGoals.map((g, idx) => (
                  <GoalRingCard
                    key={g.id}
                    goal={g}
                    current={g.current}
                    delay={idx * 50}
                    onEdit={() => setGoalDraft(g)}
                    onQuickAdd={(amt) => {
                      setDB((d) => ({
                        ...d,
                        goals: d.goals.map((x) =>
                          x.id === g.id
                            ? { ...x, current: x.current + amt }
                            : x,
                        ),
                      }));
                      toast.success(`Added +$${amt} to ${g.name}`);
                    }}
                  />
                ))}
              </div>
            )}
          </Glass>

          <WorkflowComponentBoundary name="studio_finance_analytics">
            <FinanceAnalyticsPanel
              db={db}
              scope="Studio"
              privacyHidden={privacyHidden}
              onNewTransfer={(acc) =>
                setTransferDraft(makeDefaultTransfer(acc ?? "Studio"))
              }
              onEditTransfer={(tr) => setTransferDraft(tr)}
              onEditExpense={(exp) => setExpenseDraft(exp)}
              onOpenTrace={setTracePayload}
            />
          </WorkflowComponentBoundary>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Combined Overview with explicit Studio + Personal separation */}
          <Glass className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  <span className="font-semibold text-foreground">
                    Combined Studio + Personal Balance
                  </span>
                </span>
                <button
                  type="button"
                  onClick={togglePrivacyHidden}
                  aria-label={
                    privacyHidden
                      ? "Show balance amounts"
                      : "Hide balance amounts"
                  }
                  aria-pressed={privacyHidden}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-secondary text-muted-foreground transition-colors hover:text-foreground"
                >
                  {privacyHidden ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p
                className={cn(
                  "font-num mt-1.5 text-3xl font-bold tracking-tight sm:text-4xl",
                  balances.combinedBalance >= 0
                    ? "text-foreground"
                    : "text-destructive",
                )}
              >
                {privacyHidden ? (
                  "••••"
                ) : (
                  <AnimatedNumber value={balances.combinedBalance} />
                )}
              </p>
              <p className="font-num mt-1 text-xs text-muted-foreground">
                Studio ({maskMoney(balances.studioBalance)}) + Personal (
                {maskMoney(balances.personalBalance)}) · Internal transfers $0
                net
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <Stat
                label="Total cash in"
                value={maskCompact(balances.combinedInAll)}
                fullValue={maskMoney(balances.combinedInAll)}
                tone="pos"
              />
              <Stat
                label="Total out"
                value={maskCompact(balances.combinedOutAll)}
                fullValue={maskMoney(balances.combinedOutAll)}
                tone="neg"
              />
              <Stat
                label="Month net"
                value={maskCompact(balances.combinedMonthNet, "USD", true)}
                fullValue={maskMoney(balances.combinedMonthNet, "USD", true)}
                tone={balances.combinedMonthNet >= 0 ? "pos" : "neg"}
              />
              <Stat
                label="Open A/R"
                value={maskCompact(balances.openAR)}
                fullValue={maskMoney(balances.openAR)}
              />
            </div>
          </Glass>

          <WorkflowComponentBoundary name="combined_money_flow">
            <Suspense fallback={<SkeletonCard lines={4} className="h-[320px]" />}>
              <LazyMoneyFlowSankeyCard
                db={db}
                accountScope="all"
                anchorMonth={month}
                hideBalances={privacyHidden}
                onSelectCategory={(acc, cat) =>
                  setInspectedCategory({ account: acc, category: cat })
                }
                onQuickLog={(kind) =>
                  kind === "income"
                    ? openNewIncome()
                    : openNewExpense(undefined, "Personal")
                }
                layoutIdPrefix="money-combined-flow"
              />
            </Suspense>
          </WorkflowComponentBoundary>

          {/* Combined Ledger (6 rows default, scope & transfer filters, Privacy Eye, Swipe actions) */}
          <Glass>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="label-mono">Combined Ledger</p>
                <p className="font-num mt-0.5 text-xs text-muted-foreground">
                  {combinedLedgerRows.length}{" "}
                  {combinedLedgerRows.length === 1 ? "entry" : "entries"}
                </p>
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <SlidingTabs
                  size="xs"
                  layoutGroup="money-combined-filter"
                  className="no-scrollbar max-w-full overflow-x-auto"
                  value={combinedFilter}
                  onChange={(v) => {
                    setCombinedFilter(v);
                    setCombinedVisibleCount(RECENT_ROWS);
                  }}
                  options={[
                    { id: "all", label: "All" },
                    { id: "studio", label: "Studio" },
                    { id: "personal", label: "Personal" },
                    { id: "transfer", label: "Transfers" },
                    { id: "income", label: "Income" },
                    { id: "expense", label: "Expense" },
                  ]}
                />
                <div className="relative min-w-0 flex-1 sm:flex-none">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={combinedQuery}
                    onChange={(e) => {
                      setCombinedQuery(e.target.value);
                      setCombinedVisibleCount(RECENT_ROWS);
                    }}
                    placeholder="Search combined…"
                    className="field w-full py-1.5 pl-8 text-base sm:w-48 sm:text-xs"
                  />
                </div>
              </div>
            </div>

            {combinedLedgerRows.length === 0 ? (
              <Empty>No matching entries in Combined view.</Empty>
            ) : (
              <>
                <VirtualList
                  items={combinedLedgerRows.slice(0, combinedVisibleCount)}
                  getKey={(row) => row.id}
                  estimateItemHeight={66}
                  virtualizeThreshold={24}
                  maxContainerHeight={560}
                  className="divide-y divide-border/75"
                  renderItem={(row) => (
                    <SwipeRow
                      onEdit={
                        row.expense
                          ? () => setExpenseDraft(row.expense!)
                          : row.personalIncome
                            ? () => setIncomeDraft(row.personalIncome!)
                            : row.studioIncome
                              ? () => setStudioIncomeDraft(row.studioIncome!)
                              : row.payment
                                ? () => setPaymentDraft(row.payment!)
                                : row.transfer
                                  ? () => setTransferDraft(row.transfer!)
                                  : undefined
                      }
                      onDuplicate={
                        row.expense
                          ? () => {
                              const exp = row.expense!;
                              const copy: Expense = {
                                ...exp,
                                id: uid(),
                                description: exp.description
                                  ? `${exp.description} (Copy)`
                                  : exp.vendor || exp.category,
                              };
                              setDB((d) => ({
                                ...d,
                                expenses: upsert(d.expenses, copy),
                              }));
                              showUndoToast(
                                "Duplicated expense",
                                () =>
                                  setDB((d) => ({
                                    ...d,
                                    expenses: d.expenses.filter(
                                      (x) => x.id !== copy.id,
                                    ),
                                  })),
                                { variant: "success" },
                              );
                            }
                          : row.personalIncome
                            ? () => {
                                const pi = row.personalIncome!;
                                const copy: PersonalIncome = {
                                  ...pi,
                                  id: uid(),
                                  description: pi.description
                                    ? `${pi.description} (Copy)`
                                    : pi.source,
                                };
                                setDB((d) => ({
                                  ...d,
                                  personalIncome: upsert(
                                    d.personalIncome ?? [],
                                    copy,
                                  ),
                                }));
                                showUndoToast(
                                  "Duplicated income",
                                  () =>
                                    setDB((d) => ({
                                      ...d,
                                      personalIncome: (
                                        d.personalIncome ?? []
                                      ).filter((x) => x.id !== copy.id),
                                    })),
                                  { variant: "success" },
                                );
                              }
                            : row.studioIncome
                              ? () => {
                                  const si = row.studioIncome!;
                                  const copy: StudioIncome = {
                                    ...si,
                                    id: uid(),
                                    description: si.description
                                      ? `${si.description} (Copy)`
                                      : si.source,
                                  };
                                  setDB((d) => ({
                                    ...d,
                                    studioIncome: upsert(
                                      d.studioIncome ?? [],
                                      copy,
                                    ),
                                  }));
                                  showUndoToast(
                                    "Duplicated studio income",
                                    () =>
                                      setDB((d) => ({
                                        ...d,
                                        studioIncome: (
                                          d.studioIncome ?? []
                                        ).filter((x) => x.id !== copy.id),
                                      })),
                                    { variant: "success" },
                                  );
                                }
                              : row.transfer
                                ? () => {
                                    const tr = row.transfer!;
                                    const copy: AccountTransfer = {
                                      ...tr,
                                      id: uid(),
                                      note: tr.note
                                        ? `${tr.note} (Copy)`
                                        : "Transfer (Copy)",
                                    };
                                    setDB((d) => ({
                                      ...d,
                                      transfers: upsert(
                                        d.transfers ?? [],
                                        copy,
                                      ),
                                    }));
                                    showUndoToast(
                                      "Duplicated transfer",
                                      () =>
                                        setDB((d) => ({
                                          ...d,
                                          transfers: (d.transfers ?? []).filter(
                                            (x) => x.id !== copy.id,
                                          ),
                                        })),
                                      { variant: "success" },
                                    );
                                  }
                                : undefined
                      }
                      onDelete={
                        row.expense
                          ? () => {
                              const exp = row.expense!;
                              setDB((d) => ({
                                ...d,
                                expenses: d.expenses.filter(
                                  (x) => x.id !== exp.id,
                                ),
                              }));
                              showUndoToast("Expense deleted", () =>
                                setDB((d) => ({
                                  ...d,
                                  expenses: upsert(d.expenses, exp),
                                })),
                              );
                            }
                          : row.personalIncome
                            ? () => {
                                const pi = row.personalIncome!;
                                setDB((d) => ({
                                  ...d,
                                  personalIncome: (
                                    d.personalIncome ?? []
                                  ).filter((x) => x.id !== pi.id),
                                }));
                                showUndoToast("Income deleted", () =>
                                  setDB((d) => ({
                                    ...d,
                                    personalIncome: upsert(
                                      d.personalIncome ?? [],
                                      pi,
                                    ),
                                  })),
                                );
                              }
                            : row.studioIncome
                              ? () => {
                                  const si = row.studioIncome!;
                                  setDB((d) => ({
                                    ...d,
                                    studioIncome: (d.studioIncome ?? []).filter(
                                      (x) => x.id !== si.id,
                                    ),
                                  }));
                                  showUndoToast("Studio income deleted", () =>
                                    setDB((d) => ({
                                      ...d,
                                      studioIncome: upsert(
                                        d.studioIncome ?? [],
                                        si,
                                      ),
                                    })),
                                  );
                                }
                              : row.payment
                                ? () => {
                                    const pay = row.payment!;
                                    setDB((d) => deletePayment(d, pay.id));
                                    showUndoToast("Payment deleted", () =>
                                      setDB((d) => restorePayment(d, pay)),
                                    );
                                  }
                                : row.transfer
                                  ? () => {
                                      const tr = row.transfer!;
                                      setDB((d) => ({
                                        ...d,
                                        transfers: (d.transfers ?? []).filter(
                                          (x) => x.id !== tr.id,
                                        ),
                                      }));
                                      showUndoToast("Transfer deleted", () =>
                                        setDB((d) => ({
                                          ...d,
                                          transfers: upsert(
                                            d.transfers ?? [],
                                            tr,
                                          ),
                                        })),
                                      );
                                    }
                                  : undefined
                      }
                    >
                      <div
                        role={
                          row.expense ||
                          row.personalIncome ||
                          row.studioIncome ||
                          row.payment ||
                          row.transfer
                            ? "button"
                            : undefined
                        }
                        tabIndex={
                          row.expense ||
                          row.personalIncome ||
                          row.studioIncome ||
                          row.payment ||
                          row.transfer
                            ? 0
                            : undefined
                        }
                        onClick={() => {
                          if (row.expense) setExpenseDraft(row.expense);
                          else if (row.personalIncome)
                            setIncomeDraft(row.personalIncome);
                          else if (row.studioIncome)
                            setStudioIncomeDraft(row.studioIncome);
                          else if (row.payment) setPaymentDraft(row.payment);
                          else if (row.transfer) setTransferDraft(row.transfer);
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== " ") return;
                          e.preventDefault();
                          if (row.expense) setExpenseDraft(row.expense);
                          else if (row.personalIncome)
                            setIncomeDraft(row.personalIncome);
                          else if (row.studioIncome)
                            setStudioIncomeDraft(row.studioIncome);
                          else if (row.payment) setPaymentDraft(row.payment);
                          else if (row.transfer) setTransferDraft(row.transfer);
                        }}
                        className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/70"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              "grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-border bg-muted",
                              row.direction === "income"
                                ? "text-positive"
                                : row.direction === "transfer"
                                  ? "text-primary"
                                  : "text-destructive",
                            )}
                          >
                            {row.direction === "income" ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : row.direction === "transfer" ? (
                              <ArrowLeftRight className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {row.title}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              <span
                                className={cn(
                                  "font-semibold",
                                  row.scope === "Studio"
                                    ? "text-primary"
                                    : "text-foreground/80",
                                )}
                              >
                                {row.scope}
                              </span>{" "}
                              · {shortDate(row.date)} · {row.sub}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            "font-num shrink-0 text-sm font-semibold",
                            row.direction === "income"
                              ? "text-positive"
                              : row.direction === "transfer"
                                ? "text-muted-foreground"
                                : "text-destructive",
                          )}
                        >
                          {privacyHidden
                            ? "••••"
                            : row.direction === "income"
                              ? `+${money(row.usd)}`
                              : row.direction === "transfer"
                                ? money(row.usd)
                                : money(-row.usd)}
                        </span>
                      </div>
                    </SwipeRow>
                  )}
                />
                {combinedLedgerRows.length > combinedVisibleCount && (
                  <div className="mt-3 flex justify-center gap-2">
                    <Btn
                      type="button"
                      onClick={() =>
                        setCombinedVisibleCount((n) =>
                          Math.min(combinedLedgerRows.length, n + 12),
                        )
                      }
                      className="px-4 py-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Show more (
                      {combinedLedgerRows.length - combinedVisibleCount} left)
                    </Btn>
                    <Btn
                      type="button"
                      onClick={() =>
                        setCombinedVisibleCount(combinedLedgerRows.length)
                      }
                      className="px-4 py-1.5 text-xs"
                    >
                      Show all ({combinedLedgerRows.length})
                    </Btn>
                  </div>
                )}
                {combinedVisibleCount > RECENT_ROWS &&
                  combinedLedgerRows.length > RECENT_ROWS &&
                  combinedVisibleCount >= combinedLedgerRows.length && (
                    <div className="mt-3 flex justify-center">
                      <Btn
                        type="button"
                        onClick={() => setCombinedVisibleCount(RECENT_ROWS)}
                        className="px-4 py-1.5 text-xs"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Show recent {RECENT_ROWS} only
                      </Btn>
                    </div>
                  )}
              </>
            )}
          </Glass>

          <WorkflowComponentBoundary name="combined_finance_analytics">
            <FinanceAnalyticsPanel
              db={db}
              scope="Combined"
              privacyHidden={privacyHidden}
              onNewTransfer={(acc) =>
                setTransferDraft(makeDefaultTransfer(acc ?? "Studio"))
              }
              onEditTransfer={(tr) => setTransferDraft(tr)}
              onEditExpense={(exp) => setExpenseDraft(exp)}
              onOpenTrace={setTracePayload}
            />
          </WorkflowComponentBoundary>
        </div>
      )}

      {/* Right-Side Pop-Up Inspector Drawer */}
      <CategoryInspectorDrawer
        db={db}
        account={inspectedCategory?.account ?? "Personal"}
        category={inspectedCategory?.category ?? null}
        month={month}
        onClose={() => setInspectedCategory(null)}
        onAddExpense={(acc, cat) => openNewExpense(cat, acc)}
        onEditExpense={(exp) => setExpenseDraft(exp)}
      />

      {/* Fast-Tap Expense Drawer (Personal or Studio) */}
      <QuickExpenseDrawer
        item={expenseDraft}
        onClose={() => setExpenseDraft(null)}
        onSave={(v) => {
          const acc = expenseAccount(v);
          try {
            setDB((d) => saveExpense(d, { ...v, account: acc }));
            toast.success(`${acc} expense saved.`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not save expense.");
          }
        }}
        onDelete={
          expenseDraft && db.expenses.some((x) => x.id === expenseDraft.id)
            ? (v) => {
                const removed = db.expenses.find((x) => x.id === v.id) ?? v;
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

      {/* Fast-Tap Personal Income Drawer */}
      <QuickIncomeDrawer
        item={incomeDraft}
        onClose={() => setIncomeDraft(null)}
        onSave={(v) => {
          setDB((d) => ({
            ...d,
            personalIncome: upsert(d.personalIncome ?? [], v),
          }));
          toast.success("Personal income saved.");
        }}
        onDelete={
          incomeDraft &&
          (db.personalIncome ?? []).some((x) => x.id === incomeDraft.id)
            ? (v) => {
                const removed =
                  (db.personalIncome ?? []).find((x) => x.id === v.id) ?? v;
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
              }
            : undefined
        }
      />

      {/* Fast-Tap Studio Income Drawer */}
      <QuickStudioIncomeDrawer
        item={studioIncomeDraft}
        onClose={() => setStudioIncomeDraft(null)}
        onSave={(v) => {
          setDB((d) => updateStudioIncome(d, v));
          toast.success("Studio income saved.");
        }}
        onDelete={
          studioIncomeDraft &&
          (db.studioIncome ?? []).some((x) => x.id === studioIncomeDraft.id)
            ? (v) => {
                const removed =
                  (db.studioIncome ?? []).find((x) => x.id === v.id) ?? v;
                setDB((d) => ({
                  ...d,
                  studioIncome: (d.studioIncome ?? []).filter(
                    (x) => x.id !== removed.id,
                  ),
                }));
                showUndoToast("Studio income deleted", () =>
                  setDB((d) => ({
                    ...d,
                    studioIncome: upsert(d.studioIncome ?? [], removed),
                  })),
                );
              }
            : undefined
        }
      />

      {/* Invoice-Linked Studio Payment Drawer */}
      <PaymentEditorDrawer
        payment={paymentDraft}
        isExisting
        invoice={
          paymentDraft
            ? db.invoices.find((i) => i.id === paymentDraft.invoiceId)
            : undefined
        }
        clientName={
          paymentDraft
            ? db.clients.find(
                (c) =>
                  c.id ===
                  db.invoices.find((i) => i.id === paymentDraft.invoiceId)
                    ?.clientId,
              )?.name
            : undefined
        }
        invoiceTotal={
          paymentDraft
            ? (() => {
                const inv = db.invoices.find(
                  (i) => i.id === paymentDraft.invoiceId,
                );
                return inv ? invoiceView(inv, db).total : 0;
              })()
            : 0
        }
        remainingWithoutSelf={
          paymentDraft
            ? (() => {
                const inv = db.invoices.find(
                  (i) => i.id === paymentDraft.invoiceId,
                );
                if (!inv) return 0;
                return invoiceView(inv, {
                  ...db,
                  payments: db.payments.filter((x) => x.id !== paymentDraft.id),
                }).balance;
              })()
            : 0
        }
        onClose={() => setPaymentDraft(null)}
        onSave={(next) => {
          try {
            setDB((d) => updatePayment(d, next));
            toast.success("Payment date & details updated");
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : "Unable to update payment",
            );
          }
        }}
        onDelete={(removed) => {
          setDB((d) => deletePayment(d, removed.id));
          showUndoToast("Payment deleted", () =>
            setDB((d) => restorePayment(d, removed)),
          );
        }}
      />

      {/* Right-Side Goal Planner Drawer */}
      <GoalPlannerDrawer
        goal={goalDraft}
        account={goalDraft ? goalAccount(goalDraft) : "Personal"}
        onClose={() => setGoalDraft(null)}
        onSave={(v) => {
          const gAcc = goalAccount(v);
          setDB((d) => ({
            ...d,
            goals: upsert(d.goals, {
              ...v,
              account: gAcc,
              kind: gAcc === "Personal" ? "manual" : v.kind,
            }),
          }));
          toast.success(`Saved "${v.name}"`);
        }}
        onDelete={
          goalDraft && db.goals.some((x) => x.id === goalDraft.id)
            ? (v) => {
                const removed = db.goals.find((x) => x.id === v.id) ?? v;
                setDB((d) => ({
                  ...d,
                  goals: d.goals.filter((x) => x.id !== removed.id),
                }));
                showUndoToast(`Deleted goal "${removed.name || "goal"}"`, () =>
                  setDB((d) => ({
                    ...d,
                    goals: upsert(d.goals, removed),
                  })),
                );
              }
            : undefined
        }
      />

      {/* Account Transfer Drawer */}
      <TransferDrawer
        item={transferDraft}
        onClose={() => setTransferDraft(null)}
        onSave={(v) => {
          setDB((d) => ({
            ...d,
            transfers: upsert(d.transfers ?? [], v),
          }));
          toast.success(
            `Transferred ${money(v.amount, v.currency)} (${v.fromScope} → ${v.toScope})`,
          );
        }}
        onDelete={
          transferDraft &&
          (db.transfers ?? []).some((x) => x.id === transferDraft.id)
            ? (v) => {
                const removed =
                  (db.transfers ?? []).find((x) => x.id === v.id) ?? v;
                setDB((d) => ({
                  ...d,
                  transfers: (d.transfers ?? []).filter(
                    (x) => x.id !== removed.id,
                  ),
                }));
                showUndoToast("Transfer deleted", () =>
                  setDB((d) => ({
                    ...d,
                    transfers: upsert(d.transfers ?? [], removed),
                  })),
                );
              }
            : undefined
        }
      />

      {/* Traceability Drawer */}
      <TraceNumbersDrawer
        trace={tracePayload}
        privacyHidden={privacyHidden}
        onClose={() => setTracePayload(null)}
      />
    </>
  );
}
