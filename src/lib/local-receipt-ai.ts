import type { ScannedReceiptResult } from "@/lib/receipt-scanner";
import {
  analyzeImageSharpness,
  looksLikeJunkMerchant,
  normalizeDecimalCandidatesNearCurrency,
  validateScannedReceipt,
  type ImageSharpnessReport,
  type ReceiptLineItem,
  type ReceiptLowConfidenceField,
} from "@/lib/receipt-validation";
import { today, type LearnedReceiptRule } from "@/lib/store";

export type ReceiptScanMode = "auto" | "khm+eng" | "handwriting";

export interface ReceiptParseContext {
  ownerNames?: string[];
  khrRate?: number;
  learnedRules?: LearnedReceiptRule[];
  defaultAccount?: "Personal" | "Studio";
}

export interface LocalScannedReceiptResult extends ScannedReceiptResult {
  matchedRule?: string | undefined;
  mathVerified?: boolean | undefined;
}

const KHMER_DIGITS: Record<string, string> = {
  "០": "0",
  "១": "1",
  "២": "2",
  "៣": "3",
  "៤": "4",
  "៥": "5",
  "៦": "6",
  "៧": "7",
  "៨": "8",
  "៩": "9",
};

const KHMER_MONTHS: Record<string, string> = {
  មករា: "01",
  កុម្ភៈ: "02",
  មីនា: "03",
  មេសា: "04",
  ឧសភា: "05",
  មិថុនា: "06",
  កក្កដា: "07",
  សីហា: "08",
  កញ្ញា: "09",
  តុលា: "10",
  វិច្ឆិកា: "11",
  ធ្នូ: "12",
};

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

const BANK_GENERIC_HEADERS = [
  "aba bank",
  "aba mobile",
  "aba pay",
  "acleda",
  "acleda bank",
  "acleda mobile",
  "canadia",
  "canadia bank",
  "wing bank",
  "khqr",
  "bakong",
  "wucv",
  "western union",
  "moneygram",
  "transaction detail",
  "transaction details",
  "transaction receipt",
  "payment successful",
  "transfer successful",
  "transfer completed",
  "completed",
  "successful",
  "call center",
  "receipt",
  "e-receipt",
  "pos",
  "pos terminal",
  "terminal",
  "register",
  "cashier",
  "clerk",
  "tax invoice",
  "simplified tax invoice",
  "official receipt",
  "vat tin",
  "qty item price",
  "welcome",
  "thank you",
  "វិក្កយបត្រ",
  "បង្កាន់ដៃ",
  "សូមអរគុណ",
  "ការទូទាត់ជោគជ័យ",
  "ព័ត៌មានលម្អិត",
  "អេស៊ីលីដា",
];

const FOREIGN_CURRENCY_REGEX =
  /\b(?:CAD|THB|EUR|GBP|SGD|AUD|JPY|CNY|RMB|VND|MYR|KRW|LAK)\b/i;

export function normalizeKhmerDigits(input: string): string {
  return input
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[០-៩]/g, (ch) => KHMER_DIGITS[ch] ?? ch)
    .replace(/។/g, ".")
    .replace(/[៖：]/g, ":");
}

function stripLogoGlyphNoise(line: string): string {
  // OCR often reads bank emblem/logo beside English titles like "Transaction Detail" as a stray Khmer or Latin char ("ម Transaction Detail")
  return line
    .replace(
      /^[^\w\u1780-\u17FF]{0,3}[\u1780-\u17FF]{1,2}\s+(?=[A-Za-z]{3,})/,
      "",
    )
    .replace(/^[^A-Za-z0-9\u1780-\u17FF$៛+-]+\s*/, "")
    .trim();
}

function smartTitleCase(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) return clean;
  // Only reformat if all uppercase Latin (e.g., "VANNARY NEOU" -> "Vannary Neou")
  if (/^[A-Z0-9\s.'-]+$/.test(clean) && /[A-Z]{2,}/.test(clean)) {
    return clean.toLowerCase().replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
  }
  return clean;
}

function isGenericHeaderLine(line: string): boolean {
  const stripped = stripLogoGlyphNoise(line).toLowerCase();
  if (!stripped) return true;
  if (
    BANK_GENERIC_HEADERS.some(
      (h) =>
        stripped === h ||
        stripped.startsWith(`${h} `) ||
        stripped.endsWith(` ${h}`),
    )
  ) {
    return true;
  }
  if (/^call\s*center/i.test(stripped)) return true;
  if (/^(?:0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}(?:\s*\|\s*)?)+$/.test(stripped)) {
    return true;
  }
  return false;
}

interface StructuredSlipFields {
  depositedAmountLine?: string;
  receiveAmountLine?: string;
  debitAmountLine?: string;
  sentAmountLine?: string;
  exchangeRate?: number;
  receiver?: string;
  sender?: string;
  paidFrom?: string;
  qrMerchant?: string;
  purpose?: string;
  relationship?: string;
  fromCountry?: string;
  reference?: string;
  hasColonFormat: boolean;
  isRemittanceSlip: boolean;
}

function extractStructuredFields(normalized: string): StructuredSlipFields {
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => stripLogoGlyphNoise(l.replace(/\s+/g, " ").trim()))
    .filter(Boolean);

  const fields: StructuredSlipFields = {
    hasColonFormat: false,
    isRemittanceSlip:
      /\b(?:wucv|western\s*union|moneygram|mtcn|from\s*country|sent\s*amount|receive\s*amount|deposited\s*amount|remittance)\b/i.test(
        normalized,
      ),
  };

  let colonCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.includes(":")) colonCount++;

    // Detect "Transaction QR to" followed by merchant name on same line or next line
    const qrInline = line.match(
      /^(?:transaction\s*qr\s*to|qr\s*payment\s*to|qr\s*to)\s*[:៖-]?\s*(.*)$/i,
    );
    if (qrInline) {
      const rest = (qrInline[1] ?? "").trim();
      if (rest && !isGenericHeaderLine(rest)) {
        fields.qrMerchant = rest;
      } else if (lines[i + 1] && !isGenericHeaderLine(lines[i + 1]!)) {
        fields.qrMerchant = lines[i + 1]!;
      }
      continue;
    }

    // Parse printed FX exchange rate (e.g. "Exchange Rate : 1 USD = 4,060 KHR") so we use it for math check and exclude it from amount candidates
    const fxMatch = line.match(
      /(?:exchange\s*rate|fx\s*rate|ex\.?\s*rate|អត្រាប្តូរប្រាក់).*?1\s*USD\s*[=:]\s*([0-9][0-9,\s]*)/i,
    );
    if (fxMatch?.[1]) {
      const parsedFx = Number(fxMatch[1].replace(/[,\s]/g, ""));
      if (Number.isFinite(parsedFx) && parsedFx >= 1000 && parsedFx <= 10000) {
        fields.exchangeRate = parsedFx;
      }
      continue;
    }

    const kv = line.match(/^([A-Za-z\u1780-\u17FF/\s().-]{2,36}?)\s*:\s*(.+)$/);
    if (!kv) {
      if (/^deposited\s+amount\b/i.test(line))
        fields.depositedAmountLine = line;
      else if (/^receiv(?:e|ed)\s+amount\b/i.test(line))
        fields.receiveAmountLine = line;
      else if (/^(?:debit|transfer|payment|paid)\s+amount\b/i.test(line))
        fields.debitAmountLine = line;
      else if (/^sent\s+amount\b/i.test(line)) fields.sentAmountLine = line;
      continue;
    }

    const rawKey = kv[1]!.trim().toLowerCase();
    const val = kv[2]!.trim();
    if (!val) continue;

    if (/deposited\s*amount|deposit\s*amount/.test(rawKey)) {
      fields.depositedAmountLine = line;
    } else if (/receiv(?:e|ed)\s*amount/.test(rawKey)) {
      fields.receiveAmountLine = line;
    } else if (/^(?:debit|transfer|payment|paid)\s*amount$/.test(rawKey)) {
      fields.debitAmountLine = line;
    } else if (/sent\s*amount/.test(rawKey)) {
      fields.sentAmountLine = line;
    } else if (
      /^(?:receiver|recipient|beneficiary|paid\s*to|to|អ្នកទទួល)$/.test(rawKey)
    ) {
      if (!fields.receiver) fields.receiver = val;
    } else if (/^paid\s*from$|^from\s*account$/.test(rawKey)) {
      if (!fields.paidFrom) fields.paidFrom = val;
      if (!fields.sender) fields.sender = val;
    } else if (/^(?:sender|remitter|payer|sent\s*by|អ្នកផ្ញើ)$/.test(rawKey)) {
      if (!fields.sender) fields.sender = val;
    } else if (/^from$/.test(rawKey) && !/country|date|bank/.test(rawKey)) {
      if (!fields.sender) fields.sender = val;
    } else if (/^from\s*country$/.test(rawKey)) {
      fields.fromCountry = val;
    } else if (
      /^(?:purpose|reason|remark|note|memo|description|គោលបំណង)$/.test(rawKey)
    ) {
      if (!fields.purpose) fields.purpose = val;
    } else if (/sender\s*is\s*my|relationship/.test(rawKey)) {
      fields.relationship = val;
    } else if (
      /^(?:completed|ref|reference|reference\s*no\.?|trx\.?\s*id|trace)$/.test(
        rawKey,
      )
    ) {
      const refM = val.match(/(?:ref\.?\s*[:#-]?\s*)?([A-Z0-9-]{5,24})/i);
      if (refM?.[1]) {
        fields.reference = refM[1].trim();
      }
    } else if (rawKey === "mtcn" && !fields.reference) {
      const mtcnM = val.match(/([A-Z0-9-]{5,24})/i);
      if (mtcnM?.[1]) fields.reference = mtcnM[1].trim();
    }
  }

  fields.hasColonFormat = colonCount >= 3;
  return fields;
}

function ownerMatchesParty(
  partyName: string | undefined,
  ownerNames: string[] | undefined,
): boolean {
  if (!partyName || !ownerNames?.length) return false;
  const partyTokens = partyName
    .toLowerCase()
    .split(/[^a-z\u1780-\u17FF]+/)
    .filter((t) => t.length >= 3);
  if (partyTokens.length === 0) return false;

  for (const rawOwner of ownerNames) {
    const ownerClean = rawOwner.trim().toLowerCase();
    if (!ownerClean || ownerClean.length < 3) continue;
    const ownerTokens = ownerClean
      .split(/[^a-z\u1780-\u17FF]+/)
      .filter((t) => t.length >= 3);
    if (ownerTokens.length === 0) continue;

    const overlap = ownerTokens.filter((ot) => partyTokens.includes(ot));
    if (
      overlap.length >= 2 ||
      (ownerTokens.length === 1 &&
        ownerTokens[0]!.length >= 4 &&
        overlap.length === 1)
    ) {
      return true;
    }
  }
  return false;
}

function extractDateFromText(
  raw: string,
  fallbackDate: string,
): { date: string; detected: boolean } {
  const norm = normalizeKhmerDigits(raw);

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = norm.match(
    /\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/,
  );
  if (iso) {
    return {
      date: `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`,
      detected: true,
    };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = norm.match(
    /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/,
  );
  if (dmy) {
    return {
      date: `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`,
      detected: true,
    };
  }

  // DD/MM/YY (very common on handwritten Khmer & POS receipts)
  const dmy2 = norm.match(
    /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](\d{2})\b/,
  );
  if (dmy2) {
    return {
      date: `20${dmy2[3]}-${dmy2[2]!.padStart(2, "0")}-${dmy2[1]!.padStart(2, "0")}`,
      detected: true,
    };
  }

  // Khmer month format: e.g. "18 វិច្ឆិកា 2026" or "ថ្ងៃទី 18 ខែ វិច្ឆិកា ឆ្នាំ 2026"
  for (const [khMon, mm] of Object.entries(KHMER_MONTHS)) {
    const khRe = new RegExp(
      `(?:ថ្ងៃទី\\s*)?(0?[1-9]|[12]\\d|3[01])\\s*(?:ខែ\\s*)?${khMon}\\s*(?:ឆ្នាំ\\s*)?(20\\d{2})`,
    );
    const km = norm.match(khRe);
    if (km) {
      return {
        date: `${km[2]}-${mm}-${km[1]!.padStart(2, "0")}`,
        detected: true,
      };
    }
  }

  // DD MMM YYYY (e.g., 18 Nov 2026)
  const dMonY = norm.match(
    /\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-z]{3,9})[,\s]+(20\d{2})\b/i,
  );
  if (dMonY) {
    const m = MONTHS[dMonY[2]!.toLowerCase()];
    if (m) {
      return {
        date: `${dMonY[3]}-${m}-${dMonY[1]!.padStart(2, "0")}`,
        detected: true,
      };
    }
  }

  // MMM DD, YYYY (e.g., Nov 18, 2026)
  const monDY = norm.match(
    /\b([A-Za-z]{3,9})\s+(0?[1-9]|[12]\d|3[01])[,\s]+(20\d{2})\b/i,
  );
  if (monDY) {
    const m = MONTHS[monDY[1]!.toLowerCase()];
    if (m) {
      return {
        date: `${monDY[3]}-${m}-${monDY[2]!.padStart(2, "0")}`,
        detected: true,
      };
    }
  }

  return { date: fallbackDate, detected: false };
}

