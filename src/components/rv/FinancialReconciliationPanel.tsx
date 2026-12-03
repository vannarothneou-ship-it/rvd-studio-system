import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert, RefreshCw, ShieldCheck } from "lucide-react";
import { reconcileFinancialLedger, type ReconciliationIssue } from "@/lib/financial-reconciliation";
import type { DB } from "@/lib/store";
import { cn } from "@/lib/utils";

type IssueFilter = "all" | "errors" | "warnings";

function formatCheckedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function IssueRow({ issue }: { issue: ReconciliationIssue }) {
  return (
    <li className="flex min-w-0 gap-3 py-3 first:pt-0 last:pb-0">
      <span
        className={cn(
          "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg",
          issue.severity === "error"
            ? "bg-destructive/10 text-destructive"
            : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
        )}
        aria-hidden="true"
      >
        {issue.severity === "error" ? (
          <CircleAlert className="h-4 w-4" />
        ) : (
          <AlertTriangle className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-5">{issue.message}</p>
        <p className="mt-1 truncate font-mono text-[0.68rem] text-muted-foreground">
          {issue.entityType} · {issue.entityId}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 self-start rounded-full px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wide",
          issue.severity === "error"
            ? "bg-destructive/10 text-destructive"
            : "bg-amber-500/10 text-amber-700 dark:text-amber-400",
        )}
      >
        {issue.severity}
      </span>
    </li>
  );
}

export function FinancialReconciliationPanel({ db }: { db: DB }) {
  const [runNumber, setRunNumber] = useState(0);
  const [filter, setFilter] = useState<IssueFilter>("all");
  const result = useMemo(
    () => reconcileFinancialLedger(db),
    [db, runNumber],
  );
  const visibleIssues = useMemo(() => {
    if (filter === "errors") {
      return result.issues.filter((issue) => issue.severity === "error");
    }
    if (filter === "warnings") {
      return result.issues.filter((issue) => issue.severity === "warning");
    }
    return result.issues;
  }, [filter, result.issues]);
  const shownIssues = visibleIssues.slice(0, 12);

  return (
    <section
      aria-labelledby="financial-reconciliation-title"
      className="overflow-hidden rounded-2xl border border-border/80 bg-card"
    >
      <div className="flex flex-col gap-3 border-b border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-muted text-primary">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id="financial-reconciliation-title" className="font-display text-base font-bold">
              Financial reconciliation
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Read-only consistency check · Last run {formatCheckedAt(result.checkedAt)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setRunNumber((value) => value + 1)}
          className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-xs font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Run audit again
        </button>
      </div>

      <div className="grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-4">
        <div className="bg-card p-3.5 sm:p-4">
          <p className="text-[0.68rem] text-muted-foreground">Invoices checked</p>
          <p className="mt-1 font-num text-xl font-bold tabular-nums">{result.totals.invoices}</p>
        </div>
        <div className="bg-card p-3.5 sm:p-4">
          <p className="text-[0.68rem] text-muted-foreground">Payments checked</p>
          <p className="mt-1 font-num text-xl font-bold tabular-nums">{result.totals.payments}</p>
        </div>
        <div className="bg-card p-3.5 sm:p-4">
          <p className="text-[0.68rem] text-muted-foreground">Expenses checked</p>
          <p className="mt-1 font-num text-xl font-bold tabular-nums">{result.totals.expenses}</p>
        </div>
        <div className="bg-card p-3.5 sm:p-4">
          <p className="text-[0.68rem] text-muted-foreground">Projects checked</p>
          <p className="mt-1 font-num text-xl font-bold tabular-nums">{result.totals.projects}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            {result.healthy ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <CircleAlert className="h-4 w-4 text-destructive" />
            )}
            {result.healthy ? "No integrity errors" : `${result.errorCount} errors found`}
          </span>
          <span className="text-muted-foreground">{result.warningCount} warnings</span>
        </div>
        <div className="flex rounded-lg border border-border bg-muted/50 p-0.5" aria-label="Filter reconciliation issues">
          {([
            ["all", `All ${result.issueCount}`],
            ["errors", `Errors ${result.errorCount}`],
            ["warnings", `Warnings ${result.warningCount}`],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "rounded-md px-2 py-1.5 text-[0.68rem] font-medium transition-colors",
                filter === value
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {visibleIssues.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-600/20 bg-emerald-600/5 p-4">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="text-sm font-semibold">
                {result.issueCount === 0 ? "Your ledger passed this audit" : "No issues in this filter"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                This check did not change any financial records.
              </p>
            </div>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border/70">
              {shownIssues.map((issue, index) => (
                <IssueRow key={`${issue.entityType}:${issue.entityId}:${issue.code}:${index}`} issue={issue} />
              ))}
            </ul>
            {visibleIssues.length > shownIssues.length && (
              <p className="mt-3 border-t border-border/70 pt-3 text-center text-xs text-muted-foreground">
                Showing {shownIssues.length} of {visibleIssues.length} issues. Review the full audit report in the reconciliation utility.
              </p>
            )}
          </>
        )}
        <p className="mt-4 text-[0.68rem] leading-relaxed text-muted-foreground">
          Audit only. Nothing is automatically repaired, deleted, or changed. Resolve flagged records in their source workflow, then run the audit again.
        </p>
      </div>
    </section>
  );
}
