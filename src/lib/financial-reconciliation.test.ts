import { describe, expect, it } from "vitest";
import { getDB, type DB } from "@/lib/store";
import { reconcileFinancialLedger } from "./financial-reconciliation";

function fixture(): DB {
  const base = getDB();
  return {
    ...base,
    clients: [{
      id: "client-1", code: "C-1", name: "Mekong Coffee", type: "SME",
      industry: "Retail", contact: "", email: "", telegram: "", phone: "",
      source: "Referral", status: "Active", notes: "",
    }],
    projects: [{
      id: "project-1", code: "P-1", clientId: "client-1", serviceId: "",
      name: "Brand identity", status: "In production", start: "2026-11-01",
      due: "2026-12-31", delivered: "", quote: 100,
    }],
    invoices: [{
      id: "invoice-1", kind: "Invoice", no: "INV-001", clientId: "client-1",
      projectId: "project-1", issue: "2026-11-01", due: "2026-12-01",
      currency: "USD", discount: 0, sent: true, showSchedule: false,
      includeTerms: false, includeRates: false, notes: "",
      items: [{ id: "item-1", description: "Design", scope: "", timeline: "", qty: 1, price: 100 }],
      images: [],
    }],
    payments: [{
      id: "payment-1", invoiceId: "invoice-1", date: "2026-11-10",
      amount: 25, currency: "USD", exchangeRate: 4000, usdAmount: 25,
      method: "Bank transfer", reference: "TX-1",
    }],
    studioIncome: [{
      id: "sinc-pay-payment-1", linkedPaymentId: "payment-1",
      invoiceId: "invoice-1", projectId: "project-1", date: "2026-11-10",
      source: "Invoice payment", accountMethod: "Bank transfer",
      method: "Bank transfer", description: "INV-001 payment",
      amount: 25, currency: "USD", exchangeRate: 4000, usdAmount: 25,
      reference: "TX-1",
    }],
    expenses: [{
      id: "expense-1", date: "2026-11-12", projectId: "project-1",
      category: "Printing and production", vendor: "Print shop",
      description: "Proof", amount: 10, currency: "USD", exchangeRate: 4000,
      usdAmount: 10, receipt: "", account: "Studio", recurrence: "none",
    }],
  };
}

describe("financial ledger reconciliation", () => {
  it("accepts a consistent invoice, payment mirror, project, and expense graph", () => {
    const result = reconcileFinancialLedger(fixture(), "2026-12-03T00:00:00.000Z");

    expect(result.healthy).toBe(true);
    expect(result.issueCount).toBe(0);
    expect(result.totals).toMatchObject({
      invoices: 1, payments: 1, expenses: 1, studioIncome: 1, projects: 1,
      invoiceReceivablesMinorUSD: 7500,
    });
  });

  it("reports orphaned project clients but permits intentionally unassigned projects and documents", () => {
    const db = fixture();
    db.projects = [
      ...db.projects,
      { ...db.projects[0]!, id: "project-orphan", clientId: "missing-client" },
      { ...db.projects[0]!, id: "project-unassigned", clientId: "" },
    ];
    db.invoices = [
      ...db.invoices,
      { ...db.invoices[0]!, id: "document-unassigned", no: "QT-002", clientId: "", projectId: "" },
    ];

    const result = reconcileFinancialLedger(db);
    const orphanClientIssues = result.issues.filter(
      (issue) => issue.code === "missing-client",
    );

    expect(orphanClientIssues).toHaveLength(1);
    expect(orphanClientIssues[0]).toMatchObject({
      severity: "warning",
      entityType: "project",
      entityId: "project-orphan",
    });
  });

  it("reports broken references, missing mirrors, and invalid expense records without mutating data", () => {
    const db = fixture();
    db.payments = [
      ...db.payments,
      { ...db.payments[0]!, id: "payment-orphan", invoiceId: "missing-invoice" },
    ];
    db.studioIncome = (db.studioIncome ?? []).map((income) => ({
      ...income, amount: 30,
    }));
    db.expenses = [{
      ...db.expenses[0]!, id: "expense-bad", projectId: "missing-project",
      amount: -4, date: "2026-02-30",
    }];
    const before = JSON.stringify(db);

    const result = reconcileFinancialLedger(db);

    expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      "missing-invoice", "payment-mirror-missing", "payment-mirror-mismatch",
      "invalid-expense", "missing-project",
    ]));
    expect(JSON.stringify(db)).toBe(before);
  });

  it("detects payment mirror project and historical FX mismatches", () => {
    const db = fixture();
    db.studioIncome = (db.studioIncome ?? []).map((income) => ({
      ...income,
      projectId: "different-project",
      exchangeRate: 4100,
    }));

    const result = reconcileFinancialLedger(db);

    expect(result.issues).toContainEqual(expect.objectContaining({
      code: "payment-mirror-mismatch",
      entityId: "payment-1",
    }));
  });

  it("detects overpayment and duplicate linked income mirrors", () => {
    const db = fixture();
    db.payments = [
      { ...db.payments[0]!, amount: 110 },
      { ...db.payments[0]!, id: "payment-2", amount: 1 },
    ];
    db.studioIncome = [
      ...db.studioIncome!,
      { ...db.studioIncome![0]!, id: "sinc-pay-payment-1-copy" },
    ];

    const result = reconcileFinancialLedger(db);

    expect(result.issues.map((issue) => issue.code)).toContain("invoice-overpaid");
    expect(result.issues.map((issue) => issue.code)).toContain("payment-mirror-duplicate");
    expect(result.issues.map((issue) => issue.code)).toContain("payment-mirror-missing");
    expect(result.healthy).toBe(false);
  });
});
