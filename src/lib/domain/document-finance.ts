import {
  applyDiscountMinor,
  buildMinorFxSnapshot,
  fromMinorUnits,
  normalizeMajorAmount,
  sumMinor,
  toMinorUnits,
} from "../money";
import type {
  Currency,
  DocumentType,
  Invoice,
  Payment,
} from "./types";
import { today } from "./dates";

/**
 * One line item's amount, rounded to the currency's smallest unit (cents for
 * USD, whole riel for KHR). Printed line amounts and the invoice total must
 * both come from this so the lines on the page always add up to the total.
 */
export function lineTotal(
  item: { qty: number; price: number },
  currency: Currency = "USD",
): number {
  const qty = Math.max(0, Number(item.qty) || 0);
  const price = Math.max(0, Number(item.price) || 0);
  return fromMinorUnits(toMinorUnits(qty * price, currency), currency);
}

export function invoiceTotals(
  inv: Pick<Invoice, "items" | "discount"> & { currency?: Currency },
) {
  const currency: Currency = inv.currency ?? "USD";
  const subtotalMinor = sumMinor(
    inv.items.map((it) => toMinorUnits(lineTotal(it, currency), currency)),
  );
  const pct = Math.min(100, Math.max(0, Number(inv.discount) || 0));
  const { discountMinor, totalMinor } = applyDiscountMinor(subtotalMinor, pct);
  return {
    subtotal: fromMinorUnits(subtotalMinor, currency),
    discountAmt: fromMinorUnits(discountMinor, currency),
    total: fromMinorUnits(totalMinor, currency),
  };
}
export function safeKhrRate(rate?: number | null): number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? rate
    : 4100;
}

export const toUSD = (amount: number, cur: Currency, rate: number) => {
  const clean = Number.isFinite(amount) ? amount : 0;
  return cur === "KHR" ? clean / safeKhrRate(rate) : clean;
};

export function recordToUSD(
  rec: {
    amount: number;
    currency: Currency;
    exchangeRate?: number;
    usdAmount?: number;
  },
  fallbackRate: number,
): number {
  const amt = Number.isFinite(rec.amount) ? rec.amount : 0;
  if (rec.currency === "USD") return amt;
  if (
    typeof rec.usdAmount === "number" &&
    Number.isFinite(rec.usdAmount) &&
    rec.usdAmount >= 0 &&
    (amt > 0 || rec.usdAmount === 0)
  ) {
    return rec.usdAmount;
  }
  return toUSD(
    amt,
    rec.currency,
    safeKhrRate(rec.exchangeRate ?? fallbackRate),
  );
}

export function stampFxSnapshot<
  T extends {
    amount: number;
    currency: Currency;
    exchangeRate?: number;
    usdAmount?: number;
  },
>(rec: T, currentRate: number, preserveRate = true): T {
  const snap = buildMinorFxSnapshot({
    amount: rec.amount,
    currency: rec.currency,
    exchangeRate: rec.exchangeRate,
    fallbackRate: currentRate,
    preserveExistingRate: preserveRate,
  });
  return {
    ...rec,
    amount: snap.amount,
    exchangeRate: snap.exchangeRate,
    usdAmount: snap.usdAmount,
  };
}

export function invoicePaid(inv: Invoice, payments: Payment[], rate: number) {
  const baseRate = safeKhrRate(inv.exchangeRate ?? rate);
  let sum = 0;
  for (const p of payments) {
    if (p.invoiceId !== inv.id) continue;
    const payRate = safeKhrRate(p.exchangeRate ?? baseRate);
    sum +=
      p.currency === inv.currency
        ? p.amount
        : inv.currency === "USD"
          ? recordToUSD(p, payRate)
          : Math.round(p.amount * payRate);
  }
  return inv.currency === "KHR"
    ? Math.round(sum)
    : normalizeMajorAmount(sum, "USD");
}
export const documentKind = (inv: Invoice): DocumentType =>
  inv.kind ?? "Invoice";
export const isInvoice = (inv: Invoice) => documentKind(inv) === "Invoice";
export function needsFollowUp(inv: Invoice, now = today()) {
  return (
    documentKind(inv) === "Quotation" &&
    inv.sent &&
    (!inv.response || inv.response === "Pending") &&
    Boolean(inv.followUp && inv.followUp <= now)
  );
}

export type InvStatus =
  | "Draft"
  | "Sent"
  | "Partial"
  | "Paid"
  | "Overdue"
  | "Accepted"
  | "Declined"
  | "Expired"
  | "Signed"
  | "Received";
export function invoiceStatus(
  inv: Invoice,
  paid: number,
  now = today(),
): InvStatus {
  if (!isInvoice(inv)) {
    if (inv.response === "Declined") return "Declined";
    if (inv.response === "Accepted")
      return documentKind(inv) === "Agreement"
        ? "Signed"
        : documentKind(inv) === "Delivery note"
          ? "Received"
          : "Accepted";
    if (!inv.sent) return "Draft";
    if (documentKind(inv) === "Quotation" && inv.due && inv.due < now)
      return "Expired";
    return "Sent";
  }
  const { total } = invoiceTotals(inv);
  if (total > 0 && paid >= total - 0.005) return "Paid";
  if (!inv.sent && paid <= 0) return "Draft";
  if (inv.due && inv.due < now) return "Overdue";
  if (paid > 0) return "Partial";
  return "Sent";
}
