/**
 * National Bank of Cambodia (NBC) / Bakong EMVCo KHQR payload builder
 * + zero-dependency offline QR Code matrix encoder (ISO/IEC 18004 Byte mode, ECC-M).
 */

export type KHQRCurrency = "USD" | "KHR";

export interface KHQRPayloadInput {
  bakongAccountId: string;
  merchantName: string;
  merchantCity?: string | undefined;
  currency?: KHQRCurrency | undefined;
  /** Positive amount puts KHQR into dynamic mode (tag 01 = "12") with tag 54. */
  amount?: number | undefined;
  billNumber?: string | undefined;
  storeLabel?: string | undefined;
  acquiringBank?: string | undefined;
  accountInfo?: string | undefined;
}

export interface KHQRBuildResult {
  payload: string;
  isDynamic: boolean;
  currency: KHQRCurrency;
  formattedAmount: string | null;
  crc: string;
  md5: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function tlv(tag: string, value: string): string {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes > 99) {
    throw new Error(`KHQR tag ${tag} exceeds 99 bytes (${bytes}).`);
  }
  return `${tag}${pad2(bytes)}${value}`;
}

function sanitizeAscii(raw: string, maxLen: number, fallback: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF, no final XOR).
 * Verified against NBC KHQR test vector:
 * 00020101021129190015sothen_ban@wing520459995802KH5910Sothen Ban6010Phnom Penh6304 -> 0D95
 */
export function crc16CcittFalse(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function formatKhqrAmount(
  amount: number,
  currency: KHQRCurrency,
): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (currency === "KHR") {
    const whole = Math.round(amount);
    return whole > 0 ? String(whole) : null;
  }
  const cents = Math.round(amount * 100);
  if (cents <= 0) return null;
  const fixed = (cents / 100).toFixed(2);
  return fixed.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

export function buildKHQRPayload(input: KHQRPayloadInput): KHQRBuildResult {
  const accountId = sanitizeAscii(input.bakongAccountId, 32, "");
  if (!accountId) {
    throw new Error("Bakong Account ID is required to generate KHQR.");
  }

  const currency: KHQRCurrency = input.currency === "KHR" ? "KHR" : "USD";
  const formattedAmount =
    input.amount !== undefined
      ? formatKhqrAmount(input.amount, currency)
      : null;
  const isDynamic = formattedAmount !== null;

  const merchantAccountSubTags = [tlv("00", accountId)];
  const accountInfo = input.accountInfo
    ? sanitizeAscii(input.accountInfo, 32, "")
    : "";
  if (accountInfo) {
    merchantAccountSubTags.push(tlv("01", accountInfo));
  }
  const acquiringBank = input.acquiringBank
    ? sanitizeAscii(input.acquiringBank, 32, "")
    : "";
  if (acquiringBank) {
    merchantAccountSubTags.push(tlv("02", acquiringBank));
  }

  const parts: string[] = [
    tlv("00", "01"),
    tlv("01", isDynamic ? "12" : "11"),
    tlv("29", merchantAccountSubTags.join("")),
    tlv("52", "5999"),
  ];

  // ISO 4217 numeric currency code: 840 = USD, 116 = KHR
  parts.push(tlv("53", currency === "KHR" ? "116" : "840"));

  if (formattedAmount !== null) {
    parts.push(tlv("54", formattedAmount));
  }

  parts.push(tlv("58", "KH"));
  parts.push(
    tlv("59", sanitizeAscii(input.merchantName, 25, "RothVan Design")),
  );
  parts.push(
    tlv(
      "60",
      sanitizeAscii(input.merchantCity ?? "Phnom Penh", 15, "Phnom Penh"),
    ),
  );

  const additionalSubTags: string[] = [];
  const billNo = input.billNumber
    ? sanitizeAscii(input.billNumber, 25, "")
    : "";
  if (billNo) {
    additionalSubTags.push(tlv("01", billNo));
  }
  const storeLabel = input.storeLabel
    ? sanitizeAscii(input.storeLabel, 25, "")
    : "";
  if (storeLabel) {
    additionalSubTags.push(tlv("03", storeLabel));
  }
  if (additionalSubTags.length > 0) {
    parts.push(tlv("62", additionalSubTags.join("")));
  }

  const bodyWithCrcPrefix = `${parts.join("")}6304`;
  const crc = crc16CcittFalse(bodyWithCrcPrefix);
  const payload = `${bodyWithCrcPrefix}${crc}`;

  return {
    payload,
    isDynamic,
    currency,
    formattedAmount,
    crc,
    md5: khqrMd5(payload),
  };
}

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5,
  9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11,
  16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15,
  21,
] as const;