function parseNumberStr(raw: string): number {
  const norm = normalizeKhmerDigits(raw);
  const cleaned = norm.replace(/,/g, "").replace(/\s+/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function looksLikeAccountOrIdToken(rawToken: string): boolean {
  const compact = rawToken.replace(/[,\s]/g, "");
  // Bank account numbers often start with 0 without decimal: e.g. "USD 017493196" or "USD 00412345"
  if (/^0\d{3,}$/.test(compact)) return true;
  // Unformatted 7+ digit IDs without commas or decimals (e.g. MTCN 6814030769)
  if (
    !rawToken.includes(".") &&
    !rawToken.includes(",") &&
    compact.length >= 7
  ) {
    return true;
  }
  return false;
}

interface AmountCandidate {
  amount: number;
  currency: "USD" | "KHR";
  score: number;
  sourceRaw: string;
  line: string;
  isColonArtifactVariant?: boolean;
  isSuspiciousLeadingOne?: boolean;
}

function extractLineItemMathSum(lines: string[]): {
  sum: number | null;
  items: ReceiptLineItem[];
} {
  let explicitSum = 0;
  let explicitCount = 0;
  const explicitItems: ReceiptLineItem[] = [];
  let itemizedSum = 0;
  let itemizedCount = 0;
  const itemizedList: ReceiptLineItem[] = [];

  for (const rawLine of lines) {
    const line = normalizeDecimalCandidatesNearCurrency(rawLine);
    const lower = line.toLowerCase();
    if (
      /\b(tel|phone|call\s*center|acc(?:ount)?|mtcn|trx|ref(?:erence)?|trace|id|time|date|total|ttl|grand\s*total|subtotal|sub[-\s]?total|tax|vat|gst|service\s*charge|discount|change|cash|paid|tender|balance|received|deposited|amount|amt|exchange\s*rate|fx\s*rate|ex\.?\s*rate|rate)\b|អត្រាប្តូរប្រាក់|សរុប|ប្រាក់អាប់|លេខទូរស័ព្ទ/.test(
        lower,
      ) ||
      /\b1\s*USD\s*[=:~-]/i.test(line)
    ) {
      continue;
    }
    if (FOREIGN_CURRENCY_REGEX.test(line)) continue;

    // 1. Explicit "qty x unit [= ext]" e.g. "2 x 3.50 = 7.00" or "3 @ $2.00"
    const qtyMatch = line.match(
      /^\s*([1-9]\d{0,2})\s*[x×@*]\s*\$?\s*([0-9]{1,4}(?:\.[0-9]{1,2})?)(?:[^\d.]+([0-9]{1,4}(?:\.[0-9]{1,2})?))?/i,
    );
    if (qtyMatch) {
      const qty = Number(qtyMatch[1]);
      const unit = Number(qtyMatch[2]);
      const ext = qtyMatch[3] ? Number(qtyMatch[3]) : qty * unit;
      if (qty > 0 && unit > 0 && unit < 5000 && ext > 0) {
        const expected = Math.round(qty * unit * 100) / 100;
        if (Math.abs(ext - expected) <= 0.05 || !qtyMatch[3]) {
          explicitSum += expected;
          explicitCount += 1;
          explicitItems.push({
            description: rawLine.slice(0, 40).trim(),
            qty,
            price: expected,
          });
          continue;
        }
      }
    }

    // 2. POS item row with leading qty ("2x Coffee Beans $18.00") or trailing extended price ("Iced Latte 3.50")
    if (/[A-Za-z\u1780-\u17D3]{2,}/.test(line)) {
      const posQtyPrefix = line.match(/^\s*([1-9]\d{0,2})\s*[x×*]\s+(.+)$/i);
      const qty = posQtyPrefix ? Number(posQtyPrefix[1]) : 1;
      const body = posQtyPrefix ? posQtyPrefix[2]! : line;

      const decMatch = body.match(
        /(?:\$\s*)?([0-9]{1,4}\.[0-9]{2}|[0-9]{1,3}(?:,[0-9]{3})+)\s*(?:\$|USD|KHR|៛|រៀល)?$/i,
      );
      if (decMatch?.[1]) {
        const val = parseNumberStr(decMatch[1]);
        const isKhr = /[៛]|KHR|រៀល/i.test(body) || !decMatch[1].includes(".");
        if (val > 0 && (isKhr ? val >= 100 && val < 5_000_000 : val < 2000)) {
          const itemName =
            body.slice(0, decMatch.index).replace(/[$]+$/, "").trim() || "Item";
          itemizedSum += val;
          itemizedCount += 1;
          itemizedList.push({
            description: itemName.slice(0, 48),
            qty,
            price: isKhr ? Math.round(val) : Math.round(val * 100) / 100,
          });
        }
      }
    }
  }

  if (explicitCount >= 2 && explicitSum > 0.2) {
    return {
      sum: Math.round(explicitSum * 100) / 100,
      items: explicitItems,
    };
  }
  if (itemizedCount >= 2 && itemizedSum > 0.2) {
    return {
      sum: Math.round(itemizedSum * 100) / 100,
      items: itemizedList,
    };
  }
  return {
    sum: null,
    items: [],
  };
}

function extractBreakdownFields(
  lines: string[],
  currency: "USD" | "KHR",
): {
  subtotal?: number;
  tax?: number;
  change?: number;
  depositedAmount?: number;
  receivedAmount?: number;
} {
  let subtotal: number | undefined;
  let tax: number | undefined;
  let change: number | undefined;
  let depositedAmount: number | undefined;
  let receivedAmount: number | undefined;

  const extractValOnLine = (line: string): number | undefined => {
    // Strip percentage tokens like "10%" or "10.5 %" so "VAT 10%: $0.90" never extracts 10 as the tax amount
    const cleanedLine = line.replace(/\b\d+(?:\.\d+)?\s*%/g, " ");
    if (currency === "KHR") {
      const tagged = cleanedLine.match(
        /(?:(?:KHR|៛)\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,8})|([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,8})\s*(?:KHR|៛|រៀល))/i,
      );
      const rawKhr = tagged?.[1] || tagged?.[2];
      if (rawKhr) {
        const n = parseNumberStr(rawKhr);
        return n > 0 ? Math.round(n) : undefined;
      }
      const m = cleanedLine.match(/([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,8})/);
      if (m?.[1]) {
        const n = parseNumberStr(m[1]);
        return n > 0 ? Math.round(n) : undefined;
      }
      return undefined;
    }
    const taggedUsd = cleanedLine.match(
      /(?:(?:US\$|\$|USD)\s*([0-9]{1,5}(?:\.[0-9]{1,2})?)|([0-9]{1,5}(?:\.[0-9]{1,2})?)\s*(?:USD|\$))/i,
    );
    const rawUsd = taggedUsd?.[1] || taggedUsd?.[2];
    if (rawUsd) {
      const n = parseNumberStr(rawUsd);
      return n > 0 ? Math.round(n * 100) / 100 : undefined;
    }
    const m = cleanedLine.match(/\b([0-9]{1,5}(?:\.[0-9]{1,2})?)\b/);
    if (m?.[1]) {
      const n = parseNumberStr(m[1]);
      return n > 0 ? Math.round(n * 100) / 100 : undefined;
    }
    return undefined;
  };

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (/sub[-\s]?total|សរុបរង/.test(lower) && subtotal === undefined) {
      subtotal = extractValOnLine(line);
    } else if (/\b(?:vat|tax|gst)\b|ពន្ធ/.test(lower) && tax === undefined) {
      tax = extractValOnLine(line);
    } else if (
      /\b(?:change|cash\s*back|balance\s*due\s*change)\b|ប្រាក់អាប់/.test(
        lower,
      ) &&
      change === undefined
    ) {
      change = extractValOnLine(line);
    } else if (
      /deposited\s*amount/i.test(lower) &&
      depositedAmount === undefined
    ) {
      depositedAmount = extractValOnLine(line);
    } else if (
      /receiv(?:e|ed)\s*amount/i.test(lower) &&
      receivedAmount === undefined
    ) {
      receivedAmount = extractValOnLine(line);
    }
  }

  return {
    ...(subtotal !== undefined ? { subtotal } : {}),
    ...(tax !== undefined ? { tax } : {}),
    ...(change !== undefined ? { change } : {}),
    ...(depositedAmount !== undefined ? { depositedAmount } : {}),
    ...(receivedAmount !== undefined ? { receivedAmount } : {}),
  };
}

