export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const today = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
export const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
export function trailingMonths(n: number, anchorMonth?: string): string[] {
  const out: string[] = [];
  const ref =
    anchorMonth && /^\d{4}-\d{2}$/.test(anchorMonth)
      ? anchorMonth
      : today().slice(0, 7);
  const [y, m] = ref.split("-").map(Number);
  const baseY = y || new Date().getUTCFullYear();
  const baseM = (m || new Date().getUTCMonth() + 1) - 1;
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(baseY, baseM - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}
