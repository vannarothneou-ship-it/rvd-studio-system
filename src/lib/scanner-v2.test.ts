import { describe, expect, it } from "vitest";
import { parseReceiptText } from "@/lib/local-receipt-ai";
import {
  analyzeImageSharpness,
  looksLikeJunkMerchant,
  normalizeDecimalCandidatesNearCurrency,
  validateScannedReceipt,
} from "@/lib/receipt-validation";

function makeSyntheticLumaBuffer(
  width: number,
  height: number,
  drawTextBars: boolean,
  blurPasses = 0,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height).fill(245);
  if (drawTextBars) {
    // Draw crisp dark receipt text bars & lines on white paper
    for (let row = 20; row < height - 20; row += 22) {
      for (let y = row; y < Math.min(height, row + 6); y++) {
        for (let x = 20; x < width - 20; x++) {
          if (x % 11 < 7) {
            buf[y * width + x] = 22;
          }
        }
      }
    }
  }
  if (blurPasses > 0) {
    let cur = new Float32Array(buf);
    for (let pass = 0; pass < blurPasses; pass++) {
      const next = new Float32Array(cur.length);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = 0;
          let count = 0;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const ny = Math.min(height - 1, Math.max(0, y + dy));
              const nx = Math.min(width - 1, Math.max(0, x + dx));
              sum += cur[ny * width + nx]!;
              count++;
            }
          }
          next[y * width + x] = sum / count;
        }
      }
      cur = next;
    }
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.round(cur[i]!);
    }
  }
  return buf;
}