const MD5_K = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000),
);

function rotl32(x: number, n: number): number {
  return (x << n) | (x >>> (32 - n));
}

function toLeHex(word: number): string {
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Pure-TS RFC 1321 MD5 digest (lowercase 32-char hex) for client & edge runtime
 * Bakong KHQR MD5 transaction verification.
 */
export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i++) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }

      const m = view.getUint32(offset + g * 4, true);
      const sum = (a + f + (MD5_K[i] ?? 0) + m) | 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotl32(sum, MD5_SHIFTS[i] ?? 0)) | 0;
    }

    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  return `${toLeHex(a0)}${toLeHex(b0)}${toLeHex(c0)}${toLeHex(d0)}`;
}

export function khqrMd5(payload: string): string {
  const trimmed = payload.trim();
  if (!trimmed) return "";
  return md5Hex(trimmed);
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function buildBakongDeeplink(params: {
  payload: string;
  callbackUrl?: string | undefined;
  appName?: string | undefined;
  appIconUrl?: string | undefined;
}): string {
  const qr = params.payload.trim();
  if (!qr) {
    throw new Error("KHQR payload is required to build a Bakong deeplink.");
  }
  const url = new URL("https://bakong.nbc.gov.kh/en/qr");
  url.searchParams.set("qr", qr);
  const cb = sanitizeHttpUrl(params.callbackUrl);
  if (cb) url.searchParams.set("callback", cb);
  const name = params.appName?.trim().slice(0, 40);
  if (name) url.searchParams.set("appName", name);
  const icon = sanitizeHttpUrl(params.appIconUrl);
  if (icon) url.searchParams.set("appIconUrl", icon);
  return url.toString();
}

// ---------------------------------------------------------------------------
// Offline QR Code Encoder (ISO/IEC 18004 Byte mode, ECC Level M, Versions 1-10)
// ---------------------------------------------------------------------------

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  blocks: { count: number; dataCw: number; ecCw: number }[];
  alignPositions: number[];
}

const QR_VERSIONS_M: QrVersionSpec[] = [
  {
    version: 1,
    size: 21,
    dataCodewords: 16,
    blocks: [{ count: 1, dataCw: 16, ecCw: 10 }],
    alignPositions: [],
  },
  {
    version: 2,
    size: 25,
    dataCodewords: 28,
    blocks: [{ count: 1, dataCw: 28, ecCw: 16 }],
    alignPositions: [6, 18],
  },
  {
    version: 3,
    size: 29,
    dataCodewords: 44,
    blocks: [{ count: 1, dataCw: 44, ecCw: 26 }],
    alignPositions: [6, 22],
  },
  {
    version: 4,
    size: 33,
    dataCodewords: 64,
    blocks: [{ count: 2, dataCw: 32, ecCw: 18 }],
    alignPositions: [6, 26],
  },
  {
    version: 5,
    size: 37,
    dataCodewords: 86,
    blocks: [{ count: 2, dataCw: 43, ecCw: 24 }],
    alignPositions: [6, 30],
  },
  {
    version: 6,
    size: 41,
    dataCodewords: 108,
    blocks: [{ count: 4, dataCw: 27, ecCw: 16 }],
    alignPositions: [6, 34],
  },
  {
    version: 7,
    size: 45,
    dataCodewords: 124,
    blocks: [{ count: 4, dataCw: 31, ecCw: 18 }],
    alignPositions: [6, 22, 38],
  },
  {
    version: 8,
    size: 49,
    dataCodewords: 154,
    blocks: [
      { count: 2, dataCw: 38, ecCw: 22 },
      { count: 2, dataCw: 39, ecCw: 22 },
    ],
    alignPositions: [6, 24, 42],
  },
  {
    version: 9,
    size: 53,
    dataCodewords: 182,
    blocks: [
      { count: 3, dataCw: 36, ecCw: 22 },
      { count: 2, dataCw: 37, ecCw: 22 },
    ],
    alignPositions: [6, 26, 46],
  },
  {
    version: 10,
    size: 57,
    dataCodewords: 216,
    blocks: [
      { count: 4, dataCw: 43, ecCw: 26 },
      { count: 1, dataCw: 44, ecCw: 26 },
    ],
    alignPositions: [6, 28, 50],
  },
];

