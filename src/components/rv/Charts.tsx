import { useCallback, useMemo, useState } from "react";
import { CreditCard, Landmark, PieChart as PieIcon, Plus } from "lucide-react";
import {
  D3DonutChart,
  D3SeriesChart,
  type D3DonutSlice,
  type D3SeriesDatum,
} from "@/components/rv/D3Primitives";
import { Btn, Glass, SlidingTabs } from "@/components/rv/ui";
import {
  categoryIcon,
  incomeSourceIcon,
  paymentCardIcon,
} from "@/components/rv/FinanceIcons";
import type { CategoryStatItem } from "@/components/rv/FinanceVisuals";
import {
  CHART_LENS_OPTIONS,
  CHART_MODE_OPTIONS,
  ChartModeCycleButton,
  type ChartLens,
  type ChartMode,
} from "@/lib/chart-options";
import {
  cardKind,
  cardSpendSeries,
  compactMoney,
  expenseAccount,
  money,
  recordToUSD,
  revenueByPillar,
  safeKhrRate,
  today,
  type Account,
  type DB,
  type PersonalRange,
} from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";
import { cn } from "@/lib/utils";

export {
  CHART_LENS_OPTIONS,
  CHART_MODE_OPTIONS,
  ChartModeCycleButton,
  type ChartLens,
  type ChartMode,
};

const PIE_PALETTE = [
  "var(--chart-1)", // Primary System Blue
  "var(--chart-2)", // Expense / Secondary Red
  "var(--chart-3)", // Profit / Net Green
  "var(--chart-4)", // Neutral Gray
  "var(--chart-5)", // Warning / Pending Orange
  "var(--blue-strong)", // Deep Cobalt
  "oklch(0.60 0.13 285)", // Supporting Indigo
  "oklch(0.60 0.11 195)", // Supporting Teal
];

export interface SparkPoint {
  label: string;
  fullDate?: string;
  v: number;
  inn?: number;
  out?: number;
  count?: number;
}

