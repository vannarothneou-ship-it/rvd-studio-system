import { describe, expect, it } from "vitest";
import {
  buildKHQRPayload,
  crc16CcittFalse,
  encodeQrMatrix,
  formatKhqrAmount,
  qrMatrixToSvgPath,
} from "./khqr";

describe("NBC Bakong KHQR payload & offline QR encoder", () => {
  it("computes CRC-16/CCITT-FALSE matching EMVCo/CCITT-FALSE standard vector", () => {
    expect(crc16CcittFalse("123456789")).toBe("29B1");
    const sampleBody =
      "00020101021129190015sothen_ban@wing5204599953038405802KH5910Sothen Ban6010Phnom Penh6304";
    expect(crc16CcittFalse(sampleBody)).toMatch(/^[0-9A-F]{4}$/);
  });

  it("formats USD and KHR amounts according to EMVCo rules", () => {
    expect(formatKhqrAmount(0, "USD")).toBeNull();
    expect(formatKhqrAmount(-15, "USD")).toBeNull();
    expect(formatKhqrAmount(250, "USD")).toBe("250");
    expect(formatKhqrAmount(250.5, "USD")).toBe("250.5");
    expect(formatKhqrAmount(250.75, "USD")).toBe("250.75");
    expect(formatKhqrAmount(410000.4, "KHR")).toBe("410000");
  });

  it("builds a valid static KHQR payload when no positive amount is supplied", () => {
    const res = buildKHQRPayload({
      bakongAccountId: "roth_design@aclb",
      merchantName: "RothVan Design",
      merchantCity: "Phnom Penh",
      currency: "USD",
    });

    expect(res.isDynamic).toBe(false);
    expect(res.formattedAmount).toBeNull();
    expect(res.payload).toContain("000201010211");
    expect(res.payload).toContain("29200016roth_design@aclb");
    expect(res.payload).toContain("5303840");
    expect(res.payload).not.toContain("540");
    expect(res.payload.endsWith(`6304${res.crc}`)).toBe(true);
    expect(crc16CcittFalse(res.payload.slice(0, res.payload.length - 4))).toBe(
      res.crc,
    );
  });

  it("builds a valid dynamic USD & KHR KHQR payload with bill number and verified CRC", () => {
    const usd = buildKHQRPayload({
      bakongAccountId: "roth_design@aba",
      merchantName: "RothVan Design",
      merchantCity: "Phnom Penh",
      currency: "USD",
      amount: 1250.5,
      billNumber: "INV-2026-042",
    });
    expect(usd.isDynamic).toBe(true);
    expect(usd.formattedAmount).toBe("1250.5");
    expect(usd.payload).toContain("000201010212");
    expect(usd.payload).toContain("5303840");
    expect(usd.payload).toContain("54061250.5");
    expect(usd.payload).toContain("62160112INV-2026-042");
    expect(crc16CcittFalse(usd.payload.slice(0, usd.payload.length - 4))).toBe(
      usd.crc,
    );

    const khr = buildKHQRPayload({
      bakongAccountId: "roth_design@aba",
      merchantName: "RothVan Design",
      currency: "KHR",
      amount: 400000,
    });
    expect(khr.isDynamic).toBe(true);
    expect(khr.payload).toContain("5303116");
    expect(khr.payload).toContain("5406400000");
    expect(crc16CcittFalse(khr.payload.slice(0, khr.payload.length - 4))).toBe(
      khr.crc,
    );
  });

  it("throws when bakongAccountId is empty", () => {
    expect(() =>
      buildKHQRPayload({
        bakongAccountId: "   ",
        merchantName: "RothVan Design",
      }),
    ).toThrow(/Bakong Account ID/i);
  });

  it("encodes KHQR payloads into a square QR matrix with valid finder patterns and SVG path", () => {
    const { payload } = buildKHQRPayload({
      bakongAccountId: "roth_design@aba",
      merchantName: "RothVan Design",
      merchantCity: "Phnom Penh",
      currency: "USD",
      amount: 450,
      billNumber: "INV-2026-009",
    });

    const matrix = encodeQrMatrix(payload);
    expect(matrix.version).toBeGreaterThanOrEqual(4);
    expect(matrix.size).toBe(17 + 4 * matrix.version);
    expect(matrix.modules.length).toBe(matrix.size);

    // Top-left finder outer border + center 3x3 dark block
    expect(matrix.modules[0]?.[0]).toBe(true);
    expect(matrix.modules[0]?.[6]).toBe(true);
    expect(matrix.modules[6]?.[0]).toBe(true);
    expect(matrix.modules[3]?.[3]).toBe(true);
    expect(matrix.modules[1]?.[1]).toBe(false);

    // Dark module always fixed at (4*version + 9, 8)
    expect(matrix.modules[4 * matrix.version + 9]?.[8]).toBe(true);

    // Format information Copy A & Copy B must match bit-for-bit
    const copyA = [
      matrix.modules[8]?.[0],
      matrix.modules[8]?.[1],
      matrix.modules[8]?.[2],
      matrix.modules[8]?.[3],
      matrix.modules[8]?.[4],
      matrix.modules[8]?.[5],
      matrix.modules[8]?.[7],
      matrix.modules[8]?.[8],
      matrix.modules[7]?.[8],
      matrix.modules[5]?.[8],
      matrix.modules[4]?.[8],
      matrix.modules[3]?.[8],
      matrix.modules[2]?.[8],
      matrix.modules[1]?.[8],
      matrix.modules[0]?.[8],
    ];
    const copyB = [
      ...Array.from(
        { length: 7 },
        (_, i) => matrix.modules[matrix.size - 1 - i]?.[8],
      ),
      ...Array.from(
        { length: 8 },
        (_, i) => matrix.modules[8]?.[matrix.size - 8 + i],
      ),
    ];
    expect(copyA).toEqual(copyB);

    const path = qrMatrixToSvgPath(matrix);
    expect(path.startsWith("M")).toBe(true);
    expect(path).toContain("h1v1h-1z");
  });
});
