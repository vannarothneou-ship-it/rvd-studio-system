import { describe, expect, it } from "vitest";
import {
  addMinor,
  applyDiscountMinor,
  buildMinorFxSnapshot,
  convertMinorCurrency,
  formatCompactMinorMoney,
  formatMinorMoney,
  fromMinorUnits,
  multiplyMinorQty,
  safeExchangeRate,
  splitDeposit,
  subtractMinor,
  sumMinor,
  toMinorUnits,
} from "./money";

describe("integer minor-unit money utilities", () => {
  it("converts between major amounts and integer minor units without float drift", () => {
    expect(toMinorUnits(0.1 + 0.2, "USD")).toBe(30);
    expect(fromMinorUnits(30, "USD")).toBe(0.3);
    expect(toMinorUnits(19.99, "USD")).toBe(1999);
    expect(toMinorUnits(20500.4, "KHR")).toBe(20500);
    expect(fromMinorUnits(20500, "KHR")).toBe(20500);
  });

  it("performs exact integer arithmetic across sums, quantities, and discounts", () => {
    const a = toMinorUnits(12.34, "USD");
    const b = toMinorUnits(7.66, "USD");
    expect(addMinor(a, b)).toBe(2000);
    expect(subtractMinor(2000, 199)).toBe(1801);
    expect(sumMinor([100, 250, 50])).toBe(400);

    const line = multiplyMinorQty(1500, 3);
    expect(line).toBe(4500);

    const disc = applyDiscountMinor(10000, 15);
    expect(disc).toEqual({
      subtotalMinor: 10000,
      discountMinor: 1500,
      totalMinor: 8500,
    });
  });

  it("converts USD cents <-> KHR riel deterministically", () => {
    expect(convertMinorCurrency(41000, "KHR", "USD", 4100)).toBe(1000); // $10.00
    expect(convertMinorCurrency(1000, "USD", "KHR", 4100)).toBe(41000); // 41,000r
    expect(convertMinorCurrency(1050, "USD", "USD", 4100)).toBe(1050);
    expect(safeExchangeRate(null)).toBe(4100);
    expect(safeExchangeRate(-5)).toBe(4100);
    expect(safeExchangeRate(4050)).toBe(4050);
  });

  it("formats USD, KHR, signed, compact, and masked amounts", () => {
    expect(formatMinorMoney(12500, "USD")).toBe("$125.00");
    expect(formatMinorMoney(-12500, "USD")).toBe("−$125.00");
    expect(formatMinorMoney(12500, "USD", { signed: true })).toBe("+$125.00");
    expect(formatMinorMoney(20000, "KHR")).toBe("៛20,000");
    expect(formatMinorMoney(20000, "KHR", { masked: true })).toBe("••••••");
    expect(formatCompactMinorMoney(150000, "USD")).toBe("$1.5k");
    expect(formatCompactMinorMoney(2500000, "KHR")).toBe("៛2.5M");
    expect(formatCompactMinorMoney(1500, "USD", { masked: true })).toBe("••••");
  });

  it("stamps historical FX snapshots cleanly in minor units", () => {
    const snap = buildMinorFxSnapshot({
      amount: 20500,
      currency: "KHR",
      exchangeRate: 4100,
      fallbackRate: 4000,
      preserveExistingRate: true,
    });
    expect(snap).toEqual({
      amount: 20500,
      minor: 20500,
      currency: "KHR",
      exchangeRate: 4100,
      usdAmount: 5,
      usdMinor: 500,
    });
  });

  it("rejects unsafe integer arithmetic instead of producing corrupted totals", () => {
    expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrow(
      /safe integer precision/i,
    );
    expect(() => subtractMinor(Number.MAX_SAFE_INTEGER, -1)).toThrow(
      /safe integer precision/i,
    );
    expect(() => toMinorUnits(Number.MAX_SAFE_INTEGER, "USD")).toThrow(
      /safe integer precision/i,
    );
    expect(() => multiplyMinorQty(Number.MAX_SAFE_INTEGER, 2)).toThrow(
      /safe integer precision/i,
    );
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(
      /safe integer precision/i,
    );
  });

  it("keeps non-finite display inputs safe and clamps invalid deposit ratios", () => {
    expect(toMinorUnits(Number.NaN, "USD")).toBe(0);
    expect(fromMinorUnits(Number.POSITIVE_INFINITY, "USD")).toBe(0);
    expect(splitDeposit(100, "USD", Number.NaN)).toEqual({
      deposit: 50,
      balance: 50,
    });
  });
});
