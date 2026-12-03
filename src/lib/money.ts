export type MoneyCurrency = "USD" | "KHR";

export interface MinorMoney {
  /** Integer minor units: USD cents (100 = $1.00) or KHR riel (1 = ៛1). */
  minor: number;
  currency: MoneyCurrency;
}

export interface FxSnapshotResult {
  amount: number;
  minor: number;
  currency: MoneyCurrency;
  exchangeRate: number;
  usdAmount: number;
  usdMinor: number;
}

export const DEFAULT_KHR_RATE = 4100;

function roundSafeMinor(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number.`);
  }
  const rounded = Math.round(value);
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError(`${label} exceeds safe integer precision.`);
  }
  return rounded;
}

export function safeExchangeRate(rate?: number | null): number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? rate
    : DEFAULT_KHR_RATE;
}

export function minorFactor(currency: MoneyCurrency): number {
  return currency === "KHR" ? 1 : 100;
}

/**
 * Convert major display amount (e.g. 12.34 USD or 20000 KHR) into integer minor units.
 */
export function toMinorUnits(amount: number, currency: MoneyCurrency): number {
  if (!Number.isFinite(amount)) return 0;
  return roundSafeMinor(amount * minorFactor(currency), "Money amount");
}

/**
 * Convert integer minor units back to a clean rounded major number for display or legacy bridges.
 */
export function fromMinorUnits(minor: number, currency: MoneyCurrency): number {
  if (!Number.isFinite(minor)) return 0;
  const rounded = Math.round(minor);
  if (currency === "KHR") return rounded;
  return Number((rounded / 100).toFixed(2));
}

export function normalizeMajorAmount(
  amount: number,
  currency: MoneyCurrency,
): number {
  return fromMinorUnits(toMinorUnits(amount, currency), currency);
}

export function addMinor(a: number, b: number): number {
  const result =
    roundSafeMinor(a, "First amount") + roundSafeMinor(b, "Second amount");
  if (!Number.isSafeInteger(result)) {
    throw new RangeError("Money total exceeds safe integer precision.");
  }
  return result;
}

export function subtractMinor(a: number, b: number): number {
  const result =
    roundSafeMinor(a, "First amount") - roundSafeMinor(b, "Second amount");
  if (!Number.isSafeInteger(result)) {
    throw new RangeError("Money difference exceeds safe integer precision.");
  }
  return result;
}

export function sumMinor(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    total += roundSafeMinor(v, "Money amount");
    if (!Number.isSafeInteger(total)) {
      throw new RangeError("Money total exceeds safe integer precision.");
    }
  }
  return total;
}

/**
 * Multiply integer unit price (minor) by a quantity, rounding half-up cleanly.
 */
export function multiplyMinorQty(unitMinor: number, qty: number): number {
  if (!Number.isFinite(unitMinor) || !Number.isFinite(qty)) return 0;
  return roundSafeMinor(
    roundSafeMinor(unitMinor, "Unit amount") * Math.max(0, qty),
    "Line item total",
  );
}

export function applyDiscountMinor(
  subtotalMinor: number,
  discountPct: number,
): { subtotalMinor: number; discountMinor: number; totalMinor: number } {
  const cleanSub = Math.max(0, roundSafeMinor(subtotalMinor, "Subtotal"));
  const pct = Number.isFinite(discountPct)
    ? Math.min(100, Math.max(0, discountPct))
    : 0;
  const discountMinor = Math.round((cleanSub * pct) / 100);
  return {
    subtotalMinor: cleanSub,
    discountMinor,
    totalMinor: Math.max(0, cleanSub - discountMinor),
  };
}

/**
 * Convert integer minor units between USD cents and KHR riel using an FX rate.
 */
export function convertMinorCurrency(
  minor: number,
  from: MoneyCurrency,
  to: MoneyCurrency,
  khrPerUsd: number,
): number {
  const cleanMinor = Number.isFinite(minor)
    ? roundSafeMinor(minor, "Currency amount")
    : 0;
  if (from === to) return cleanMinor;
  const rate = safeExchangeRate(khrPerUsd);
  if (from === "KHR" && to === "USD") {
    // 1 USD = rate KHR -> USD cents = round((riel / rate) * 100)
    return roundSafeMinor((cleanMinor * 100) / rate, "Converted amount");
  }
  // from === "USD" && to === "KHR": KHR riel = round((cents / 100) * rate)
  return roundSafeMinor((cleanMinor * rate) / 100, "Converted amount");
}

export function formatMinorMoney(
  minor: number,
  currency: MoneyCurrency = "USD",
  options?: { signed?: boolean; masked?: boolean },
): string {
  if (options?.masked) return "••••••";
  const rounded = Math.round(Number.isFinite(minor) ? minor : 0);
  const signed = options?.signed ?? false;
  const sign = signed
    ? rounded > 0
      ? "+"
      : rounded < 0
        ? "−"
        : ""
    : rounded < 0
      ? "−"
      : "";
  const absMajor = fromMinorUnits(Math.abs(rounded), currency);
  if (currency === "KHR") {
    return `${sign}៛${Math.round(absMajor).toLocaleString("en-US")}`;
  }
  return `${sign}$${absMajor.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatMajorMoney(
  amount: number,
  currency: MoneyCurrency = "USD",
  options?: { signed?: boolean; masked?: boolean },
): string {
  return formatMinorMoney(toMinorUnits(amount, currency), currency, options);
}

export function formatCompactMinorMoney(
  minor: number,
  currency: MoneyCurrency = "USD",
  options?: { signed?: boolean; masked?: boolean },
): string {
  if (options?.masked) return "••••";
  const rounded = Math.round(Number.isFinite(minor) ? minor : 0);
  const signed = options?.signed ?? false;
  const sign = signed
    ? rounded > 0
      ? "+"
      : rounded < 0
        ? "−"
        : ""
    : rounded < 0
      ? "−"
      : "";
  const a = fromMinorUnits(Math.abs(rounded), currency);
  const sym = currency === "KHR" ? "៛" : "$";
  const fmtUnit = (val: number, suffix: string) => {
    const r = Math.round(val * 10) / 10;
    const str = Number.isInteger(r)
      ? String(r)
      : r.toFixed(1).replace(/\.0$/, "");
    return `${sign}${sym}${str}${suffix}`;
  };
  if (a >= 1_000_000) return fmtUnit(a / 1_000_000, "M");
  if (a >= 1_000) return fmtUnit(a / 1_000, "k");
  if (currency === "KHR") return `${sign}៛${Math.round(a)}`;
  return `${sign}$${Number.isInteger(a) ? String(a) : a.toFixed(2)}`;
}

/**
 * Stamp deterministic FX snapshot using integer minor arithmetic.
 */
export function buildMinorFxSnapshot(params: {
  amount: number;
  currency: MoneyCurrency;
  exchangeRate?: number | null | undefined;
  fallbackRate?: number | null | undefined;
  preserveExistingRate?: boolean | undefined;
}): FxSnapshotResult {
  const cleanRate = params.preserveExistingRate
    ? safeExchangeRate(params.exchangeRate ?? params.fallbackRate)
    : safeExchangeRate(params.fallbackRate ?? params.exchangeRate);
  const cleanMajor = Number.isFinite(params.amount)
    ? Math.max(0, params.amount)
    : 0;
  const minor = toMinorUnits(cleanMajor, params.currency);
  const amount = fromMinorUnits(minor, params.currency);
  const usdMinor = convertMinorCurrency(
    minor,
    params.currency,
    "USD",
    cleanRate,
  );
  const usdAmount = fromMinorUnits(usdMinor, "USD");
  return {
    amount,
    minor,
    currency: params.currency,
    exchangeRate: cleanRate,
    usdAmount,
    usdMinor,
  };
}

/**
 * Split a total into a deposit (rounded half-up to the smallest unit) and the
 * balance, so deposit + balance always equals the total exactly.
 */
export function splitDeposit(
  total: number,
  currency: MoneyCurrency,
  ratio = 0.5,
): { deposit: number; balance: number } {
  const totalMinor = toMinorUnits(total, currency);
  const cleanRatio = Number.isFinite(ratio)
    ? Math.min(1, Math.max(0, ratio))
    : 0.5;
  const depositMinor = roundSafeMinor(
    totalMinor * cleanRatio,
    "Deposit amount",
  );
  return {
    deposit: fromMinorUnits(depositMinor, currency),
    balance: fromMinorUnits(totalMinor - depositMinor, currency),
  };
}
