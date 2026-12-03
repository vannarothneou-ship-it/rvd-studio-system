import { describe, expect, it } from "vitest";
import { getDB, type DB } from "@/lib/store";
import { calculateProjectProfitability } from "./project-profitability";

function fixture(): DB {
  const base = getDB();
  return {
    ...base,
    settings: { ...base.settings, khrRate: 4000 },
    clients: [{
      id: "client-1", code: "C-1", name: "Mekong Coffee", type: "SME",
      industry: "Retail", contact: "", email: "", telegram: "", phone: "",
      source: "Referral", status: "Active", notes: "",
    }],
    projects: [{
      id: "project-1", code: "P-1", clientId: "client-1", serviceId: "",
      name: "Brand identity", status: "In production", start: "2026-11-01",
      due: "2026-12-31", delivered: "", quote: 120,
    }],
    invoices: [{
      id: "invoice-1", kind: "Invoice", no: "INV-001", clientId: "client-1",
      projectId: "project-1", issue: "2026-11-01", due: "2026-12-01",
      currency: "USD", exchangeRate: 4000, discount: 0, sent: true,
      showSchedule: false, includeTerms: false, includeRates: false, notes: "",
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
      description: "Proof", amount: 40000, currency: "KHR", exchangeRate: 4000,
      usdAmount: 10, receipt: "", account: "Studio", recurrence: "none",
    }],
  };
}

describe("project profitability", () => {
  it("separates billed revenue, collected cash, receivables, and attributed costs", () => {
    const db = fixture();
    const result = calculateProjectProfitability(db, "2026-12-03T00:00:00.000Z");
    expect(result.projects[0]).toMatchObject({
      quotedMinorUSD: 12000,
      invoicedMinorUSD: 10000,
      receivedMinorUSD: 2500,
      outstandingMinorUSD: 7500,
      expenseMinorUSD: 1000,
      contributionMinorUSD: 9000,
      cashContributionMinorUSD: 1500,
      marginPercent: 90,
      invoiceCount: 1,
      paymentCount: 1,
      expenseCount: 1,
      quoteSource: "legacy-project-quote",
    });
  });

  it("uses accepted unconverted quotations and avoids double-counting converted quotes", () => {
    const db = fixture();
    db.invoices.push(
      { ...db.invoices[0]!, id: "quote-accepted", no: "QT-1", kind: "Quotation", sent: true, response: "Accepted", sourceId: undefined,
        currency: "KHR", exchangeRate: 4000, items: [{ ...db.invoices[0]!.items[0]!, price: 80000 }] },
      { ...db.invoices[0]!, id: "quote-converted", no: "QT-2", kind: "Quotation", sent: true, response: "Accepted" },
      { ...db.invoices[0]!, id: "invoice-from-quote", no: "INV-2", sourceId: "quote-converted" },
    );
    const row = calculateProjectProfitability(db).projects[0]!;
    expect(row.quotedMinorUSD).toBe(2000);
    expect(row.quoteSource).toBe("accepted-quotation");
  });

  it("does not count linked Studio Income mirrors as additional payments and keeps unlinked costs separate", () => {
    const db = fixture();
    db.studioIncome = [...(db.studioIncome ?? []), {
      ...db.studioIncome![0]!, id: "duplicate-mirror", linkedPaymentId: "payment-1",
    }];
    db.expenses.push({
      ...db.expenses[0]!, id: "unlinked", projectId: "", amount: 20,
      currency: "USD", usdAmount: 20,
    });
    const result = calculateProjectProfitability(db);
    expect(result.projects[0]!.receivedMinorUSD).toBe(2500);
    expect(result.unattributedStudioExpenseMinorUSD).toBe(2000);
    expect(result.unattributedStudioExpenseCount).toBe(1);
  });

  it("excludes personal expenses and unsent invoices from project profitability", () => {
    const db = fixture();
    db.expenses.push({ ...db.expenses[0]!, id: "personal", account: "Personal", amount: 500, currency: "USD" });
    db.invoices.push({ ...db.invoices[0]!, id: "draft", no: "INV-DRAFT", sent: false });
    const row = calculateProjectProfitability(db).projects[0]!;
    expect(row.invoicedMinorUSD).toBe(10000);
    expect(row.expenseMinorUSD).toBe(1000);
    expect(row.invoiceCount).toBe(1);
  });

  it("counts a duplicated payment ID only once in project cash received", () => {
    const db = fixture();
    db.payments.push({ ...db.payments[0]!, amount: 50 });
    const row = calculateProjectProfitability(db).projects[0]!;
    expect(row.receivedMinorUSD).toBe(2500);
    expect(row.paymentCount).toBe(1);
  });

  it("does not mutate the source ledger", () => {
    const db = fixture();
    const before = JSON.stringify(db);
    calculateProjectProfitability(db);
    expect(JSON.stringify(db)).toBe(before);
  });
});
