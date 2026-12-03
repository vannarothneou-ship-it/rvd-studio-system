export type ReceiptLowConfidenceField =
  | "amount"
  | "merchant"
  | "date"
  | "currency"
  | "method"
  | "tax";

export interface ReceiptLineItem {
  description: string;
  qty: number;
  price: number;
}

export interface ImageSharpnessReport {
  sharpnessVariance: number;
  p98Edge: number;
  contrastRange: number;
  isBlurry: boolean;
  reason?: string | undefined;
}

const POS_JUNK_MERCHANT_REGEX =
  /^(?:pos(?:\s*terminal)?(?:\s*#?\d+)?|terminal\s*#?\d*|reg(?:ister)?\s*#?\d*|cashier\b.*|clerk\b.*|tax\s*invoice|simplified\s*tax\s*invoice|official\s*receipt|vat\s*tin\b.*|tin\s*[:#]?.*|qty\s+item\s+price|item\s+qty\s+amt|balance\s*due|amount\s*due|total\s*due|press\s+f\d+.*|scan\s+barcode.*|station\s*#?\d*)$/i;

/**
 * Checks whether a candidate merchant string is POS UI chrome or OCR punctuation junk
 * rather than a genuine store/vendor/counterparty name.
 */
export function looksLikeJunkMerchant(raw: string): boolean {
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s || s.length < 2) return true;
  if (POS_JUNK_MERCHANT_REGEX.test(s)) return true;
  if (/^(?:Scanned Slip|Scanned Receipt|Unknown|Receipt|POS)$/i.test(s)) {
    return true;
  }
  const letters = s.match(/[A-Za-z\u1780-\u17D3]/g) ?? [];
  if (letters.length < 2) return true;
  // Detect noisy OCR symbol-soup lines like "| l1 0/ = 9" or "x_4 ##"
  const nonWordNoise = s.match(/[^A-Za-z0-9\u1780-\u17FF\s&.'()-]/g) ?? [];
  if (nonWordNoise.length > Math.max(2, Math.floor(s.length * 0.3))) {
    return true;
  }
  // Reject strings that are predominantly digits + isolated 1-char OCR artifacts
  const words = s.split(/\s+/).filter(Boolean);
  const meaningfulWords = words.filter(
    (w) => (w.match(/[A-Za-z\u1780-\u17D3]/g) ?? []).length >= 2,
  );
  if (meaningfulWords.length === 0) return true;
  return false;
}

/**
 * Measures raw focus sharpness (4-neighbor Laplacian variance + 98th-percentile edge strength)
 * and contrast range on a grayscale luma buffer BEFORE contrast stretching.
 * Crisp digital slips have sharp edges (high p98Edge even with flat white background),
 * whereas out-of-focus/motion-blurred photos have gentle edge ramps and low contrast/sharpness.
 */
export function analyzeImageSharpness(
  luma: Uint8ClampedArray,
  width: number,
  height: number,
): ImageSharpnessReport {
  if (width < 12 || height < 12 || luma.length < width * height) {
    return {
      sharpnessVariance: 0,
      p98Edge: 0,
      contrastRange: 0,
      isBlurry: true,
      reason: "Image resolution is too small to read — please retake.",
    };
  }

  const stepX = Math.max(1, Math.floor(width / 220));
  const stepY = Math.max(1, Math.floor(height / 220));
  const lapSigned: number[] = [];
  const lapAbs: number[] = [];
  const lumaSamples: number[] = [];

  for (let y = 1; y < height - 1; y += stepY) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += stepX) {
      const idx = row + x;
      const c = luma[idx]!;
      lumaSamples.push(c);
      const l =
        4 * c -
        luma[idx - 1]! -
        luma[idx + 1]! -
        luma[idx - width]! -
        luma[idx + width]!;
      lapSigned.push(l);
      lapAbs.push(Math.abs(l));
    }
  }

  const n = lapSigned.length;
  if (n < 16) {
    return {
      sharpnessVariance: 0,
      p98Edge: 0,
      contrastRange: 0,
      isBlurry: true,
      reason: "Image is too small or cropped — please retake.",
    };
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += lapSigned[i]!;
  mean /= n;

  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = lapSigned[i]! - mean;
    varSum += d * d;
  }
  const sharpnessVariance = Math.round((varSum / n) * 100) / 100;

  lapAbs.sort((a, b) => a - b);
  const p98Edge = lapAbs[Math.min(n - 1, Math.floor(n * 0.98))] ?? 0;

  lumaSamples.sort((a, b) => a - b);
  const p5 = lumaSamples[Math.floor(n * 0.05)] ?? 0;
  const p95 = lumaSamples[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0;
  const contrastRange = p95 - p5;

  if (contrastRange < 18) {
    return {
      sharpnessVariance,
      p98Edge,
      contrastRange,
      isBlurry: true,
      reason:
        "Photo is too dark, washed out, or flat to read — retake in brighter light.",
    };
  }

  // Out-of-focus / motion-blurred photos have flat edge slopes (low p98Edge & low variance)
  if (p98Edge < 18 && sharpnessVariance < 32) {
    return {
      sharpnessVariance,
      p98Edge,
      contrastRange,
      isBlurry: true,
      reason:
        "Image appears blurry or out of focus — please retake a steady photo instead of guessing.",
    };
  }

  return {
    sharpnessVariance,
    p98Edge,
    contrastRange,
    isBlurry: false,
  };
}

/**
 * Treats `:` or `,` between digits near a currency symbol (or on a total/amount line)
 * as a decimal separator candidate (e.g. "$39:10" -> "$39.10", "39,10 USD" -> "39.10 USD"),
 * and strips stray colons immediately before digits after `$`/`USD`/labels (e.g. "$:7" -> "$7")
 * while keeping timestamps ("09:15 PM") and KHR thousand groups ("42,000") intact.
 */
export function normalizeDecimalCandidatesNearCurrency(line: string): string {
  const lower = line.toLowerCase();
  // Never touch explicit date/time metadata lines or FX rate lines
  if (
    /^\s*(?:date|time|completed)\s*[:៖-]/i.test(lower) ||
    /\b(?:exchange\s*rate|fx\s*rate|1\s*usd\s*[=:~-])\b/i.test(lower)
  ) {
    return line;
  }

  // Temporarily shield explicit timestamps like 09:15 or 14:22:05 or 9:15 PM
  const shieldedTimes: string[] = [];
  let working = line.replace(
    /\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(?:am|pm)\b/gi,
    (m) => {
      const idx = shieldedTimes.push(m) - 1;
      return `__TIME_${idx}__`;
    },
  );

  // Normalize stray colon between currency symbol and digits: "$:7", "$ :7.00", "USD :7"
  working = working
    .replace(/(\bUS\$|\$|USD|U5D|US0|៛)\s*:\s*(\d)/gi, "$1$2")
    // Normalize double-colon on labels like "Total: :7" -> "Total: 7"
    .replace(/:\s*:(\d)/g, ": $1");

  const hasUsdCue =
    /(?:US\$|\$|USD|U5D|US0|ដុល្លារ)/i.test(working) ||
    /\b(?:total|ttl|grand\s*total|balance\s*due|amount\s*due|net\s*total|sub[-\s]?total|tax|vat|paid|payment|debit\s*amount|receive\s*amount|deposited\s*amount|price|amount)\b|សរុប/i.test(
      lower,
    );
  const hasKhrCue = /(?:KHR|KH8|៛|រៀល|riels?)/i.test(working);

  if (hasUsdCue && !hasKhrCue) {
    // 1. Middle-dot or spaced dot between dollars and 2 cents: "39 · 10" or "39 . 10"
    working = working
      .replace(/(\d{1,4})\s*[·•‧]\s*(\d{2})(?!\d)/g, "$1.$2")
      .replace(/(\d{1,4})\s+\.\s*(\d{2})(?!\d)/g, "$1.$2")
      // 2. Colon between digits when not a bare timestamp with AM/PM: "$39:10", "TOTAL 39:10", "39:10 USD"
      .replace(/(\d{1,4})\s*:\s*(\d{2})(?!\d)/g, "$1.$2")
      // 3. Comma decimal (strictly 2 decimal digits, never 3-digit thousands like 1,200): "$39,10", "39,10 USD"
      .replace(/(^|[^0-9,])(\d{1,4}),(\d{2})(?!\d)/g, "$1$2.$3");
  }

  return working.replace(
    /__TIME_(\d+)__/g,
    (_, i) => shieldedTimes[Number(i)] ?? "",
  );
}

function isPlausibleIsoDate(dateStr: string, refIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) return false;
  const check = new Date(ms).toISOString().slice(0, 10);
  if (check !== dateStr) return false;
  const minMs = Date.parse("2018-01-01T00:00:00Z");
  const refMs = Date.parse(`${refIso}T00:00:00Z`);
  const maxMs = (Number.isFinite(refMs) ? refMs : Date.now()) + 14 * 86_400_000;
  return ms >= minMs && ms <= maxMs;
}

export interface ValidatableReceiptInput {
  amount: number;
  currency: "USD" | "KHR";
  date: string;
  dateDetected?: boolean | undefined;
  merchantOrPayer: string;
  method: "Debit" | "Credit";
  tax?: number | undefined;
  subtotal?: number | undefined;
  lineItems?: ReceiptLineItem[] | undefined;
  confidence: "high" | "medium" | "low";
  ambiguous?: boolean | undefined;
  ambiguityReason?: string | undefined;
  lowConfidenceFields?: ReceiptLowConfidenceField[] | undefined;
  retakeRequired?: boolean | undefined;
  retakeReason?: string | undefined;
  mathVerified?: boolean | undefined;
}

export interface ReceiptValidationOutput {
  confidence: "high" | "medium" | "low";
  ambiguous: boolean;
  ambiguityReason: string;
  lowConfidenceFields: ReceiptLowConfidenceField[];
  validationWarnings: string[];
  mathVerified: boolean;
}

/**
 * Post-extraction validator applied to both Gemini Vision and Tesseract OCR fallback:
 * checks line-item sum ≈ total, currency range plausibility, date plausibility,
 * and merchant validity, returning highlighted low-confidence fields for the Confirm Screen.
 */
export function validateScannedReceipt(
  input: ValidatableReceiptInput,
  refDate: string,
): ReceiptValidationOutput {
  const flagged = new Set<ReceiptLowConfidenceField>(
    input.lowConfidenceFields ?? [],
  );
  const warnings: string[] = [];
  let mathVerified = Boolean(input.mathVerified);
  let ambiguous = Boolean(input.ambiguous);
  let ambiguityReason = (input.ambiguityReason ?? "").trim();

  if (!(input.amount > 0)) {
    flagged.add("amount");
    ambiguous = true;
    if (!ambiguityReason) {
      ambiguityReason =
        "No valid total amount detected — please check the receipt image and enter the total.";
    }
    warnings.push("Total amount missing or zero.");
  }

  // 1. Validate line items sum ≈ total (taking optional tax into account)
  const items = (input.lineItems ?? []).filter(
    (it) => Number.isFinite(it.price) && it.price > 0,
  );
  if (items.length >= 2 && input.amount > 0) {
    const itemsSum =
      Math.round(items.reduce((s, it) => s + it.price, 0) * 100) / 100;
    const taxVal = input.tax && input.tax > 0 ? input.tax : 0;
    const tol =
      input.currency === "KHR"
        ? Math.max(500, input.amount * 0.03)
        : Math.max(0.08, input.amount * 0.025);
    const matchesDirect = Math.abs(itemsSum - input.amount) <= tol;
    const matchesWithTax =
      taxVal > 0 && Math.abs(itemsSum + taxVal - input.amount) <= tol;
    if (matchesDirect || matchesWithTax) {
      mathVerified = true;
    } else if (
      Math.abs(itemsSum - input.amount) > Math.max(0.5, input.amount * 0.12) &&
      Math.abs(itemsSum + taxVal - input.amount) >
        Math.max(0.5, input.amount * 0.12)
    ) {
      flagged.add("amount");
      warnings.push(
        `Line items sum (${itemsSum}) differs from total (${input.amount}).`,
      );
    }
  } else if (
    input.subtotal !== undefined &&
    input.subtotal > 0 &&
    input.tax !== undefined &&
    input.tax > 0 &&
    input.amount > 0
  ) {
    const tol = input.currency === "KHR" ? 500 : 0.08;
    if (Math.abs(input.subtotal + input.tax - input.amount) <= tol) {
      mathVerified = true;
    }
  }

  // 2. Plausible currency & magnitude check
  if (input.amount > 0) {
    if (input.currency === "KHR" && input.amount < 100) {
      flagged.add("currency");
      flagged.add("amount");
      warnings.push(
        "KHR amount under 100 is unusually small — check if currency is USD.",
      );
    } else if (input.currency === "USD" && input.amount >= 10_000) {
      flagged.add("currency");
      flagged.add("amount");
      warnings.push(
        "USD total >= $10,000 — check if this should be KHR or had an extra digit.",
      );
    }
  }

  // 3. Plausible date check
  if (input.dateDetected === false) {
    flagged.add("date");
    warnings.push("Date not found on receipt; defaulted to today.");
  } else if (!isPlausibleIsoDate(input.date, refDate)) {
    flagged.add("date");
    warnings.push(`Detected date (${input.date || "empty"}) looks unusual.`);
  }

  // 4. Merchant plausibility
  if (looksLikeJunkMerchant(input.merchantOrPayer)) {
    flagged.add("merchant");
    warnings.push("Merchant name was unclear or looks like terminal text.");
  }

  // 5. Tax plausibility
  if (
    input.tax !== undefined &&
    input.amount > 0 &&
    input.tax >= input.amount
  ) {
    flagged.add("tax");
    warnings.push("Tax amount is >= total; verify tax vs grand total.");
  }

  let confidence = input.confidence;
  if (input.retakeRequired || !(input.amount > 0)) {
    confidence = "low";
  } else if (flagged.has("amount") || flagged.size >= 2) {
    confidence = confidence === "high" ? "medium" : confidence;
    if (ambiguous) confidence = "low";
  } else if (flagged.size === 1 && confidence === "high") {
    confidence = "medium";
  }

  return {
    confidence,
    ambiguous,
    ambiguityReason,
    lowConfidenceFields: Array.from(flagged),
    validationWarnings: warnings,
    mathVerified,
  };
}
