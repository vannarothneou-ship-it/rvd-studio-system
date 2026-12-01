import { lazy, Suspense, type ComponentProps } from "react";
import type * as ChartsModule from "@/components/rv/Charts";
import { SkeletonCard } from "@/components/rv/Skeletons";

export {
  CHART_LENS_OPTIONS,
  CHART_MODE_OPTIONS,
  ChartModeCycleButton,
  type ChartLens,
  type ChartMode,
} from "@/lib/chart-options";

const LazyTrend = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.TrendChartCanvas,
  })),
);
const LazyPie = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.BreakdownPieCard,
  })),
);
const LazyPulse = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.PeriodBarPulseCard,
  })),
);
const LazyCardSpend = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.CardSpendingChartCard,
  })),
);
const LazySparkline = lazy(() =>
  import("@/components/rv/Charts").then((m) => ({
    default: m.SparklineWithDates,
  })),
);

export function TrendChartCanvas(
  props: ComponentProps<typeof ChartsModule.TrendChartCanvas>,
) {
  return (
    <Suspense fallback={<SkeletonCard lines={3} className="h-[230px]" />}>
      <LazyTrend {...props} />
    </Suspense>
  );
}

export function BreakdownPieCard(
  props: ComponentProps<typeof ChartsModule.BreakdownPieCard>,
) {
  return (
    <Suspense fallback={<SkeletonCard lines={4} className="h-[320px]" />}>
      <LazyPie {...props} />
    </Suspense>
  );
}

export function PeriodBarPulseCard(
  props: ComponentProps<typeof ChartsModule.PeriodBarPulseCard>,
) {
  return (
    <Suspense fallback={<SkeletonCard lines={3} className="h-[280px]" />}>
      <LazyPulse {...props} />
    </Suspense>
  );
}

export function CardSpendingChartCard(
  props: ComponentProps<typeof ChartsModule.CardSpendingChartCard>,
) {
  return (
    <Suspense fallback={<SkeletonCard lines={3} className="h-[280px]" />}>
      <LazyCardSpend {...props} />
    </Suspense>
  );
}

export function SparklineWithDates(
  props: ComponentProps<typeof ChartsModule.SparklineWithDates>,
) {
  return (
    <Suspense fallback={<div className="h-14 w-full rounded-xl bg-muted/50" />}>
      <LazySparkline {...props} />
    </Suspense>
  );
}
