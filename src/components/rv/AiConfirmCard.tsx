import type { ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Bell,
  Cake,
  CalendarDays,
  Car,
  Check,
  ChevronDown,
  FileText,
  Layers3,
  Sparkles,
  X,
} from "lucide-react";
import { syncProposalSummaryAndFields } from "@/ai/quick-add";
import type { QuickAddProposal } from "@/ai/types";
import {
  DEFAULT_WORK_PROJECTS,
  EXPENSE_CATEGORIES,
  PERSONAL_CATEGORIES,
  PERSONAL_INCOME_SOURCES,
  STUDIO_INCOME_SOURCES,
  type Account,
  type DocumentType,
  type RecurrencePattern,
} from "@/lib/store";
import { inferSubCategory, subCategoriesFor } from "@/lib/subcategories";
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
  if (p.kind === "convert-doc") {
    return {
      label: `Convert → ${p.data.targetKind}`,
      icon: ArrowRightLeft,
      tone: "bg-primary/15 text-primary",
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

const CONTROL_CLS =
  "h-10 w-full min-w-0 rounded-xl border border-border/70 bg-background/75 px-3 text-base font-medium text-foreground transition-colors hover:bg-background/90 focus:border-primary/45 focus:bg-background focus:outline-none sm:h-9 sm:text-xs";

const DATE_CONTROL_CLS =
  "font-num h-10 w-full min-w-0 rounded-xl border border-border/70 bg-background/75 px-3 text-base font-medium text-foreground transition-colors hover:bg-background/90 focus:border-primary/45 focus:bg-background focus:outline-none sm:h-9 sm:text-xs [&::-webkit-calendar-picker-indicator]:ml-1 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-65 [&::-webkit-calendar-picker-indicator]:hover:opacity-100";

function SelectControl({
  ariaLabel,
  value,
  onChange,
  children,
}: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="relative mt-1">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(CONTROL_CLS, "cursor-pointer appearance-none pr-8")}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

function inferExpenseDefaultsForSwitch(
  account: Account,
  description: string,
): { category: string; subCategory: string } {
  const cats = account === "Studio" ? EXPENSE_CATEGORIES : PERSONAL_CATEGORIES;
  const fallbackCat =
    account === "Studio" ? "Software and subscriptions" : "Food";
  const lower = description.toLowerCase();
  if (
    account === "Personal" &&
    /\b(?:gas|gasoline|petrol|grab|passapp|taxi|tuk|parking|toll)\b/i.test(
      lower,
    )
  ) {
    return {
      category: "Transportation",
      subCategory: inferSubCategory("Transportation", description),
    };
  }
  if (
    account === "Personal" &&
    /\b(?:prius|ptt|oil|car|tire|service)\b/i.test(lower)
  ) {
    return {
      category: "Prius 2012",
      subCategory: inferSubCategory("Prius 2012", description),
    };
  }
  const category = cats.includes(fallbackCat as (typeof cats)[number])
    ? fallbackCat
    : (cats[0] ?? "Other");
  return {
    category,
    subCategory: inferSubCategory(category, description),
  };
}

export function AiConfirmCard({
  proposal,
  onConfirm,
  onChange,
  onDismiss,
  confirmLabel = "Confirm & Save",
  busy = false,
  className,
}: {
  proposal: QuickAddProposal;
  onConfirm: () => void;
  onChange?: ((updated: QuickAddProposal) => void) | undefined;
  onDismiss?: (() => void) | undefined;
  confirmLabel?: string | undefined;
  busy?: boolean | undefined;
  className?: string | undefined;
}) {
  const meta = proposalMeta(proposal);
  const Icon = meta.icon;

  const commitChange = (next: QuickAddProposal) => {
    onChange?.(syncProposalSummaryAndFields(next));
  };

  const switchTxKind = (targetKind: "expense" | "income") => {
    if (proposal.kind !== "expense" && proposal.kind !== "income") return;
    if (proposal.kind === targetKind) return;

    if (proposal.kind === "expense" && targetKind === "income") {
      const acc = proposal.data.account;
      const sources =
        acc === "Studio" ? STUDIO_INCOME_SOURCES : PERSONAL_INCOME_SOURCES;
      const defaultSource =
        acc === "Studio"
          ? (sources[0] ?? "Client Retainer")
          : (sources.find((s) => s === "Freelance") ?? sources[0] ?? "Salary");
      commitChange({
        id: proposal.id,
        kind: "income",
        confidence: proposal.confidence,
        source: proposal.source,
        summary: proposal.summary,
        fields: proposal.fields,
        data: {
          account: acc,
          amount: proposal.data.amount,
          currency: proposal.data.currency,
          source: defaultSource,
          accountMethod: proposal.data.vendor,
          description: proposal.data.description,
          date: proposal.data.date,
        },
      });
      return;
    }

    if (proposal.kind === "income" && targetKind === "expense") {
      const acc = proposal.data.account;
      const { category, subCategory } = inferExpenseDefaultsForSwitch(
        acc,
        proposal.data.description,
      );
      commitChange({
        id: proposal.id,
        kind: "expense",
        confidence: proposal.confidence,
        source: proposal.source,
        summary: proposal.summary,
        fields: proposal.fields,
        data: {
          account: acc,
          amount: proposal.data.amount,
          currency: proposal.data.currency,
          category,
          subCategory,
          vendor: proposal.data.accountMethod,
          description: proposal.data.description,
          date: proposal.data.date,
        },
      });
    }
  };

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
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {onChange ? (
        <div className="mt-3 border-t border-border/50 pt-3">
          {proposal.kind === "expense" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {/* Type: Expense / Income toggle */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Type</span>
                <div
                  role="group"
                  aria-label="Transaction type"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["expense", "income"] as const).map((k) => {
                    const active = k === "expense";
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => switchTxKind(k)}
                        className={cn(
                          "rounded-lg px-2 text-xs font-semibold transition-colors",
                          active
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {k === "expense" ? "Expense" : "Income"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Workspace */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Workspace</span>
                <div
                  role="group"
                  aria-label="Workspace"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["Personal", "Studio"] as const).map((acc) => {
                    const active = proposal.data.account === acc;
                    return (
                      <button
                        key={acc}
                        type="button"
                        onClick={() => {
                          const cats =
                            acc === "Studio"
                              ? EXPENSE_CATEGORIES
                              : PERSONAL_CATEGORIES;
                          const nextCat = cats.includes(
                            proposal.data.category as (typeof cats)[number],
                          )
                            ? proposal.data.category
                            : (cats[0] ?? "Other");
                          const nextSub = inferSubCategory(
                            nextCat,
                            proposal.data.description,
                          );
                          commitChange({
                            ...proposal,
                            data: {
                              ...proposal.data,
                              account: acc,
                              category: nextCat,
                              subCategory: nextSub,
                            },
                          });
                        }}
                        className={cn(
                          "rounded-lg px-2 text-xs font-semibold transition-colors",
                          active
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {acc}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Amount + Currency */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Amount</span>
                <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-background/75 px-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-background sm:h-9">
                  <button
                    type="button"
                    aria-label="Toggle currency"
                    onClick={() =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          currency:
                            proposal.data.currency === "USD" ? "KHR" : "USD",
                        },
                      })
                    }
                    className="font-num shrink-0 rounded-md bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/25"
                  >
                    {proposal.data.currency === "KHR" ? "៛" : "$"}
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    aria-label="Amount"
                    value={proposal.data.amount || ""}
                    onChange={(e) => {
                      const num = Math.max(0, Number(e.target.value) || 0);
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, amount: num },
                      });
                    }}
                    className="font-num min-w-0 flex-1 bg-transparent text-base font-semibold text-foreground focus:outline-none sm:text-xs"
                  />
                </div>
              </div>

              {/* Method: 1-tap Debit / Credit toggle */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Method</span>
                <div
                  role="group"
                  aria-label="Method"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["Debit", "Credit"] as const).map((m) => {
                    const active = proposal.data.vendor === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          commitChange({
                            ...proposal,
                            data: { ...proposal.data, vendor: m },
                          })
                        }
                        className={cn(
                          "rounded-lg px-2 text-xs font-semibold transition-colors",
                          active
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Category */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Category
                  <SelectControl
                    ariaLabel="Category"
                    value={proposal.data.category}
                    onChange={(nextCat) => {
                      const nextSub = inferSubCategory(
                        nextCat,
                        proposal.data.description,
                      );
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          category: nextCat,
                          subCategory: nextSub,
                        },
                      });
                    }}
                  >
                    {(proposal.data.account === "Studio"
                      ? EXPENSE_CATEGORIES
                      : PERSONAL_CATEGORIES
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              </div>

              {/* Sub-category */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Sub-category
                  <SelectControl
                    ariaLabel="Sub-category"
                    value={
                      proposal.data.subCategory ||
                      inferSubCategory(
                        proposal.data.category,
                        proposal.data.description,
                      )
                    }
                    onChange={(nextSub) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, subCategory: nextSub },
                      })
                    }
                  >
                    {Array.from(
                      new Set([
                        ...subCategoriesFor(proposal.data.category),
                        ...(proposal.data.subCategory
                          ? [proposal.data.subCategory]
                          : []),
                      ]),
                    ).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              </div>

              {/* Item */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Item
                  <input
                    type="text"
                    aria-label="Item"
                    value={proposal.data.description}
                    onChange={(e) => {
                      const nextDesc = e.target.value;
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, description: nextDesc },
                      });
                    }}
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>

              {/* Date */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Date
                  <input
                    type="date"
                    aria-label="Date"
                    value={proposal.data.date}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, date: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
            </div>
          )}

          {proposal.kind === "income" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {/* Type: Expense / Income toggle */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Type</span>
                <div
                  role="group"
                  aria-label="Transaction type"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["expense", "income"] as const).map((k) => {
                    const active = k === "income";
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => switchTxKind(k)}
                        className={cn(
                          "rounded-lg px-2 text-xs font-semibold transition-colors",
                          active
                            ? "bg-primary text-primary-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {k === "expense" ? "Expense" : "Income"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Workspace */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Workspace</span>
                <div
                  role="group"
                  aria-label="Workspace"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["Personal", "Studio"] as const).map((acc) => (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => {
                        const sources =
                          acc === "Studio"
                            ? STUDIO_INCOME_SOURCES
                            : PERSONAL_INCOME_SOURCES;
                        const nextSrc = (sources as readonly string[]).includes(
                          proposal.data.source,
                        )
                          ? proposal.data.source
                          : (sources[0] ?? "Other");
                        commitChange({
                          ...proposal,
                          data: {
                            ...proposal.data,
                            account: acc,
                            source: nextSrc,
                          },
                        });
                      }}
                      className={cn(
                        "rounded-lg px-2 text-xs font-semibold transition-colors",
                        proposal.data.account === acc
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {acc}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Amount</span>
                <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-background/75 px-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-background sm:h-9">
                  <button
                    type="button"
                    aria-label="Toggle currency"
                    onClick={() =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          currency:
                            proposal.data.currency === "USD" ? "KHR" : "USD",
                        },
                      })
                    }
                    className="font-num shrink-0 rounded-md bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/25"
                  >
                    {proposal.data.currency === "KHR" ? "៛" : "$"}
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    aria-label="Amount"
                    value={proposal.data.amount || ""}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          amount: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="font-num min-w-0 flex-1 bg-transparent text-base font-semibold text-foreground focus:outline-none sm:text-xs"
                  />
                </div>
              </div>

              {/* Method */}
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Method</span>
                <div
                  role="group"
                  aria-label="Method"
                  className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9"
                >
                  {(["Debit", "Credit"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        commitChange({
                          ...proposal,
                          data: { ...proposal.data, accountMethod: m },
                        })
                      }
                      className={cn(
                        "rounded-lg px-2 text-xs font-semibold transition-colors",
                        proposal.data.accountMethod === m
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* Source */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Source
                  <SelectControl
                    ariaLabel="Source"
                    value={proposal.data.source}
                    onChange={(nextSrc) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, source: nextSrc },
                      })
                    }
                  >
                    {(proposal.data.account === "Studio"
                      ? STUDIO_INCOME_SOURCES
                      : PERSONAL_INCOME_SOURCES
                    ).map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              </div>

              {/* Date */}
              <div className="min-w-0">
                <label className="label-mono block">
                  Date
                  <input
                    type="date"
                    aria-label="Date"
                    value={proposal.data.date}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, date: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>

              {/* Note */}
              <div className="min-w-0 sm:col-span-2">
                <label className="label-mono block">
                  Note
                  <input
                    type="text"
                    aria-label="Note"
                    value={proposal.data.description}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, description: e.target.value },
                      })
                    }
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
            </div>
          )}

          {proposal.kind === "invoice" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Document</span>
                <div className="grid h-10 grid-cols-2 gap-1 rounded-xl border border-border/70 bg-background/75 p-1 sm:h-9">
                  {(["Invoice", "Quotation"] as const).map((dk) => (
                    <button
                      key={dk}
                      type="button"
                      onClick={() =>
                        commitChange({
                          ...proposal,
                          data: { ...proposal.data, docKind: dk },
                        })
                      }
                      className={cn(
                        "rounded-lg px-2 text-xs font-semibold transition-colors",
                        proposal.data.docKind === dk
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {dk === "Quotation" ? "Quote" : "Invoice"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-w-0">
                <label className="label-mono block">
                  Client
                  <input
                    type="text"
                    aria-label="Client"
                    value={proposal.data.clientName}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, clientName: e.target.value },
                      })
                    }
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>

              <div className="min-w-0">
                <span className="label-mono mb-1 block">Amount</span>
                <div className="flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-background/75 px-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-background sm:h-9">
                  <button
                    type="button"
                    aria-label="Toggle currency"
                    onClick={() =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          currency:
                            proposal.data.currency === "USD" ? "KHR" : "USD",
                        },
                      })
                    }
                    className="font-num shrink-0 rounded-md bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/25"
                  >
                    {proposal.data.currency === "KHR" ? "៛" : "$"}
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    aria-label="Amount"
                    value={proposal.data.amount || ""}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          amount: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="font-num min-w-0 flex-1 bg-transparent text-base font-semibold text-foreground focus:outline-none sm:text-xs"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="label-mono block">
                  {proposal.data.docKind === "Quotation"
                    ? "Valid until"
                    : "Due"}
                  <input
                    type="date"
                    aria-label="Due date"
                    value={proposal.data.due}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, due: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
            </div>
          )}

          {proposal.kind === "convert-doc" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <span className="label-mono mb-1 block">Source Document</span>
                <div className="flex h-10 items-center rounded-xl border border-border/60 bg-background/55 px-3 text-xs font-semibold text-foreground sm:h-9">
                  {proposal.data.sourceDocNo} ({proposal.data.sourceKind})
                </div>
              </div>

              <div className="min-w-0">
                <label className="label-mono block">
                  Convert To
                  <SelectControl
                    ariaLabel="Target document type"
                    value={proposal.data.targetKind}
                    onChange={(nextTarget) =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          targetKind: nextTarget as Extract<
                            DocumentType,
                            "Agreement" | "Invoice" | "Delivery note"
                          >,
                        },
                      })
                    }
                  >
                    <option value="Agreement">Agreement</option>
                    <option value="Invoice">Invoice</option>
                    <option value="Delivery note">Delivery note</option>
                  </SelectControl>
                </label>
              </div>
            </div>
          )}

          {proposal.kind === "reminder" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <label className="label-mono block">
                  Title
                  <input
                    type="text"
                    aria-label="Title"
                    value={proposal.data.title}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, title: e.target.value },
                      })
                    }
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>

              <div className="min-w-0">
                <label className="label-mono block">
                  Date
                  <input
                    type="date"
                    aria-label="Date"
                    value={proposal.data.date}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, date: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>

              {proposal.data.category === "car-odo" ? (
                <div className="min-w-0">
                  <label className="label-mono block">
                    Target ODO (km)
                    <input
                      type="number"
                      min={0}
                      aria-label="Target ODO"
                      value={proposal.data.odoKm ?? ""}
                      onChange={(e) =>
                        commitChange({
                          ...proposal,
                          data: {
                            ...proposal.data,
                            odoKm: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className={cn(CONTROL_CLS, "font-num mt-1")}
                    />
                  </label>
                </div>
              ) : (
                <div className="min-w-0">
                  <label className="label-mono block">
                    Repeat
                    <SelectControl
                      ariaLabel="Repeat"
                      value={proposal.data.recurrence}
                      onChange={(nextRec) =>
                        commitChange({
                          ...proposal,
                          data: {
                            ...proposal.data,
                            recurrence: nextRec as RecurrencePattern,
                          },
                        })
                      }
                    >
                      <option value="none">One-time</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly</option>
                    </SelectControl>
                  </label>
                </div>
              )}
            </div>
          )}

          {proposal.kind === "work-task" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <label className="label-mono block">
                  Task
                  <input
                    type="text"
                    aria-label="Task"
                    value={proposal.data.title}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, title: e.target.value },
                      })
                    }
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
              <div className="min-w-0">
                <label className="label-mono block">
                  Project
                  <SelectControl
                    ariaLabel="Project"
                    value={proposal.data.projectName}
                    onChange={(nextProj) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, projectName: nextProj },
                      })
                    }
                  >
                    {Array.from(
                      new Set([
                        ...DEFAULT_WORK_PROJECTS,
                        proposal.data.projectName,
                      ]),
                    ).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              </div>
              <div className="min-w-0">
                <label className="label-mono block">
                  Due
                  <input
                    type="date"
                    aria-label="Due date"
                    value={proposal.data.dueDate}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, dueDate: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
            </div>
          )}

          {proposal.kind === "event" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0 sm:col-span-2">
                <label className="label-mono block">
                  Title
                  <input
                    type="text"
                    aria-label="Title"
                    value={proposal.data.title}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, title: e.target.value },
                      })
                    }
                    className={cn(CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
              <div className="min-w-0">
                <label className="label-mono block">
                  Scope
                  <SelectControl
                    ariaLabel="Scope"
                    value={proposal.data.scope}
                    onChange={(nextScope) =>
                      commitChange({
                        ...proposal,
                        data: {
                          ...proposal.data,
                          scope: nextScope as "Studio" | "Personal" | "Work",
                        },
                      })
                    }
                  >
                    <option value="Work">Work</option>
                    <option value="Studio">Studio</option>
                    <option value="Personal">Personal</option>
                  </SelectControl>
                </label>
              </div>
              <div className="min-w-0">
                <label className="label-mono block">
                  Date
                  <input
                    type="date"
                    aria-label="Date"
                    value={proposal.data.date}
                    onChange={(e) =>
                      commitChange({
                        ...proposal,
                        data: { ...proposal.data, date: e.target.value },
                      })
                    }
                    className={cn(DATE_CONTROL_CLS, "mt-1")}
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      ) : (
        proposal.fields.length > 0 && (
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
        )
      )}

      <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-secondary px-4 text-xs font-medium text-foreground hover:bg-accent sm:min-h-[38px]"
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
