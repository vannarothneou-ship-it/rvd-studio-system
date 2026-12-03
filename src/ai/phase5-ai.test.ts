import { describe, expect, it } from "vitest";
import { getDB, type DB } from "@/lib/store";
import { applyQuickAddProposal, parseNaturalQuickAdd } from "./quick-add";
import {
  askDataLocal,
  buildReadOnlyToolBundle,
  executeAiReadTool,
} from "./tools";
import {
  buildDailyBrief,
  buildLocalDraft,
  buildWeeklyReview,
  computeSmartSuggestions,
} from "./brief-and-suggestions";
import { handleAiRequest, QUICK_ADD_TOOL_DECLARATIONS } from "./server";

function makePhase5Db(): DB {
  const base = getDB();
  return {
    ...base,
    clients: [
      {
        id: "c-som",
        code: "CLI-01",
        name: "Somerset Phnom Penh",
        type: "Hospitality",
        industry: "Serviced Residence",
        contact: "Dara",
        email: "somerset@example.com",
        telegram: "@somerset",
        phone: "012888999",
        source: "Referral",
        status: "Active",
        notes: "",
      },
    ],
    projects: [
      {
        id: "p-som",
        code: "PRJ-01",
        name: "Somerset Wayfinding Signage",
        clientId: "c-som",
        serviceId: "",
        status: "In production",
        start: "2026-11-01",
        due: "2026-12-05",
        delivered: "",
        quote: 2400,
        notes: "",
      },
    ],
    invoices: [
      {
        id: "inv-overdue",
        no: "INV-2026-001",
        kind: "Invoice",
        sent: true,
        showSchedule: true,
        includeTerms: true,
        includeRates: false,
        clientId: "c-som",
        projectId: "p-som",
        issue: "2026-10-15",
        due: "2026-11-10",
        currency: "USD",
        discount: 0,
        notes: "",
        items: [
          {
            id: "it-1",
            description: "Signage concept phase",
            scope: "",
            timeline: "",
            qty: 1,
            price: 1200,
          },
        ],
        images: [],
      },
      {
        id: "quo-accepted",
        no: "QUO-2026-002",
        kind: "Quotation",
        sent: true,
        showSchedule: false,
        includeTerms: true,
        includeRates: false,
        clientId: "c-som",
        projectId: "p-som",
        issue: "2026-11-20",
        due: "2026-12-04",
        currency: "USD",
        discount: 0,
        notes: "",
        response: "Accepted",
        items: [
          {
            id: "it-2",
            description: "Wayfinding fabrication guide",
            scope: "",
            timeline: "",
            qty: 1,
            price: 900,
          },
        ],
        images: [],
      },
    ],
    payments: [
      {
        id: "pay-1",
        invoiceId: "inv-overdue",
        date: "2026-11-23",
        amount: 500,
        currency: "USD",
        method: "Bank transfer",
        reference: "Deposit",
      },
    ],
    personalIncome: [
      {
        id: "inc-1",
        date: "2026-11-01",
        source: "Salary",
        accountMethod: "Debit",
        description: "Monthly salary",
        amount: 2000,
        currency: "USD",
      },
    ],
    studioIncome: [],
    expenses: [
      {
        id: "exp-1",
        date: "2026-11-25",
        projectId: "",
        category: "Food",
        vendor: "Debit",
        description: "Coffee",
        amount: 4.5,
        currency: "USD",
        receipt: "",
        account: "Personal",
      },
      {
        id: "exp-2",
        date: "2026-11-24",
        projectId: "p-som",
        category: "Printing & Production",
        vendor: "Debit",
        description: "Test vinyl print",
        amount: 45,
        currency: "USD",
        receipt: "",
        account: "Studio",
      },
    ],
    reminders: [
      {
        id: "rem-odo-existing",
        title: "Prius oil check",
        date: "2026-12-01",
        category: "car-odo",
        repeatYearly: false,
        recurrence: "none",
        notifyDaysBefore: 7,
        odoKm: 155000,
        currentOdoKm: 154600,
        notes: "",
      },
    ],
    events: [],
    workTasks: [
      {
        id: "wt-1",
        code: "WRK-01",
        projectName: "DBG",
        company: "DBG",
        designType: "Social Media",
        artworkCount: 3,
        title: "Holiday promo carousel",
        dueDate: "2026-11-27",
        completedDate: "",
        status: "Design",
        notes: "",
        media: [],
      },
    ],
  };
}

