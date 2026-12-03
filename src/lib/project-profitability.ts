import { fromMinorUnits, toMinorUnits } from "@/lib/money";
import {
  expenseAccount,
  invoiceTotals,
  isInvoice,
  recordToUSD,
  toUSD,
  type DB,
} from "@/lib/store";

export interface ProjectProfitabilityRow {
  projectId: string;
  projectName: string;
  clientId: string;
  quotedMinorUSD: number;
  invoicedMinorUSD: number;
  receivedMinorUSD: number;
  outstandingMinorUSD: number;
  expenseMinorUSD: number;
  contributionMinorUSD: number;
  cashContributionMinorUSD: number;
  marginPercent: number | null;
  invoiceCount: number;
  paymentCount: number;
  expenseCount: number;
  quoteSource: "accepted-quotation" | "legacy-project-quote" | "none";
}

export interface ProjectProfitabilityResult {
  checkedAt: string;
  projects: ProjectProfitabilityRow[];
  totals: Omit<ProjectProfitabilityRow, "projectId" | "projectName" | "clientId" | "marginPercent" | "quoteSource">;
  unattributedStudioExpenseMinorUSD: number;
  unattributedStudioExpenseCount: number;
}

/**
 * Read-only project-level financial rollup.
 *
 * Accepted quotations converted to invoices are excluded from quoted value to
 * prevent counting the same commercial scope twice. If no accepted quotation
 * remains, the legacy Project.quote field is used as a USD estimate.
 *
 * Revenue is based on sent invoices. Cash is based only on payment records;
 * linked Studio Income mirrors are deliberately ignored. Only Studio expenses
 * explicitly linked to a project are attributed to that project.
 */
export function calculateProjectProfitability(
  db: DB,
  checkedAt = new Date().toISOString(),
): ProjectProfitabilityResult {
  const rate = db.settings.khrRate;
  const convertedQuoteIds = new Set(
    db.invoices
      .filter((doc) => isInvoice(doc) && Boolean(doc.sourceId))
      .map((doc) => doc.sourceId as string),
  );
  const acceptedQuotes = new Map<string, number>();
  for (const doc of db.invoices) {
    if (isInvoice(doc) || doc.response !== "Accepted" || !doc.projectId || convertedQuoteIds.has(doc.id)) continue;
    const amount = invoiceTotals(doc).total;
    const usdMinor = toMinorUnits(toUSD(amount, doc.currency, doc.exchangeRate ?? rate), "USD");
    acceptedQuotes.set(doc.projectId, (acceptedQuotes.get(doc.projectId) ?? 0) + usdMinor);
  }

  const countedPaymentIds = new Set<string>();
  const rows = db.projects.map((project): ProjectProfitabilityRow => {
    const projectInvoices = db.invoices.filter(
      (doc) => isInvoice(doc) && doc.projectId === project.id && doc.sent,
    );
    let invoicedMinorUSD = 0;
    let receivedMinorUSD = 0;
    let outstandingMinorUSD = 0;
    let paymentCount = 0;

    for (const invoice of projectInvoices) {
      const total = invoiceTotals(invoice).total;
      const invoiceTotalMinorUSD = toMinorUnits(
        toUSD(total, invoice.currency, invoice.exchangeRate ?? rate),
        "USD",
      );
      const payments = db.payments.filter((payment) => {
        if (payment.invoiceId !== invoice.id || countedPaymentIds.has(payment.id)) return false;
        countedPaymentIds.add(payment.id);
        return true;
      });
      const paid = payments.reduce(
        (sum, payment) => sum + toMinorUnits(recordToUSD(payment, invoice.exchangeRate ?? rate), "USD"),
        0,
      );
      invoicedMinorUSD += invoiceTotalMinorUSD;
      receivedMinorUSD += paid;
      outstandingMinorUSD += Math.max(0, invoiceTotalMinorUSD - paid);
      paymentCount += payments.length;
    }

    const projectExpenses = db.expenses.filter(
      (expense) => expense.projectId === project.id && expenseAccount(expense) === "Studio",
    );
    const expenseMinorUSD = projectExpenses.reduce(
      (sum, expense) => sum + toMinorUnits(recordToUSD(expense, rate), "USD"),
      0,
    );
    const acceptedQuoteMinorUSD = acceptedQuotes.get(project.id);
    const quoteSource = acceptedQuoteMinorUSD !== undefined
      ? "accepted-quotation"
      : project.quote > 0
        ? "legacy-project-quote"
        : "none";
    const quotedMinorUSD = acceptedQuoteMinorUSD ??
      (project.quote > 0 ? toMinorUnits(project.quote, "USD") : 0);
    const contributionMinorUSD = invoicedMinorUSD - expenseMinorUSD;
    const cashContributionMinorUSD = receivedMinorUSD - expenseMinorUSD;

    return {
      projectId: project.id,
      projectName: project.name,
      clientId: project.clientId,
      quotedMinorUSD,
      invoicedMinorUSD,
      receivedMinorUSD,
      outstandingMinorUSD,
      expenseMinorUSD,
      contributionMinorUSD,
      cashContributionMinorUSD,
      marginPercent: invoicedMinorUSD > 0
        ? Number(((contributionMinorUSD / invoicedMinorUSD) * 100).toFixed(2))
        : null,
      invoiceCount: projectInvoices.length,
      paymentCount,
      expenseCount: projectExpenses.length,
      quoteSource,
    };
  });

  const sum = (key: keyof Omit<ProjectProfitabilityRow, "projectId" | "projectName" | "clientId" | "marginPercent" | "quoteSource">) =>
    rows.reduce((total, row) => total + row[key], 0);
  const unattributedExpenses = db.expenses.filter(
    (expense) => !expense.projectId && expenseAccount(expense) === "Studio",
  );

  return {
    checkedAt,
    projects: rows,
    totals: {
      quotedMinorUSD: sum("quotedMinorUSD"),
      invoicedMinorUSD: sum("invoicedMinorUSD"),
      receivedMinorUSD: sum("receivedMinorUSD"),
      outstandingMinorUSD: sum("outstandingMinorUSD"),
      expenseMinorUSD: sum("expenseMinorUSD"),
      contributionMinorUSD: sum("contributionMinorUSD"),
      cashContributionMinorUSD: sum("cashContributionMinorUSD"),
      invoiceCount: sum("invoiceCount"),
      paymentCount: sum("paymentCount"),
      expenseCount: sum("expenseCount"),
    },
    unattributedStudioExpenseMinorUSD: unattributedExpenses.reduce(
      (total, expense) => total + toMinorUnits(recordToUSD(expense, rate), "USD"),
      0,
    ),
    unattributedStudioExpenseCount: unattributedExpenses.length,
  };
}

/** Convert an integer USD-cent value to a stable major-unit amount for display. */
export function projectProfitabilityUSD(minorUSD: number): number {
  return fromMinorUnits(minorUSD, "USD");
}
