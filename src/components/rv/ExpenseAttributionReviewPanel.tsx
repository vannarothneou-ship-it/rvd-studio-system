import { useMemo } from "react";
import { ArrowUpRight, Link2, Unlink2 } from "lucide-react";
import { formatMinorMoney, toMinorUnits } from "@/lib/money";
import { expenseAccount, recordToUSD, type DB, type Expense } from "@/lib/store";
import { reviewExpenseAttribution } from "@/lib/expense-attribution";

export function ExpenseAttributionReviewPanel({
  db,
  masked = false,
  onReviewExpense,
}: {
  db: DB;
  masked?: boolean;
  onReviewExpense: (expense: Expense) => void;
}) {
  const issues = useMemo(() => reviewExpenseAttribution(db), [db]);
  const money = (expense: Expense) => masked
    ? "••••"
    : formatMinorMoney(toMinorUnits(recordToUSD(expense, db.settings.khrRate), "USD"), "USD");
  const orphaned = issues.filter((issue) => issue.kind === "orphaned-project").length;
  const suggested = issues.filter((issue) => issue.suggestedProjectId).length;

  return (
    <section aria-labelledby="expense-attribution-title" className="overflow-hidden rounded-2xl border border-border/80 bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 p-4 sm:p-5">
        <div>
          <h2 id="expense-attribution-title" className="font-display text-base font-bold">Expense attribution review</h2>
          <p className="mt-1 text-xs text-muted-foreground">Studio expenses that need a project-link decision</p>
        </div>
        <div className="flex gap-2 text-[0.68rem]">
          <span className="rounded-full bg-muted px-2.5 py-1">{issues.length} to review</span>
          <span className="rounded-full bg-muted px-2.5 py-1">{suggested} suggested</span>
          <span className="rounded-full bg-muted px-2.5 py-1">{orphaned} orphaned</span>
        </div>
      </div>
      {issues.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">All Studio expenses have a valid project link or are intentionally recorded as overhead.</div>
      ) : (
        <ul className="divide-y divide-border/70">
          {issues.slice(0, 10).map((issue) => (
            <li key={issue.expense.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {issue.kind === "orphaned-project" ? <Unlink2 className="h-3.5 w-3.5 text-destructive" /> : <Link2 className="h-3.5 w-3.5 text-muted-foreground" />}
                  <p className="truncate text-sm font-semibold">{issue.expense.description || issue.expense.vendor || "Studio expense"}</p>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {issue.expense.date} · {issue.expense.category} · {money(issue.expense)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {issue.kind === "orphaned-project"
                    ? "Linked project no longer exists"
                    : issue.suggestedProjectName
                      ? `Possible match: ${issue.suggestedProjectName} · confirm before assigning`
                      : issue.candidateProjectIds.length > 1
                        ? "Multiple project matches · choose manually"
                        : "No reliable project match · review or keep as overhead"}
                </p>
              </div>
              <button type="button" onClick={() => onReviewExpense(issue.expense)} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted">
                Review expense <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {issues.length > 10 && <p className="border-t border-border/70 px-4 py-3 text-xs text-muted-foreground">Showing 10 of {issues.length} expenses. Review the full ledger for the rest.</p>}
      <p className="border-t border-border/70 px-4 py-3 text-[0.68rem] text-muted-foreground">Suggestions use exact project code/name matches only. Nothing is assigned automatically. Personal expenses are excluded.</p>
    </section>
  );
}
