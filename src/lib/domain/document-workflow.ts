import { addDays, today, uid } from "./dates";
import type { DocumentType, Invoice } from "./types";

/**
 * Pure commercial-document rules.
 *
 * Kept outside the store so routes, AI workflows and tests can share the
 * numbering and conversion behavior without importing persistence state.
 */
export function nextInvoiceNo(
  issue: string,
  existing: { no: string }[],
  kind: DocumentType = "Invoice",
): string {
  const prefix =
    {
      Invoice: "RVIN-",
      Quotation: "RVQT-",
      Agreement: "RVAG-",
      "Delivery note": "RVDN-",
    }[kind] + issue.slice(2).replace(/-/g, "");
  const n =
    Math.max(
      0,
      ...existing
        .filter((item) => item.no.startsWith(prefix))
        .map((item) => Number(item.no.slice(prefix.length)) || 0),
    ) + 1;
  return prefix + String(n).padStart(2, "0");
}

export function convertDocument(
  source: Invoice,
  kind: DocumentType,
  existing: Invoice[],
  issue = today(),
  dueDays = 28,
): Invoice {
  return {
    ...source,
    id: uid(),
    kind,
    sourceId: source.id,
    no: nextInvoiceNo(issue, existing, kind),
    issue,
    due: addDays(issue, dueDays),
    sent: false,
    response: "Pending",
    followUp: "",
    followUps: [],
    confirmedBy: "",
    confirmedOn: "",
    clientSignature: "",
    items: source.items.map((item) => ({ ...item, id: uid() })),
    showSchedule: kind !== "Delivery note" && source.showSchedule,
  };
}
