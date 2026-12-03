import { describe, expect, it } from "vitest";
import {
  invoicePaid,
  invoiceTotals,
  lineTotal,
} from "./document-finance";
import type { Invoice, Payment } from "./types";

const invoice = (patch: Partial<Invoice> = {}): Invoice => ({
  id: "inv-1",
  no: "RVIN-001",
  clientId: "client-1",
  projectId: "",
  issue: "2026-12-01",
  due: "2026-12-31",
  currency: "USD",
  discount: 0,
  sent: true,
  showSchedule: true,
  includeTerms: true,
  includeRates: true,
  notes: "",
  items: [{ id: "line-1", description: "Design", scope: "", timeline: "", qty: 1, price: 10 }],
  images: [],
  ...patch,
});

const payment = (patch: Partial<Payment> = {}): Payment => ({
  id: "pay-1",
  invoiceId: "inv-1",
  date: "2026-12-02",
  amount: 5,
  currency: "USD",
  method: "Bank transfer",
  reference: "",
  ...patch,
});

describe("financial domain precision and guardrails", () => {
  it("rounds each printed line to the currency minor unit before subtotaling", () => {
    const doc = invoice({
      items: [
        { id: "a", description: "A", scope: "", timeline: "", qty: 1, price: 0.335 },
        { id: "b", description: "B", scope: "", timeline: "", qty: 1, price: 0.335 },
        { id: "c", description: "C", scope: "", timeline: "", qty: 1, price: 0.335 },
      ],
    });
    expect(lineTotal(doc.items[0]!, "USD")).toBe(0.34);
    expect(invoiceTotals(doc)).toEqual({ subtotal: 1.02, discountAmt: 0, total: 1.02 });
  });

  it("rounds percentage discounts once in minor units and keeps totals non-negative", () => {
    expect(invoiceTotals(invoice({ discount: 50 })).total).toBe(5);
    expect(invoiceTotals(invoice({ discount: 100 })).total).toBe(0);
  });

  it("rejects negative, non-finite line values and invalid discount percentages", () => {
    expect(() => lineTotal({ qty: -1, price: 10 })).toThrow(/quantity/i);
    expect(() => lineTotal({ qty: 1, price: Number.POSITIVE_INFINITY })).toThrow(/price/i);
    expect(() => lineTotal({ qty: Number.MAX_VALUE, price: Number.MAX_VALUE })).toThrow(/amount/i);
    expect(() => lineTotal({ qty: 1, price: Number.MAX_VALUE })).toThrow(/precision/i);
    expect(() => invoiceTotals(invoice({ discount: 101 }))).toThrow(/discount/i);
  });

  it("allocates KHR payments to USD invoices using the payment's historical FX rate", () => {
    expect(invoicePaid(invoice(), [payment({ amount: 4100, currency: "KHR", exchangeRate: 4100 })], 4000)).toBe(1);
  });

  it("allocates USD payments to KHR invoices as whole riel", () => {
    expect(invoicePaid(invoice({ currency: "KHR" }), [payment({ amount: 1, currency: "USD", exchangeRate: 4100 })], 4000)).toBe(4100);
  });

  it("rejects zero, negative, and duplicate payment allocations", () => {
    expect(() => invoicePaid(invoice(), [payment({ amount: 0 })], 4100)).toThrow(/greater than zero/i);
    expect(() => invoicePaid(invoice(), [payment({ amount: -1 })], 4100)).toThrow(/greater than zero/i);
    expect(() => invoicePaid(invoice(), [payment(), payment()], 4100)).toThrow(/duplicate/i);
  });
});