describe("Scanner v2 fixtures (slips, POS screens, Khmer receipts, blur & validation)", () => {
  it('Fixture 1: parses ":7" slip variations as 7 rather than "17"', () => {
    const bareColonSlip = `
      Cafe Corner
      18/11/2026
      Total: :7
    `;
    const res1 = parseReceiptText(bareColonSlip, "2026-11-22");
    expect(res1.amount).toBe(7);
    expect(res1.amount).not.toBe(17);
    expect(res1.merchantOrPayer).toContain("Cafe Corner");

    const dollarColonSlip = `
      Brown Coffee
      Amount $:7
      2026-11-20
    `;
    const res2 = parseReceiptText(dollarColonSlip, "2026-11-22");
    expect(res2.amount).toBe(7);
    expect(res2.currency).toBe("USD");

    const lostColonAcleda = `
      Transaction Detail
      Deposited amount 17.00 USD
      Receive amount 17.00 USD
      Sender : Client Co
      Receiver : Neou Vannaroth
      Date : Nov 20, 2026
    `;
    const res3 = parseReceiptText(lostColonAcleda, "2026-11-22", {
      ownerNames: ["Neou Vannaroth"],
    });
    expect(res3.amount).toBe(7);
    expect(res3.txType).toBe("income");
  });

  it("Fixture 2: extracts $39.10 and ignores POS UI chrome on a supermarket POS screen photo", () => {
    const posScreenOcr = `
      POS TERMINAL #04
      TAX INVOICE
      CASHIER: SOKHA
      MAKRO PHNOM PENH
      QTY ITEM PRICE
      1x MILK 2L $4.50
      2x CHICKEN BREAST $12.00
      1x RICE 5KG $15.50
      1x OLIVE OIL $7.10
      SUBTOTAL $39.10
      TOTAL
      $39.10
      2026-11-21
    `;
    const res = parseReceiptText(posScreenOcr, "2026-11-22");
    expect(res.amount).toBe(39.1);
    expect(res.currency).toBe("USD");
    expect(res.merchantOrPayer).toBe("Makro Phnom Penh");
    expect(looksLikeJunkMerchant(res.merchantOrPayer)).toBe(false);
    expect(res.mathVerified).toBe(true);
    expect(res.lineItems?.length).toBeGreaterThanOrEqual(4);
    expect(res.date).toBe("2026-11-21");

    // POS screen where OCR read the decimal dot as ":" or ","
    const colonDecimalPos = `
      REGISTER #2
      Lucky Supermarket
      2x Coffee Beans $18.00
      1x Fruit Pack $21.10
      GRAND TOTAL $39:10
      2026-11-21
    `;
    const resColon = parseReceiptText(colonDecimalPos, "2026-11-22");
    expect(resColon.amount).toBe(39.1);
    expect(resColon.merchantOrPayer).toBe("Lucky Supermarket");
    expect(resColon.mathVerified).toBe(true);

    const commaDecimalPos = `
      AEON SUPERMARKET
      TOTAL AMOUNT DUE 39,10 USD
      2026-11-21
    `;
    const resComma = parseReceiptText(commaDecimalPos, "2026-11-22");
    expect(resComma.amount).toBe(39.1);
    expect(resComma.currency).toBe("USD");
  });

  it("Fixture 3: parses a Khmer receipt with Khmer digits, merchant, date, and KHR total", () => {
    const khmerReceipt = `
      ហាងបាយ សុខសាន្ត
      ថ្ងៃទី ២១ ខែ វិច្ឆិកា ឆ្នាំ ២០២៦
      បាយសាច់ជ្រូក ១២,០០០ ៛
      កាហ្វេទឹកកក ១២,៥០០ ៛
      ប្រាក់សរុប: ២៤,៥០០ រៀល
    `;
    const res = parseReceiptText(khmerReceipt, "2026-11-22");
    expect(res.amount).toBe(24500);
    expect(res.currency).toBe("KHR");
    expect(res.date).toBe("2026-11-21");
    expect(res.merchantOrPayer).toContain("ហាងបាយ");
    expect(res.category).toBe("Food");
    expect(res.mathVerified).toBe(true);
  });

  it("Fixture 4: detects blurry or flat images so the scanner asks for a retake instead of guessing", () => {
    const flatBlank = makeSyntheticLumaBuffer(160, 120, false, 0);
    const flatReport = analyzeImageSharpness(flatBlank, 160, 120);
    expect(flatReport.isBlurry).toBe(true);
    expect(flatReport.reason).toBeTruthy();

    const heavyBlur = makeSyntheticLumaBuffer(180, 140, true, 10);
    const blurReport = analyzeImageSharpness(heavyBlur, 180, 140);
    expect(blurReport.isBlurry).toBe(true);
    expect(blurReport.reason?.toLowerCase()).toContain("blurry");

    const crispReceipt = makeSyntheticLumaBuffer(180, 140, true, 0);
    const crispReport = analyzeImageSharpness(crispReceipt, 180, 140);
    expect(crispReport.isBlurry).toBe(false);
  });

  it("validates line-item math, date plausibility, currency range, and decimal normalization", () => {
    expect(normalizeDecimalCandidatesNearCurrency("GRAND TOTAL $39:10")).toBe(
      "GRAND TOTAL $39.10",
    );
    expect(normalizeDecimalCandidatesNearCurrency("Total 39,10 USD")).toBe(
      "Total 39.10 USD",
    );
    expect(normalizeDecimalCandidatesNearCurrency("Total: :7")).toBe(
      "Total: 7",
    );
    expect(
      normalizeDecimalCandidatesNearCurrency("Date : Nov 18, 2026 09:15 PM"),
    ).toBe("Date : Nov 18, 2026 09:15 PM");
    expect(normalizeDecimalCandidatesNearCurrency("Amount: 42,000 KHR")).toBe(
      "Amount: 42,000 KHR",
    );

    const mismatched = validateScannedReceipt(
      {
        amount: 50,
        currency: "USD",
        date: "2026-11-22",
        dateDetected: false,
        merchantOrPayer: "POS TERMINAL #1",
        method: "Debit",
        lineItems: [
          { description: "Coffee", qty: 1, price: 3.5 },
          { description: "Tea", qty: 1, price: 4.0 },
        ],
        confidence: "high",
      },
      "2026-11-22",
    );
    expect(mismatched.lowConfidenceFields).toContain("amount");
    expect(mismatched.lowConfidenceFields).toContain("date");
    expect(mismatched.lowConfidenceFields).toContain("merchant");
    expect(mismatched.confidence).toBe("medium");
    expect(mismatched.validationWarnings.length).toBeGreaterThanOrEqual(2);
  });
});