export function SparklineWithDates({
  data,
  gradientId = "rv-spark",
  valueLabel = "Balance",
}: {
  data: SparkPoint[];
  gradientId?: string;
  valueLabel?: string;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const mapRow = useCallback(
    (p: SparkPoint): D3SeriesDatum => ({
      label: p.label,
      primary: p.v,
    }),
    [],
  );

  return (
    <div className="my-4 h-28 w-full shrink-0">
      <D3SeriesChart
        rows={data}
        mapRow={mapRow}
        mode="area"
        height={112}
        gradientId={gradientId}
        primaryColor="var(--chart-1)"
        showZeroLine
        yAxisWidth={0}
        formatY={(v) => (privacyHidden ? "••••" : compactMoney(v))}
        renderTooltip={(p) => (
          <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
            <p className="font-num text-[0.68rem] text-muted-foreground">
              {p.fullDate || p.label}
            </p>
            <p className="font-num mt-0.5 font-semibold text-primary">
              {valueLabel}: {privacyHidden ? "••••" : money(p.v)}
            </p>
            {(p.inn !== undefined || p.out !== undefined) && (
              <p className="font-num mt-0.5 text-[0.68rem] text-muted-foreground">
                {p.inn !== undefined
                  ? `In ${privacyHidden ? "••••" : compactMoney(p.inn)}`
                  : ""}
                {p.inn !== undefined && p.out !== undefined ? " · " : ""}
                {p.out !== undefined
                  ? `Out ${privacyHidden ? "••••" : compactMoney(p.out)}`
                  : ""}
              </p>
            )}
            {p.count !== undefined && p.count > 0 && (
              <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                {p.count} {p.count === 1 ? "entry" : "entries"}
              </p>
            )}
          </div>
        )}
      />
    </div>
  );
}

export interface TrendRow {
  label: string;
  fullDate?: string;
  inCount?: number;
  outCount?: number;
  count?: number;
}

function numField(row: object, key: string): number {
  return Number((row as Record<string, unknown>)[key] ?? 0);
}

export function TrendChartCanvas({
  mode,
  data,
  primaryKey,
  primaryName,
  secondaryKey,
  secondaryName,
  gradientId = "rv-cf",
  height = 224,
  isNetMetric = false,
  hideSecondary = false,
}: {
  mode: ChartMode;
  data: readonly TrendRow[];
  primaryKey: string;
  primaryName: string;
  secondaryKey: string;
  secondaryName: string;
  gradientId?: string;
  xInterval?: number | "preserveStartEnd" | undefined;
  height?: number;
  isNetMetric?: boolean | undefined;
  hideSecondary?: boolean | undefined;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const chartData = useMemo(() => [...data], [data]);

  const mapRow = useCallback(
    (entry: TrendRow): D3SeriesDatum => {
      const pVal = numField(entry, primaryKey);
      const sVal = numField(entry, secondaryKey);
      return {
        label: entry.label,
        primary: pVal,
        secondary: sVal,
        primaryColor: isNetMetric
          ? pVal >= 0
            ? "var(--positive)"
            : "var(--destructive)"
          : "var(--chart-1)",
        primaryOpacity: isNetMetric ? 0.85 : 0.92,
      };
    },
    [primaryKey, secondaryKey, isNetMetric],
  );

  return (
    <div className="w-full shrink-0" style={{ height }}>
      <D3SeriesChart
        rows={chartData}
        mapRow={mapRow}
        mode={mode}
        height={height}
        gradientId={gradientId}
        primaryColor={isNetMetric ? "var(--positive)" : "var(--chart-1)"}
        secondaryColor="var(--chart-4)"
        showSecondary={!hideSecondary}
        showZeroLine={isNetMetric}
        yAxisWidth={48}
        formatY={(v) => (privacyHidden ? "••••" : compactMoney(v))}
        renderTooltip={(row) => {
          const primaryVal = numField(row, primaryKey);
          const secondaryVal = numField(row, secondaryKey);
          const txCount =
            row.count ??
            (row.inCount !== undefined || row.outCount !== undefined
              ? (row.inCount ?? 0) + (row.outCount ?? 0)
              : undefined);
          return (
            <div className="min-w-44 rounded-xl border border-border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
              <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-1.5">
                <span className="font-medium text-foreground">
                  {row.fullDate || row.label}
                </span>
                {txCount !== undefined && (
                  <span className="font-num text-[0.68rem] text-muted-foreground">
                    {txCount} tx
                  </span>
                )}
              </div>
              <div className="mt-1.5 space-y-1">
                <div className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        background: isNetMetric
                          ? primaryVal >= 0
                            ? "var(--positive)"
                            : "var(--destructive)"
                          : "var(--chart-1)",
                      }}
                    />
                    {primaryName}
                  </span>
                  <span
                    className={cn(
                      "font-num font-semibold",
                      isNetMetric
                        ? primaryVal >= 0
                          ? "text-positive"
                          : "text-destructive"
                        : "text-primary",
                    )}
                  >
                    {privacyHidden
                      ? "••••"
                      : isNetMetric
                        ? money(primaryVal, "USD", true)
                        : money(primaryVal)}
                  </span>
                </div>
                {!hideSecondary && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span className="h-2 w-2 rounded-full bg-muted-foreground" />
                      {secondaryName}
                    </span>
                    <span className="font-num text-foreground">
                      {privacyHidden ? "••••" : money(secondaryVal)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        }}
      />
      <table className="sr-only">
        <caption>
          {primaryName}
          {!hideSecondary ? ` and ${secondaryName}` : ""} trend data
        </caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">{primaryName}</th>
            {!hideSecondary && <th scope="col">{secondaryName}</th>}
          </tr>
        </thead>
        <tbody>
          {chartData.map((row, idx) => (
            <tr key={`${row.label}-${idx}`}>
              <td>{row.fullDate || row.label}</td>
              <td>
                {privacyHidden
                  ? "Hidden"
                  : money(numField(row, primaryKey), "USD", isNetMetric)}
              </td>
              {!hideSecondary && (
                <td>
                  {privacyHidden
                    ? "Hidden"
                    : money(numField(row, secondaryKey))}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type PieMode = "expenses" | "revenue" | "income";
type PieGroupBy = "category" | "method";

export function BreakdownPieCard({
  db,
  account = "Personal",
  personalItems,
  studioItems,
  personalIncomeItems,
  scopeLabel,
  dateSet,
  monthSet,
  onSelectCategory,
  onEmptyAction,
  delay = 140,
}: {
  db: DB;
  account?: Account | "Combined";
  personalItems: CategoryStatItem[];
  studioItems: CategoryStatItem[];
  personalIncomeItems?: { source: string; totalUSD: number; count: number }[];
  scopeLabel: string;
  dateSet?: Set<string> | null | undefined;
  monthSet?: Set<string> | null | undefined;
  onSelectCategory?: ((acc: Account, category: string) => void) | undefined;
  onEmptyAction?: ((mode: PieMode) => void) | undefined;
  delay?: number;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const [pieMode, setPieMode] = useState<PieMode>(
    account === "Studio" ? "revenue" : "expenses",
  );
  const [groupBy, setGroupBy] = useState<PieGroupBy>("category");
  const [activeSliceName, setActiveSliceName] = useState<string | null>(null);

  const effectiveMode: PieMode =
    account === "Personal" && pieMode === "revenue"
      ? "expenses"
      : account === "Studio" && pieMode === "income"
        ? "expenses"
        : pieMode;

  const canGroupMethod =
    account === "Personal" &&
    (effectiveMode === "expenses" || effectiveMode === "income");

  const effectiveGroup: PieGroupBy = canGroupMethod ? groupBy : "category";

  const slices = useMemo(() => {
    const r = safeKhrRate(db.settings.khrRate);
    const matchesPeriod = (dt: string) => {
      if (dateSet) return dateSet.has(dt);
      if (monthSet) return monthSet.has(dt.slice(0, 7));
      return true;
    };

    if (effectiveMode === "revenue" && account !== "Personal") {
      return revenueByPillar(db).map((x, idx) => ({
        name: x.label,
        value: Math.round(x.totalUSD * 100) / 100,
        count: x.count,
        color: PIE_PALETTE[idx % PIE_PALETTE.length]!,
        account: "Studio" as Account,
        clickable: false,
      }));
    }

    if (effectiveMode === "income" && account === "Personal") {
      if (effectiveGroup === "method") {
        const mMap = new Map<string, { usd: number; count: number }>();
        for (const inc of db.personalIncome ?? []) {
          if (!matchesPeriod(inc.date)) continue;
          const k = inc.accountMethod?.trim() || "Bank";
          const cur = mMap.get(k) ?? { usd: 0, count: 0 };
          cur.usd += recordToUSD(inc, r);
          cur.count += 1;
          mMap.set(k, cur);
        }
        return Array.from(mMap.entries())
          .sort((a, b) => b[1].usd - a[1].usd)
          .slice(0, 7)
          .map(([name, val], idx) => ({
            name,
            value: Math.round(val.usd * 100) / 100,
            count: val.count,
            color: PIE_PALETTE[idx % PIE_PALETTE.length]!,
            account: "Personal" as Account,
            clickable: false,
          }));
      }

      return (personalIncomeItems ?? []).slice(0, 7).map((x, idx) => ({
        name: x.source,
        value: Math.round(x.totalUSD * 100) / 100,
        count: x.count,
        color: PIE_PALETTE[idx % PIE_PALETTE.length]!,
        account: "Personal" as Account,
        clickable: false,
      }));
    }

    if (effectiveGroup === "method" && account === "Personal") {
      const mMap = new Map<string, { usd: number; count: number }>();
      for (const e of db.expenses) {
        if (expenseAccount(e) !== "Personal") continue;
        if (!matchesPeriod(e.date)) continue;
        const k = e.vendor?.trim() || "Other";
        const cur = mMap.get(k) ?? { usd: 0, count: 0 };
        cur.usd += recordToUSD(e, r);
        cur.count += 1;
        mMap.set(k, cur);
      }
      return Array.from(mMap.entries())
        .sort((a, b) => b[1].usd - a[1].usd)
        .slice(0, 8)
        .map(([name, val], idx) => ({
          name,
          value: Math.round(val.usd * 100) / 100,
          count: val.count,
          color: PIE_PALETTE[idx % PIE_PALETTE.length]!,
          account: "Personal" as Account,
          clickable: false,
        }));
    }

    const source =
      account === "Studio"
        ? studioItems.map((i) => ({ ...i, acc: "Studio" as Account }))
        : account === "Personal"
          ? personalItems.map((i) => ({ ...i, acc: "Personal" as Account }))
          : [
              ...studioItems.map((i) => ({ ...i, acc: "Studio" as Account })),
              ...personalItems.map((i) => ({
                ...i,
                acc: "Personal" as Account,
              })),
            ].sort((a, b) => b.totalUSD - a.totalUSD);

    return source.slice(0, 8).map((item, idx) => ({
      name: item.category,
      value: Math.round(item.totalUSD * 100) / 100,
      count: item.count,
      color: PIE_PALETTE[idx % PIE_PALETTE.length]!,
      account: item.acc,
      clickable: true,
    }));
  }, [
    effectiveMode,
    effectiveGroup,
    db,
    account,
    personalItems,
    studioItems,
    personalIncomeItems,
    dateSet,
    monthSet,
  ]);

  const total = slices.reduce(
    (sum, slice) =>
      sum + (Number.isFinite(slice.value) ? Math.max(0, slice.value) : 0),
    0,
  );
  const donutSlices: D3DonutSlice[] = useMemo(
    () =>
      slices.map((s) => ({
        id: s.name,
        value: s.value,
        color: s.color,
        clickable: s.clickable,
      })),
    [slices],
  );

  const activeSlice = slices.find((x) => x.name === activeSliceName) ?? null;

  return (
    <Glass delay={delay} className="flex h-full flex-col justify-between">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <PieIcon className="h-4 w-4 shrink-0 text-primary" />
          <h2 className="truncate font-medium leading-tight">
            {effectiveMode === "revenue"
              ? "Revenue by pillar"
              : effectiveMode === "income"
                ? `Income · ${scopeLabel}`
                : `${
                    account === "Personal"
                      ? "Spending"
                      : account === "Combined"
                        ? "Combined spend"
                        : "Studio costs"
                  } · ${scopeLabel}`}
          </h2>
        </div>
        <div className="max-w-full shrink-0">
          <SlidingTabs
            size="xs"
            tone="invert"
            layoutGroup={`pie-mode-${account}`}
            value={effectiveMode}
            onChange={setPieMode}
            options={
              account === "Personal"
                ? [
                    { id: "expenses", label: "Spending" },
                    { id: "income", label: "Income" },
                  ]
                : [
                    { id: "expenses", label: "Expenses" },
                    { id: "revenue", label: "Revenue" },
                  ]
            }
          />
        </div>
      </div>

      {canGroupMethod && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[0.7rem]">
          <span className="hidden text-muted-foreground sm:inline">
            {effectiveGroup === "method"
              ? "Grouped by card"
              : effectiveMode === "income"
                ? "Grouped by source"
                : "Grouped by category"}
          </span>
          <div className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-secondary/70 p-0.5">
            <button
              type="button"
              onClick={() => setGroupBy("category")}
              className={cn(
                "min-h-[44px] rounded-md px-3 py-1 text-xs font-medium transition-colors sm:min-h-[32px] sm:px-2.5 sm:text-[0.7rem]",
                effectiveGroup === "category"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {effectiveMode === "income" ? "By Source" : "By Category"}
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("method")}
              className={cn(
                "min-h-[44px] rounded-md px-3 py-1 text-xs font-medium transition-colors sm:min-h-[32px] sm:px-2.5 sm:text-[0.7rem]",
                effectiveGroup === "method"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              By Card
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-[248px] flex-1 flex-col justify-center">
        {slices.length === 0 || total <= 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {effectiveMode === "income"
                ? `No personal income logged in ${scopeLabel}.`
                : `No breakdown data in ${scopeLabel}.`}
            </p>
            {onEmptyAction && (
              <Btn
                type="button"
                onClick={() => onEmptyAction(effectiveMode)}
                className="min-h-[44px] px-3.5 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5 text-primary" />
                {effectiveMode === "income" ? "Log income" : "Add expense"}
              </Btn>
            )}
          </div>
        ) : (
          <div className="grid items-center gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
            <D3DonutChart
              slices={donutSlices}
              size={192}
              innerRadius={54}
              outerRadius={84}
              activeId={activeSliceName}
              onSliceTap={(slice) => {
                const full = slices.find((x) => x.name === slice.id);
                if (!full) return;
                if (activeSliceName !== full.name) {
                  setActiveSliceName(full.name);
                  return;
                }
                if (full.clickable && onSelectCategory) {
                  onSelectCategory(full.account, full.name);
                } else {
                  setActiveSliceName(null);
                }
              }}
              centerContent={
                <>
                  <span className="label-mono max-w-[92px] truncate text-[0.6rem]">
                    {activeSlice ? activeSlice.name : "Total"}
                  </span>
                  <span
                    className="font-num text-xl font-bold tracking-tight text-foreground"
                    title={
                      privacyHidden
                        ? "••••"
                        : money(activeSlice ? activeSlice.value : total)
                    }
                  >
                    {privacyHidden
                      ? "••••"
                      : compactMoney(activeSlice ? activeSlice.value : total)}
                  </span>
                  <span className="font-num text-[0.68rem] text-muted-foreground">
                    {activeSlice && total > 0
                      ? `${Math.round((activeSlice.value / total) * 100)}%`
                      : `${slices.length} ${slices.length === 1 ? "slice" : "slices"}`}
                  </span>
                </>
              }
              renderTooltip={(slice) => {
                const s = slices.find((x) => x.name === slice.id);
                if (!s) return null;
                const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
                return (
                  <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
                    <p className="font-medium text-foreground">{s.name}</p>
                    <p className="font-num mt-0.5 font-semibold text-primary">
                      {privacyHidden ? "••••" : money(s.value)} ({pct}%)
                    </p>
                    <p className="font-num text-[0.68rem] text-muted-foreground">
                      {s.count} {s.count === 1 ? "item" : "items"}
                    </p>
                  </div>
                );
              }}
            />

            <ul className="space-y-1">
              {slices.map((s) => {
                const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
                const active = activeSliceName === s.name;
                const CatIcon =
                  effectiveGroup === "method"
                    ? paymentCardIcon(s.name)
                    : effectiveMode === "income"
                      ? incomeSourceIcon(s.name)
                      : categoryIcon(s.name);
                return (
                  <li key={s.name}>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeSliceName !== s.name) {
                          setActiveSliceName(s.name);
                          return;
                        }
                        if (s.clickable && onSelectCategory) {
                          onSelectCategory(s.account, s.name);
                        } else {
                          setActiveSliceName(null);
                        }
                      }}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors sm:min-h-[34px] sm:px-2 sm:py-1.5",
                        active ? "bg-primary/12" : "hover:bg-muted",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: s.color }}
                        />
                        <CatIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate text-xs font-medium text-foreground">
                          {s.name}
                        </span>
                      </span>
                      <span className="font-num flex shrink-0 items-center gap-2 text-xs">
                        <span className="text-muted-foreground">{pct}%</span>
                        <span className="font-semibold text-foreground">
                          {privacyHidden ? "••••" : compactMoney(s.value)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Glass>
  );
}

export function PeriodBarPulseCard({
  title,
  subtitle,
  data,
  valueKey,
  delay = 160,
}: {
  title: string;
  subtitle: string;
  data: readonly TrendRow[];
  valueKey: string;
  delay?: number;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const chartData = useMemo(() => [...data], [data]);
  const peak = useMemo(() => {
    let mx = 0;
    for (const row of data) {
      const val = numField(row, valueKey);
      if (val > mx) mx = val;
    }
    return mx;
  }, [data, valueKey]);

  const total = data.reduce((s, r) => s + numField(r, valueKey), 0);

  const mapRow = useCallback(
    (entry: TrendRow): D3SeriesDatum => {
      const val = numField(entry, valueKey);
      const isPeak = peak > 0 && val === peak;
      return {
        label: entry.label,
        primary: val,
        primaryColor: isPeak ? "var(--chart-1)" : "var(--chart-4)",
        primaryOpacity: isPeak ? 1 : 0.42,
      };
    },
    [valueKey, peak],
  );

  return (
    <Glass delay={delay} className="flex h-full flex-col justify-between">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <div className="text-right">
          <span className="label-mono block">Period total</span>
          <span
            className="font-num text-lg font-bold text-primary"
            title={privacyHidden ? "••••" : money(total)}
          >
            {privacyHidden ? "••••" : compactMoney(total)}
          </span>
        </div>
      </div>

      <div className="h-44 w-full shrink-0">
        <D3SeriesChart
          rows={chartData}
          mapRow={mapRow}
          mode="bar"
          height={176}
          yAxisWidth={46}
          formatY={(v) => (privacyHidden ? "••••" : compactMoney(v))}
          renderTooltip={(row) => {
            const val = numField(row, valueKey);
            return (
              <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
                <p className="font-num text-[0.68rem] text-muted-foreground">
                  {row.fullDate || row.label}
                </p>
                <p className="font-num mt-0.5 font-semibold text-primary">
                  {privacyHidden ? "••••" : money(val)}
                </p>
                {row.count !== undefined && (
                  <p className="text-[0.66rem] text-muted-foreground">
                    {row.count} {row.count === 1 ? "entry" : "entries"}
                  </p>
                )}
              </div>
            );
          }}
        />
        <table className="sr-only">
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {chartData.map((row, idx) => (
              <tr key={`${row.label}-${idx}`}>
                <td>{row.fullDate || row.label}</td>
                <td>{privacyHidden ? "Hidden" : money(numField(row, valueKey))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Glass>
  );
}

const CARD_RANGE_OPTIONS: { id: PersonalRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "1W" },
  { id: "1m", label: "1M" },
  { id: "6m", label: "6M" },
  { id: "12m", label: "12M" },
];

type CardFilter = "both" | "debit" | "credit";

export function CardSpendingChartCard({
  db,
  month,
  defaultRange = "today",
  range: controlledRange,
  onRangeChange,
  layoutIdPrefix = "card-spend",
  delay = 160,
}: {
  db: DB;
  month?: string;
  defaultRange?: PersonalRange;
  range?: PersonalRange | undefined;
  onRangeChange?: ((next: PersonalRange) => void) | undefined;
  layoutIdPrefix?: string;
  delay?: number;
}) {
  const privacyHidden = useUIStore((s) => s.privacyHidden);
  const [uncontrolledRange, setUncontrolledRange] =
    useState<PersonalRange>(defaultRange);
  const range = controlledRange ?? uncontrolledRange;
  const setRange = (next: PersonalRange) => {
    setUncontrolledRange(next);
    onRangeChange?.(next);
  };

  const [mode, setMode] = useState<ChartMode>("bar");
  const [cardFilter, setCardFilter] = useState<CardFilter>("both");
  const anchorMonth = month || today().slice(0, 7);

  const agg = useMemo(
    () => cardSpendSeries(db, range, anchorMonth),
    [db, range, anchorMonth],
  );

  const insights = useMemo(() => {
    const pointKeys = new Set(agg.points.map((p) => p.key));
    const anchorDay = agg.points[0]?.key.slice(0, 10) ?? "";
    const r = safeKhrRate(db.settings.khrRate);
    const catByCard = {
      debit: new Map<string, number>(),
      credit: new Map<string, number>(),
    };

    for (const e of db.expenses) {
      if (expenseAccount(e) !== "Personal") continue;
      const match =
        range === "today"
          ? e.date === anchorDay
          : range === "week" || range === "1m"
            ? pointKeys.has(e.date)
            : pointKeys.has(e.date.slice(0, 7));
      if (!match) continue;
      const ck = cardKind(e.vendor);
      if (ck === "Other") continue;
      const usd = recordToUSD(e, r);
      const map = ck === "Debit" ? catByCard.debit : catByCard.credit;
      map.set(e.category, (map.get(e.category) ?? 0) + usd);
    }

    const topOf = (m: Map<string, number>) => {
      let best: { category: string; usd: number } | null = null;
      for (const [category, usd] of m.entries()) {
        if (!best || usd > best.usd) best = { category, usd };
      }
      return best;
    };

    let peak: (typeof agg.points)[number] | null = null;
    for (const pt of agg.points) {
      const v =
        cardFilter === "debit"
          ? pt.debit
          : cardFilter === "credit"
            ? pt.credit
            : pt.debit + pt.credit;
      const pv = peak
        ? cardFilter === "debit"
          ? peak.debit
          : cardFilter === "credit"
            ? peak.credit
            : peak.debit + peak.credit
        : -1;
      if (v > pv) peak = pt;
    }

    return {
      debitTop: topOf(catByCard.debit),
      creditTop: topOf(catByCard.credit),
      peak,
    };
  }, [agg, db.expenses, db.settings.khrRate, range, cardFilter]);

  const chartData = useMemo(() => [...agg.points], [agg.points]);
  const cardTotal = agg.debitUSD + agg.creditUSD;
  const debitPct =
    cardTotal > 0 ? Math.round((agg.debitUSD / cardTotal) * 100) : 0;
  const creditPct = cardTotal > 0 ? Math.max(0, 100 - debitPct) : 0;
  const debitAvg = agg.debitCount > 0 ? agg.debitUSD / agg.debitCount : 0;
  const creditAvg = agg.creditCount > 0 ? agg.creditUSD / agg.creditCount : 0;
  const activePeriods = agg.points.filter((p) =>
    cardFilter === "debit"
      ? p.debit > 0
      : cardFilter === "credit"
        ? p.credit > 0
        : p.total > 0,
  ).length;
  const selectedTotal =
    cardFilter === "debit"
      ? agg.debitUSD
      : cardFilter === "credit"
        ? agg.creditUSD
        : agg.totalUSD;
  const periodAvg = activePeriods > 0 ? selectedTotal / activePeriods : 0;

  const periodNounPlural =
    range === "today"
      ? "slots"
      : range === "week" || range === "1m"
        ? "active days"
        : "active months";
  const periodNounSingular =
    range === "today"
      ? "slot"
      : range === "week" || range === "1m"
        ? "active day"
        : "mo";

  const toggleCardFilter = (target: "debit" | "credit") =>
    setCardFilter((cur) => (cur === target ? "both" : target));

  const mapCardPoint = useCallback(
    (
      pt: ReturnType<typeof cardSpendSeries>["points"][number],
    ): D3SeriesDatum => ({
      label: pt.label,
      primary: cardFilter === "credit" ? pt.credit : pt.debit,
      secondary: pt.credit,
      primaryColor:
        cardFilter === "credit" ? "var(--chart-3)" : "var(--primary)",
      secondaryColor: "var(--chart-3)",
    }),
    [cardFilter],
  );

  return (
    <Glass delay={delay} className="flex h-full flex-col justify-between">
      <div>
        <div className="mb-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-primary/25 bg-blue-tint text-primary">
                <CreditCard className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-medium leading-tight">
                  Debit / Credit
                </h2>
                <p className="hidden text-xs text-muted-foreground sm:block">
                  {agg.scopeLabel}
                </p>
              </div>
            </div>
            <ChartModeCycleButton mode={mode} onChange={setMode} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SlidingTabs
              size="xs"
              className="shrink-0"
              layoutGroup={`${layoutIdPrefix}-filter`}
              value={cardFilter}
              onChange={setCardFilter}
              options={[
                { id: "both", label: "Both" },
                { id: "debit", label: "Debit" },
                { id: "credit", label: "Credit" },
              ]}
            />
            <SlidingTabs
              size="xs"
              tone="invert"
              className="shrink-0"
              layoutGroup={`${layoutIdPrefix}-range`}
              value={range}
              onChange={setRange}
              options={CARD_RANGE_OPTIONS}
            />
          </div>
        </div>

        {/* Interactive Summary KPI Strip */}
        <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => toggleCardFilter("debit")}
            className={cn(
              "rounded-xl border p-3 text-left transition-[background-color,border-color,opacity]",
              cardFilter === "debit"
                ? "border-primary bg-primary/12 ring-1 ring-primary/40"
                : cardFilter === "credit"
                  ? "border-border/50 bg-secondary/40 opacity-55 hover:opacity-90"
                  : "border-border bg-secondary/60 hover:border-primary/45",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[0.7rem] font-medium text-muted-foreground">
                <Landmark className="h-3.5 w-3.5 text-primary" />
                Debit
              </span>
              <span className="font-num text-[0.68rem] font-semibold text-primary">
                {debitPct}%
              </span>
            </div>
            <p
              className="font-num mt-1 text-xl font-bold text-primary"
              title={privacyHidden ? "••••" : money(agg.debitUSD)}
            >
              {privacyHidden ? "••••" : compactMoney(agg.debitUSD)}
            </p>
            <p className="font-num mt-0.5 truncate text-[0.7rem] text-muted-foreground">
              {agg.debitCount} tx · avg{" "}
              {privacyHidden ? "••••" : compactMoney(debitAvg)}
              {insights.debitTop ? ` · ${insights.debitTop.category}` : ""}
            </p>
          </button>

          <button
            type="button"
            onClick={() => toggleCardFilter("credit")}
            className={cn(
              "rounded-xl border p-3 text-left transition-[background-color,border-color,opacity]",
              cardFilter === "credit"
                ? "border-[var(--chart-3)] bg-secondary/80 ring-1 ring-[var(--chart-3)]/40"
                : cardFilter === "debit"
                  ? "border-border/50 bg-secondary/40 opacity-55 hover:opacity-90"
                  : "border-border bg-secondary/60 hover:border-primary/45",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[0.7rem] font-medium text-muted-foreground">
                <CreditCard className="h-3.5 w-3.5 text-[var(--chart-3)]" />
                Credit
              </span>
              <span className="font-num text-[0.7rem] font-semibold text-foreground">
                {creditPct}%
              </span>
            </div>
            <p
              className="font-num mt-1 text-xl font-bold"
              title={privacyHidden ? "••••" : money(agg.creditUSD)}
            >
              {privacyHidden ? "••••" : compactMoney(agg.creditUSD)}
            </p>
            <p className="font-num mt-0.5 truncate text-[0.7rem] text-muted-foreground">
              {agg.creditCount} tx · avg{" "}
              {privacyHidden ? "••••" : compactMoney(creditAvg)}
              {insights.creditTop ? ` · ${insights.creditTop.category}` : ""}
            </p>
          </button>

          <div className="col-span-2 rounded-xl border border-border bg-secondary/40 p-3 sm:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <span className="label-mono">
                {cardFilter === "both" ? "Total & pace" : `${cardFilter} total`}
              </span>
              <span className="font-num text-[0.68rem] text-muted-foreground">
                {activePeriods} {periodNounPlural}
              </span>
            </div>
            <p
              className="font-num mt-1 text-xl font-bold"
              title={privacyHidden ? "••••" : money(selectedTotal)}
            >
              {privacyHidden ? "••••" : compactMoney(selectedTotal)}
            </p>
            <p className="font-num mt-0.5 truncate text-[0.68rem] text-muted-foreground">
              Avg {privacyHidden ? "••••" : compactMoney(periodAvg)} /{" "}
              {periodNounSingular}
              {insights.peak && insights.peak.total > 0
                ? ` · Peak ${insights.peak.label} (${
                    privacyHidden
                      ? "••••"
                      : compactMoney(
                          cardFilter === "debit"
                            ? insights.peak.debit
                            : cardFilter === "credit"
                              ? insights.peak.credit
                              : insights.peak.debit + insights.peak.credit,
                        )
                  })`
                : ""}
            </p>
          </div>
        </div>

        {/* Split Bar with Labels */}
        {cardTotal > 0 && (
          <div className="mb-3 space-y-1">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-[width] duration-500"
                style={{ width: `${debitPct}%` }}
                title={`Debit: ${money(agg.debitUSD)} (${debitPct}%)`}
              />
              <div
                className="h-full transition-[width] duration-500"
                style={{
                  width: `${creditPct}%`,
                  background: "var(--chart-3)",
                }}
                title={`Credit: ${money(agg.creditUSD)} (${creditPct}%)`}
              />
            </div>
          </div>
        )}
      </div>

      {/* Interactive Daily / Monthly D3 Chart */}
      <div className="h-56 w-full shrink-0">
        <D3SeriesChart
          rows={chartData}
          mapRow={mapCardPoint}
          mode={mode}
          height={224}
          gradientId={`${layoutIdPrefix}-debit`}
          primaryColor={
            cardFilter === "credit" ? "var(--chart-3)" : "var(--primary)"
          }
          secondaryColor="var(--chart-3)"
          showSecondary={cardFilter === "both"}
          yAxisWidth={46}
          formatY={(v) => (privacyHidden ? "••••" : compactMoney(v))}
          renderTooltip={(row) => (
            <div className="min-w-48 rounded-xl border border-border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
              <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-1.5">
                <span className="font-medium text-foreground">
                  {row.fullDate}
                </span>
                <span className="font-num text-[0.68rem] text-muted-foreground">
                  {row.count} tx
                </span>
              </div>
              <div className="mt-1.5 space-y-1">
                {cardFilter !== "credit" && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span className="h-2 w-2 rounded-full bg-primary" />
                      Debit ({row.debitCount})
                    </span>
                    <span className="font-num font-semibold text-primary">
                      {privacyHidden ? "••••" : money(row.debit)}
                    </span>
                  </div>
                )}
                {cardFilter !== "debit" && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: "var(--chart-3)" }}
                      />
                      Credit ({row.creditCount})
                    </span>
                    <span className="font-num font-semibold text-foreground">
                      {privacyHidden ? "••••" : money(row.credit)}
                    </span>
                  </div>
                )}
                {row.other > 0 && cardFilter === "both" && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">Other / Cash</span>
                    <span className="font-num text-muted-foreground">
                      {privacyHidden ? "••••" : money(row.other)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-1">
                  <span className="font-medium text-muted-foreground">
                    Total
                  </span>
                  <span className="font-num font-bold text-foreground">
                    {privacyHidden
                      ? "••••"
                      : money(
                          cardFilter === "debit"
                            ? row.debit
                            : cardFilter === "credit"
                              ? row.credit
                              : row.total,
                        )}
                  </span>
                </div>
              </div>
            </div>
          )}
        />
      </div>
    </Glass>
  );
}
