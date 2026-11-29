import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  Briefcase,
  Calculator,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Landmark,
  Layers,
  Percent,
  Plus,
  Repeat,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Btn, Empty, Glass, SlideDrawer } from "@/components/rv/ui";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { upsert } from "@/components/rv/Crud";
import {
  buildAccountBalances,
  buildClientConcentration,
  buildProjectProfitability,
  buildReceivablesAgeing,
  buildRunwayMetrics,
  buildScopeSummaryTrace,
  buildThreeMonthCashForecast,
  detectRecurringExpenses,
  type AccountBalanceSummary,
  type FinanceScope,
  type FinanceTraceItem,
  type ReceivablesAgeingBucket,
} from "@/lib/finance-engine";
import {
  compactMoney,
  money,
  recordToUSD,
  safeKhrRate,
  setDB,
  shortDate,
  type Account,
  type AccountTransfer,
  type DB,
  type Expense,
} from "@/lib/store";
import { showUndoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";

export interface TraceViewPayload {
  title: string;
  subtitle: string;
  items: FinanceTraceItem[];
  summary?: {
    inflowsUSD: number;
    outflowsUSD: number;
    netTransferDeltaUSD?: number;
    totalUSD: number;
  };
}

export function TraceNumbersDrawer({
  trace,
  privacyHidden,
  onClose,
}: {
  trace: TraceViewPayload | null;
  privacyHidden: boolean;
  onClose: () => void;
}) {
  const mask = (val: number, signed = false, compact = false) => {
    if (privacyHidden) return "••••";
    return compact
      ? compactMoney(val, "USD", signed)
      : money(val, "USD", signed);
  };

  return (
    <SlideDrawer
      open={Boolean(trace)}
      onClose={onClose}
      title={trace?.title ?? "Trace Numbers"}
      subtitle={trace?.subtitle}
      side="right"
      widthClass="max-w-lg"
    >
      {trace && (
        <div className="space-y-4">
          {trace.summary && (
            <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-border bg-muted/35 p-3 sm:grid-cols-3">
              <div>
                <p className="label-mono">Inflows</p>
                <p className="font-num mt-0.5 text-sm font-bold text-positive">
                  {mask(trace.summary.inflowsUSD, false, true)}
                </p>
              </div>
              <div>
                <p className="label-mono">Outflows</p>
                <p className="font-num mt-0.5 text-sm font-bold text-destructive">
                  {mask(-trace.summary.outflowsUSD, false, true)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="label-mono">Net balance</p>
                <p className="font-num mt-0.5 text-sm font-bold text-foreground">
                  {mask(trace.summary.totalUSD, true, true)}
                </p>
              </div>
              {typeof trace.summary.netTransferDeltaUSD === "number" &&
                Math.abs(trace.summary.netTransferDeltaUSD) > 0.005 && (
                  <p className="col-span-2 text-[0.72rem] text-muted-foreground sm:col-span-3">
                    Includes{" "}
                    <span className="font-num font-semibold text-foreground">
                      {mask(trace.summary.netTransferDeltaUSD, true)}
                    </span>{" "}
                    net cross-scope transfers (excluded from income/expense
                    totals).
                  </p>
                )}
            </div>
          )}

          {trace.items.length === 0 ? (
            <Empty>No source transactions contribute to this number yet.</Empty>
          ) : (
            <div className="space-y-1">
              <p className="label-mono">
                Contributing entries ({trace.items.length})
              </p>
              <ul className="divide-y divide-border/75 rounded-2xl border border-border/80 bg-card/50">
                {trace.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {item.label}
                      </p>
                      <p className="truncate text-[0.7rem] text-muted-foreground">
                        {shortDate(item.date)} · {item.scope} ·{" "}
                        {item.accountLabel}
                        {item.note ? ` · ${item.note}` : ""}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "font-num shrink-0 font-semibold",
                        item.amountUSD > 0
                          ? "text-positive"
                          : item.amountUSD < 0
                            ? "text-destructive"
                            : "text-muted-foreground",
                      )}
                    >
                      {privacyHidden
                        ? "••••"
                        : item.amountUSD === 0
                          ? "$0.00"
                          : money(item.amountUSD, "USD", true)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </SlideDrawer>
  );
}

const RESERVE_PRESETS = [0, 10, 15, 20, 25] as const;

export function FinanceAnalyticsPanel({
  db,
  scope,
  privacyHidden,
  onNewTransfer,
  onEditTransfer,
  onEditExpense,
  onOpenTrace,
}: {
  db: DB;
  scope: FinanceScope;
  privacyHidden: boolean;
  onNewTransfer: (fromScope?: Account) => void;
  onEditTransfer: (tr: AccountTransfer) => void;
  onEditExpense?: ((exp: Expense) => void) | undefined;
  onOpenTrace?: ((payload: TraceViewPayload) => void) | undefined;
}) {
  const [localTrace, setLocalTrace] = useState<TraceViewPayload | null>(null);
  const [showCalcHow, setShowCalcHow] = useState(false);
  const [selectedArBucket, setSelectedArBucket] = useState<
    ReceivablesAgeingBucket["id"] | "all"
  >("all");
  const [showAllProjects, setShowAllProjects] = useState(false);

  const openTrace = (payload: TraceViewPayload) => {
    if (onOpenTrace) onOpenTrace(payload);
    else setLocalTrace(payload);
  };

  const fmt = (val: number, compact = false, signed = false) => {
    if (privacyHidden) return "••••";
    return compact
      ? compactMoney(val, "USD", signed)
      : money(val, "USD", signed);
  };

  const r = safeKhrRate(db.settings.khrRate);

  const accountBalances = useMemo(
    () => buildAccountBalances(db, scope),
    [db, scope],
  );
  const studioAccounts = useMemo(
    () => accountBalances.filter((a) => a.scope === "Studio"),
    [accountBalances],
  );
  const personalAccounts = useMemo(
    () => accountBalances.filter((a) => a.scope === "Personal"),
    [accountBalances],
  );

  const scopedTransfers = useMemo(() => {
    const all = [...(db.transfers ?? [])].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    if (scope === "Combined") return all;
    return all.filter((t) => t.fromScope === scope || t.toScope === scope);
  }, [db.transfers, scope]);

  const forecast = useMemo(
    () => buildThreeMonthCashForecast(db, scope),
    [db, scope],
  );
  const runways = useMemo(() => buildRunwayMetrics(db), [db]);
  const recurring = useMemo(
    () => detectRecurringExpenses(db, scope),
    [db, scope],
  );

  const ageing = useMemo(
    () => (scope === "Personal" ? null : buildReceivablesAgeing(db)),
    [db, scope],
  );
  const concentration = useMemo(
    () => (scope === "Personal" ? null : buildClientConcentration(db, 40)),
    [db, scope],
  );
  const projectProfitability = useMemo(
    () => (scope === "Personal" ? [] : buildProjectProfitability(db)),
    [db, scope],
  );

  const updateReservePct = (nextPct: number) => {
    const clamped = Math.max(0, Math.min(50, Math.round(nextPct)));
    const prevPct = db.settings.planningReservePct ?? 0;
    setDB((d) => ({
      ...d,
      settings: { ...d.settings, planningReservePct: clamped },
    }));
    showUndoToast(
      `Studio set-aside reserve set to ${clamped}% (estimate)`,
      () =>
        setDB((d) => ({
          ...d,
          settings: { ...d.settings, planningReservePct: prevPct },
        })),
    );
  };

  const deleteTransfer = (tr: AccountTransfer) => {
    setDB((d) => ({
      ...d,
      transfers: (d.transfers ?? []).filter((x) => x.id !== tr.id),
    }));
    showUndoToast("Transfer deleted", () =>
      setDB((d) => ({
        ...d,
        transfers: upsert(d.transfers ?? [], tr),
      })),
    );
  };

  const toggleExpenseRecurring = (
    expenseId: string,
    currentlyTagged: boolean,
  ) => {
    const target = db.expenses.find((e) => e.id === expenseId);
    if (!target) return;
    const prevRecurrence = target.recurrence ?? "none";
    const nextRecurrence = currentlyTagged ? "none" : "monthly";
    setDB((d) => ({
      ...d,
      expenses: d.expenses.map((e) =>
        e.id === expenseId ? { ...e, recurrence: nextRecurrence } : e,
      ),
    }));
    showUndoToast(
      currentlyTagged
        ? `Removed recurring tag on "${target.description || target.category}"`
        : `Marked "${target.description || target.category}" as monthly`,
      () =>
        setDB((d) => ({
          ...d,
          expenses: d.expenses.map((e) =>
            e.id === expenseId ? { ...e, recurrence: prevRecurrence } : e,
          ),
        })),
    );
  };

  const renderAccountGroup = (
    title: string,
    rows: AccountBalanceSummary[],
    icon: typeof Wallet,
    toneClass: string,
  ) => {
    const GroupIcon = icon;
    if (rows.length === 0) return null;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <GroupIcon className={cn("h-3.5 w-3.5", toneClass)} />
            {title}
          </span>
          <span className="font-num text-xs font-semibold text-muted-foreground">
            {fmt(
              rows.reduce((s, a) => s + a.balanceUSD, 0),
              false,
            )}
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {rows.map((acc) => (
            <button
              key={acc.key}
              type="button"
              onClick={() =>
                openTrace({
                  title: `${acc.scope} · ${acc.name}`,
                  subtitle: `${acc.txCount} ledger ${acc.txCount === 1 ? "entry" : "entries"}`,
                  items: acc.traceItems,
                  summary: {
                    inflowsUSD: acc.inflowsUSD,
                    outflowsUSD: acc.outflowsUSD,
                    netTransferDeltaUSD:
                      acc.transfersInUSD - acc.transfersOutUSD,
                    totalUSD: acc.balanceUSD,
                  },
                })
              }
              className="flex min-h-[68px] flex-col justify-between rounded-xl border border-border bg-secondary/45 p-3 text-left transition-colors hover:border-primary/45 hover:bg-secondary/75"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-foreground">
                  {acc.name}
                </span>
                <span className="font-num text-[0.68rem] text-muted-foreground">
                  {acc.txCount} tx
                </span>
              </div>
              <p
                className={cn(
                  "font-num mt-1 text-base font-bold",
                  acc.balanceUSD > 0
                    ? "text-foreground"
                    : acc.balanceUSD < 0
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {fmt(acc.balanceUSD)}
              </p>
              <p className="font-num mt-0.5 truncate text-[0.68rem] text-muted-foreground">
                In {fmt(acc.inflowsUSD, true)} · Out{" "}
                {fmt(acc.outflowsUSD, true)}
                {Math.abs(acc.transfersInUSD - acc.transfersOutUSD) > 0.01
                  ? ` · Tr ${fmt(acc.transfersInUSD - acc.transfersOutUSD, true, true)}`
                  : ""}
              </p>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const filteredArItems = useMemo(() => {
    if (!ageing) return [];
    if (selectedArBucket === "all") return ageing.items;
    return ageing.items.filter((i) => i.bucket === selectedArBucket);
  }, [ageing, selectedArBucket]);

  const visibleProjects = showAllProjects
    ? projectProfitability
    : projectProfitability.slice(0, 5);

  const scopeRunway = runways[scope];

  return (
    <div className="space-y-4">
      {/* 1. Accounts & Transfers */}
      <Glass>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 shrink-0 text-primary" />
              <h2 className="truncate font-display text-base font-bold sm:text-lg">
                {scope === "Combined"
                  ? "Accounts & Internal Transfers"
                  : `${scope} Accounts & Transfers`}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tap any account to trace every dollar. Transfers update balances
              without inflating P&amp;L.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn
              type="button"
              onClick={() => {
                const audit = buildScopeSummaryTrace(db, scope);
                openTrace({
                  title: `${scope} Balance Audit`,
                  subtitle: `Full ${scope.toLowerCase()} traceability`,
                  items: audit.items,
                  summary: {
                    inflowsUSD: audit.inflowsUSD,
                    outflowsUSD: audit.outflowsUSD,
                    netTransferDeltaUSD: audit.netTransferDeltaUSD,
                    totalUSD: audit.liquidBalanceUSD,
                  },
                });
              }}
              className="min-h-[40px] px-3 text-xs"
            >
              Trace balance
            </Btn>
            <Btn
              type="button"
              variant="gold"
              onClick={() =>
                onNewTransfer(scope === "Personal" ? "Personal" : "Studio")
              }
              className="min-h-[40px] px-3 text-xs"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Transfer
            </Btn>
          </div>
        </div>

        <div className="space-y-4">
          {(scope === "Studio" || scope === "Combined") &&
            renderAccountGroup(
              "Studio accounts",
              studioAccounts,
              Briefcase,
              "text-primary",
            )}
          {(scope === "Personal" || scope === "Combined") &&
            renderAccountGroup(
              "Personal accounts",
              personalAccounts,
              Wallet,
              "text-positive",
            )}
        </div>

        {/* Transfers List */}
        <div className="mt-4 border-t border-border/70 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="label-mono">
              Recent transfers ({scopedTransfers.length})
            </span>
            {scopedTransfers.length === 0 && (
              <button
                type="button"
                onClick={() =>
                  onNewTransfer(scope === "Personal" ? "Personal" : "Studio")
                }
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Record first transfer
              </button>
            )}
          </div>
          {scopedTransfers.length > 0 && (
            <ul className="divide-y divide-border/70">
              {scopedTransfers.slice(0, 6).map((tr) => {
                const usd = recordToUSD(tr, r);
                const directionSign =
                  scope === "Combined"
                    ? ""
                    : tr.fromScope === tr.toScope
                      ? ""
                      : tr.toScope === scope
                        ? "+"
                        : "-";
                return (
                  <li key={tr.id}>
                    <SwipeRow
                      onEdit={() => onEditTransfer(tr)}
                      onDelete={() => deleteTransfer(tr)}
                    >
                      <button
                        type="button"
                        onClick={() => onEditTransfer(tr)}
                        className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-muted"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-border bg-muted text-primary">
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                              {tr.fromScope} {tr.fromAccount} → {tr.toScope}{" "}
                              {tr.toAccount}
                            </p>
                            <p className="truncate text-[0.72rem] text-muted-foreground">
                              {shortDate(tr.date)}
                              {tr.note ? ` · ${tr.note}` : ""}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            "font-num shrink-0 text-xs font-semibold sm:text-sm",
                            directionSign === "+"
                              ? "text-positive"
                              : directionSign === "-"
                                ? "text-destructive"
                                : "text-foreground",
                          )}
                        >
                          {privacyHidden
                            ? "••••"
                            : `${directionSign}${money(tr.amount, tr.currency)}`}
                          {!privacyHidden && tr.currency === "KHR" && (
                            <span className="ml-1 text-[0.68rem] font-normal text-muted-foreground">
                              ({compactMoney(usd)})
                            </span>
                          )}
                        </span>
                      </button>
                    </SwipeRow>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Glass>

      {/* 2. 3-Month Forecast (Estimate), Runway & Set-Aside % */}
      <Glass>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <TrendingUp className="h-4 w-4 shrink-0 text-primary" />
              <h2 className="font-display text-base font-bold sm:text-lg">
                3-Month Cash Forecast
              </h2>
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
                Estimate
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {scope} cash runway &amp; 3-month projection computed strictly
              from logged entries
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCalcHow((s) => !s)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/45"
            aria-expanded={showCalcHow}
          >
            <Calculator className="h-3.5 w-3.5 text-primary" />
            <span>How is this calculated?</span>
            {showCalcHow ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Top Forecast & Runway Summary */}
        <div className="grid gap-3 border-y border-border/70 py-3 sm:grid-cols-3">
          <div>
            <p className="label-mono">Starting cash</p>
            <p className="font-num mt-0.5 text-xl font-bold text-foreground">
              {fmt(forecast.startingBalanceUSD)}
            </p>
            <p className="mt-0.5 text-[0.7rem] text-muted-foreground">
              Current {scope.toLowerCase()} liquid balance
            </p>
          </div>
          <div>
            <p className="label-mono">3-mo ending (estimate)</p>
            <p
              className={cn(
                "font-num mt-0.5 text-xl font-bold",
                forecast.endingBalance3MoUSD >= 0
                  ? "text-positive"
                  : "text-destructive",
              )}
            >
              {fmt(forecast.endingBalance3MoUSD)}
            </p>
            <p className="font-num mt-0.5 text-[0.7rem] text-muted-foreground">
              +{fmt(forecast.totalProjectedInUSD, true)} in ·{" "}
              {fmt(-forecast.totalProjectedOutUSD, true, true)} out (est.)
            </p>
          </div>
          <div>
            <p className="label-mono">Runway (estimate)</p>
            <p className="font-num mt-0.5 text-base font-bold text-foreground sm:text-lg">
              {scopeRunway.statusLabel}
            </p>
            <p className="font-num mt-0.5 text-[0.7rem] text-muted-foreground">
              Gross burn:{" "}
              {scopeRunway.grossBurnRunwayMonths !== null
                ? `${scopeRunway.grossBurnRunwayMonths} mo (est.)`
                : "—"}{" "}
              · Avg out {fmt(scopeRunway.avgMonthlyOutUSD, true)}/mo
            </p>
          </div>
        </div>

        {/* Combined Runway Split (never mix Studio & Personal runway silently) */}
        {scope === "Combined" && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {(["Studio", "Personal"] as const).map((sub) => {
              const rm = runways[sub];
              return (
                <div
                  key={sub}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/25 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {sub} Runway (estimate)
                    </p>
                    <p className="font-num text-[0.7rem] text-muted-foreground">
                      Cash {fmt(rm.liquidBalanceUSD, true)} · Burn{" "}
                      {fmt(rm.avgMonthlyOutUSD, true)}/mo
                    </p>
                  </div>
                  <span className="font-num text-right font-semibold text-foreground">
                    {rm.statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Set-Aside % Reserve Control (Studio / Combined) */}
        {scope !== "Personal" && (
          <div className="mt-3 rounded-xl border border-border bg-muted/25 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Percent className="h-3.5 w-3.5 text-primary" />
                  <span>
                    Studio Set-Aside Reserve ({forecast.reservePct}% · estimate)
                  </span>
                </p>
                <p className="mt-0.5 text-[0.72rem] text-muted-foreground">
                  3-month buffer set aside on positive net months:{" "}
                  <span className="font-num font-semibold text-foreground">
                    {fmt(forecast.totalReserveEstimateUSD)}
                  </span>{" "}
                  (internal reserve estimate only)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {RESERVE_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => updateReservePct(pct)}
                    className={cn(
                      "font-num min-h-[36px] rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                      forecast.reservePct === pct
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background/70 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 3-Month Table */}
        <div className="mt-3 space-y-1.5">
          {forecast.months.map((m) => (
            <div
              key={m.month}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border/70 bg-secondary/35 px-3 py-2.5 text-xs sm:grid-cols-[120px_1fr_1fr_auto]"
            >
              <div>
                <p className="font-semibold text-foreground">{m.label}</p>
                <p className="text-[0.68rem] text-muted-foreground">Estimate</p>
              </div>
              <div className="hidden sm:block">
                <p className="text-[0.68rem] text-muted-foreground">
                  Inflow (est.)
                </p>
                <p className="font-num font-semibold text-positive">
                  +{fmt(m.totalProjectedInUSD, true)}
                  {m.scheduledArUSD > 0 && !privacyHidden && (
                    <span className="ml-1 text-[0.68rem] font-normal text-muted-foreground">
                      (incl. {compactMoney(m.scheduledArUSD)} A/R)
                    </span>
                  )}
                </p>
              </div>
              <div className="hidden sm:block">
                <p className="text-[0.68rem] text-muted-foreground">
                  Out {m.reserveSetAsideUSD > 0 ? "+ reserve " : ""}(est.)
                </p>
                <p className="font-num font-semibold text-destructive">
                  -{fmt(m.projectedOutUSD + m.reserveSetAsideUSD, true)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-num font-bold text-foreground">
                  {fmt(m.endingBalanceUSD)}
                </p>
                <p
                  className={cn(
                    "font-num text-[0.68rem] font-semibold",
                    m.projectedNetUSD >= 0
                      ? "text-positive"
                      : "text-destructive",
                  )}
                >
                  {fmt(m.projectedNetUSD, true, true)} net
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Transparent Explanation */}
        {showCalcHow && (
          <div className="mt-3 space-y-2.5 rounded-2xl border border-primary/30 bg-primary/5 p-3.5 text-xs">
            <p className="flex items-start gap-2 font-medium text-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{forecast.calculationSummary}</span>
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {forecast.calculationInputs.map((inp) => (
                <div
                  key={inp.label}
                  className="rounded-xl border border-border/80 bg-card/80 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-muted-foreground">
                      {inp.label}
                    </span>
                    <span className="font-num font-bold text-foreground">
                      {privacyHidden ? "••••" : inp.value}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                    {inp.detail}
                  </p>
                </div>
              ))}
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[0.7rem] text-muted-foreground">
              {forecast.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        )}
      </Glass>

      {/* 3. Studio Health: Receivables Ageing, Client Concentration, Project Profitability */}
      {scope !== "Personal" && ageing && concentration && (
        <Glass>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" />
                <h2 className="font-display text-base font-bold sm:text-lg">
                  Studio Health &amp; Profitability
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Receivables ageing, client concentration risk, and per-project
                margins
              </p>
            </div>
            <span className="font-num text-xs font-semibold text-muted-foreground">
              Open A/R {fmt(ageing.totalOpenARUSD)} ({ageing.openCount})
            </span>
          </div>

          {/* Client Concentration Flag */}
          <div
            className={cn(
              "mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs",
              concentration.flagged
                ? "border-amber-500/45 bg-amber-500/10 text-foreground"
                : "border-border bg-muted/25 text-muted-foreground",
            )}
          >
            {concentration.flagged ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            ) : (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-foreground">
                {concentration.flagged
                  ? `Client concentration flag (≥ ${concentration.thresholdPct}%)`
                  : "Client revenue diversification healthy"}
              </p>
              <p className="mt-0.5 text-[0.72rem]">
                {concentration.flagged && concentration.flagReason
                  ? concentration.flagReason
                  : concentration.topBilledClient
                    ? `Largest client (${concentration.topBilledClient.clientName}) represents ${concentration.topBilledClient.billedSharePct}% of studio billing.`
                    : "No sent client invoices yet."}
              </p>
            </div>
          </div>

          {/* Receivables Ageing Buckets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="label-mono">Receivables ageing</span>
              {selectedArBucket !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedArBucket("all")}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Show all ({ageing.items.length})
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ageing.buckets.map((b) => {
                const active = selectedArBucket === b.id;
                const overdue = b.id !== "current" && b.amountUSD > 0;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setSelectedArBucket((cur) =>
                        cur === b.id ? "all" : b.id,
                      )
                    }
                    className={cn(
                      "min-h-[62px] rounded-xl border p-2.5 text-left transition-colors",
                      active
                        ? "border-primary bg-primary/12"
                        : overdue
                          ? "border-destructive/35 bg-destructive/5 hover:border-destructive/60"
                          : "border-border bg-secondary/40 hover:border-primary/40",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 text-[0.7rem]">
                      <span className="font-medium text-muted-foreground">
                        {b.label}
                      </span>
                      <span className="font-num text-muted-foreground">
                        {b.count}
                      </span>
                    </div>
                    <p
                      className={cn(
                        "font-num mt-1 text-sm font-bold",
                        overdue ? "text-destructive" : "text-foreground",
                      )}
                    >
                      {fmt(b.amountUSD, true)}
                    </p>
                  </button>
                );
              })}
            </div>

            {filteredArItems.length > 0 && (
              <ul className="divide-y divide-border/70 rounded-xl border border-border/80 bg-card/40">
                {filteredArItems.slice(0, 6).map((inv) => (
                  <li key={inv.invoiceId}>
                    <Link
                      to="/invoices/$id"
                      params={{ id: inv.invoiceId }}
                      className="flex min-h-[46px] items-center justify-between gap-3 px-3 py-2 text-xs transition-colors hover:bg-muted/60"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                          {inv.clientName} · {inv.no}
                        </p>
                        <p className="truncate text-[0.7rem] text-muted-foreground">
                          Due {shortDate(inv.due)}
                          {inv.daysOverdue > 0
                            ? ` · ${inv.daysOverdue}d overdue`
                            : " · Current"}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "font-num shrink-0 font-bold",
                          inv.daysOverdue > 0
                            ? "text-destructive"
                            : "text-foreground",
                        )}
                      >
                        {fmt(inv.balanceUSD)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Project Profitability */}
          <div className="mt-5 border-t border-border/70 pt-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="label-mono">
                Project profitability ({projectProfitability.length})
              </span>
              {projectProfitability.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllProjects((s) => !s)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {showAllProjects
                    ? "Show top 5"
                    : `Show all (${projectProfitability.length})`}
                </button>
              )}
            </div>

            {visibleProjects.length === 0 ? (
              <Empty>No studio projects recorded yet.</Empty>
            ) : (
              <div className="space-y-2">
                {visibleProjects.map((row) => (
                  <button
                    key={row.projectId}
                    type="button"
                    onClick={() =>
                      openTrace({
                        title: `${row.code} · ${row.name}`,
                        subtitle: `${row.clientName} · Collected ${fmt(row.collectedUSD)} vs Direct costs ${fmt(row.directCostUSD)}`,
                        items: row.traceItems,
                        summary: {
                          inflowsUSD: row.collectedUSD,
                          outflowsUSD: row.directCostUSD,
                          totalUSD: row.netCollectedProfitUSD,
                        },
                      })
                    }
                    className="flex w-full flex-col gap-2 rounded-xl border border-border/80 bg-secondary/35 p-3 text-left transition-colors hover:border-primary/45 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                        {row.code} · {row.name}
                      </p>
                      <p className="truncate text-[0.72rem] text-muted-foreground">
                        {row.clientName} · Quote {fmt(row.quoteUSD, true)} ·
                        Invoiced {fmt(row.invoicedUSD, true)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border/60 pt-2 text-xs sm:border-t-0 sm:pt-0 sm:text-right">
                      <div>
                        <p className="text-[0.68rem] text-muted-foreground">
                          Collected / Cost
                        </p>
                        <p className="font-num font-medium text-foreground">
                          {fmt(row.collectedUSD, true)} /{" "}
                          {fmt(row.directCostUSD, true)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[0.68rem] text-muted-foreground">
                          Net Profit
                        </p>
                        <p
                          className={cn(
                            "font-num font-bold",
                            row.netCollectedProfitUSD >= 0
                              ? "text-positive"
                              : "text-destructive",
                          )}
                        >
                          {fmt(row.netCollectedProfitUSD, true, true)}
                          {row.marginPct !== null && !privacyHidden && (
                            <span className="ml-1 text-[0.68rem] font-normal text-muted-foreground">
                              ({row.marginPct}%)
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Glass>
      )}

      {/* 4. Recurring Expenses & Subscriptions */}
      <Glass>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-primary" />
              <h2 className="font-display text-base font-bold sm:text-lg">
                Recurring Bills &amp; Subscriptions
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tagged subscriptions and multi-month repeating{" "}
              {scope.toLowerCase()} expenses
            </p>
          </div>
          <div className="text-right">
            <p className="font-num text-sm font-bold text-foreground">
              {fmt(recurring.monthlyTotalUSD)}/mo{" "}
              <span className="text-[0.68rem] font-normal text-muted-foreground">
                (est.)
              </span>
            </p>
            <p className="font-num text-[0.7rem] text-muted-foreground">
              ~{fmt(recurring.annualizedTotalUSD, true)}/yr
            </p>
          </div>
        </div>

        {recurring.items.length === 0 ? (
          <Empty>
            No recurring expenses tagged or detected in {scope} yet. Mark any
            expense as Monthly when saving to track subscriptions.
          </Empty>
        ) : (
          <ul className="divide-y divide-border/75">
            {recurring.items.map((item) => {
              const expMatch = db.expenses.find((e) => e.id === item.expenseId);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => expMatch && onEditExpense?.(expMatch)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-border bg-muted text-primary">
                      <Clock className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">
                        {item.label}
                      </p>
                      <p className="truncate text-[0.7rem] text-muted-foreground">
                        {item.account} · {item.category} · {item.cadence} ·{" "}
                        {item.source === "tagged"
                          ? "Tagged"
                          : `Detected (${item.occurrences}×)`}{" "}
                        · Next {shortDate(item.nextExpectedDate)}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-num font-bold text-destructive">
                      {fmt(-item.monthlyEquivalentUSD)}/mo
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        toggleExpenseRecurring(
                          item.expenseId,
                          item.source === "tagged",
                        )
                      }
                      className="min-h-[36px] rounded-lg border border-border bg-secondary px-2.5 text-[0.7rem] font-medium text-foreground transition-colors hover:border-primary/45"
                    >
                      {item.source === "tagged"
                        ? "Stop repeat"
                        : "Mark monthly"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Glass>

      {!onOpenTrace && (
        <TraceNumbersDrawer
          trace={localTrace}
          privacyHidden={privacyHidden}
          onClose={() => setLocalTrace(null)}
        />
      )}
    </div>
  );
}
