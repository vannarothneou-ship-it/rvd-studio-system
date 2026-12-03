import { describe, expect, it } from "vitest";
import { getDB, type DB } from "@/lib/store";
import { reviewExpenseAttribution } from "./expense-attribution";

function fixture(): DB {
  const base = getDB();
  return {
    ...base,
    clients: [{
      id: "client-1", code: "C-1", name: "Client", type: "SME", industry: "",
      contact: "", email: "", telegram: "", phone: "", source: "Referral",
      status: "Active", notes: "",
    }],
    projects: [
      { id: "p-1", code: "DBG", clientId: "client-1", serviceId: "", name: "Diamond Bay Garden", status: "In production", start: "", due: "", delivered: "", quote: 0 },
      { id: "p-2", code: "CNX", clientId: "client-1", serviceId: "", name: "Connexion", status: "In production", start: "", due: "", delivered: "", quote: 0 },
    ],
    expenses: [
      { id: "e-1", date: "2026-12-01", projectId: "", category: "Printing and production", vendor: "Local printer", description: "DBG event backdrop print", amount: 30, currency: "USD", receipt: "", account: "Studio" },
      { id: "e-2", date: "2026-12-02", projectId: "", category: "Transport", vendor: "", description: "Taxi", amount: 5, currency: "USD", receipt: "", account: "Studio" },
      { id: "e-3", date: "2026-12-02", projectId: "deleted-project", category: "Freelancers", vendor: "Designer", description: "Old project", amount: 50, currency: "USD", receipt: "", account: "Studio" },
      { id: "e-4", date: "2026-12-02", projectId: "", category: "Food", vendor: "", description: "Personal lunch", amount: 4, currency: "USD", receipt: "", account: "Personal" },
    ],
  };
}

describe("expense attribution review", () => {
  it("suggests a project only for a unique exact code/name match", () => {
    const result = reviewExpenseAttribution(fixture());
    expect(result.find((item) => item.expense.id === "e-1")).toMatchObject({
      kind: "unlinked",
      suggestedProjectId: "p-1",
      suggestedProjectName: "Diamond Bay Garden",
    });
  });

  it("keeps unmatched and orphaned expenses visible without guessing", () => {
    const result = reviewExpenseAttribution(fixture());
    expect(result.find((item) => item.expense.id === "e-2")).toMatchObject({
      kind: "unlinked",
      suggestedProjectId: null,
    });
    expect(result.find((item) => item.expense.id === "e-3")).toMatchObject({
      kind: "orphaned-project",
      suggestedProjectId: null,
    });
  });

  it("excludes personal expenses and does not mutate source data", () => {
    const db = fixture();
    const before = JSON.stringify(db);
    const result = reviewExpenseAttribution(db);
    expect(result.some((item) => item.expense.id === "e-4")).toBe(false);
    expect(JSON.stringify(db)).toBe(before);
  });

  it("does not choose when a description matches more than one project", () => {
    const db = fixture();
    db.projects.push({ ...db.projects[0]!, id: "p-3", code: "DBG2", name: "DBG Production" });
    db.expenses[0]!.description = "DBG production for DBG Production";
    const issue = reviewExpenseAttribution(db).find((item) => item.expense.id === "e-1");
    expect(issue?.suggestedProjectId).toBeNull();
    expect(issue?.candidateProjectIds.length).toBeGreaterThan(1);
  });
});
