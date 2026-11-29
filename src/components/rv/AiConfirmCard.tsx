import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Cake,
  CalendarDays,
  Car,
  Check,
  FileText,
  Layers3,
  Sparkles,
  X,
} from "lucide-react";
import type { QuickAddProposal } from "@/ai/types";
import { cn } from "@/lib/utils";

function proposalMeta(p: QuickAddProposal): {
  label: string;
  icon: typeof Sparkles;
  tone: string;
} {
  if (p.kind === "expense") {
    return {
      label: `${p.data.account} Expense`,
      icon: ArrowUpRight,
      tone: "bg-destructive/15 text-destructive",
    };
  }
  if (p.kind === "income") {
    return {
      label: `${p.data.account} Income`,
      icon: ArrowDownLeft,
      tone: "bg-positive/15 text-positive",
    };
  }
  if (p.kind === "invoice") {
    return {
      label: p.data.docKind,
      icon: FileText,
      tone: "bg-primary/15 text-primary",
    };
  }
  if (p.kind === "reminder") {
    if (p.data.category === "car-odo") {
      return {
        label: "Car Service ODO",
        icon: Car,
        tone: "bg-warning/20 text-warning",
      };
    }
    if (p.data.category === "birthday") {
      return {
        label: "Birthday (Yearly)",
        icon: Cake,
        tone: "bg-primary/15 text-primary",
      };
    }
    return {
      label: "Reminder",
      icon: Bell,
      tone: "bg-primary/15 text-primary",
    };
  }
  if (p.kind === "work-task") {
    return {
      label: "Work Task",
      icon: Layers3,
      tone: "bg-primary/15 text-primary",
    };
  }
  return {
    label: "Calendar Event",
    icon: CalendarDays,
    tone: "bg-primary/15 text-primary",
  };
}

export function AiConfirmCard({
  proposal,
  onConfirm,
  onDismiss,
  confirmLabel = "Confirm & Save",
  busy = false,
  className,
}: {
  proposal: QuickAddProposal;
  onConfirm: () => void;
  onDismiss?: (() => void) | undefined;
  confirmLabel?: string | undefined;
  busy?: boolean | undefined;
  className?: string | undefined;
}) {
  const meta = proposalMeta(proposal);
  const Icon = meta.icon;

  return (
    <div
      role="region"
      aria-label={`Confirm ${meta.label}`}
      className={cn(
        "rounded-2xl border border-primary/45 bg-primary/10 p-3.5 text-left",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
              meta.tone,
            )}
          >
            <Icon className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[0.68rem] font-bold uppercase tracking-wider text-primary">
                {meta.label}
              </span>
              {proposal.source === "gemini" && (
                <span className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-1.5 py-0.5 text-[0.62rem] font-semibold text-primary">
                  <Sparkles className="h-2.5 w-2.5" />
                  Gemini
                </span>
              )}
              {proposal.kind === "expense" && proposal.matchedRule && (
                <span className="text-[0.66rem] text-muted-foreground">
                  · Rule "{proposal.matchedRule}"
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm font-bold text-foreground">
              {proposal.summary}
            </p>
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss suggestion"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {proposal.fields.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border/50 pt-2.5 sm:grid-cols-4">
          {proposal.fields.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="label-mono truncate">{f.label}</dt>
              <dd className="font-num mt-0.5 truncate text-xs font-semibold text-foreground">
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-secondary px-3.5 text-xs font-medium text-foreground hover:bg-accent sm:min-h-[38px]"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="ios-tap inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs transition-transform active:scale-97 disabled:opacity-50 sm:min-h-[38px]"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{confirmLabel}</span>
        </button>
      </div>
    </div>
  );
}
