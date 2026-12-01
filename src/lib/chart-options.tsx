import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  CreditCard,
  Shapes,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ChartMode = "area" | "line" | "bar";
export type ChartLens = "flow" | "net" | "category" | "method";

export const CHART_MODE_OPTIONS = [
  { id: "area" as const, label: "Area", icon: TrendingUp },
  { id: "line" as const, label: "Line", icon: Activity },
  { id: "bar" as const, label: "Bar", icon: BarChart3 },
];

const MODE_ORDER: ChartMode[] = ["area", "line", "bar"];

export function ChartModeCycleButton({
  mode,
  onChange,
  className,
}: {
  mode: ChartMode;
  onChange: (next: ChartMode) => void;
  className?: string;
}) {
  const current =
    CHART_MODE_OPTIONS.find((o) => o.id === mode) ?? CHART_MODE_OPTIONS[0]!;
  const nextMode =
    MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]!;
  const Icon = current.icon;

  return (
    <button
      type="button"
      onClick={() => onChange(nextMode)}
      aria-label={`Chart style: ${current.label}. Tap to switch to ${nextMode}`}
      title={`Style: ${current.label} (tap to switch)`}
      className={cn(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary transition-all duration-150 hover:border-primary/50 hover:bg-primary hover:text-primary-foreground active:scale-95 sm:h-9 sm:w-9",
        className,
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={2.2} />
    </button>
  );
}

export const CHART_LENS_OPTIONS: {
  id: ChartLens;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: "flow", label: "Flow", icon: ArrowLeftRight },
  { id: "net", label: "Net", icon: Activity },
  { id: "category", label: "Category", icon: Shapes },
  { id: "method", label: "Card", icon: CreditCard },
];