function detectPartialDigitLine(lines: string[]): boolean {
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (
      !/total|ttl|amount|amt|paid|payment|sum|deposited|receiv|សរុប|ទឹកប្រាក់|ថ្លៃ/.test(
        lower,
      )
    ) {
      continue;
    }
    if (
      /(?:US\$|\$|USD|Total|TTL|Amount|Amt|Paid|សរុប)[^0-9\n]{0,8}(?:[0-9]{1,5}\.(?=\s|$|[^0-9])|(?<![0-9])\.[0-9]{1,2}(?=\s|$))/i.test(
        line,
      )
    ) {
      return true;
    }
  }
  return false;
}

function extractAmountAndCurrency(
  raw: string,
  fields: StructuredSlipFields,
  khrRate = 4100,
): {
  amount: number;
  currency: "USD" | "KHR";
  ambiguous: boolean;
  ambiguityReason: string;
  mathVerified: boolean;
  lineItems: ReceiptLineItem[];
  lowConfidenceFields: ReceiptLowConfidenceField[];
} {
  const norm = normalizeKhmerDigits(raw);
  const lines = norm
    .split(/\r?\n/)
    .map((l) => stripLogoGlyphNoise(l.trim()))
    .filter(Boolean);

  const candidates: AmountCandidate[] = [];
  const { sum: lineItemSum, items: lineItems } = extractLineItemMathSum(lines);
  const hasPartialDigits = detectPartialDigitLine(lines);
  const lowConf = new Set<ReceiptLowConfidenceField>();

  // Track multi-line POS totals where "TOTAL" / "GRAND TOTAL" is alone on line i and "$39.10" is on line i+1
  let pendingTotalBoost: "grand" | "total" | null = null;

  for (const rawLine of lines) {
    const line = normalizeDecimalCandidatesNearCurrency(rawLine);
    const lower = line.toLowerCase();

    // CRITICAL: Skip exchange rate lines (e.g. "Exchange Rate : 1 USD = 4,060 KHR") so "1 USD" never hijacks total extraction
    if (
      /\b(?:exchange\s*rate|fx\s*rate|ex\.?\s*rate|rate\s*:)\b|អត្រាប្តូរប្រាក់|\b1\s*USD\s*[=:~-]?\s*[0-9,.]{3,}\s*KHR\b/i.test(
        line,
      )
    ) {
      pendingTotalBoost = null;
      continue;
    }

    // Skip lines that are clearly account IDs, phone numbers, MTCN, references, or timestamps
    const isIdOrMetaLine =
      /\b(tel|phone|call\s*center|acc(?:ount)?|card\s*no|mtcn|trx|ref|reference|trace|id|time|date|occupation|from\s*country|cashier|register|terminal|vat\s*tin)\b|លេខទូរស័ព្ទ|ទូរស័ព្ទ/.test(
        lower,
      ) &&
      !/total|ttl|amount|amt|paid|sum|deposited|receiv|debit\s*amount|sent\s*amount|សរុប|ថ្លៃ/.test(
        lower,
      );
    if (isIdOrMetaLine) {
      pendingTotalBoost = null;
      continue;
    }

    // Skip account-number lines immediately under Receiver (e.g., "USD 017493196" or "017 493 196 (USD)")
    if (/^(?:USD|KHR)\s+0\d{5,}$/i.test(line)) {
      pendingTotalBoost = null;
      continue;
    }

    // Skip foreign remittance sent amounts (e.g. "Sent amount : 460.00 CAD")
    const isSentLine = /\bsent\s*amount\b/i.test(lower);
    if (FOREIGN_CURRENCY_REGEX.test(line)) {
      pendingTotalBoost = null;
      continue;
    }

    const isPrimaryBankAmount =
      /\b(?:deposited\s*amount|receiv(?:e|ed)\s*amount|debit\s*amount|total\s*debit|transfer\s*amount|payment\s*amount|paid\s*amount)\b/i.test(
        lower,
      );
    const isGrandTotal =
      /grand\s*total|total\s*paid|total\s*amount|net\s*amount|amount\s*due|balance\s*due|សរុបរួម|ប្រាក់សរុប|ថ្លៃសរុប|សរុបទាំងអស់/.test(
        lower,
      );
    const isTotalLine =
      isPrimaryBankAmount ||
      isGrandTotal ||
      /\btotal\b|\bttl\b|\bamount\b|\bamt\b|\bpaid\b|\bpayment\b|\btransfer\b|\bsum\b|សរុប|ទឹកប្រាក់|តម្លៃ|បង់ប្រាក់|ទទួលប្រាក់|ថ្លៃ/.test(
        lower,
      );

    const isSubOrChangeOrTax =
      /\b(?:subtotal|sub[-\s]?total|vat|tax|gst|change|cash\s*tender|tendered|fee|discount)\b|ប្រាក់អាប់|ពន្ធ/.test(
        lower,
      );

    // If previous line was a standalone "TOTAL" / "GRAND TOTAL" heading with no digits, inherit its boost!
    const inheritedGrand = pendingTotalBoost === "grand" && !isSubOrChangeOrTax;
    const inheritedTotal = pendingTotalBoost === "total" && !isSubOrChangeOrTax;

    const lineBoost = isSubOrChangeOrTax
      ? 2
      : isPrimaryBankAmount
        ? 62
        : isGrandTotal || inheritedGrand
          ? 52
          : isSentLine
            ? -25
            : isTotalLine || inheritedTotal
              ? 34
              : 12;

    if (
      !isSubOrChangeOrTax &&
      (isGrandTotal || isTotalLine) &&
      !/\d/.test(line)
    ) {
      pendingTotalBoost = isGrandTotal ? "grand" : "total";
      continue;
    }
    pendingTotalBoost = null;

    // Detect whether a label-to-value colon was lost on a colon-formatted slip (common OCR ":" -> "1" failure)
    const missingColonOnColonSlip =
      fields.hasColonFormat && isPrimaryBankAmount && !line.includes(":");

    let matchedCurrencyOnLine = false;

    // 1. Explicit USD patterns: $12.50, $7, $39.10 (normalized from $39:10 / 39,10 USD), -$14.50, -1.61 USD
    const normalizedUsdLine = line
      .replace(
        /(^|[:\s-])(\d{1,3})\s*[·•‧]\s*(\d{2})(?=\s*(?:USD\b|U5D\b|US0\b|\$|ដុល្លារ))/gi,
        "$1$2.$3",
      )
      .replace(
        /(^|[:\s-])(\d{1,3})\s*\.\s*(\d{2})(?=\s*(?:USD\b|U5D\b|US0\b|\$|ដុល្លារ))/gi,
        "$1$2.$3",
      )
      .replace(
        /(^|[:\s-])(\d{1,3}),(\d{2})(?=\s*(?:USD\b|U5D\b|US0\b|\$|ដុល្លារ))/gi,
        "$1$2.$3",
      );
    const usdRegex =
      /(?:[-+]?\s*(?:US\$|\$|USD|U5D|US0|ដុល្លារ)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?))|(?:(?:[-+]\s*)?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:USD\b|U5D\b|US0\b|\$|ដុល្លារ))/gi;
    for (const m of normalizedUsdLine.matchAll(usdRegex)) {
      const token = (m[1] || m[2] || "").trim();
      if (!token || looksLikeAccountOrIdToken(token)) continue;
      const val = parseNumberStr(token);
      if (val > 0 && val < 500_000) {
        matchedCurrencyOnLine = true;
        const rounded = Math.round(val * 100) / 100;
        const baseScore = lineBoost + 36 + (m[0].includes(".") ? 10 : 0);

        // Guard: If OCR merged ":" into a leading "1" (e.g. ": 300.90" -> "1300.90" with no comma),
        // add a recovered candidate "300.90" and down-rank the suspicious uncomma'd 4-digit value when colon was lost
        const hasNegativeSign =
          /[-−]\s*(?:US\$|\$|USD|ដុល្លារ)?\s*$/.test(
            normalizedUsdLine.slice(0, m.index ?? 0),
          ) || /^[-−]/.test(m[0].trim());
        const suspiciousLeadingOne =
          !hasNegativeSign &&
          !token.includes(",") &&
          ((/^1\d{3}(?:\.\d{1,2})?$/.test(token) &&
            (missingColonOnColonSlip || isPrimaryBankAmount || isTotalLine)) ||
            (/^1\d{1,2}(?:\.\d{1,2})?$/.test(token) &&
              missingColonOnColonSlip));

        candidates.push({
          amount: rounded,
          currency: "USD",
          score:
            missingColonOnColonSlip && suspiciousLeadingOne
              ? baseScore - 20
              : baseScore,
          sourceRaw: token,
          line,
          isSuspiciousLeadingOne: suspiciousLeadingOne,
        });

        if (suspiciousLeadingOne) {
          const stripped = parseNumberStr(token.slice(1));
          if (stripped > 0) {
            candidates.push({
              amount: Math.round(stripped * 100) / 100,
              currency: "USD",
              score: missingColonOnColonSlip ? baseScore + 6 : baseScore - 14,
              sourceRaw: token.slice(1),
              line,
              isColonArtifactVariant: true,
            });
          }
        }
      }
    }

    // 2. Explicit KHR patterns: 20,500 KHR, KHR 20,500, ៛20,500, 24,500 រៀល, 15000r
    const khrRegex =
      /(?:(?:KHR|KH8|៛)\s*([0-9]{1,3}(?:[,\s][0-9]{3})+|[0-9]{3,9}))|(?:([0-9]{1,3}(?:[,\s][0-9]{3})+|[0-9]{3,9})\s*(?:KHR|KH8|Riels?|រៀល|រៀស|៛|r\b))/gi;
    for (const m of line.matchAll(khrRegex)) {
      const token = (m[1] || m[2] || "").trim();
      if (!token || looksLikeAccountOrIdToken(token)) continue;
      const val = parseNumberStr(token);
      if (val >= 100 && val < 500_000_000) {
        matchedCurrencyOnLine = true;
        candidates.push({
          amount: Math.round(val),
          currency: "KHR",
          score: lineBoost + 28,
          sourceRaw: token,
          line,
        });
      }
    }

    // 3. Decimal currency-like fallback on total/amount lines without explicit currency symbol (e.g. "Total 14.5" or "Debit Amount : -1.61")
    if (
      (isTotalLine || inheritedTotal || inheritedGrand) &&
      !isSentLine &&
      !matchedCurrencyOnLine
    ) {
      let matchedFallback = false;
      const decRegex = /(?:-|\b)([0-9]{1,5}\.[0-9]{1,2})\b/g;
      for (const m of normalizedUsdLine.matchAll(decRegex)) {
        const token = m[1] || "";
        const val = parseNumberStr(token);
        if (val > 0 && val < 100_000) {
          matchedFallback = true;
          candidates.push({
            amount: Math.round(val * 100) / 100,
            currency: "USD",
            score: lineBoost + 24,
            sourceRaw: token,
            line,
          });
        }
      }

      // Handwritten Khmer large integer on total line without currency symbol (e.g. "សរុប 24000" or "Amount : 6,500")
      const largeIntRegex = /\b([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,7})\b/g;
      for (const m of line.matchAll(largeIntRegex)) {
        const rawNum = m[1] || "";
        if (rawNum.includes(".") || looksLikeAccountOrIdToken(rawNum)) continue;
        const val = parseNumberStr(rawNum);
        if (val >= 500 && val % 100 === 0 && val < 50_000_000) {
          matchedFallback = true;
          candidates.push({
            amount: Math.round(val),
            currency: "KHR",
            score: lineBoost + 18,
            sourceRaw: rawNum,
            line,
          });
        }
      }

      // Small colon/integer slip amount on total line without currency symbol (e.g. "Total :7" or "Amount : 7")
      if (!matchedFallback) {
        const colonOrSmallInt = rawLine.match(
          /(?:[:=]\s*|\s)([1-9]\d{0,3})(?:\s*$)/,
        );
        if (colonOrSmallInt?.[1] && !/%/.test(rawLine)) {
          const val = parseNumberStr(colonOrSmallInt[1]);
          if (val > 0 && val < 2000) {
            lowConf.add("currency");
            candidates.push({
              amount: val,
              currency: "USD",
              score: lineBoost + 16,
              sourceRaw: colonOrSmallInt[1],
              line,
            });
          }
        }
      }
    }

    // 4. Bare ":7" / "Total :7" standalone colon-prefixed digit anywhere on a short slip
    if (!matchedCurrencyOnLine && !/\b(?:am|pm)\b/i.test(rawLine)) {
      const bareColon = rawLine.match(
        /(?:^|\s):([1-9]\d{0,3}(?:\.\d{1,2})?)(?:\s|$)/,
      );
      if (bareColon?.[1]) {
        const val = parseNumberStr(bareColon[1]);
        if (val > 0 && val < 2000) {
          candidates.push({
            amount: Math.round(val * 100) / 100,
            currency: "USD",
            score: lineBoost + 22,
            sourceRaw: bareColon[1],
            line,
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    // Broad fallback: any decimal amount in non-foreign text (e.g. 5.50 or 18.5)
    const filteredText = lines
      .filter((l) => !FOREIGN_CURRENCY_REGEX.test(l))
      .join("\n");
    const decMatches = Array.from(
      filteredText.matchAll(/\b([0-9]{1,4}\.[0-9]{1,2})\b/g),
    )
      .map((m) => parseNumberStr(m[1] || ""))
      .filter((n) => n > 0 && n < 50_000);
    if (decMatches.length > 0) {
      const maxDec = Math.round(Math.max(...decMatches) * 100) / 100;
      const amb = decMatches.length > 1 || hasPartialDigits;
      return {
        amount: maxDec,
        currency: "USD",
        ambiguous: amb,
        ambiguityReason: hasPartialDigits
          ? "Partial or cut-off amount digits detected; verify total before saving."
          : decMatches.length > 1
            ? "Multiple unlabeled amounts found on receipt; verify total."
            : "",
        mathVerified:
          lineItemSum !== null && Math.abs(maxDec - lineItemSum) <= 0.03,
        lineItems,
        lowConfidenceFields: Array.from(lowConf),
      };
    }

    // Broad KHR integer fallback (e.g. handwritten "15000")
    const khrMatches = Array.from(filteredText.matchAll(/\b([0-9]{4,7})\b/g))
      .filter((m) => !looksLikeAccountOrIdToken(m[1] || ""))
      .map((m) => parseNumberStr(m[1] || ""))
      .filter((n) => n >= 500 && n % 100 === 0 && n < 10_000_000);
    if (khrMatches.length > 0) {
      const amb = khrMatches.length > 1 || hasPartialDigits;
      return {
        amount: Math.max(...khrMatches),
        currency: "KHR",
        ambiguous: amb,
        ambiguityReason: hasPartialDigits
          ? "Partial or cut-off amount digits detected; verify total before saving."
          : khrMatches.length > 1
            ? "Multiple amounts found on receipt; verify total."
            : "",
        mathVerified: false,
        lineItems,
        lowConfidenceFields: Array.from(lowConf),
      };
    }

    return {
      amount: 0,
      currency: "USD",
      ambiguous: hasPartialDigits,
      ambiguityReason: hasPartialDigits
        ? "Partial or cut-off amount digits detected; enter confirmed total manually."
        : "No legible total amount detected.",
      mathVerified: false,
      lineItems,
      lowConfidenceFields: ["amount", ...Array.from(lowConf)],
    };
  }

  // Dual-currency (USD <-> KHR) & line-item sum math cross-verification
  const rate =
    fields.exchangeRate && fields.exchangeRate > 100
      ? fields.exchangeRate
      : khrRate > 100
        ? khrRate
        : 4100;
  const usdCandidates = candidates.filter((c) => c.currency === "USD");
  const khrCandidates = candidates.filter((c) => c.currency === "KHR");
  const verifiedUsdValues = new Set<number>();
  const verifiedKhrValues = new Set<number>();

  for (const u of usdCandidates) {
    if (u.isSuspiciousLeadingOne) continue;
    const matchedKhr = khrCandidates.find(
      (k) =>
        Math.abs(u.amount * rate - k.amount) / Math.max(1, k.amount) <= 0.12,
    );
    if (matchedKhr) {
      u.score += 42;
      matchedKhr.score += 18;
      verifiedUsdValues.add(u.amount);
      verifiedKhrValues.add(matchedKhr.amount);
    }
    if (lineItemSum !== null && Math.abs(u.amount - lineItemSum) <= 0.03) {
      u.score += 32;
      verifiedUsdValues.add(u.amount);
    }
  }

  // Consensus aggregation: exact amounts appearing across multiple lines (e.g. Deposited amount + Receive amount)
  // gain strong confidence, and recovered colon variants reinforce clean exact matches!
  const aggregateByValue = (currency: "USD" | "KHR") => {
    const map = new Map<
      number,
      {
        amount: number;
        bestScore: number;
        totalScore: number;
        directHits: number;
        cleanDirectHits: number;
        totalHits: number;
      }
    >();

    for (const c of candidates) {
      if (c.currency !== currency) continue;
      const cur = map.get(c.amount) ?? {
        amount: c.amount,
        bestScore: -Infinity,
        totalScore: 0,
        directHits: 0,
        cleanDirectHits: 0,
        totalHits: 0,
      };
      cur.bestScore = Math.max(cur.bestScore, c.score);
      cur.totalScore += Math.max(0, c.score);
      if (!c.isColonArtifactVariant) {
        cur.directHits += 1;
        if (!c.isSuspiciousLeadingOne) cur.cleanDirectHits += 1;
      }
      cur.totalHits += 1;
      map.set(c.amount, cur);
    }

    return Array.from(map.values())
      .map((item) => {
        const consensusBonus =
          (item.cleanDirectHits >= 2 ? 38 : 0) +
          (item.totalHits >= 2 && item.cleanDirectHits >= 1 ? 26 : 0) +
          (item.totalHits >= 2 &&
          item.cleanDirectHits === 0 &&
          item.directHits === 0
            ? 18
            : 0);
        return {
          ...item,
          finalScore: item.bestScore + consensusBonus,
        };
      })
      .sort(
        (a, b) =>
          b.finalScore - a.finalScore ||
          b.directHits - a.directHits ||
          b.amount - a.amount,
      );
  };

  const usdRanked = aggregateByValue("USD");
  const khrRanked = aggregateByValue("KHR");
  const bestUsd = usdRanked[0];
  const bestKhr = khrRanked[0];

  if (bestUsd && (!bestKhr || bestUsd.finalScore >= bestKhr.finalScore - 5)) {
    const runnerUp = usdRanked[1];
    const competingTotals = Boolean(
      runnerUp &&
      runnerUp.directHits > 0 &&
      Math.abs(bestUsd.finalScore - runnerUp.finalScore) < 12,
    );
    const ambiguous = competingTotals || hasPartialDigits;
    const ambiguityReason = hasPartialDigits
      ? "Partial or cut-off amount digits detected; verify total before saving."
      : competingTotals
        ? "Multiple competing totals found on slip; please confirm amount."
        : "";
    return {
      amount: bestUsd.amount,
      currency: "USD",
      ambiguous,
      ambiguityReason,
      mathVerified: verifiedUsdValues.has(bestUsd.amount),
      lineItems,
      lowConfidenceFields: Array.from(lowConf),
    };
  }
  if (bestKhr) {
    return {
      amount: bestKhr.amount,
      currency: "KHR",
      ambiguous: hasPartialDigits,
      ambiguityReason: hasPartialDigits
        ? "Partial or cut-off amount digits detected; verify total before saving."
        : "",
      mathVerified: verifiedKhrValues.has(bestKhr.amount),
      lineItems,
      lowConfidenceFields: Array.from(lowConf),
    };
  }
  return {
    amount: 0,
    currency: "USD",
    ambiguous: hasPartialDigits,
    ambiguityReason: hasPartialDigits
      ? "Partial or cut-off amount digits detected; enter total manually."
      : "No legible total amount detected.",
    mathVerified: false,
    lineItems,
    lowConfidenceFields: ["amount", ...Array.from(lowConf)],
  };
}

const STUDIO_WORKSPACE_CUES =
  /\b(?:adobe|creative\s*cloud|figma|framer|canva|typekit|myfonts|monotype|font|fonts|license|shutterstock|envato|printing|print\s*shop|banner|signage|acrylic|vinyl|fabrication|pantone|subcontract|freelancer|vercel|hosting|domain|studio)\b|បោះពុម្ព|ផ្លាកយីហោ/i;

function detectCategory(
  txType: "expense" | "income",
  account: "Personal" | "Studio",
  text: string,
  fields: StructuredSlipFields,
): string {
  // Exclude purpose label noise when checking if income vs expense, but DO use purpose for category!
  const lower = text.toLowerCase();
  const purposeLower =
    `${fields.purpose ?? ""} ${fields.relationship ?? ""}`.toLowerCase();

  if (txType === "income") {
    if (account === "Studio") {
      if (/retainer|monthly/.test(lower)) return "Retainer";
      if (/deposit|advance|booking/.test(lower)) return "Deposit";
      if (/refund|cashback/.test(lower)) return "Refund";
      if (/design|artwork|logo|brand/.test(lower)) return "Design Fee";
      return "Client Payment";
    }
    if (/salary|payroll|wage|monthly\s*pay|ប្រាក់ខែ|ប្រាក់បៀវត្ស/.test(lower)) {
      return "Salary";
    }
    if (/studio\s*draw|owner\s*draw/.test(lower)) return "Studio Draw";
    if (/freelance|client|invoice|design|retainer|រចនា/.test(lower)) {
      return "Freelance";
    }
    if (/bonus|incentive|reward|ប្រាក់រង្វាន់/.test(lower)) return "Bonus";
    if (/invest|dividend|interest|ការប្រាក់/.test(lower)) return "Investment";
    if (
      /family|relative|friend|gift|refund|cashback|remittance|អំណោយ|សងប្រាក់|គ្រួសារ/.test(
        `${lower} ${purposeLower}`,
      )
    ) {
      return "Gift & Refund";
    }
    return "Other";
  }

  if (account === "Studio") {
    if (
      /\b(?:adobe|creative\s*cloud|figma|framer|canva|notion|google\s*workspace|icloud|subscription|saas|cloud|vercel|domain|hosting)\b/.test(
        lower,
      )
    ) {
      return "Software and subscriptions";
    }
    if (
      /\b(?:font|fonts|typeface|myfonts|monotype|license|shutterstock|envato)\b/.test(
        lower,
      )
    ) {
      return "Fonts and licenses";
    }
    if (
      /\b(?:print|printing|brochure|flyer|paper|proofing|packaging)\b|បោះពុម្ព/.test(
        lower,
      )
    ) {
      return "Printing and production";
    }
    if (
      /\b(?:fabricat|signage|acrylic|vinyl|banner|booth|vendor|installation)\b|ផ្លាកយីហោ/.test(
        lower,
      )
    ) {
      return "Fabrication and vendors";
    }
    if (
      /\b(?:freelance|subcontract|illustrator|photographer|assistant)\b/.test(
        lower,
      )
    ) {
      return "Freelancers";
    }
    if (
      /\b(?:grab|passapp|tada|taxi|delivery|courier|fuel|gas|transport)\b/.test(
        lower,
      )
    ) {
      return "Transport";
    }
    if (
      /\b(?:meta|facebook|instagram|boost|ads|marketing|sponsor)\b/.test(lower)
    ) {
      return "Marketing";
    }
    if (
      /\b(?:macbook|laptop|monitor|camera|lens|tablet|ipad|wacom|keyboard|mouse|ssd|equipment)\b/.test(
        lower,
      )
    ) {
      return "Equipment";
    }
    if (
      /\b(?:rent|office|electric|edc|water|wifi|internet|utility|utilities)\b/.test(
        lower,
      )
    ) {
      return "Office and utilities";
    }
    return "Other";
  }

  if (
    /ptt|tela|totalenergies|sokimex|caltex|fuel|gasoline|petrol|diesel|prius|car\s*wash|garage|tire|engine\s*oil|សាំង|ប្រេង|ចាក់សាំង|លាងឡាន|ជួសជុលឡាន|កង់ឡាន/.test(
      lower,
    )
  ) {
    return "Prius 2012";
  }
  if (
    /brown|tube\s*coffee|starbucks|amazon|koi|gong\s*cha|coffee|cafe|tea|pizza|burger|kfc|lucky|makro|chip\s*mong|smile|restaurant|bakery|food|noodle|rice|nham24|foodpanda|wownow|kitchen|bistro|mart|lunch|dinner|breakfast|drink|latte|កាហ្វេ|បាយ|ម្ហូប|គុយទាវ|មី|នំ|ភេសជ្ជៈ|អាហារ|ផ្សារ|ហាង/.test(
      lower,
    )
  ) {
    return "Food";
  }
  if (
    /grab|passapp|tada|taxi|tuk|bus|toll|parking|expressway|highway|transport|តាក់ស៊ី|កង់បី|រ៉ឺម៉ក|ផ្លូវល្បឿនលឿន|ចំណត/.test(
      lower,
    )
  ) {
    return "Transportation";
  }
  if (
    /edc|ppwsa|electricity|water\s*supply|wifi|internet|smart|cellcard|metfone|ezecom|sinet|mekongnet|top\s*up|utility|utilities|ភ្លើង|អគ្គិសនី|ទឹកស្អាត|អ៊ីនធឺណិត|កាតទូរស័ព្ទ/.test(
      lower,
    )
  ) {
    return "Utilities";
  }
  if (
    /pharmacy|clinic|hospital|calmette|ucare|dental|doctor|medicine|medical|health|ពេទ្យ|ថ្នាំ|មន្ទីរពេទ្យ|ឱសថ/.test(
      lower,
    )
  ) {
    return "Medical & Healthcare";
  }
  if (
    /school|tuition|baby|milk|diaper|kid|toy|pediatric|កូន|សាលា|ទឹកដោះគោ|ខោទឹកនោម/.test(
      lower,
    )
  ) {
    return "Kid";
  }
  // Avoid matching generic banking word "Deposited amount" on transfer slips as Saving & Investing
  if (
    /\b(?:saving|savings|invest|investment|fixed\s*deposit|term\s*deposit|goal)\b|សន្សំ|វិនិយោគ/.test(
      lower,
    )
  ) {
    return "Saving & Investing";
  }
  if (
    /aeon|mall|zara|uniqlo|cloth|shoes|cinema|legend|salon|gym|សម្លៀកបំពាក់|ស្បែកជើង|កាត់សក់|កុន/.test(
      lower,
    )
  ) {
    return "Personal Spending";
  }
  return "Other";
}

function hasReadableLetters(s: string): boolean {
  return /[A-Za-z\u1780-\u17D3]/.test(s);
}

function extractMerchantOrPayer(
  raw: string,
  txType: "expense" | "income",
  fields: StructuredSlipFields,
  ownerNames: string[] | undefined,
): string {
  // 1. Structured accountant counterparty priority:
  //    - Income: Sender / Remitter / From (not From country)
  //    - Expense: Receiver / Merchant / Paid to (provided it's not the user's own name)
  if (txType === "income") {
    if (fields.sender && !ownerMatchesParty(fields.sender, ownerNames)) {
      return smartTitleCase(fields.sender).slice(0, 48);
    }
  } else {
    if (fields.receiver && !ownerMatchesParty(fields.receiver, ownerNames)) {
      return smartTitleCase(fields.receiver).slice(0, 48);
    }
    if (
      fields.qrMerchant &&
      !ownerMatchesParty(fields.qrMerchant, ownerNames)
    ) {
      return smartTitleCase(fields.qrMerchant).slice(0, 48);
    }
  }

  const lines = raw
    .split(/\r?\n/)
    .map((l) => stripLogoGlyphNoise(l.replace(/\s+/g, " ").trim()))
    .filter((l) => l.length >= 2);

  // 2. Check explicit English or Khmer merchant/payer label lines
  for (const line of lines) {
    const m = line.match(
      /^(?:to|merchant|recipient|paid\s*to|vendor|beneficiary|sender|from|store|ជូនចំពោះ|អ្នកទទួល|អ្នកផ្ញើ|ហាង|ពី|ឈ្មោះ|ហាងកាហ្វេ)\s*[:៖-]\s*(.+)$/i,
    );
    if (m && m[1]) {
      if (/^from\s*country\b/i.test(line)) continue;
      const cleaned = m[1].trim();
      if (
        cleaned.length >= 2 &&
        !/^[\d\s\-*.]+$/.test(cleaned) &&
        !looksLikeJunkMerchant(cleaned) &&
        !ownerMatchesParty(cleaned, ownerNames)
      ) {
        return smartTitleCase(cleaned).slice(0, 48);
      }
    }
  }

  // 3. Pick the first clean descriptive line (supports English + Khmer script, skips POS chrome/junk)
  for (const line of lines.slice(0, 14)) {
    if (isGenericHeaderLine(line)) continue;
    if (looksLikeJunkMerchant(line)) continue;
    if (
      /^(?:cashier|clerk|terminal|register|pos|station|date|time|tel|phone|vat|tin|ref|trx)\b/i.test(
        line,
      )
    ) {
      continue;
    }
    if (/^[-+$៛\d.,\s:/០-៩|]+$/.test(line)) continue;
    if (/^\d{2,}/.test(line) && !hasReadableLetters(line)) continue;
    if (/^(?:USD|KHR)\s+\d{5,}$/i.test(line)) continue;
    if (line.length >= 2 && hasReadableLetters(line)) {
      return smartTitleCase(line).slice(0, 48);
    }
  }

  return "Scanned Slip";
}

function extractReference(raw: string, fields: StructuredSlipFields): string {
  if (fields.reference) return fields.reference;
  const norm = normalizeKhmerDigits(raw);
  const m = norm.match(
    /(?:trx\.?\s*id|ref(?:erence)?\.?\s*(?:no|#)?|trace(?:\s*no)?|receipt\s*(?:no|#)|mtcn|លេខយោង)\s*[:.#-]?\s*([A-Z0-9-]{4,24})/i,
  );
  return m?.[1]?.trim() ?? "";
}

export function normalizeMerchantPattern(raw: string): string {
  return normalizeKhmerDigits(raw)
    .toLowerCase()
    .replace(/\b(?:no|ref|trx|id|#)[.:-\s]*[a-z0-9-]+$/i, "")
    .replace(/[*•·_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchLearnedRule(
  merchantOrPayer: string,
  normalizedText: string,
  rules?: LearnedReceiptRule[],
): LearnedReceiptRule | undefined {
  if (!rules || rules.length === 0) return undefined;
  const normMerchant = normalizeMerchantPattern(merchantOrPayer);
  const normText = normalizeMerchantPattern(normalizedText);
  const isGeneric = !normMerchant || normMerchant === "scanned slip";

  let best: { rule: LearnedReceiptRule; rank: number } | undefined;

  for (const rule of rules) {
    const p = rule.pattern.trim().toLowerCase();
    if (p.length < 3) continue;

    let matchScore = 0;
    if (!isGeneric && normMerchant === p) {
      matchScore = 100;
    } else if (
      !isGeneric &&
      (normMerchant.includes(p) ||
        (normMerchant.length >= 4 && p.includes(normMerchant)))
    ) {
      matchScore = 70 + Math.min(20, p.length);
    } else if (p.length >= 4 && normText.includes(p)) {
      matchScore = 40 + Math.min(20, p.length);
    }

    if (matchScore > 0) {
      const rank = matchScore + Math.min(30, rule.hits * 4);
      if (!best || rank > best.rank) {
        best = { rule, rank };
      }
    }
  }

  return best?.rule;
}

export function learnReceiptRule(
  rules: LearnedReceiptRule[],
  entry: {
    merchantOrPayer: string;
    txType: "expense" | "income";
    category: string;
    method: LearnedReceiptRule["method"];
  },
  atDate: string = today(),
): LearnedReceiptRule[] {
  const displayPattern = entry.merchantOrPayer.replace(/\s+/g, " ").trim();
  const pattern = normalizeMerchantPattern(displayPattern);
  if (!pattern || pattern.length < 3 || pattern === "scanned slip") {
    return rules;
  }

  const existingIdx = rules.findIndex((r) => r.pattern === pattern);
  let next: LearnedReceiptRule[];

  if (existingIdx >= 0) {
    const existing = rules[existingIdx]!;
    const updated: LearnedReceiptRule = {
      ...existing,
      displayPattern: displayPattern.slice(0, 48),
      txType: entry.txType,
      category: entry.category,
      method: entry.method,
      hits: (existing.hits || 0) + 1,
      updatedAt: atDate,
    };
    next = rules.map((r, i) => (i === existingIdx ? updated : r));
  } else {
    const created: LearnedReceiptRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      pattern,
      displayPattern: displayPattern.slice(0, 48),
      txType: entry.txType,
      category: entry.category,
      method: entry.method,
      hits: 1,
      updatedAt: atDate,
    };
    next = [created, ...rules];
  }

  return next
    .sort((a, b) => b.hits - a.hits || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 120);
}

export function parseReceiptText(
  ocrText: string,
  fallbackDate: string,
  context?: ReceiptParseContext,
): LocalScannedReceiptResult {
  const cleaned = ocrText.trim();
  const normalized = normalizeKhmerDigits(cleaned);
  const fields = extractStructuredFields(normalized);
  const ownerNames = context?.ownerNames;

  // Strip Purpose/Note/Remark text before checking expense vs income direction
  // so "Purpose : Family Expense" never overrides an inbound remittance/deposit!
  const directionText = normalized
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*(?:purpose|reason|remark|note|memo|occupation)\s*[:៖-]/i.test(
          line,
        ),
    )
    .join("\n")
    .toLowerCase();

  const receiverIsOwner = ownerMatchesParty(fields.receiver, ownerNames);
  const senderIsOwner = ownerMatchesParty(
    fields.paidFrom ?? fields.sender,
    ownerNames,
  );
  const hasExplicitDebitSignal =
    Boolean(fields.debitAmountLine) ||
    Boolean(fields.paidFrom) ||
    Boolean(fields.qrMerchant) ||
    /\b(?:debit\s*amount|paid\s*from|transaction\s*qr\s*to)\b/i.test(
      directionText,
    );

  const hasStrongIncomeSignal =
    !hasExplicitDebitSignal &&
    (/transfer\s*received|you\s*received|received\s*amount|receive\s*amount|deposited\s*amount|cash\s*in|credited|incoming\s*transfer|salary\s*credited|\+\s*\$|ទទួលប្រាក់|ផ្ទេរចូល|ប្រាក់ខែ|ដាក់ប្រាក់ចូល/.test(
      directionText,
    ) ||
      (receiverIsOwner && !senderIsOwner));

  let txType: "expense" | "income" = hasStrongIncomeSignal
    ? "income"
    : "expense";

  let method: "Debit" | "Credit" =
    /credit\s*card|visa\s*credit|mastercard\s*credit|credit\s*limit|credit\s*acc|កាតឥណទាន/.test(
      normalized.toLowerCase(),
    )
      ? "Credit"
      : "Debit";

  const {
    amount,
    currency,
    ambiguous,
    ambiguityReason,
    mathVerified,
    lineItems,
    lowConfidenceFields: parserLowFields,
  } = extractAmountAndCurrency(normalized, fields, context?.khrRate);
  const normLines = normalized
    .split(/\r?\n/)
    .map((l) => stripLogoGlyphNoise(l.trim()))
    .filter(Boolean);
  const breakdown = extractBreakdownFields(normLines, currency);
  const { date, detected: dateDetected } = extractDateFromText(
    normalized,
    fallbackDate,
  );
  const merchantOrPayer = extractMerchantOrPayer(
    cleaned,
    txType,
    fields,
    ownerNames,
  );
  const account: "Personal" | "Studio" =
    context?.defaultAccount === "Studio"
      ? "Studio"
      : STUDIO_WORKSPACE_CUES.test(normalized)
        ? "Studio"
        : "Personal";
  let category = detectCategory(txType, account, normalized, fields);
  const reference = extractReference(normalized, fields);

  const matched = matchLearnedRule(
    merchantOrPayer,
    normalized,
    context?.learnedRules,
  );
  if (matched) {
    txType = matched.txType;
    category = matched.category;
    if (matched.method === "Debit" || matched.method === "Credit") {
      method = matched.method;
    }
  }

  let description = "";
  if (fields.purpose && merchantOrPayer !== "Scanned Slip") {
    const suffix = fields.fromCountry ? ` · ${fields.fromCountry}` : "";
    description = `${fields.purpose}${suffix}`.slice(0, 60);
  } else if (fields.purpose) {
    description = fields.purpose.slice(0, 60);
  } else if (merchantOrPayer !== "Scanned Slip") {
    description = merchantOrPayer;
  } else if (category !== "Other") {
    description = `${category} ${txType}`;
  } else {
    description = "Receipt scan";
  }

  const initialConfidence: ScannedReceiptResult["confidence"] =
    amount > 0 &&
    !ambiguous &&
    (mathVerified || Boolean(matched) || merchantOrPayer !== "Scanned Slip")
      ? "high"
      : amount > 0 && !ambiguous
        ? "medium"
        : "low";

  const validation = validateScannedReceipt(
    {
      amount,
      currency,
      date,
      dateDetected,
      merchantOrPayer,
      method,
      tax: breakdown.tax,
      subtotal: breakdown.subtotal,
      lineItems,
      confidence: initialConfidence,
      ambiguous,
      ambiguityReason,
      lowConfidenceFields: parserLowFields,
      mathVerified,
    },
    fallbackDate,
  );

  return {
    txType,
    account,
    amount,
    currency,
    date,
    merchantOrPayer,
    description,
    method,
    category,
    reference,
    confidence: validation.confidence,
    notes: cleaned ? "Scanned locally on device (OCR fallback)" : "",
    matchedRule: matched?.displayPattern,
    mathVerified: validation.mathVerified,
    ...(lineItems.length > 0 ? { lineItems } : {}),
    ...(validation.lowConfidenceFields.length > 0
      ? { lowConfidenceFields: validation.lowConfidenceFields }
      : {}),
    ...(validation.validationWarnings.length > 0
      ? { validationWarnings: validation.validationWarnings }
      : {}),
    ...breakdown,
    ...(validation.ambiguous ? { ambiguous: true } : {}),
    ...(validation.ambiguityReason
      ? { ambiguityReason: validation.ambiguityReason }
      : {}),
    engine: "local-ocr",
  };
}

/**
 * Classifies whether an image is a crisp digital app screenshot (e.g. ACLEDA/ABA/Wing)
 * vs a POS monitor photo or angled/shadowed paper camera photo.
 */
function classifyImageProfile(
  luma: Uint8ClampedArray,
  w: number,
  h: number,
): { isDigitalScreenshot: boolean; isDarkTheme: boolean } {
  const stepX = Math.max(1, Math.floor(w / 60));
  const stepY = Math.max(1, Math.floor(h / 60));
  let count = 0;
  let sum = 0;
  let nearWhite = 0;
  let nearBlack = 0;

  for (let y = 0; y < h; y += stepY) {
    for (let x = 0; x < w; x += stepX) {
      const v = luma[y * w + x]!;
      sum += v;
      if (v >= 234) nearWhite++;
      else if (v <= 38) nearBlack++;
      count++;
    }
  }

  const n = Math.max(1, count);
  const avg = sum / n;
  const whiteRatio = nearWhite / n;
  const blackRatio = nearBlack / n;
  // Only invert true dark-mode slips (dark background with white text), not mixed dark-bezel POS monitors
  const isDarkTheme = avg < 92 && blackRatio >= 0.55 && whiteRatio < 0.16;
  const dominantBgRatio = isDarkTheme ? blackRatio : whiteRatio;

  return {
    isDigitalScreenshot: dominantBgRatio >= 0.56,
    isDarkTheme,
  };
}

/**
 * Estimates skew angle (-22° to +22°) using horizontal projection profile variance
 * on a fast downsampled grayscale buffer. Dark ink on light background scores highest
 * variance when text lines sit perfectly horizontal.
 */
export function estimateSkewAngleDeg(
  luma: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  const targetW = Math.min(200, width);
  const scale = targetW / Math.max(1, width);
  const w = Math.max(16, Math.round(width * scale));
  const h = Math.max(16, Math.round(height * scale));
  const small = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      small[y * w + x] = Math.max(0, 255 - luma[sy * width + sx]!);
    }
  }

  const cx = w / 2;
  const cy = h / 2;

  const scoreAngle = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rows = new Float64Array(h);

    for (let y = 2; y < h - 2; y += 2) {
      const dy = y - cy;
      for (let x = 2; x < w - 2; x += 2) {
        const dx = x - cx;
        const rx = Math.round(cx + dx * cos - dy * sin);
        const ry = Math.round(cy + dx * sin + dy * cos);
        if (rx >= 0 && rx < w && ry >= 0 && ry < h) {
          rows[ry] = (rows[ry] ?? 0) + small[y * w + x]!;
        }
      }
    }

    let mean = 0;
    let active = 0;
    for (let i = 0; i < h; i++) {
      if (rows[i]! > 0) {
        mean += rows[i]!;
        active++;
      }
    }
    if (active < 4) return 0;
    mean /= active;
    let variance = 0;
    for (let i = 0; i < h; i++) {
      if (rows[i]! > 0) {
        const d = rows[i]! - mean;
        variance += d * d;
      }
    }
    return variance / active;
  };

  let bestAngle = 0;
  let bestScore = -1;
  for (let a = -22; a <= 22; a += 2) {
    const s = scoreAngle(a);
    if (s > bestScore) {
      bestScore = s;
      bestAngle = a;
    }
  }

  const refineStart = Math.max(-24, bestAngle - 2);
  const refineEnd = Math.min(24, bestAngle + 2);
  for (let a = refineStart; a <= refineEnd; a += 0.5) {
    const s = scoreAngle(a);
    if (s > bestScore) {
      bestScore = s;
      bestAngle = a;
    }
  }

  const zeroScore = scoreAngle(0);
  if (Math.abs(bestAngle) < 1.2 || bestScore < zeroScore * 1.05) {
    return 0;
  }
  return bestAngle;
}

/**
 * Clean grayscale contrast curve for crisp digital screenshots (preserves colons, decimals & anti-aliased glyphs).
 */
function applyCleanScreenshotContrast(
  luma: Uint8ClampedArray,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(luma.length);
  for (let i = 0; i < luma.length; i++) {
    const v = luma[i]!;
    if (v >= 232) out[i] = 255;
    else if (v <= 24) out[i] = 0;
    else
      out[i] = Math.max(0, Math.min(255, Math.round(((v - 24) / 208) * 255)));
  }
  return out;
}

/**
 * Adaptive local-mean contrast & binarization via O(W*H) integral image.
 * Clears shadows on angled slips and sharpens faint pen handwriting.
 */
function applyAdaptiveEnhancement(
  luma: Uint8ClampedArray,
  w: number,
  h: number,
  mode: ReceiptScanMode,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);

  // 3x3 unsharp mask first to crispen handwriting & Khmer diacritics
  const sharp = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        sharp[idx] = luma[idx]!;
      } else {
        const val =
          5 * luma[idx]! -
          luma[idx - 1]! -
          luma[idx + 1]! -
          luma[idx - w]! -
          luma[idx + w]!;
        sharp[idx] = Math.max(0, Math.min(255, val));
      }
    }
  }

  // Build 1-based summed area table (integral image)
  const stride = w + 1;
  const sat = new Float64Array(stride * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += sharp[(y - 1) * w + (x - 1)]!;
      sat[y * stride + x] = sat[(y - 1) * stride + x]! + rowSum;
    }
  }

  const radius = Math.max(8, Math.round(Math.min(w, h) / 28));
  const bias = mode === "handwriting" ? 0.87 : 0.85;

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        sat[(y1 + 1) * stride + (x1 + 1)]! -
        sat[y0 * stride + (x1 + 1)]! -
        sat[(y1 + 1) * stride + x0]! +
        sat[y0 * stride + x0]!;
      const localMean = sum / Math.max(1, area);
      const px = sharp[y * w + x]!;

      if (mode === "handwriting") {
        out[y * w + x] = px < localMean * bias ? 12 : 255;
      } else {
        const diff = px - localMean * 0.92;
        if (px < localMean * bias) {
          out[y * w + x] = Math.max(0, Math.round(px * 0.35));
        } else {
          out[y * w + x] = Math.min(
            255,
            Math.round(210 + Math.max(0, diff) * 0.6),
          );
        }
      }
    }
  }

  return out;
}

