import { expenseAccount, type DB, type Expense } from "@/lib/store";

export type ExpenseAttributionIssueKind = "unlinked" | "orphaned-project";

export interface ExpenseAttributionIssue {
  expense: Expense;
  kind: ExpenseAttributionIssueKind;
  suggestedProjectId: string | null;
  suggestedProjectName: string | null;
  candidateProjectIds: string[];
}

/**
 * Finds Studio expenses needing a human attribution decision.
 * Suggestions require one unique exact project code/name match in description
 * or vendor text. The helper never changes the expense or assigns a project.
 */
export function reviewExpenseAttribution(db: DB): ExpenseAttributionIssue[] {
  const projects = db.projects;
  return db.expenses
    .filter((expense) => expenseAccount(expense) === "Studio")
    .flatMap((expense) => {
      const linkedProject = expense.projectId
        ? projects.find((project) => project.id === expense.projectId)
        : undefined;
      const kind: ExpenseAttributionIssueKind | null = expense.projectId
        ? linkedProject ? null : "orphaned-project"
        : "unlinked";
      if (!kind) return [];

      const text = ` ${expense.description} ${expense.vendor} `.toLocaleLowerCase();
      const matches = projects.filter((project) => {
        const code = project.code.trim().toLocaleLowerCase();
        const name = project.name.trim().toLocaleLowerCase();
        const codeMatch = code.length >= 2 && new RegExp(
          `(^|[^\\p{L}\\p{N}])${escapeRegExp(code)}([^\\p{L}\\p{N}]|$)`, "u",
        ).test(text);
        const nameMatch = name.length >= 4 && text.includes(name);
        return codeMatch || nameMatch;
      });
      const uniqueIds = [...new Set(matches.map((project) => project.id))];
      const suggested = uniqueIds.length === 1
        ? projects.find((project) => project.id === uniqueIds[0])
        : undefined;
      return [{
        expense,
        kind,
        suggestedProjectId: suggested?.id ?? null,
        suggestedProjectName: suggested?.name ?? null,
        candidateProjectIds: uniqueIds,
      }];
    });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
