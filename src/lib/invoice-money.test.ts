import { describe, expect, it } from "vitest";
import {
  invoicePaid,
  invoiceStatus,
  invoiceTotals,
  lineTotal,
  type Invoice,
  type Payment,
} from "./store";

const inv = (over: Partial<Invoice>): Invoice =>
  ({
    id: "inv-1",
    kind: "Invoice",
    currency: "USD",
    items: [],
    discount: 0,
    sent: true,
    due: "2099-01-01",
    exchangeRate: 4100,
    ...over,
  }) as unknown as Invoice;

const pay = (over: Partial<Payment>): Payment =>
  ({
    id: "p",
    invoiceId: "inv-1",
    amount: 0,
    currency: "USD",
    ...over,
  }) as Payment;

describe("invoice money is exact to the currency's smallest unit", () => {
  it("never produces float artefacts (3 x $0.10)", () => {
    const t = invoiceTotals(
      inv({ items: [{ qty: 3, price: 0.1 }] as Invoice["items"] }),
    );
    expect(t.total).toBe(0.3);
    expect(t.subtotal).toBe(0.3);
  });

  it("rounds to whole cents instead of leaving sub-cent totals", () => {
    const t = invoiceTotals(
      inv({
        items: [
          { qty: 3, price: 0.1 },
          { qty: 1.1, price: 19.99 },
        ] as Invoice["items"],
        discount: 7.5,
      }),
    );
    // 0.30 + 21.99 = 22.29; 7.5% = 1.67175 -> 1.67; total 20.62
    expect(t).toEqual({ subtotal: 22.29, discountAmt: 1.67, total: 20.62 });
  });

  it("keeps KHR invoices in whole riel (no ៛617.25)", () => {
    const t = invoiceTotals(
      inv({
        currency: "KHR",
        items: [{ qty: 1, price: 12345 }] as Invoice["items"],
        discount: 5,
      }),
    );
    expect(Number.isInteger(t.total)).toBe(true);
    expect(Number.isInteger(t.discountAmt)).toBe(true);
    expect(t.subtotal - t.discountAmt).toBe(t.total);
  });

  it("printed lines always add up to the printed subtotal", () => {
    const items = [
      { qty: 1.1, price: 19.99 },
      { qty: 2.5, price: 3.33 },
      { qty: 3, price: 0.1 },
    ] as Invoice["items"];
    const sumOfLines = Math.round(
      items.reduce((s, it) => s + lineTotal(it, "USD") * 100, 0),
    );
    expect(invoiceTotals(inv({ items })).subtotal * 100).toBeCloseTo(
      sumOfLines,
      6,
    );
  });

  it("rejects negative quantities/prices and discounts outside the 0–100% range", () => {
    expect(() => invoiceTotals(inv({
      items: [
        { qty: -2, price: 50 },
        { qty: 1, price: 10 },
      ] as Invoice["items"],
    }))).toThrow(/quantity/i);
    expect(() => invoiceTotals(inv({
      items: [{ qty: 1, price: -10 }] as Invoice["items"],
    }))).toThrow(/price/i);
    expect(() => invoiceTotals(inv({
      items: [{ qty: 1, price: 10 }] as Invoice["items"],
      discount: 250,
    }))).toThrow(/discount/i);
  });
});

describe("paid status on KHR invoices", () => {
  it("is Paid when the customer pays the whole-riel total shown on the invoice", () => {
    const i = inv({
      currency: "KHR",
      items: [{ qty: 1, price: 12345 }] as Invoice["items"],
      discount: 5,
    });
    const { total } = invoiceTotals(i);
    expect(invoiceStatus(i, total)).toBe("Paid");
  });

  it("rounds a USD payment applied to a KHR invoice to whole riel", () => {
    const i = inv({
      currency: "KHR",
      items: [{ qty: 1, price: 100000 }] as Invoice["items"],
    });
    const paid = invoicePaid(
      i,
      [pay({ amount: 7.77, currency: "USD", exchangeRate: 4123 })],
      4100,
    );
    expect(Number.isInteger(paid)).toBe(true);
  });

  it("sums split USD payments without drift (3 x 33.33 = 99.99)", () => {
    const i = inv({ items: [{ qty: 1, price: 99.99 }] as Invoice["items"] });
    const paid = invoicePaid(
      i,
      [1, 2, 3].map((n) => pay({ id: `p-${n}`, amount: 33.33 })),
      4100,
    );
    expect(paid).toBe(99.99);
    expect(invoiceStatus(i, paid)).toBe("Paid");
  });
});

describe("document wording survives save + schema validation", () => {
  it("keeps per-document texts through saveDocument and the invoice schema", async () => {
    const { getDB, resetDB, saveDocument } = await import("./store");
    const { documentSchema } = await import("./schemas");
    resetDB();
    const base = getDB().invoices[0]!;
    const withTexts = {
      ...base,
      texts: { paymentTerms: ["Net 7"], thankYou: "Thanks!" },
    };
    const saved = saveDocument(getDB(), withTexts).invoices.find(
      (i) => i.id === base.id,
    );
    expect(saved?.texts).toEqual({
      paymentTerms: ["Net 7"],
      thankYou: "Thanks!",
    });
    const parsed = documentSchema.parse(withTexts);
    expect(parsed.texts?.paymentTerms).toEqual(["Net 7"]);
  });
});
