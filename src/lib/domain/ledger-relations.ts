import type { StudioIncome } from "./types";

export function isLinkedPaymentStudioIncome(
  si: Pick<StudioIncome, "id" | "linkedPaymentId">,
  paymentIds: ReadonlySet<string>,
): boolean {
  if (si.linkedPaymentId && paymentIds.has(si.linkedPaymentId)) return true;
  if (si.id.startsWith("sinc-pay-")) {
    const stripped = si.id.slice("sinc-pay-".length);
    if (paymentIds.has(stripped)) return true;
  }
  return false;
}
