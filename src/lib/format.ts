import {
  formatCompactMinorMoney,
  formatMinorMoney,
  toMinorUnits,
} from "./money";
import type { Currency } from "./domain/types";

/* ---------- Format ---------- */
export function money(n: number, cur: Currency = "USD", signed = false) {
  return formatMinorMoney(toMinorUnits(n, cur), cur, { signed });
}

export function compactMoney(n: number, cur: Currency = "USD", signed = false) {
  return formatCompactMinorMoney(toMinorUnits(n, cur), cur, { signed });
}

export const longDate = (d: string) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "—";

export const shortDate = (d: string) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    : "—";

export async function fileToDataUrl(file: File, max = 1200): Promise<string> {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d");
  if (!ctx) {
    URL.revokeObjectURL(url);
    throw new Error("Image processing is unavailable.");
  }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL(
    file.type === "image/png" ? "image/png" : "image/jpeg",
    0.82,
  );
}

/* ---------- Monthly Ledger Grouping & Filtering ---------- */

export interface MonthlyLedgerGroup<T> {
  month: string;
  label: string;
  shortLabel: string;
  rows: T[];
  incomeUSD: number;
  expenseUSD: number;
  netUSD: number;
}

export function formatMonthShort(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  return new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatMonthLong(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  return new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function collectLedgerMonths(
  dates: readonly string[],
  anchorMonth?: string,
): string[] {
  const set = new Set<string>();
  if (anchorMonth && /^\d{4}-\d{2}$/.test(anchorMonth)) {
    set.add(anchorMonth);
  }
  for (const dt of dates) {
    const ym = dt.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function groupLedgerRowsByMonth<T extends { date: string }>(
  rows: readonly T[],
  getInUSD: (row: T) => number,
  getOutUSD: (row: T) => number,
): MonthlyLedgerGroup<T>[] {
  const map = new Map<string, MonthlyLedgerGroup<T>>();
  for (const row of rows) {
    const ym = /^\d{4}-\d{2}/.test(row.date) ? row.date.slice(0, 7) : "unknown";
    let grp = map.get(ym);
    if (!grp) {
      grp = {
        month: ym,
        label: ym === "unknown" ? "Undated" : formatMonthLong(ym),
        shortLabel: ym === "unknown" ? "Undated" : formatMonthShort(ym),
        rows: [],
        incomeUSD: 0,
        expenseUSD: 0,
        netUSD: 0,
      };
      map.set(ym, grp);
    }
    grp.rows.push(row);
    const inn = Math.max(0, getInUSD(row));
    const out = Math.max(0, getOutUSD(row));
    grp.incomeUSD += inn;
    grp.expenseUSD += out;
    grp.netUSD = grp.incomeUSD - grp.expenseUSD;
  }
  return Array.from(map.values()).sort((a, b) =>
    b.month.localeCompare(a.month),
  );
}