async function renderLumaToPngBlob(
  ctx: CanvasRenderingContext2D,
  imageData: ImageData,
  lumaBuf: Uint8ClampedArray,
  fallbackFile: File,
): Promise<Blob | File> {
  const data = imageData.data;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = lumaBuf[p]!;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
  return new Promise<Blob | File>((resolve) =>
    ctx.canvas.toBlob((b) => resolve(b ?? fallbackFile), "image/png"),
  );
}

async function preprocessImageForOcr(
  file: File,
  options?: {
    rotationDeg?: number;
    mode?: ReceiptScanMode;
    allowBlurry?: boolean;
  },
): Promise<{
  ocrBlob: Blob | File;
  altOcrBlob: Blob | File;
  previewDataUrl: string;
  thumbDataUrl: string;
  detectedAngleDeg: number;
  isDigitalScreenshot: boolean;
  sharpness: ImageSharpnessReport;
}> {
  const rotationDeg = (((options?.rotationDeg ?? 0) % 360) + 360) % 360;
  const mode: ReceiptScanMode = options?.mode ?? "auto";
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image."));
      el.src = objectUrl;
    });

    const swapped = rotationDeg === 90 || rotationDeg === 270;
    const baseW = swapped ? img.height : img.width;
    const baseH = swapped ? img.width : img.height;
    const maxDim = Math.max(baseW, baseH, 1);
    const scale =
      maxDim < 1050 ? Math.min(2.1, 1450 / maxDim) : Math.min(1, 1600 / maxDim);
    const w = Math.max(1, Math.round(baseW * scale));
    const h = Math.max(1, Math.round(baseH * scale));

    const drawRotated = (
      targetCtx: CanvasRenderingContext2D,
      tw: number,
      th: number,
      extraAngleDeg = 0,
    ) => {
      targetCtx.fillStyle = "#ffffff";
      targetCtx.fillRect(0, 0, tw, th);
      targetCtx.save();
      targetCtx.translate(tw / 2, th / 2);
      targetCtx.rotate(((rotationDeg + extraAngleDeg) * Math.PI) / 180);
      const dw = swapped ? th : tw;
      const dh = swapped ? tw : th;
      targetCtx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      targetCtx.restore();
    };

    const previewCanvas = document.createElement("canvas");
    const pScale = Math.min(1, 1000 / maxDim);
    previewCanvas.width = Math.max(1, Math.round(baseW * pScale));
    previewCanvas.height = Math.max(1, Math.round(baseH * pScale));
    const pCtx = previewCanvas.getContext("2d");
    if (pCtx) drawRotated(pCtx, previewCanvas.width, previewCanvas.height);
    const previewDataUrl = previewCanvas.toDataURL("image/jpeg", 0.82);

    const tCanvas = document.createElement("canvas");
    const tScale = Math.min(1, 320 / maxDim);
    tCanvas.width = Math.max(1, Math.round(baseW * tScale));
    tCanvas.height = Math.max(1, Math.round(baseH * tScale));
    const tCtx = tCanvas.getContext("2d");
    if (tCtx) drawRotated(tCtx, tCanvas.width, tCanvas.height);
    const thumbDataUrl = tCanvas.toDataURL("image/jpeg", 0.7);

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas image processing unavailable.");
    drawRotated(ctx, w, h);

    let imageData = ctx.getImageData(0, 0, w, h);
    let data = imageData.data;
    const totalPixels = w * h;
    let luma = new Uint8ClampedArray(totalPixels);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      luma[p] = Math.round(
        0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!,
      );
    }

    // Measure blur/focus sharpness on raw grayscale luma BEFORE contrast boost
    const sharpness = analyzeImageSharpness(luma, w, h);
    if (sharpness.isBlurry && !options?.allowBlurry) {
      return {
        ocrBlob: file,
        altOcrBlob: file,
        previewDataUrl,
        thumbDataUrl,
        detectedAngleDeg: 0,
        isDigitalScreenshot: false,
        sharpness,
      };
    }

    const { isDigitalScreenshot, isDarkTheme } = classifyImageProfile(
      luma,
      w,
      h,
    );
    if (isDarkTheme) {
      for (let p = 0; p < luma.length; p++) {
        luma[p] = 255 - luma[p]!;
      }
    }

    let detectedAngleDeg = 0;
    let enhanced: Uint8ClampedArray;
    let altEnhanced: Uint8ClampedArray;

    if (isDigitalScreenshot && mode !== "handwriting") {
      // Crisp digital screenshots (bank apps / e-slips) keep clean anti-aliased edges and colons
      enhanced = applyCleanScreenshotContrast(luma);
      altEnhanced = applyAdaptiveEnhancement(luma, w, h, "auto");
    } else {
      detectedAngleDeg = estimateSkewAngleDeg(luma, w, h);
      if (detectedAngleDeg !== 0) {
        drawRotated(ctx, w, h, -detectedAngleDeg);
        imageData = ctx.getImageData(0, 0, w, h);
        data = imageData.data;
        luma = new Uint8ClampedArray(totalPixels);
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          let g = Math.round(
            0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!,
          );
          if (isDarkTheme) g = 255 - g;
          luma[p] = g;
        }
      }
      enhanced = applyAdaptiveEnhancement(luma, w, h, mode);
      altEnhanced = applyAdaptiveEnhancement(
        luma,
        w,
        h,
        mode === "handwriting" ? "auto" : "handwriting",
      );
    }

    const ocrBlob = await renderLumaToPngBlob(ctx, imageData, enhanced, file);
    const altOcrBlob = await renderLumaToPngBlob(
      ctx,
      imageData,
      altEnhanced,
      file,
    );

    return {
      ocrBlob,
      altOcrBlob,
      previewDataUrl,
      thumbDataUrl,
      detectedAngleDeg,
      isDigitalScreenshot,
      sharpness,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const workerCache = new Map<string, Promise<import("tesseract.js").Worker>>();

export function getReceiptOcrWorkerOptions(): Partial<
  import("tesseract.js").WorkerOptions
> {
  return {
    langPath: "/tessdata",
    gzip: false,
  };
}

async function getOcrWorker(langKey: "eng+khm" | "eng"): Promise<{
  worker: import("tesseract.js").Worker;
  actualLang: "eng+khm" | "eng";
}> {
  const loadFor = (langs: string) => {
    let p = workerCache.get(langs);
    if (!p) {
      p = (async () => {
        const { createWorker } = await import("tesseract.js");
        return createWorker(langs, undefined, getReceiptOcrWorkerOptions());
      })();
      workerCache.set(langs, p);
    }
    return p;
  };

  if (langKey === "eng+khm") {
    try {
      const worker = await loadFor("eng+khm");
      return { worker, actualLang: "eng+khm" };
    } catch {
      workerCache.delete("eng+khm");
    }
  }

  try {
    const worker = await loadFor("eng");
    return { worker, actualLang: "eng" };
  } catch (err) {
    workerCache.delete("eng");
    throw err;
  }
}

export function warmUpReceiptOcr(): void {
  if (typeof window === "undefined") return;
  void getOcrWorker("eng+khm").catch(() => {
    /* ignore background warm-up errors */
  });
}

function scorePassQuality(
  res: LocalScannedReceiptResult,
  text: string,
  ocrConfidence: number,
): number {
  return (
    (res.amount > 0 ? 45 : 0) +
    (res.mathVerified ? 22 : 0) +
    (res.confidence === "high" ? 20 : res.confidence === "medium" ? 10 : 0) +
    (res.merchantOrPayer !== "Scanned Slip" ? 12 : 0) +
    Math.min(25, Math.max(0, ocrConfidence) * 0.25) +
    Math.min(15, text.trim().length / 10)
  );
}

export async function scanReceiptLocally(
  file: File,
  fallbackDate: string,
  onProgress?: (pct: number, status: string) => void,
  options?: {
    rotationDeg?: number;
    mode?: ReceiptScanMode;
    allowBlurry?: boolean;
    context?: ReceiptParseContext;
  },
): Promise<{
  result: LocalScannedReceiptResult;
  previewDataUrl: string;
  thumbDataUrl: string;
  rawText: string;
  detectedAngleDeg: number;
  engineLang: "eng+khm" | "eng";
  ocrConfidence: number;
  passes: 1 | 2;
}> {
  const mode: ReceiptScanMode = options?.mode ?? "auto";
  onProgress?.(14, "Preparing & checking image focus…");
  const {
    ocrBlob,
    altOcrBlob,
    previewDataUrl,
    thumbDataUrl,
    detectedAngleDeg,
    isDigitalScreenshot,
    sharpness,
  } = await preprocessImageForOcr(file, options);

  if (sharpness.isBlurry && !options?.allowBlurry) {
    onProgress?.(100, "Image too blurry");
    return {
      result: {
        txType: "expense",
        account: options?.context?.defaultAccount ?? "Personal",
        amount: 0,
        currency: "USD",
        date: fallbackDate,
        merchantOrPayer: "Scanned Slip",
        description: "Blurry image — retake requested",
        method: "Debit",
        category:
          options?.context?.defaultAccount === "Studio" ? "Other" : "Food",
        reference: "",
        confidence: "low",
        notes: "",
        ambiguous: true,
        ambiguityReason:
          sharpness.reason ??
          "Image is blurry — please retake instead of guessing.",
        retakeRequired: true,
        retakeReason:
          sharpness.reason ??
          "Image is blurry — please retake instead of guessing.",
        lowConfidenceFields: ["amount", "merchant", "date"],
        engine: "local-ocr",
      },
      previewDataUrl,
      thumbDataUrl,
      rawText: "",
      detectedAngleDeg: 0,
      engineLang: "eng",
      ocrConfidence: 0,
      passes: 1,
    };
  }

  onProgress?.(
    36,
    mode === "khm+eng" || mode === "auto"
      ? "Loading Khmer + English AI…"
      : "Loading handwriting AI…",
  );
  const { worker, actualLang } = await getOcrWorker("eng+khm");

  const { PSM } = await import("tesseract.js");
  await worker.setParameters({
    tessedit_pageseg_mode:
      mode === "handwriting" ? PSM.SPARSE_TEXT : PSM.SINGLE_BLOCK,
    preserve_interword_spaces: "1",
    user_defined_dpi: "300",
  });

  onProgress?.(64, "Pass 1: Reading text, Khmer & amounts…");
  const firstPass = await worker.recognize(
    ocrBlob,
    {},
    { text: true, blocks: true },
  );
  let rawText = firstPass.data.text ?? "";
  let ocrConfidence = Math.round(firstPass.data.confidence || 0);
  let result = parseReceiptText(rawText, fallbackDate, options?.context);
  let passes: 1 | 2 = 1;

  const needsPass2 =
    result.amount <= 0 ||
    ocrConfidence < 74 ||
    rawText.trim().length < 28 ||
    (!isDigitalScreenshot && result.confidence !== "high");

  if (needsPass2) {
    passes = 2;
    onProgress?.(82, "Pass 2: Adaptive contrast & sparse recovery…");
    await worker.setParameters({
      tessedit_pageseg_mode:
        mode === "handwriting" ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT,
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });
    const retryPass = await worker.recognize(
      altOcrBlob,
      {},
      { text: true, blocks: true },
    );
    const retryText = retryPass.data.text ?? "";
    const retryConf = Math.round(retryPass.data.confidence || 0);
    const retryResult = parseReceiptText(
      retryText,
      fallbackDate,
      options?.context,
    );

    if (
      scorePassQuality(retryResult, retryText, retryConf) >
      scorePassQuality(result, rawText, ocrConfidence)
    ) {
      rawText = retryText;
      ocrConfidence = retryConf;
      result = retryResult;
    }
  }

  onProgress?.(95, "Cross-verifying math & learned rules…");
  onProgress?.(100, "Done");
  return {
    result,
    previewDataUrl,
    thumbDataUrl,
    rawText,
    detectedAngleDeg,
    engineLang: actualLang,
    ocrConfidence,
    passes,
  };
}

/**
 * Pre-processes an image before sending to Gemini Vision OR local OCR:
 * resizes to <= 1280px, checks sharpness/blur, deskews tilted receipts,
 * and enhances grayscale contrast for the upload payload while keeping a clean thumbnail.
 */
export async function prepareReceiptUploadPayload(
  file: File,
  rotationDeg = 0,
  allowBlurry = false,
): Promise<{
  previewDataUrl: string;
  thumbDataUrl: string;
  imageBase64: string;
  mimeType: "image/jpeg";
  isBlurry?: boolean | undefined;
  blurReason?: string | undefined;
  detectedAngleDeg?: number | undefined;
}> {
  const rot = (((rotationDeg ?? 0) % 360) + 360) % 360;
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image."));
      el.src = objectUrl;
    });
    const swapped = rot === 90 || rot === 270;
    const baseW = swapped ? img.height : img.width;
    const baseH = swapped ? img.width : img.height;
    const maxDim = Math.max(baseW, baseH, 1);

    const drawToCanvas = (
      targetMax: number,
      extraAngleDeg = 0,
    ): HTMLCanvasElement => {
      const scale = Math.min(1, targetMax / maxDim);
      const cw = Math.max(1, Math.round(baseW * scale));
      const ch = Math.max(1, Math.round(baseH * scale));
      const c = document.createElement("canvas");
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, cw, ch);
        ctx.save();
        ctx.translate(cw / 2, ch / 2);
        ctx.rotate(((rot + extraAngleDeg) * Math.PI) / 180);
        const dw = swapped ? ch : cw;
        const dh = swapped ? cw : ch;
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
      return c;
    };

    const previewCanvas = drawToCanvas(1280);
    const previewDataUrl = previewCanvas.toDataURL("image/jpeg", 0.85);
    const thumbDataUrl = drawToCanvas(320).toDataURL("image/jpeg", 0.72);

    const pw = previewCanvas.width;
    const ph = previewCanvas.height;
    const pCtx = previewCanvas.getContext("2d");
    let uploadDataUrl = previewDataUrl;
    let detectedAngleDeg = 0;
    let isBlurry = false;
    let blurReason: string | undefined;

    if (pCtx) {
      let imgData = pCtx.getImageData(0, 0, pw, ph);
      let d = imgData.data;
      let luma = new Uint8ClampedArray(pw * ph);
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        luma[p] = Math.round(
          0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!,
        );
      }

      const sharpness = analyzeImageSharpness(luma, pw, ph);
      if (sharpness.isBlurry && !allowBlurry) {
        isBlurry = true;
        blurReason = sharpness.reason;
      } else {
        const { isDarkTheme } = classifyImageProfile(luma, pw, ph);
        if (!isDarkTheme) {
          detectedAngleDeg = estimateSkewAngleDeg(luma, pw, ph);
        }
        const workCanvas =
          detectedAngleDeg !== 0
            ? drawToCanvas(1280, -detectedAngleDeg)
            : previewCanvas;
        const wCtx = workCanvas.getContext("2d");
        if (wCtx) {
          imgData = wCtx.getImageData(
            0,
            0,
            workCanvas.width,
            workCanvas.height,
          );
          d = imgData.data;
          luma = new Uint8ClampedArray(workCanvas.width * workCanvas.height);
          for (let i = 0, p = 0; i < d.length; i += 4, p++) {
            luma[p] = Math.round(
              0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!,
            );
          }
          // Grayscale + gentle contrast normalization for Vision upload (preserves greyscale detail)
          const contrast = isDarkTheme
            ? luma
            : applyCleanScreenshotContrast(luma);
          for (let i = 0, p = 0; i < d.length; i += 4, p++) {
            const v = contrast[p]!;
            d[i] = v;
            d[i + 1] = v;
            d[i + 2] = v;
            d[i + 3] = 255;
          }
          wCtx.putImageData(imgData, 0, 0);
          uploadDataUrl = workCanvas.toDataURL("image/jpeg", 0.86);
        }
      }
    }

    const imageBase64 = uploadDataUrl.replace(/^data:[^;]+;base64,/, "");
    return {
      previewDataUrl,
      thumbDataUrl,
      imageBase64,
      mimeType: "image/jpeg",
      isBlurry,
      ...(blurReason ? { blurReason } : {}),
      detectedAngleDeg,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