describe("Phase 5 AI Quick Add confirm cards (4 Part B examples + Undo)", () => {
  const refDate = "2026-11-27";

  it("1) parses 'lunch $6.50' into an expense confirm card and supports confirm + undo", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd("lunch $6.50", db, refDate);
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("expense");
    if (proposal?.kind !== "expense") return;
    expect(proposal.data.amount).toBe(6.5);
    expect(proposal.data.currency).toBe("USD");
    expect(proposal.data.category).toBe("Food");
    expect(proposal.data.account).toBe("Personal");

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect(applied.nextDb.expenses.length).toBe(db.expenses.length + 1);
    expect(applied.nextDb.expenses[0]?.amount).toBe(6.5);

    const undone = applied.undo(applied.nextDb);
    expect(undone.expenses.length).toBe(db.expenses.length);
  });

  it("2) parses 'Somerset invoice $1200' into a matched-client invoice confirm card and supports confirm + undo", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd(
      "Somerset invoice $1200",
      db,
      refDate,
    );
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("invoice");
    if (proposal?.kind !== "invoice") return;
    expect(proposal.data.docKind).toBe("Invoice");
    expect(proposal.data.clientId).toBe("c-som");
    expect(proposal.data.clientName).toBe("Somerset Phnom Penh");
    expect(proposal.data.isNewClient).toBe(false);
    expect(proposal.data.projectId).toBe("p-som");
    expect(proposal.data.amount).toBe(1200);
    expect(proposal.data.currency).toBe("USD");

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect(applied.nextDb.invoices.length).toBe(db.invoices.length + 1);
    expect(applied.nextDb.invoices.at(-1)?.items[0]?.price).toBe(1200);
    expect(applied.navigateTo?.to).toBe("/invoices/$id");

    const undone = applied.undo(applied.nextDb);
    expect(undone.invoices.length).toBe(db.invoices.length);
  });

  it("rolls back auto-created client on Undo when drafting an invoice for a new client", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd("Rosewood invoice $850", db, refDate);
    expect(proposal?.kind).toBe("invoice");
    if (proposal?.kind !== "invoice") return;
    expect(proposal.data.isNewClient).toBe(true);

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect(applied.nextDb.clients.length).toBe(db.clients.length + 1);
    expect(applied.nextDb.invoices.length).toBe(db.invoices.length + 1);

    const undone = applied.undo(applied.nextDb);
    expect(undone.clients.length).toBe(db.clients.length);
    expect(undone.invoices.length).toBe(db.invoices.length);
  });

  it("3) parses 'car service ODO 155000km' into a car-odo reminder confirm card (not money)", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd(
      "car service ODO 155000km",
      db,
      refDate,
    );
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("reminder");
    if (proposal?.kind !== "reminder") return;
    expect(proposal.data.category).toBe("car-odo");
    expect(proposal.data.odoKm).toBe(155000);
    expect(proposal.data.currentOdoKm).toBe(154600);

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect((applied.nextDb.reminders ?? []).length).toBe(
      (db.reminders ?? []).length + 1,
    );
    const undone = applied.undo(applied.nextDb);
    expect((undone.reminders ?? []).length).toBe((db.reminders ?? []).length);
  });

  it("4) parses 'Mom birthday Dec 12' into a yearly birthday reminder confirm card", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd("Mom birthday Dec 12", db, refDate);
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("reminder");
    if (proposal?.kind !== "reminder") return;
    expect(proposal.data.category).toBe("birthday");
    expect(proposal.data.recurrence).toBe("yearly");
    expect(proposal.data.date).toBe("2026-12-12");
    expect(proposal.data.title.toLowerCase()).toContain("mom");

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect((applied.nextDb.reminders ?? []).length).toBe(
      (db.reminders ?? []).length + 1,
    );
    const undone = applied.undo(applied.nextDb);
    expect((undone.reminders ?? []).length).toBe((db.reminders ?? []).length);
  });

  it("5) parses 'convert QUO-2026-002 to invoice' into a convert-doc confirm card with Undo", () => {
    const db = makePhase5Db();
    const proposal = parseNaturalQuickAdd(
      "convert QUO-2026-002 to invoice",
      db,
      refDate,
    );
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("convert-doc");
    if (proposal?.kind !== "convert-doc") return;
    expect(proposal.data.sourceDocNo).toBe("QUO-2026-002");
    expect(proposal.data.targetKind).toBe("Invoice");
    expect(proposal.data.amount).toBe(900);

    const applied = applyQuickAddProposal(db, proposal, refDate);
    expect(applied.nextDb.invoices.length).toBe(db.invoices.length + 1);
    expect(applied.nextDb.invoices.at(-1)?.sourceId).toBe("quo-accepted");
    expect(applied.navigateTo?.to).toBe("/invoices/$id");

    const undone = applied.undo(applied.nextDb);
    expect(undone.invoices.length).toBe(db.invoices.length);
  });
});

