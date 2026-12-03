import { fromMinorUnits, toMinorUnits } from "@/lib/money";
import {
  expenseAccount,
  invoiceView,
  isInvoice,
  type DB,
} from "@/lib/store";

export type ReconciliationSeverity = "error" | "warning";
export type ReconciliationCode =
  | "duplicate-id"
  | "duplicate-document-number"
  | "missing-client"
  | "missing-project"
  | "missing-invoice"
  | "payment-on-non-invoice"
  | "invalid-payment"
  | "invalid-expense"
  | "invalid-income"
  | "invoice-overpaid"
  | "payment-mirror-missing"
  | "payment-mirror-duplicate"
  | "payment-mirror-mismatch"
  | "orphan-payment-mirror";

export interface ReconciliationIssue {
  code: ReconciliationCode;
  severity: ReconciliationSeverity;
  entityType: "client" | "project" | "document" | "payment" | "expense" | "studio-income";
  entityId: string;
  message: string;
}

export interface FinancialReconciliationResult {
  checkedAt: string;
  issueCount: number;
  errorCount: number;
  warningCount: number;
  healthy: boolean;
  totals: {
    invoices: number;
    payments: number;
    expenses: number;
    studioIncome: number;
    projects: number;
    invoiceReceivablesMinorUSD: number;
  };
  issues: ReconciliationIssue[];
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function linkedPaymentId(income: NonNullable<DB["studioIncome"]>[number]): string | null {
  if (income.linkedPaymentId?.trim()) return income.linkedPaymentId.trim();
  return income.id.startsWith("sinc-pay-")
    ? income.id.slice("sinc-pay-".length)
    : null;
}

/**
 * Read-only consistency audit for the canonical client-side ledger snapshot.
 * It reports historical defects; it never mutates or "repairs" source records.
 */
export function reconcileFinancialLedger(
  db: DB,
  checkedAt = new Date().toISOString(),
): FinancialReconciliationResult {
  const issues: ReconciliationIssue[] = [];
  const add = (
    code: ReconciliationCode,
    severity: ReconciliationSeverity,
    entityType: ReconciliationIssue["entityType"],
    entityId: string,
    message: string,
  ) => issues.push({ code, severity, entityType, entityId, message });

  const collections: Array<{
    type: ReconciliationIssue["entityType"];
    records: { id: string }[];
  }> = [
    { type: "client", records: db.clients },
    { type: "project", records: db.projects },
    { type: "document", records: db.invoices },
    { type: "payment", records: db.payments },
    { type: "expense", records: db.expenses },
    { type: "studio-income", records: db.studioIncome ?? [] },
  ];
  for (const collection of collections) {
    const seen = new Set<string>();
    for (const record of collection.records) {
      if (!record.id?.trim()) {
        add("duplicate-id", "error", collection.type, "(blank)", "Record has no stable ID.");
      } else if (seen.has(record.id)) {
        add("duplicate-id", "error", collection.type, record.id, "ID is duplicated within this record type.");
      }
      seen.add(record.id);
    }
  }

  const clientIds = new Set(db.clients.map((client) => client.id));
  const projectIds = new Set(db.projects.map((project) => project.id));
  const invoiceIds = new Set(db.invoices.filter(isInvoice).map((invoice) => invoice.id));
  const invoiceById = new Map(db.invoices.map((invoice) => [invoice.id, invoice]));
  const paymentById = new Map(db.payments.map((payment) => [payment.id, payment]));
  const mirrorsByPayment = new Map<string, NonNullable<DB["studioIncome"]>>();
  const studioIncome = db.studioIncome ?? [];

  for (const project of db.projects) {
    if (project.clientId && !clientIds.has(project.clientId)) {
      add(
        "missing-client",
        "warning",
        "project",
        project.id,
        "Project references a client that no longer exists.",
      );
    }
  }

  const documentNumbers = new Set<string>();
  for (const invoice of db.invoices) {
    if (invoice.clientId && !clientIds.has(invoice.clientId)) {
      add("missing-client", "warning", "document", invoice.id, "Document references a client that no longer exists.");
    }
    if (invoice.projectId && !projectIds.has(invoice.projectId)) {
      add("missing-project", "error", "document", invoice.id, "Document references a project that does not exist.");
    }
    const number = invoice.no.trim().toLowerCase();
    if (number && documentNumbers.has(number)) {
      add("duplicate-document-number", "warning", "document", invoice.id, `Document number "${invoice.no}" is used more than once.`);
    }
    if (number) documentNumbers.add(number);
  }

  for (const payment of db.payments) {
    const invoice = invoiceById.get(payment.invoiceId);
    if (!invoice) {
      add("missing-invoice", "error", "payment", payment.id, "Payment references a missing document.");
    } else if (!isInvoice(invoice)) {
      add("payment-on-non-invoice", "error", "payment", payment.id, "Payment is attached to a quotation, agreement, or delivery note.");
    }
    if (!validIsoDate(payment.date) || !Number.isFinite(payment.amount) || payment.amount <= 0 ||
      !Number.isFinite(payment.exchangeRate ?? 1) || (payment.exchangeRate ?? 1) <= 0 ||
      !["USD", "KHR"].includes(payment.currency)) {
      add("invalid-payment", "error", "payment", payment.id, "Payment has an invalid date, amount, currency, or FX snapshot.");
    }
  }

  for (const invoice of db.invoices) {
    if (!isInvoice(invoice)) continue;
    const view = invoiceView(invoice, db);
    const totalMinor = toMinorUnits(view.total, invoice.currency);
    const paidMinor = toMinorUnits(view.paid, invoice.currency);
    if (paidMinor > totalMinor) {
      add("invoice-overpaid", "error", "document", invoice.id,
        `Recorded payments exceed invoice total by ${fromMinorUnits(paidMinor - totalMinor, invoice.currency)} ${invoice.currency}.`);
    }
  }

  for (const income of studioIncome) {
    const paymentId = linkedPaymentId(income);
    if (income.invoiceId && !invoiceIds.has(income.invoiceId)) {
      add("missing-invoice", "warning", "studio-income", income.id, "Studio Income references a missing or non-invoice document.");
    }
    if (income.projectId && !projectIds.has(income.projectId)) {
      add("missing-project", "warning", "studio-income", income.id, "Studio Income references a project that does not exist.");
    }
    if (!validIsoDate(income.date) || !Number.isFinite(income.amount) || income.amount <= 0 ||
      !Number.isFinite(income.exchangeRate ?? 1) || (income.exchangeRate ?? 1) <= 0 ||
      !["USD", "KHR"].includes(income.currency)) {
      add("invalid-income", "error", "studio-income", income.id, "Studio Income has an invalid date, amount, currency, or FX snapshot.");
    }
    if (paymentId) {
      const list = mirrorsByPayment.get(paymentId) ?? [];
      list.push(income);
      mirrorsByPayment.set(paymentId, list);
      if (!paymentById.has(paymentId)) {
        add("orphan-payment-mirror", "error", "studio-income", income.id, "Linked Studio Income has no corresponding payment.");
      }
    }
  }

  for (const payment of db.payments) {
    const invoice = invoiceById.get(payment.invoiceId);
    const mirrors = mirrorsByPayment.get(payment.id) ?? [];
    if (mirrors.length === 0) {
      add("payment-mirror-missing", "error", "payment", payment.id, "Invoice payment has no linked Studio Income mirror.");
      continue;
    }
    if (mirrors.length > 1) {
      add("payment-mirror-duplicate", "error", "payment", payment.id, "Invoice payment has more than one linked Studio Income mirror.");
    }
    const mirror = mirrors[0];
    if (mirror && (
      mirror.invoiceId !== payment.invoiceId ||
      mirror.projectId !== invoiceById.get(payment.invoiceId)?.projectId ||
      mirror.date !== payment.date ||
      mirror.currency !== payment.currency ||
      toMinorUnits(mirror.amount, mirror.currency) !== toMinorUnits(payment.amount, payment.currency) ||
      (mirror.exchangeRate ?? 1) !== (payment.exchangeRate ?? 1)
    )) {
      add("payment-mirror-mismatch", "error", "payment", payment.id, "Linked Studio Income does not match its payment's invoice, date, currency, or amount.");
    }
  }

  for (const expense of db.expenses) {
    if (!validIsoDate(expense.date) || !Number.isFinite(expense.amount) || expense.amount <= 0 ||
      !Number.isFinite(expense.exchangeRate ?? 1) || (expense.exchangeRate ?? 1) <= 0 ||
      !["USD", "KHR"].includes(expense.currency)) {
      add("invalid-expense", "error", "expense", expense.id, "Expense has an invalid date, amount, currency, or FX snapshot.");
    }
    if (expense.projectId && !projectIds.has(expense.projectId)) {
      add("missing-project", "error", "expense", expense.id, "Expense references a project that does not exist.");
    }
    if (expense.projectId && expenseAccount(expense) !== "Studio") {
      add("missing-project", "error", "expense", expense.id, "Personal expense is incorrectly attributed to a Studio project.");
    }
  }

  let receivablesMinorUSD = 0;
  for (const invoice of db.invoices) {
    if (!isInvoice(invoice) || !invoice.sent) continue;
    const balance = invoiceView(invoice, db).balanceUSD;
    receivablesMinorUSD += toMinorUnits(balance, "USD");
  }

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const warningCount = issues.length - errorCount;
  return {
    checkedAt,
    issueCount: issues.length,
    errorCount,
    warningCount,
    healthy: errorCount === 0,
    totals: {
      invoices: db.invoices.filter(isInvoice).length,
      payments: db.payments.length,
      expenses: db.expenses.length,
      studioIncome: studioIncome.length,
      projects: db.projects.length,
      invoiceReceivablesMinorUSD: receivablesMinorUSD,
    },
    issues,
  };
}
