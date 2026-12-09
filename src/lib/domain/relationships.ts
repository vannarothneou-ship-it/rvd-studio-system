/**
 * Pure relationship rules shared by the studio domain.
 *
 * These helpers intentionally operate on the existing DB shape and preserve
 * the current deletion-blocker messages so routes and stored data remain
 * backward-compatible.
 */
import type { DB } from "./types";

export function clientDeleteBlocker(db: DB, clientId: string): string | null {
  if (db.projects.some((project) => project.clientId === clientId)) {
    return "This client has linked projects. Keep the client record to preserve project history.";
  }
  if (db.invoices.some((document) => document.clientId === clientId)) {
    return "This client has linked documents. Keep the client record to preserve billing history.";
  }
  return null;
}

export function projectDeleteBlocker(db: DB, projectId: string): string | null {
  if (db.invoices.some((document) => document.projectId === projectId)) {
    return "This project has linked quotations, agreements, invoices or delivery notes. Keep it to preserve document history.";
  }
  if (db.expenses.some((expense) => expense.projectId === projectId)) {
    return "This project has linked expenses. Keep it to preserve financial history.";
  }
  if (db.studioIncome?.some((income) => income.projectId === projectId)) {
    return "This project has linked Studio Income. Keep it to preserve financial history.";
  }
  if (db.events?.some((event) => event.projectId === projectId)) {
    return "This project has linked calendar events. Reassign or remove them before deleting the project.";
  }
  if (db.notes?.some((note) => note.linkedProjectId === projectId)) {
    return "This project has linked notes. Reassign or remove them before deleting the project.";
  }
  return null;
}

export function serviceDeleteBlocker(
  db: Pick<DB, "projects" | "invoices">,
  serviceId: string,
): string | null {
  if (db.projects.some((project) => project.serviceId === serviceId)) {
    return "This service is linked to a project. Change the project's service before deleting it.";
  }
  if (
    db.invoices.some((document) =>
      document.items.some((item) => item.serviceId === serviceId),
    )
  ) {
    return "This service appears on a commercial document. Keep it to preserve document history.";
  }
  return null;
}

export function invoiceDeleteBlocker(db: DB, invoiceId: string): string | null {
  const count = db.payments.filter(
    (payment) => payment.invoiceId === invoiceId,
  ).length;
  const hasLinkedIncome = db.studioIncome?.some(
    (income) => income.invoiceId === invoiceId,
  ) ?? false;
  if (count === 0 && !hasLinkedIncome) return null;

  const document = db.invoices.find((item) => item.id === invoiceId);
  const kind = (document?.kind ?? "Invoice").toLowerCase();
  if (count === 0) {
    return `This ${kind} has linked Studio Income. Reassign or remove the income record before deleting the document.`;
  }
  const plural = count === 1 ? "" : "s";
  return `This ${kind} has ${count} recorded payment${plural}. Remove the payment${plural} first before deleting it.`;
}