describe("Phase 5 Read-only query tools, Briefs, Suggestions & Drafts", () => {
  const refDate = "2026-11-27";

  it("executes read-only tools deterministically and answers askDataLocal", () => {
    const db = makePhase5Db();
    const overdue = executeAiReadTool(db, "list_overdue_invoices", {}, refDate);
    expect(overdue.data["overdueCount"]).toBe(1);
    expect(overdue.data["overdueARUSD"]).toBe(700);

    const clientLookup = executeAiReadTool(
      db,
      "lookup_client_summary",
      { query: "Somerset" },
      refDate,
    );
    const matches = clientLookup.data["matches"] as {
      owedUSD: number;
      billedUSD: number;
    }[];
    expect(matches[0]?.billedUSD).toBe(1200);
    expect(matches[0]?.owedUSD).toBe(700);

    const bundle = buildReadOnlyToolBundle(
      db,
      "What overdue invoices?",
      refDate,
    );
    expect(bundle.list_overdue_invoices["overdueCount"]).toBe(1);

    const ans = askDataLocal(db, "Which invoices are overdue?", refDate);
    expect(ans.source).toBe("local");
    expect(ans.toolsUsed).toContain("list_overdue_invoices");
    expect(ans.answer.length).toBeGreaterThan(10);

    const projSummary = executeAiReadTool(
      db,
      "summarize_project",
      { query: "Somerset" },
      refDate,
    );
    expect(projSummary.data["found"]).toBe(true);
    expect(projSummary.data["billedUSD"]).toBe(1200);
    expect(projSummary.data["paidUSD"]).toBe(500);
    expect(projSummary.data["unpaidUSD"]).toBe(700);
    expect(projSummary.data["expenseUSD"]).toBe(45);
    expect(projSummary.data["profitUSD"]).toBe(1155);

    const projAsk = askDataLocal(
      db,
      "Summarize Somerset Wayfinding Signage project",
      refDate,
    );
    expect(projAsk.toolsUsed).toContain("summarize_project");
    expect(projAsk.answer).toContain("Somerset Wayfinding Signage");
    expect(projAsk.answer).toContain("margin");

    const declaredNames = QUICK_ADD_TOOL_DECLARATIONS.map((d) => d.name);
    expect(declaredNames).toEqual(
      expect.arrayContaining([
        "createTransaction",
        "createTask",
        "createReminder",
        "createInvoice",
        "convertDocument",
        "createCalendarEvent",
      ]),
    );
  });

  it("builds Daily Brief, Weekly Review, Smart Suggestions, and Draft templates", () => {
    const db = makePhase5Db();
    const daily = buildDailyBrief(db, refDate);
    expect(daily.metrics.overdueInvoiceCount).toBe(1);
    expect(daily.metrics.overdueARUSD).toBe(700);
    expect(daily.priorities.length).toBeGreaterThan(0);

    const weekly = buildWeeklyReview(db, refDate);
    expect(weekly.metrics.collectedUSD).toBe(500);
    expect(weekly.metrics.studioSpendUSD).toBe(45);
    expect(weekly.metrics.personalSpendUSD).toBe(4.5);

    const suggestions = computeSmartSuggestions(db, refDate);
    expect(suggestions.some((s) => s.id.startsWith("sug-conv-"))).toBe(true);
    expect(suggestions.some((s) => s.id === "sug-overdue")).toBe(true);

    const noteDraft = buildLocalDraft(
      {
        kind: "invoice-notes",
        docNo: "INV-2026-001",
        clientName: "Somerset Phnom Penh",
        amountFormatted: "$700",
        dueDate: "2026-11-30",
      },
      db,
      refDate,
    );
    expect(noteDraft.text).toContain("INV-2026-001");
    expect(noteDraft.text).toContain("$700");

    const clauses = buildLocalDraft(
      {
        kind: "agreement-clauses",
        clientName: "Somerset Phnom Penh",
        projectName: "Wayfinding",
      },
      db,
      refDate,
    );
    expect(clauses.text).toContain("Somerset Phnom Penh");
    expect(clauses.text).toContain("Wayfinding");
  });
});

describe("Phase 5 /api/ai security & request validation", () => {
  it("rejects non-POST methods with 405", async () => {
    const res = await handleAiRequest(
      new Request("https://example.test/api/ai", { method: "GET" }),
    );
    expect(res.status).toBe(405);
  });

  it("rejects mismatched Origin header with 403", async () => {
    const res = await handleAiRequest(
      new Request("https://example.test/api/ai", {
        method: "POST",
        headers: {
          host: "example.test",
          origin: "https://evil.attacker.invalid",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "quick-add",
          prompt: "lunch $5",
          refDate: "2026-11-27",
        }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects non-JSON Content-Type with 415", async () => {
    const res = await handleAiRequest(
      new Request("https://example.test/api/ai", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "text/plain",
        },
        body: "hello",
      }),
    );
    expect(res.status).toBe(415);
  });

  it("rejects invalid JSON or schema with 400", async () => {
    const res = await handleAiRequest(
      new Request("https://example.test/api/ai", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ mode: "unknown-mode" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns explicit 503 without mocking Gemini when GEMINI_API_KEY is unset", async () => {
    const res = await handleAiRequest(
      new Request("https://example.test/api/ai", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "quick-add",
          prompt: "lunch $6.50",
          refDate: "2026-11-27",
        }),
      }),
      { GEMINI_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "" },
    );
    expect(res.status).toBe(503);
    const json = (await res.json()) as { error: string; parsed?: unknown };
    expect(json.parsed).toBeUndefined();
    expect(json.error).toContain("not configured");
    expect(json.error).not.toContain("AIza");
  });
});
