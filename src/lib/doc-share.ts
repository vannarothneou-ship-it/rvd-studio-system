import { toast } from "sonner";
import {
  documentKind,
  invoiceView,
  money,
  shortDate,
  type Invoice,
} from "@/lib/store";

export type InvoiceView = ReturnType<typeof invoiceView>;
export type ShareableInvoiceView = Pick<
  InvoiceView,
  | "subtotal"
  | "discountAmt"
  | "total"
  | "paid"
  | "balance"
  | "totalUSD"
  | "paidUSD"
  | "balanceUSD"
  | "status"
> &
  Partial<InvoiceView>;

export interface ShareDocumentResult {
  method: "web-share" | "clipboard" | "cancelled";
}

export function buildDocumentShareSummary(
  inv: Invoice,
  clientName: string,
  view: ShareableInvoiceView,
): string {
  const kind = documentKind(inv);
  const lines = [
    `${kind} ${inv.no} — RothVan Design`,
    `Client: ${clientName || "Client"}`,
    `Total: ${money(view.total, inv.currency)}`,
  ];

  if (kind === "Invoice" && view.balance > 0.005) {
    lines.push(`Balance due: ${money(view.balance, inv.currency)}`);
  }
  if (inv.due) {
    lines.push(
      `${kind === "Quotation" ? "Valid until" : "Due"}: ${shortDate(inv.due)}`,
    );
  }
  return lines.join("\n");
}

/**
 * Shares an invoice/quotation/agreement/delivery note using native Web Share API
 * (iPhone Safari share sheet -> AirDrop / Telegram / Files / Messages) with safe
 * clipboard fallback when Web Share is unavailable. Never calls window.alert/window.open.
 */
export async function shareDocument(
  inv: Invoice,
  clientName: string,
  view: ShareableInvoiceView,
): Promise<ShareDocumentResult> {
  const kind = documentKind(inv);
  const title = `${inv.no} · ${kind} — RothVan Design`;
  const text = buildDocumentShareSummary(inv, clientName, view);
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/print/${inv.id}`
      : undefined;

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title,
        text,
        ...(shareUrl ? { url: shareUrl } : {}),
      });
      toast.success("Shared document");
      return { method: "web-share" };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return { method: "cancelled" };
      }
      // Fall through to clipboard copy if share throws on desktop/restricted iframe
    }
  }

  try {
    const payload = shareUrl ? `${text}\n${shareUrl}` : text;
    await navigator.clipboard.writeText(payload);
    toast.success("Document summary & PDF link copied");
    return { method: "clipboard" };
  } catch {
    toast.info(text);
    return { method: "clipboard" };
  }
}