// GF(256) log/antilog tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[((GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)) % 255] ?? 0;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ (poly[j] ?? 0);
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i] ?? 0;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] = (res[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, coef);
      }
    }
  }
  return res.slice(data.length);
}

function encodeFormatBits(maskId: number): number {
  // ECC level M = 0b00
  const data = (0b00 << 3) | (maskId & 0b111);
  let rem = data << 10;
  const gen = 0x537;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= gen << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function encodeVersionBits(version: number): number {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let bit = 17; bit >= 12; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= gen << (bit - 12);
    }
  }
  return (version << 12) | rem;
}

function maskPredicate(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function scoreMask(grid: Uint8Array[], size: number): number {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < size; r++) {
    let runColor = grid[r]?.[0] ?? 0;
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const val = grid[r]?.[c] ?? 0;
      if (val === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = grid[0]?.[c] ?? 0;
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const val = grid[r]?.[c] ?? 0;
      if (val === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r]?.[c] ?? 0;
      if (
        (grid[r]?.[c + 1] ?? 0) === v &&
        (grid[r + 1]?.[c] ?? 0) === v &&
        (grid[r + 1]?.[c + 1] ?? 0) === v
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: 1:1:3:1:1 finder-like patterns
  const matchPattern = (arr: number[], i: number) =>
    arr[i] === 1 &&
    arr[i + 1] === 0 &&
    arr[i + 2] === 1 &&
    arr[i + 3] === 1 &&
    arr[i + 4] === 1 &&
    arr[i + 5] === 0 &&
    arr[i + 6] === 1;
  const has4Light = (arr: number[], start: number, end: number) => {
    for (let k = start; k < end; k++) {
      if (arr[k] !== 0) return false;
    }
    return true;
  };
  for (let r = 0; r < size; r++) {
    const row = Array.from(grid[r] ?? []);
    for (let c = 0; c <= size - 7; c++) {
      if (
        matchPattern(row, c) &&
        ((c >= 4 && has4Light(row, c - 4, c)) ||
          (c + 11 <= size && has4Light(row, c + 7, c + 11)))
      ) {
        penalty += 40;
      }
    }
  }
  for (let c = 0; c < size; c++) {
    const col: number[] = [];
    for (let r = 0; r < size; r++) col.push(grid[r]?.[c] ?? 0);
    for (let r = 0; r <= size - 7; r++) {
      if (
        matchPattern(col, r) &&
        ((r >= 4 && has4Light(col, r - 4, r)) ||
          (r + 11 <= size && has4Light(col, r + 7, r + 11)))
      ) {
        penalty += 40;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r]?.[c] === 1) dark++;
    }
  }
  const pct = (dark * 100) / (size * size);
  const k5 = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k5 * 10;

  return penalty;
}

export interface QRMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string): QRMatrix {
  const bytes = new TextEncoder().encode(text);

  let spec: QrVersionSpec | undefined;
  for (const candidate of QR_VERSIONS_M) {
    const countBits = candidate.version <= 9 ? 8 : 16;
    const totalBitsNeeded = 4 + countBits + bytes.length * 8;
    if (totalBitsNeeded <= candidate.dataCodewords * 8) {
      spec = candidate;
      break;
    }
  }
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes).`);
  }

  // Build data bit stream
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byteVal = 0;
    for (let b = 0; b < 8; b++) {
      byteVal = (byteVal << 1) | (bits[i * 8 + b] ?? 0);
    }
    dataCw[i] = byteVal;
  }
  let padToggle = 0;
  for (let i = bits.length / 8; i < spec.dataCodewords; i++) {
    dataCw[i] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  // Split into RS blocks and interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const group of spec.blocks) {
    for (let i = 0; i < group.count; i++) {
      const slice = dataCw.slice(offset, offset + group.dataCw);
      offset += group.dataCw;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, group.ecCw));
    }
  }

  const finalCodewords: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const b of dataBlocks) {
      const val = b[i];
      if (val !== undefined) finalCodewords.push(val);
    }
  }
  const maxEcLen = Math.max(...ecBlocks.map((b) => b.length));
  for (let i = 0; i < maxEcLen; i++) {
    for (const b of ecBlocks) {
      const val = b[i];
      if (val !== undefined) finalCodewords.push(val);
    }
  }

  // Allocate matrix & function-module mask
  const size = spec.size;
  const base = Array.from({ length: size }, () => new Uint8Array(size));
  const isFn = Array.from({ length: size }, () => new Uint8Array(size));

  const setFn = (r: number, c: number, dark: boolean) => {
    const row = base[r];
    const fnRow = isFn[r];
    if (row && fnRow) {
      row[c] = dark ? 1 : 0;
      fnRow[c] = 1;
    }
  };

  // Finder patterns + 1-module separators
  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const onBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const dark =
          !onBorder &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFn(6, i, dark);
    setFn(i, 6, dark);
  }

  // Dark module
  setFn(4 * spec.version + 9, 8, true);

  // Alignment patterns
  for (const ar of spec.alignPositions) {
    for (const ac of spec.alignPositions) {
      if (isFn[ar]?.[ac] === 1) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark =
            Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFn(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (isFn[8]?.[i] === 0) setFn(8, i, false);
    if (isFn[i]?.[8] === 0) setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFn(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFn(size - 1 - i, 8, false);
  }

  // Version info for V7+
  if (spec.version >= 7) {
    const vBits = encodeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }

  // Place data bits in zig-zag columns
  const allBits: number[] = [];
  for (const cw of finalCodewords) {
    for (let b = 7; b >= 0; b--) {
      allBits.push((cw >> b) & 1);
    }
  }
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFn[r]?.[c] === 0) {
          const bit = allBits[bitIdx] ?? 0;
          bitIdx++;
          const row = base[r];
          if (row) row[c] = bit;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and keep lowest penalty
  let bestGrid = base;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let maskId = 0; maskId < 8; maskId++) {
    const candidate = base.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (isFn[r]?.[c] === 0 && maskPredicate(maskId, r, c)) {
          const row = candidate[r];
          if (row) row[c] = (row[c] ?? 0) ^ 1;
        }
      }
    }

    const fmt = encodeFormatBits(maskId);
    for (let i = 0; i < 15; i++) {
      const dark = ((fmt >> i) & 1) === 1 ? 1 : 0;

      // Copy A: around top-left finder
      if (i < 6) {
        candidate[8]![i] = dark;
      } else if (i === 6) {
        candidate[8]![7] = dark;
      } else if (i === 7) {
        candidate[8]![8] = dark;
      } else if (i === 8) {
        candidate[7]![8] = dark;
      } else {
        candidate[14 - i]![8] = dark;
      }

      // Copy B: bottom-left vertical (0..6) & top-right horizontal (7..14)
      if (i < 7) {
        candidate[size - 1 - i]![8] = dark;
      } else {
        candidate[8]![size - 15 + i] = dark;
      }
    }

    const score = scoreMask(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  return {
    version: spec.version,
    size,
    modules: bestGrid.map((row) => Array.from(row, (v) => v === 1)),
  };
}

export function qrMatrixToSvgPath(matrix: QRMatrix): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r++) {
    const row = matrix.modules[r];
    if (!row) continue;
    for (let c = 0; c < matrix.size; c++) {
      if (row[c]) {
        parts.push(`M${c} ${r}h1v1h-1z`);
      }
    }
  }
  return parts.join("");
}
