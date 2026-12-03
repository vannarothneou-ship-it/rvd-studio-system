import { useMemo } from "react";
import { formatMinorMoney } from "@/lib/money";
import { calculateProjectProfitability } from "@/lib/project-profitability";
import type { DB } from "@/lib/store";
import { cn } from "@/lib/utils";

export function ProjectProfitabilityPanel({
  db,
  masked = false,
}: {
  db: DB;
  masked?: boolean;
}) {
  const report = useMemo(() => calculateProjectProfitability(db), [db]);
  const money = (minor: number) =>
    formatMinorMoney(minor, "USD", { masked });

  return (
    <section
      aria-labelledby="project-profitability-title"
      className="overflow-hidden rounded-2xl border border-border/80 bg-card"
    >
      <div className="border-b border-border/70 p-4 sm:p-5">
        <h2 id="project-profitability-title" className="font-display text-base font-bold">
          Project profitability
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Read-only · USD equivalent · Based on sent invoices, recorded payments, and linked Studio expenses
        </p>
      </div>

      <div className="grid grid-cols-2 gap-px bg-border/70 sm:grid-cols-4">
        {[
          ["Invoiced", money(report.totals.invoicedMinorUSD)],
          ["Received", money(report.totals.receivedMinorUSD)],
          ["Outstanding", money(report.totals.outstandingMinorUSD)],
          ["Project costs", money(report.totals.expenseMinorUSD)],
        ].map(([label, value]) => (
          <div key={label} className="bg-card p-3.5 sm:p-4">
            <p className="text-[0.68rem] text-muted-foreground">{label}</p>
            <p className="mt-1 font-num text-lg font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-border/70 bg-muted/30 text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Project</th>
              <th className="px-3 py-3 text-right font-medium">Quoted</th>
              <th className="px-3 py-3 text-right font-medium">Invoiced</th>
              <th className="px-3 py-3 text-right font-medium">Received</th>
              <th className="px-3 py-3 text-right font-medium">Costs</th>
              <th className="px-4 py-3 text-right font-medium">Contribution</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {report.projects.map((project) => (
              <tr key={project.projectId} className="hover:bg-muted/20">
                <td className="max-w-[220px] px-4 py-3">
                  <p className="truncate font-semibold">{project.projectName || "Untitled project"}</p>
                  <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                    {project.invoiceCount} invoices · {project.paymentCount} payments
                  </p>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{money(project.quotedMinorUSD)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money(project.invoicedMinorUSD)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money(project.receivedMinorUSD)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money(project.expenseMinorUSD)}</td>
                <td className={cn(
                  "px-4 py-3 text-right font-semibold tabular-nums",
                  project.contributionMinorUSD < 0 ? "text-destructive" : "text-foreground",
                )}>
                  {money(project.contributionMinorUSD)}
                  <span className="mt-0.5 block text-[0.65rem] font-normal text-muted-foreground">
                    {project.marginPercent === null ? "No billed revenue" : `${project.marginPercent}% margin`}
                  </span>
                </td>
              </tr>
            ))}
            {report.projects.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  No projects to reconcile yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2 border-t border-border/70 bg-muted/20 px-4 py-3 text-[0.68rem] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>
          Contribution = invoiced revenue − attributed project costs. Cash contribution = payments received − costs.
        </span>
        <span>
          {report.unattributedStudioExpenseCount} unlinked Studio expenses · {money(report.unattributedStudioExpenseMinorUSD)} not assigned to projects
        </span>
      </div>
      <p className="px-4 pb-4 text-[0.68rem] leading-relaxed text-muted-foreground sm:px-5">
        Accepted quotations converted into invoices are not counted twice. Legacy project quotes are treated as USD estimates when no accepted quotation is available. Personal and unlinked expenses are excluded from project margins.
      </p>
    </section>
  );
}
