import { describe, expect, it, vi } from "vitest";
import { agreementPages } from "@/components/rv/AgreementDoc";
import { moveBentoItem, packBentoItems } from "@/components/rv/BentoGrid";
import {
  insertCaseStudyBlockAt,
  reorderCaseStudyBlocks,
} from "@/components/rv/CaseStudyBuilder";
import { buildPdfFromJpegs } from "@/lib/case-study-export";
import {
  PILLARS,
  SCHEMA_VERSION,
  autoBuildCaseStudy,
  cardSpendSeries,
  caseStudyKey,
  cashFlowSeries,
  cashReceived,
  categoryLimit,
  clientBillingStats,
  clientDeleteBlocker,
  categoryTotals,
  collectLedgerMonths,
  combinedCashFlowSeries,
  compactMoney,
  convertDocument,
  deletePayment,
  designOutputSummary,
  effectiveServiceTags,
  expenseAccount,
  expenseCategoriesFor,
  expenseTotal,
  flushDB,
  formatMonthLong,
  formatMonthShort,
  getDB,
  getPersistStatus,
  getProjectHealth,
  goalAccount,
  groupLedgerRowsByMonth,
  invoiceDeleteBlocker,
  invoiceStatus,
  invoiceTotals,
  invoiceView,
  isInvoice,
  migrateAndValidateDB,
  needsFollowUp,
  nextInvoiceNo,
  nextWorkStage,
  normalizeServicePillar,
  normalizeWorkStage,
  parseTimelineDays,
  periodBreakdownBars,
  projectDeleteBlocker,
  recordToUSD,
  restorePayment,
  safeKhrRate,
  serviceDeleteBlocker,
  personalCategoryTotals,
  personalIncomeSourceTotals,
  personalIncomeTotal,
  personalSeries,
  recordPayment,
  registerSeedModule,
  resetDB,
  revenueByPillar,
  saveCaseStudy,
  saveDocument,
  saveExpense,
  serviceItem,
  setCategoryLimit,
  setDB,
  stampFxSnapshot,
  studioFinancialSummary,
  today,
  workspaceBalances,
  type Expense,
  type Invoice,
} from "./store";

const inv = (p: Partial<Invoice>): Invoice => ({
  id: "x",
  no: "",
  clientId: "",
  projectId: "",
  issue: "2026-02-07",
  due: "2026-03-07",
  currency: "USD",
  discount: 0,
  sent: true,
  showSchedule: true,
  includeTerms: true,
  includeRates: true,
  notes: "",
  items: [
    { id: "a", description: "", scope: "", timeline: "", qty: 1, price: 100 },
  ],
  images: [],
  ...p,
});

describe("relationship-safe deletion", () => {
  it("blocks client deletion while projects or documents still reference it", () => {
    const db = getDB();
    const clientId = "linked-client";
    const withProject = {
      ...db,
      projects: [{ ...db.projects[0]!, clientId }],
    };
    expect(clientDeleteBlocker(withProject, clientId)).toContain("projects");
    const withDocument = {
      ...db,
      invoices: [{ ...db.invoices[0]!, clientId }],
    };
    expect(clientDeleteBlocker(withDocument, clientId)).toContain("documents");
    expect(clientDeleteBlocker(db, "unlinked-client")).toBeNull();
  });

  it("blocks project deletion while documents or expenses reference it", () => {
    const db = getDB();
    const projectId = "linked-project";
    const withDocument = {
      ...db,
      invoices: [{ ...db.invoices[0]!, projectId }],
    };
    expect(projectDeleteBlocker(withDocument, projectId)).toContain(
      "quotations",
    );
    const withExpense = {
      ...db,
      expenses: [{ ...db.expenses[0]!, projectId }],
    };
    expect(projectDeleteBlocker(withExpense, projectId)).toContain("expenses");

    const existingIncome = db.studioIncome?.[0];
    if (existingIncome) {
      expect(
        projectDeleteBlocker({
          ...db,
          studioIncome: [{ ...existingIncome, projectId }],
        }, projectId),
      ).toContain("Studio Income");
    }
    expect(
      projectDeleteBlocker({
        ...db,
        events: [{
          id: "event-project",
          title: "Client review",
          date: "2026-12-03",
          allDay: true,
          scope: "Studio",
          kind: "event",
          projectId,
          notes: "",
        }],
      }, projectId),
    ).toContain("calendar events");
    expect(
      projectDeleteBlocker({
        ...db,
        notes: [{
          id: "note-project",
          title: "Project notes",
          body: "Keep this context",
          scope: "Studio",
          pinned: false,
          linkedProjectId: projectId,
          createdAt: "2026-12-03T00:00:00.000Z",
          updatedAt: "2026-12-03T00:00:00.000Z",
        }],
      }, projectId),
    ).toContain("linked notes");
    expect(projectDeleteBlocker(db, "unlinked-project")).toBeNull();
  });

  it("blocks service deletion while projects or document line items reference it", () => {
    const db = getDB();
    const serviceId = "linked-service";
    const withProject = {
      ...db,
      projects: [{ ...db.projects[0]!, serviceId }],
    };
    expect(serviceDeleteBlocker(withProject, serviceId)).toContain("project");
    const withDocument = {
      ...db,
      invoices: [
        {
          ...db.invoices[0]!,
          items: [{ ...db.invoices[0]!.items[0]!, serviceId }],
        },
      ],
    };
    expect(serviceDeleteBlocker(withDocument, serviceId)).toContain(
      "commercial document",
    );
    expect(serviceDeleteBlocker(db, "unlinked-service")).toBeNull();
  });

  it("blocks invoice deletion while payments are recorded and restores payment snapshots cleanly", () => {
    const db = getDB();
    const targetInv = db.invoices.find(
      (i) => isInvoice(i) && db.payments.some((p) => p.invoiceId === i.id),
    );
    expect(targetInv).toBeDefined();
    if (!targetInv) return;

    const blocker = invoiceDeleteBlocker(db, targetInv.id);
    expect(blocker).toContain("recorded payment");

    const paymentToDelete = db.payments.find(
      (p) => p.invoiceId === targetInv.id,
    )!;
    const withoutOne = deletePayment(db, paymentToDelete.id);
    expect(withoutOne.payments.some((p) => p.id === paymentToDelete.id)).toBe(
      false,
    );

    const restored = restorePayment(withoutOne, paymentToDelete);
    expect(restored.payments.some((p) => p.id === paymentToDelete.id)).toBe(
      true,
    );
    expect(invoiceView(targetInv, restored).paid).toBeCloseTo(
      invoiceView(targetInv, db).paid,
      2,
    );

    const noPaysDb = {
      ...db,
      payments: db.payments.filter((p) => p.invoiceId !== targetInv.id),
      studioIncome: [
        ...(db.studioIncome ?? []).filter(
          (income) => income.invoiceId !== targetInv.id,
        ),
        {
          id: "manual-income-invoice-delete",
          invoiceId: targetInv.id,
          date: "2026-12-03",
          source: "Client Payment",
          accountMethod: "Bank transfer",
          description: "Manual invoice-linked income",
          amount: 1,
          currency: "USD" as const,
          exchangeRate: 4100,
          usdAmount: 1,
        },
      ],
    };
    expect(invoiceDeleteBlocker(noPaysDb, targetInv.id)).toContain(
      "linked Studio Income",
    );
    const noPaymentOrIncomeDb = {
      ...noPaysDb,
      studioIncome: (noPaysDb.studioIncome ?? []).filter(
        (income) => income.invoiceId !== targetInv.id,
      ),
    };
    expect(invoiceDeleteBlocker(noPaymentOrIncomeDb, targetInv.id)).toBeNull();
  });
});

describe("invoice rules", () => {
  it("numbers invoices RVIN-YYMMDDNN per issue day", () => {
    expect(nextInvoiceNo("2026-02-07", [])).toBe("RVIN-26020701");
    expect(nextInvoiceNo("2026-02-07", [{ no: "RVIN-26020701" }])).toBe(
      "RVIN-26020702",
    );
  });
  it("applies discount percent to subtotal", () => {
    expect(invoiceTotals(inv({ discount: 10 })).total).toBe(90);
  });
  it("is overdue when unpaid and past due", () => {
    expect(invoiceStatus(inv({}), 0, "2026-03-08")).toBe("Overdue");
  });
  it("is partial then paid from payments", () => {
    expect(invoiceStatus(inv({}), 50, "2026-02-10")).toBe("Partial");
    expect(invoiceStatus(inv({}), 100, "2026-04-10")).toBe("Paid");
  });
  it("stays draft until sent", () => {
    expect(invoiceStatus(inv({ sent: false }), 0, "2026-04-10")).toBe("Draft");
  });
});

describe("commercial document workflow", () => {
  it("rejects invalid changed issue and due dates", () => {
    const db = getDB();
    expect(() =>
      saveDocument(db, inv({ id: "invalid-issue-date", sent: false, issue: "2026-02-30" })),
    ).toThrow(/issue date must be a valid calendar date/i);
    expect(() =>
      saveDocument(db, inv({ id: "invalid-due-date", sent: false, due: "2026-13-01" })),
    ).toThrow(/due date must be a valid calendar date/i);
  });

  it("rejects a due date earlier than the issue date", () => {
    const db = getDB();
    expect(() =>
      saveDocument(db, inv({
        id: "inverted-document-dates",
        sent: false,
        issue: "2026-03-08",
        due: "2026-03-07",
      })),
    ).toThrow(/due date cannot be earlier than its issue date/i);
  });

  it("allows blank dates and preserves unchanged legacy dates when editing", () => {
    const db = getDB();
    const blankDates = saveDocument(db, inv({
      id: "blank-document-dates",
      sent: false,
      issue: "",
      due: "",
    }));
    expect(blankDates.invoices.find((item) => item.id === "blank-document-dates")?.issue).toBe("");

    const legacyDocument = inv({
      id: "legacy-document-dates",
      sent: false,
      issue: "legacy-issue-date",
      due: "legacy-due-date",
    });
    const legacy = {
      ...db,
      invoices: [...db.invoices, legacyDocument],
    };
    const existing = legacy.invoices.find((item) => item.id === "legacy-document-dates")!;
    const edited = saveDocument(legacy, { ...existing, notes: "Updated without changing legacy dates" });
    const saved = edited.invoices.find((item) => item.id === existing.id)!;
    expect(saved.issue).toBe("legacy-issue-date");
    expect(saved.due).toBe("legacy-due-date");
    expect(saved.notes).toBe("Updated without changing legacy dates");
  });

  it("keeps a silent client's quotation separate from invoiced revenue", () => {
    const q = inv({
      kind: "Quotation",
      followUp: "2026-11-14",
      response: "Pending",
    });
    expect(isInvoice(q)).toBe(false);
    expect(invoiceView(q, getDB()).totalUSD).toBe(0);
    expect(invoiceView(q, getDB()).balanceUSD).toBe(0);
    expect(needsFollowUp(q, "2026-11-14")).toBe(true);
    expect(needsFollowUp(q, "2026-11-13")).toBe(false);
  });
  it("stops follow-up reminders once a quotation receives a response", () => {
    expect(
      needsFollowUp(
        inv({
          kind: "Quotation",
          followUp: "2026-11-14",
          response: "Accepted",
        }),
        "2026-11-15",
      ),
    ).toBe(false);
    expect(
      needsFollowUp(
        inv({
          kind: "Quotation",
          followUp: "2026-11-14",
          response: "Declined",
        }),
        "2026-11-15",
      ),
    ).toBe(false);
    expect(
      needsFollowUp(
        inv({ kind: "Quotation", followUp: "2026-11-14", sent: false }),
        "2026-11-15",
      ),
    ).toBe(false);
  });
  it("creates a linked invoice without changing the quotation or copying paid status", () => {
    const q = inv({ id: "quote", kind: "Quotation", response: "Accepted" });
    const copy = convertDocument(q, "Invoice", [], "2026-11-14");
    expect(copy.sourceId).toBe("quote");
    expect(copy.kind).toBe("Invoice");
    expect(copy.no).toBe("RVIN-26111401");
    expect(copy.sent).toBe(false);
    expect(invoiceStatus(copy, 0)).toBe("Draft");
    expect(q.response).toBe("Accepted");
    expect(copy.items[0]?.id).not.toBe(q.items[0]?.id);
    expect(invoiceView(copy, getDB()).totalUSD).toBe(100);
  });
  it("does not treat agreements as payment requests", () => {
    const agreement = inv({ kind: "Agreement", response: "Accepted" });
    expect(invoiceStatus(agreement, 0)).toBe("Signed");
    expect(invoiceView(agreement, getDB()).balanceUSD).toBe(0);
  });
  it("does not treat delivery notes as payment requests", () => {
    const delivery = inv({ kind: "Delivery note", response: "Accepted" });
    expect(invoiceStatus(delivery, 0)).toBe("Received");
    expect(invoiceView(delivery, getDB()).totalUSD).toBe(0);
  });
  it("preserves legacy invoices and allocates separate quotation numbers", () => {
    expect(isInvoice(inv({}))).toBe(true);
    expect(nextInvoiceNo("2026-11-14", [], "Quotation")).toBe("RVQT-26111401");
    expect(
      nextInvoiceNo("2026-11-14", [{ no: "RVQT-26111403" }], "Quotation"),
    ).toBe("RVQT-26111404");
  });
});

describe("connected studio lifecycle automation", () => {
  it("automates Lead -> Active, Service -> Quotation -> Agreement -> Invoice -> Delivery -> Paid -> Closed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-22T12:00:00Z"));
    try {
    let db = getDB();
    const svc = db.services[0]!;
    const leadClient = db.clients.find((c) => c.status === "Lead")!;

    // 1. Create and send Quotation from a service
    const quote = inv({
      id: "q-flow",
      kind: "Quotation",
      no: "RVQT-26111501",
      clientId: leadClient.id,
      projectId: "",
      issue: "2026-11-15",
      due: "2026-12-13",
      sent: true,
      response: "Pending",
      items: [serviceItem(svc, "USD", db.settings.khrRate)],
    });
    db = saveDocument(db, quote);
    const savedQuote = db.invoices.find((i) => i.id === "q-flow")!;
    expect(savedQuote.projectId).toBeTruthy();
    let proj = db.projects.find((p) => p.id === savedQuote.projectId)!;
    expect(proj.status).toBe("Quoted");
    expect(proj.serviceId).toBe(svc.id);

    // 2. Client accepts quotation -> client becomes Active, convert to Agreement & sign
    const acceptedQuote: Invoice = {
      ...savedQuote,
      response: "Accepted",
      confirmedBy: leadClient.contact,
      confirmedOn: "2026-11-16",
    };
    db = saveDocument(db, acceptedQuote);
    expect(db.clients.find((c) => c.id === leadClient.id)?.status).toBe(
      "Active",
    );

    const agreement = {
      ...convertDocument(acceptedQuote, "Agreement", db.invoices, "2026-11-16"),
      sent: true,
      response: "Accepted" as const,
      confirmedBy: leadClient.contact,
      confirmedOn: "2026-11-16",
    };
    db = saveDocument(db, agreement);
    proj = db.projects.find((p) => p.id === savedQuote.projectId)!;
    expect(proj.status).toBe("In production");
    expect(proj.start).toBe("2026-11-16");
    expect(proj.due).toBe("2026-11-21"); // 5 Days timeline parsed from Logo Branding I!

    // 3. Issue linked Invoice and record partial payment
    const invoice = {
      ...convertDocument(agreement, "Invoice", db.invoices, "2026-11-16"),
      sent: true,
    };
    db = saveDocument(db, invoice);
    const beforeCash = cashReceived(db, "2026-11");
    db = recordPayment(db, {
      id: "p-half",
      invoiceId: invoice.id,
      date: "2026-11-16",
      amount: 50,
      currency: "USD",
      method: "KHQR",
      reference: "Deposit",
    });
    expect(cashReceived(db, "2026-11")).toBeCloseTo(beforeCash + 50, 2);
    expect(invoiceView(invoice, db).status).toBe("Partial");

    // 4. Deliver project via Delivery Note
    const dn = {
      ...convertDocument(invoice, "Delivery note", db.invoices, "2026-11-20"),
      sent: true,
      response: "Accepted" as const,
      confirmedOn: "2026-11-20",
    };
    db = saveDocument(db, dn);
    proj = db.projects.find((p) => p.id === savedQuote.projectId)!;
    expect(proj.status).toBe("Delivered");

    // 5. Final payment closes project and updates finance automatically
    db = recordPayment(db, {
      id: "p-final",
      invoiceId: invoice.id,
      date: "2026-11-21",
      amount: 50,
      currency: "USD",
      method: "KHQR",
      reference: "Balance",
    });
    proj = db.projects.find((p) => p.id === savedQuote.projectId)!;
    expect(proj.status).toBe("Closed");
    expect(cashReceived(db, "2026-11")).toBeCloseTo(beforeCash + 100, 2);

    // 6. Deleting final payment reverts Closed -> Delivered
    db = deletePayment(db, "p-final");
    expect(db.projects.find((p) => p.id === savedQuote.projectId)?.status).toBe(
      "Delivered",
    );
    } finally {
      vi.useRealTimers();
    }
  });

  it("parses service timelines cleanly", () => {
    expect(parseTimelineDays("5 - 7 Days")).toBe(7);
    expect(parseTimelineDays("2 weeks")).toBe(14);
  });
});

describe("agreement pagination and studio/personal finance", () => {
  it("paginates design agreement across 2 to 5 non-empty A4 pages", () => {
    const db = getDB();
    const doc = inv({
      id: "ag-1",
      kind: "Agreement",
      no: "RVAG-26111501",
      clientId: db.clients[0]!.id,
      projectId: db.projects[0]!.id,
      items: db.services
        .slice(0, 3)
        .map((s) => serviceItem(s, "USD", db.settings.khrRate)),
    });
    const pages = agreementPages(doc, db);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.length).toBeLessThanOrEqual(5);
    for (const p of pages) expect(p.length).toBeGreaterThan(0);
  });

  it("separates Studio and Personal expenses, categories, and saving goals", () => {
    const db = getDB();
    const personal = db.expenses.filter(
      (e) => expenseAccount(e) === "Personal",
    );
    expect(personal).toHaveLength(1590);
    expect(expenseTotal(db, "Personal", "2026-11")).toBeCloseTo(770.59, 2);
    expect(expenseTotal(db, "Personal", "2026-10")).toBeCloseTo(870.9, 2);
    expect(categoryTotals(db, "Personal", "2026-11").length).toBe(6);
    expect(db.goals.some((g) => goalAccount(g) === "Personal")).toBe(true);
    expect(expenseCategoriesFor("Personal")).toEqual(
      expect.arrayContaining([
        "Food",
        "Transportation",
        "Kid",
        "Personal Spending",
        "Utilities",
        "Medical & Healthcare",
        "Saving & Investing",
        "Prius 2012",
      ]),
    );
    expect(expenseCategoriesFor("Studio")).toContain(
      "Software and subscriptions",
    );
    expect(categoryLimit(db, "Personal", "Food")).toBe(250);
    setCategoryLimit("Personal", "Food", 320);
    expect(categoryLimit(getDB(), "Personal", "Food")).toBe(320);
  });

  it("formats compact k/M amounts and computes 1m/6m/12m personal series", () => {
    expect(compactMoney(1000)).toBe("$1k");
    expect(compactMoney(1410)).toBe("$1.4k");
    expect(compactMoney(13880.1)).toBe("$13.9k");
    expect(compactMoney(6000)).toBe("$6k");
    expect(compactMoney(870.9)).toBe("$870.90");
    expect(compactMoney(295)).toBe("$295");
    expect(compactMoney(-500)).toBe("−$500");
    expect(compactMoney(1250000)).toBe("$1.3M");

    const db = getDB();
    const s1m = personalSeries(db, "1m", "2026-11");
    expect(s1m).toHaveLength(30);
    expect(s1m.reduce((s, x) => s + x.personalOut, 0)).toBeCloseTo(770.59, 2);
    expect(personalSeries(db, "6m", "2026-11")).toHaveLength(6);
    expect(personalSeries(db, "12m", "2026-11")).toHaveLength(12);
    expect(personalCategoryTotals(db, "6m", "2026-11").monthsCount).toBe(6);
    expect(personalCategoryTotals(db, "12m", "2026-11").monthsCount).toBe(12);
  });

  it("integrates real RothVan CSV data with exact paid and unpaid totals", () => {
    const db = getDB();
    expect(db.clients).toHaveLength(36);
    expect(db.services).toHaveLength(28);
    expect(db.projects).toHaveLength(105);
    expect(PILLARS).toEqual([
      "Branding Design",
      "Creative & Digital",
      "Marketing & Packaging",
      "Spatial Design",
    ]);
    expect(db.services.every((s) => PILLARS.includes(s.pillar))).toBe(true);
    expect(normalizeServicePillar("Creative Assets")).toBe(
      "Creative & Digital",
    );
    expect(normalizeServicePillar("Web & App Design")).toBe(
      "Creative & Digital",
    );
    expect(normalizeServicePillar("Marketing Collateral")).toBe(
      "Marketing & Packaging",
    );
    expect(normalizeServicePillar("Product Packaging")).toBe(
      "Marketing & Packaging",
    );
    const totalPaid = db.payments.reduce((s, p) => s + p.amount, 0);
    expect(totalPaid).toBeCloseTo(13880.1, 2);

    const s6 = cashFlowSeries(db, "6m");
    const s12 = cashFlowSeries(db, "12m");
    const sAll = cashFlowSeries(db, "all");
    expect(s6).toHaveLength(6);
    expect(s12).toHaveLength(12);
    expect(sAll.length).toBeGreaterThan(12);
    expect(sAll.reduce((sum, x) => sum + x.inn, 0)).toBeCloseTo(13880.1, 2);
    expect(s6.every((p) => p.fullDate.length > 0)).toBe(true);
    expect(
      personalSeries(db, "1m", "2026-11").every((p) => p.fullDate.length > 0),
    ).toBe(true);

    const pillars = revenueByPillar(db);
    expect(pillars.length).toBeGreaterThan(0);
    expect(pillars.reduce((sum, p) => sum + p.totalUSD, 0)).toBeGreaterThan(
      13000,
    );
  });
});

describe("bento dense packing and service tags", () => {
  it("dense-packs smaller cards up into gaps and auto-fills leftover row space", () => {
    const packed = packBentoItems(
      [
        { id: "a", span: 12 },
        { id: "b", span: 4 },
        { id: "c", span: 6 },
        { id: "d", span: 8 },
        { id: "e", span: 4 },
      ],
      true,
    );
    // e (4) flows up into row 3 with d (8); b (4) + c (6) expands c -> 8 to eliminate 2-col gap
    expect(packed.map((x) => [x.config.id, x.effectiveSpan])).toEqual([
      ["a", 12],
      ["b", 4],
      ["c", 8],
      ["d", 8],
      ["e", 4],
    ]);

    const strict = packBentoItems(
      [
        { id: "b", span: 4 },
        { id: "c", span: 6 },
      ],
      false,
    );
    expect(strict.map((x) => [x.config.id, x.effectiveSpan])).toEqual([
      ["b", 4],
      ["c", 6],
    ]);
  });

  it("derives clean 1-2 tags per service and respects custom service tags", () => {
    const db = getDB();
    const logoSvc = db.services.find((s) => s.code === "BD-01")!;
    const derived = effectiveServiceTags(logoSvc);
    expect(derived.length).toBeGreaterThanOrEqual(1);
    expect(derived.length).toBeLessThanOrEqual(2);
    expect(derived).toContain("Logo");
    expect(
      effectiveServiceTags({ ...logoSvc, tags: ["Retainer", "VIP"] }),
    ).toEqual(["Retainer", "VIP"]);
  });

  it("aggregates Debit vs Credit card spending daily and monthly", () => {
    const db = getDB();
    const daily = cardSpendSeries(db, "1m", "2026-11");
    expect(daily.points).toHaveLength(30);
    expect(daily.debitUSD + daily.creditUSD + daily.otherUSD).toBeCloseTo(
      daily.totalUSD,
      2,
    );
    expect(daily.totalUSD).toBeCloseTo(770.59, 2);
    expect(daily.debitCount + daily.creditCount).toBeGreaterThan(0);

    const sixMonths = cardSpendSeries(db, "6m", "2026-11");
    expect(sixMonths.points).toHaveLength(6);
    expect(sixMonths.debitUSD).toBeGreaterThan(0);

    const year = cardSpendSeries(db, "12m", "2026-11");
    expect(year.points).toHaveLength(12);
    expect(year.creditUSD).toBeGreaterThan(0);
  });

  it("tracks personal income separately from studio revenue and excludes personal expenses from studio cash flow counts", () => {
    const base = getDB();
    setDB((d) => ({
      ...d,
      personalIncome: [
        {
          id: "inc-1",
          date: "2026-11-10",
          source: "Salary",
          accountMethod: "Debit",
          description: "November draw",
          amount: 1200,
          currency: "USD",
        },
        {
          id: "inc-2",
          date: "2026-10-15",
          source: "Freelance",
          accountMethod: "Credit",
          description: "Side workshop",
          amount: 410000,
          currency: "KHR",
        },
      ],
    }));
    const db = getDB();
    expect(personalIncomeTotal(db, "2026-11")).toBeCloseTo(1200, 2);
    expect(personalIncomeTotal(db, "2026-10")).toBeCloseTo(100, 2);

    const sources6m = personalIncomeSourceTotals(db, "6m", "2026-11");
    expect(sources6m.map((s) => s.source)).toEqual(["Salary", "Freelance"]);

    const p6 = personalSeries(db, "6m", "2026-11");
    expect(p6.every((pt) => pt.studioOut === 0)).toBe(true);
    const novPt = p6.find((pt) => pt.key === "2026-11")!;
    expect(novPt.personalIn).toBeCloseTo(1200, 2);
    expect(novPt.personalOut).toBeCloseTo(770.59, 2);
    expect(novPt.net).toBeCloseTo(1200 - 770.59, 2);

    const studioToday = cashFlowSeries(db, "today", "2026-11");
    expect(studioToday).toHaveLength(4);
    const combinedToday = combinedCashFlowSeries(db, "today", "2026-11");
    expect(combinedToday).toHaveLength(4);

    const studioSeries = cashFlowSeries(db, "6m");
    const novStudio = studioSeries.find((pt) => pt.m === "2026-11")!;
    const novStudioExpenses = db.expenses.filter(
      (e) => expenseAccount(e) === "Studio" && e.date.startsWith("2026-11"),
    );
    expect(novStudio.outCount).toBe(novStudioExpenses.length);

    setDB(() => base);
  });

  it("computes real-time workspaceBalances, combinedCashFlowSeries, and designOutputSummary across Work and Studio", () => {
    const base = getDB();
    setDB((d) => ({
      ...d,
      personalIncome: [
        {
          id: "inc-w1",
          date: "2026-11-05",
          source: "Salary",
          accountMethod: "Debit",
          description: "Full-time salary",
          amount: 1500,
          currency: "USD",
        },
      ],
      workTasks: [
        {
          id: "wt-1",
          code: "WRK-01",
          title: "Campaign Key Visual",
          projectName: "DBG",
          company: "DBG",
          designType: "Social & Campaign",
          status: "Completed",
          artworkCount: 6,
          startDate: "2026-11-05",
          dueDate: "2026-11-10",
          completedDate: "2026-11-09",
          notes: "Approved by brand lead",
          featured: true,
          media: [
            {
              id: "m-1",
              name: "kv-final.png",
              kind: "image",
              mimeType: "image/png",
              size: 1024,
              createdAt: "2026-11-09",
            },
          ],
        },
        {
          id: "wt-2",
          code: "WRK-02",
          title: "Sales Deck Refresh",
          projectName: "Connexion",
          company: "Connexion",
          designType: "Presentation & Deck",
          status: "Current",
          artworkCount: 12,
          startDate: "2026-11-18",
          dueDate: "2026-11-20",
          completedDate: "",
          notes: "",
          featured: false,
          media: [],
        },
      ],
    }));

    const db = getDB();
    const bal = workspaceBalances(db, "2026-11");
    expect(bal.studioInAll).toBeCloseTo(13880.1, 2);
    expect(bal.studioBalance).toBeCloseTo(
      bal.studioInAll - bal.studioOutAll,
      2,
    );
    expect(bal.personalInAll).toBeCloseTo(1500, 2);
    expect(bal.personalBalance).toBeCloseTo(
      bal.personalInAll - bal.personalOutAll,
      2,
    );
    expect(bal.combinedBalance).toBeCloseTo(
      bal.studioBalance + bal.personalBalance,
      2,
    );

    const combined6 = combinedCashFlowSeries(db, "6m");
    expect(combined6).toHaveLength(6);
    const novCombined = combined6.find((x) => x.m === "2026-11")!;
    expect(novCombined.personalIn).toBeCloseTo(1500, 2);
    expect(novCombined.totalIn).toBeCloseTo(
      novCombined.studioIn + novCombined.personalIn,
      2,
    );
    expect(novCombined.totalOut).toBeCloseTo(
      novCombined.studioOut + novCombined.personalOut,
      2,
    );

    const summary = designOutputSummary(db);
    expect(summary.workCompleted).toBe(1);
    expect(summary.workActive).toBe(1);
    expect(summary.studioCompleted).toBeGreaterThan(0);
    expect(summary.completedTotal).toBe(1 + summary.studioCompleted);
    expect(summary.totalArtworks).toBeGreaterThanOrEqual(18);
    expect(summary.mediaCount).toBe(1);
    expect(summary.featuredCount).toBe(1);
    expect(
      summary.byType.some((t) => t.designType === "Social & Campaign"),
    ).toBe(true);
    expect(
      summary.byProjectGroup.some(
        (g) => g.projectGroup === "DBG" && g.artworkCount === 6,
      ),
    ).toBe(true);
    expect(
      summary.byProjectGroup.some(
        (g) => g.projectGroup === "Connexion" && g.artworkCount === 12,
      ),
    ).toBe(true);

    setDB(() => base);
  });

  it("supports today and week personal ranges, period breakdown bars, case study generation, and PDF byte output", () => {
    const db = getDB();

    const todaySeries = personalSeries(db, "today", "2026-11");
    expect(todaySeries).toHaveLength(4);
    expect(todaySeries.map((p) => p.label)).toEqual([
      "Morning",
      "Midday",
      "Afternoon",
      "Evening",
    ]);

    const weekSeries = personalSeries(db, "week", "2026-11");
    expect(weekSeries).toHaveLength(7);

    const catToday = personalCategoryTotals(db, "today", "2026-11");
    expect(catToday.dateSet?.size).toBe(1);
    const catWeek = personalCategoryTotals(db, "week", "2026-11");
    expect(catWeek.dateSet?.size).toBe(7);

    const cardToday = cardSpendSeries(db, "today", "2026-11");
    expect(cardToday.points).toHaveLength(4);
    const cardWeek = cardSpendSeries(db, "week", "2026-11");
    expect(cardWeek.points).toHaveLength(7);

    const byCat = periodBreakdownBars(
      db,
      "Personal",
      "1m",
      "2026-11",
      "category",
      "spending",
    );
    expect(byCat.length).toBeGreaterThan(0);
    expect(byCat[0]!.primary).toBeGreaterThan(0);

    const byMethod = periodBreakdownBars(
      db,
      "Personal",
      "1m",
      "2026-11",
      "method",
      "spending",
    );
    expect(byMethod.length).toBeGreaterThan(0);

    const sampleWork: Parameters<typeof autoBuildCaseStudy>[0] = {
      id: "work-cs-1",
      source: "work",
      code: "WRK-99",
      title: "OCIC Wayfinding System",
      subtitle: "OCIC",
      projectGroup: "OCIC",
      designType: "Spatial & Signage",
      status: "Completed",
      completed: true,
      date: "2026-11-18",
      artworkCount: 4,
      media: [
        {
          id: "img-a",
          name: "pylon-hero.png",
          kind: "image",
          mimeType: "image/png",
          size: 2048,
          createdAt: "2026-11-18",
        },
        {
          id: "img-b",
          name: "signage-detail.jpg",
          kind: "image",
          mimeType: "image/jpeg",
          size: 2048,
          createdAt: "2026-11-18",
        },
        {
          id: "pdf-c",
          name: "spec-sheet.pdf",
          kind: "pdf",
          mimeType: "application/pdf",
          size: 4096,
          createdAt: "2026-11-18",
        },
      ],
      notes: "Outdoor directional signage and podium monoliths.",
      featured: true,
    };

    const doc = autoBuildCaseStudy(sampleWork);
    expect(doc.id).toBe(caseStudyKey("work", "work-cs-1"));
    expect(doc.blocks.some((b) => b.type === "gallery")).toBe(true);
    expect(doc.blocks.some((b) => b.type === "quote")).toBe(true);

    const updatedDb = saveCaseStudy(db, doc);
    expect(updatedDb.caseStudies?.[doc.id]?.title).toBe(
      "OCIC Wayfinding System",
    );

    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdfBytes = buildPdfFromJpegs([
      { jpegBytes: fakeJpeg, width: 1080, height: 1350 },
    ]);
    const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
    const tail = new TextDecoder().decode(pdfBytes.slice(-8));
    expect(header.startsWith("%PDF-1.4")).toBe(true);
    expect(tail).toContain("%%EOF");

    // Drag-and-drop case study block reordering & insertion helpers
    const b1 = doc.blocks[0]!;
    const b2 = doc.blocks[1]!;
    const reordered = reorderCaseStudyBlocks(doc.blocks, 0, 1);
    expect(reordered[0]!.id).toBe(b2.id);
    expect(reordered[1]!.id).toBe(b1.id);
    expect(reorderCaseStudyBlocks(doc.blocks, -1, 1)).toEqual(doc.blocks);
    expect(reorderCaseStudyBlocks(doc.blocks, 0, 99)).toEqual(doc.blocks);

    const inserted = insertCaseStudyBlockAt(
      doc.blocks,
      { id: "div-new", type: "divider" },
      1,
    );
    expect(inserted[1]!.id).toBe("div-new");
    expect(inserted.length).toBe(doc.blocks.length + 1);

    const clampedTail = insertCaseStudyBlockAt(
      doc.blocks,
      { id: "div-end", type: "divider" },
      999,
    );
    expect(clampedTail[clampedTail.length - 1]!.id).toBe("div-end");
  });
});

describe("project health indicators and 6-stage work pipeline", () => {
  it("computes project health status and reasons from deadlines and status", () => {
    const overdue = getProjectHealth(
      { status: "In production", due: "2026-11-10" },
      "2026-11-15",
    );
    expect(overdue.status).toBe("delayed");
    expect(overdue.label).toBe("Delayed");
    expect(overdue.reason).toBe("5d overdue");
    expect(overdue.daysUntilDue).toBe(-5);

    const dueToday = getProjectHealth(
      { status: "Quoted", due: "2026-11-15" },
      "2026-11-15",
    );
    expect(dueToday.status).toBe("at-risk");
    expect(dueToday.label).toBe("At risk");
    expect(dueToday.reason).toBe("Due today");

    const dueSoon = getProjectHealth(
      { status: "In production", due: "2026-11-18" },
      "2026-11-15",
    );
    expect(dueSoon.status).toBe("at-risk");
    expect(dueSoon.reason).toBe("3d left");

    const onHold = getProjectHealth(
      { status: "On hold", due: "2026-12-30" },
      "2026-11-15",
    );
    expect(onHold.status).toBe("at-risk");
    expect(onHold.reason).toBe("On hold");

    const healthy = getProjectHealth(
      { status: "In production", due: "2026-11-25" },
      "2026-11-15",
    );
    expect(healthy.status).toBe("healthy");
    expect(healthy.label).toBe("Healthy");
    expect(healthy.reason).toBe("10d left");

    const noDue = getProjectHealth(
      { status: "Inquiry", due: "" },
      "2026-11-15",
    );
    expect(noDue.status).toBe("healthy");
    expect(noDue.reason).toBe("No deadline");

    const delivered = getProjectHealth(
      { status: "Delivered", due: "2026-10-01" },
      "2026-11-15",
    );
    expect(delivered.status).toBe("healthy");
    expect(delivered.reason).toBe("Delivered");

    const closed = getProjectHealth(
      { status: "Closed", due: "2026-10-01" },
      "2026-11-15",
    );
    expect(closed.status).toBe("healthy");
    expect(closed.reason).toBe("Closed");
  });

  it("normalizes legacy work stages and advances through 6-stage and concept-only pipelines", () => {
    expect(normalizeWorkStage("Backlog")).toBe("Request");
    expect(normalizeWorkStage("Current")).toBe("Design");
    expect(normalizeWorkStage("In review")).toBe("Review");
    expect(normalizeWorkStage("Production")).toBe("Production");

    expect(nextWorkStage({ status: "Backlog" })).toBe("Design");
    expect(nextWorkStage({ status: "Current" })).toBe("Review");
    expect(nextWorkStage({ status: "In review" })).toBe("Approved");
    expect(nextWorkStage({ status: "Approved", conceptOnly: false })).toBe(
      "Production",
    );
    expect(nextWorkStage({ status: "Production" })).toBe("Completed");
    expect(nextWorkStage({ status: "Approved", conceptOnly: true })).toBe(
      "Completed",
    );
  });
});

describe("monthly ledger filtering, grouping, and responsive bento mdSpan", () => {
  it("collects unique YYYY-MM months newest-first and formats month labels", () => {
    const months = collectLedgerMonths(
      ["2026-10-03", "2026-11-20", "2026-10-28", "invalid", "2025-12-01"],
      "2026-11",
    );
    expect(months).toEqual(["2026-11", "2026-10", "2025-12"]);
    expect(formatMonthShort("2026-10")).toBe("Oct 2026");
    expect(formatMonthLong("2026-10")).toBe("October 2026");
  });

  it("groups combined and separate income/expense entries by month with net summaries", () => {
    const rows = [
      { id: "1", date: "2026-10-25", inUsd: 1200, outUsd: 0 },
      { id: "2", date: "2026-10-12", inUsd: 0, outUsd: 350 },
      { id: "3", date: "2026-11-05", inUsd: 500, outUsd: 0 },
      { id: "4", date: "2026-11-02", inUsd: 0, outUsd: 700 },
    ];
    const groups = groupLedgerRowsByMonth(
      rows,
      (r) => r.inUsd,
      (r) => r.outUsd,
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]!.month).toBe("2026-11");
    expect(groups[0]!.incomeUSD).toBe(500);
    expect(groups[0]!.expenseUSD).toBe(700);
    expect(groups[0]!.netUSD).toBe(-200);

    expect(groups[1]!.month).toBe("2026-10");
    expect(groups[1]!.incomeUSD).toBe(1200);
    expect(groups[1]!.expenseUSD).toBe(350);
    expect(groups[1]!.netUSD).toBe(850);
  });

  it("promotes lone half-width cards to mdSpan 2 to prevent tablet grid orphans", () => {
    const packed = packBentoItems(
      [
        { id: "fullTop", span: 12 },
        { id: "pairA", span: 6 },
        { id: "pairB", span: 6 },
        { id: "solo", span: 6 },
      ],
      false,
    );
    expect(packed.map((p) => [p.config.id, p.mdSpan])).toEqual([
      ["fullTop", 2],
      ["pairA", 1],
      ["pairB", 1],
      ["solo", 2],
    ]);
  });

  it("moves bento cards step-by-step while skipping hidden slots and honoring bounds", () => {
    const base = [
      { id: "a", span: 6 as const },
      { id: "hiddenMid", span: 6 as const, hidden: true },
      { id: "b", span: 6 as const },
      { id: "c", span: 12 as const },
    ];

    const movedDown = moveBentoItem(base, "a", 1);
    expect(movedDown.map((x) => x.id)).toEqual(["b", "hiddenMid", "a", "c"]);

    const movedUp = moveBentoItem(movedDown, "a", -1);
    expect(movedUp.map((x) => x.id)).toEqual(["a", "hiddenMid", "b", "c"]);

    expect(moveBentoItem(base, "a", -1)).toBe(base);
    expect(moveBentoItem(base, "c", 1)).toBe(base);
  });
});

describe("Phase 1 FX immutability, financial separation, migration & persistence safety", () => {
  it("preserves historical KHR->USD equivalents even after changing settings.khrRate", () => {
    const exp: Expense = stampFxSnapshot(
      {
        id: "fx-exp-1",
        date: "2026-10-05",
        projectId: "",
        category: "Food",
        vendor: "Debit",
        description: "Lunch",
        amount: 41_000,
        currency: "KHR",
        receipt: "",
        account: "Personal" as const,
      },
      4100,
    );
    expect(exp.exchangeRate).toBe(4100);
    expect(exp.usdAmount).toBe(10);

    // Later settings.khrRate changes to 5000 — historical expense stays $10.00
    expect(recordToUSD(exp, 5000)).toBe(10);

    // KHR invoice + KHR payment compute paidUSD accurately instead of inflating 4,100x
    const db = getDB();
    const khrInv: Invoice = inv({
      id: "inv-khr-1",
      no: "RVIN-KHR-01",
      issue: "2026-10-01",
      due: "2026-10-20",
      currency: "KHR",
      exchangeRate: 4100,
      sent: true,
      items: [
        {
          id: "it-1",
          description: "Logo",
          scope: "",
          timeline: "",
          qty: 1,
          price: 4_100_000,
        },
      ],
    });
    const withInv = {
      ...db,
      settings: { ...db.settings, khrRate: 4100 },
      invoices: [...db.invoices, khrInv],
    };
    const afterPay = recordPayment(withInv, {
      id: "pay-khr-1",
      invoiceId: "inv-khr-1",
      date: "2026-10-10",
      amount: 2_050_000,
      currency: "KHR",
      method: "KHQR",
      reference: "QR1",
    });
    const afterRateEdit = {
      ...afterPay,
      settings: { ...afterPay.settings, khrRate: 5000 },
    };
    const view = invoiceView(khrInv, afterRateEdit);
    expect(view.totalUSD).toBeCloseTo(1000, 2);
    expect(view.paidUSD).toBeCloseTo(500, 2);
    expect(view.balanceUSD).toBeCloseTo(500, 2);
  });

  it("separates cash received, invoiced revenue, open A/R, project vs operating costs, profit, and optional reserve estimate", () => {
    const base = getDB();
    const cleanDb = {
      ...base,
      settings: {
        ...base.settings,
        khrRate: 4100,
        planningReservePct: 10,
      },
      invoices: [
        inv({
          id: "i-sep-1",
          no: "RVIN-SEP-1",
          issue: "2026-11-01",
          due: "2026-11-30",
          sent: true,
          items: [
            {
              id: "1",
              description: "Branding",
              scope: "",
              timeline: "",
              qty: 1,
              price: 1000,
            },
          ],
        }),
        inv({
          id: "i-sep-draft",
          no: "RVIN-SEP-DRAFT",
          issue: "2026-11-02",
          due: "2026-11-30",
          sent: false,
          items: [
            {
              id: "2",
              description: "Draft work",
              scope: "",
              timeline: "",
              qty: 1,
              price: 900,
            },
          ],
        }),
      ],
      payments: [
        {
          id: "p-sep-1",
          invoiceId: "i-sep-1",
          date: "2026-11-05",
          amount: 400,
          currency: "USD" as const,
          exchangeRate: 4100,
          usdAmount: 400,
          method: "Bank transfer",
          reference: "REF1",
        },
      ],
      studioIncome: [
        {
          id: "si-sep-1",
          date: "2026-11-06",
          source: "Retainer",
          accountMethod: "Bank Transfer",
          method: "Bank Transfer",
          description: "Monthly retainer",
          amount: 200,
          currency: "USD" as const,
          exchangeRate: 4100,
          usdAmount: 200,
        },
      ],
      expenses: [
        {
          id: "e-direct",
          date: "2026-11-07",
          projectId: "proj-1",
          category: "Printing and production",
          vendor: "Print shop",
          description: "Client proofs",
          amount: 150,
          currency: "USD" as const,
          exchangeRate: 4100,
          usdAmount: 150,
          receipt: "",
          account: "Studio" as const,
        },
        {
          id: "e-op",
          date: "2026-11-08",
          projectId: "",
          category: "Software and subscriptions",
          vendor: "Adobe",
          description: "Creative Cloud",
          amount: 50,
          currency: "USD" as const,
          exchangeRate: 4100,
          usdAmount: 50,
          receipt: "",
          account: "Studio" as const,
        },
      ],
    };

    const sum = studioFinancialSummary(cleanDb, "2026-11");
    expect(sum.invoicePaymentsUSD).toBe(400);
    expect(sum.unmatchedStudioIncomeUSD).toBe(200);
    expect(sum.cashReceivedUSD).toBe(600);
    expect(sum.revenueInvoicedUSD).toBe(1000); // excludes Draft invoice
    expect(sum.outstandingReceivablesUSD).toBe(600);
    expect(sum.directProjectCostsUSD).toBe(150);
    expect(sum.operatingExpensesUSD).toBe(50);
    expect(sum.estimatedProjectProfitUSD).toBe(850); // 1000 invoiced - 150 direct project costs
    expect(sum.netCashFlowUSD).toBe(400); // 600 cash received - 200 studio expenses
    expect(sum.planningReservePct).toBe(10);
    expect(sum.planningReserveUSD).toBe(40); // 10% of 400 positive net cash flow
  });

  it("migrates legacy DB data, stamps missing FX snapshots, and repairs invalid settings", () => {
    const legacyPayload = {
      clients: [{ id: "c1", name: "Legacy Co" }],
      expenses: [
        {
          id: "e1",
          date: "2026-09-01",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Noodles",
          amount: 8200,
          currency: "KHR",
          receipt: "",
        },
        {
          id: "e-invalid-date",
          date: "2026-02-30",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Invalid date import",
          amount: 1,
          currency: "USD",
          receipt: "",
        },
        {
          id: "e-leap-date",
          date: "2024-02-29",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Valid leap day",
          amount: 1,
          currency: "USD",
          receipt: "",
        },
      ],
      settings: {
        khrRate: -100,
        planningReservePct: 99,
      },
    };
    const migrated = migrateAndValidateDB(legacyPayload);
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.clients).toHaveLength(1);
    expect(safeKhrRate(migrated.settings.khrRate)).toBe(4100);
    expect(migrated.settings.khrRate).toBe(4100);
    expect(migrated.settings.planningReservePct).toBe(50);
    expect(migrated.studioIncome).toEqual([]);
    expect(migrated.expenses[0]!.exchangeRate).toBe(4100);
    expect(migrated.expenses[0]!.usdAmount).toBe(2);
    expect(migrated.expenses[1]!.date).toBe(today());
    expect(migrated.expenses[2]!.date).toBe("2024-02-29");
  });

  it("reports persistence failure cleanly via getPersistStatus instead of silently dropping errors", () => {
    const origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      const err = new Error("Quota exceeded");
      err.name = "QuotaExceededError";
      throw err;
    };
    try {
      setDB((d) => ({ ...d, settings: { ...d.settings, ownerName: "Test" } }));
      const ok = flushDB();
      expect(ok).toBe(false);
      const status = getPersistStatus();
      expect(status.dirty).toBe(true);
      expect(status.quotaExceeded).toBe(true);
      expect(status.lastError).toMatch(/quota/i);
    } finally {
      Storage.prototype.setItem = origSetItem;
      resetDB();
    }
  });

  it("excludes Draft invoices and non-invoice documents from client billed and owed stats", () => {
    const base = getDB();
    const clientId = "client-billing-parity";
    const testDb = {
      ...base,
      invoices: [
        inv({
          id: "inv-draft",
          kind: "Invoice",
          clientId,
          sent: false,
          items: [
            {
              id: "i1",
              description: "Draft work",
              scope: "",
              timeline: "",
              qty: 1,
              price: 500,
            },
          ],
        }),
        inv({
          id: "quote-accepted",
          kind: "Quotation",
          clientId,
          sent: true,
          response: "Accepted",
          items: [
            {
              id: "i2",
              description: "Accepted quote",
              scope: "",
              timeline: "",
              qty: 1,
              price: 800,
            },
          ],
        }),
        inv({
          id: "inv-sent",
          kind: "Invoice",
          clientId,
          sent: true,
          items: [
            {
              id: "i3",
              description: "Issued work",
              scope: "",
              timeline: "",
              qty: 1,
              price: 300,
            },
          ],
        }),
      ],
      payments: [
        {
          id: "pay-partial",
          invoiceId: "inv-sent",
          date: "2026-03-10",
          amount: 100,
          currency: "USD" as const,
          method: "ABA",
          reference: "",
        },
      ],
      projects: [],
    };

    const stats = clientBillingStats(testDb).get(clientId);
    expect(stats).toEqual({
      billed: 300,
      owed: 200,
      projects: 0,
    });
  });

  it("loads complete existing saved data identically without requiring the lazy seed module", async () => {
    const seedMod = await import("./rothvan-seed");
    const savedPayload = {
      schemaVersion: 4,
      clients: [
        {
          id: "saved-c1",
          code: "RVD-99",
          name: "Saved Client Co",
          type: "SME",
          industry: "Retail",
          contact: "Sokha",
          email: "sokha@saved.kh",
          telegram: "@sokha",
          phone: "012000111",
          source: "Referral",
          status: "Active",
          notes: "Persisted user note",
        },
      ],
      services: [],
      projects: [],
      invoices: [],
      payments: [],
      expenses: [
        {
          id: "saved-exp-1",
          date: "2026-10-14",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Kuy teav",
          amount: 12000,
          currency: "KHR",
          exchangeRate: 4000,
          usdAmount: 3,
          receipt: "",
          account: "Personal",
        },
      ],
      personalIncome: [
        {
          id: "saved-inc-1",
          date: "2026-10-01",
          source: "Salary",
          method: "Debit",
          description: "Monthly pay",
          amount: 1800,
          currency: "USD",
          exchangeRate: 4000,
          usdAmount: 1800,
        },
      ],
      studioIncome: [],
      workTasks: [],
      reminders: [],
      learnedReceiptRules: [],
      goals: [],
      settings: {
        businessName: "RothVan Design",
        ownerName: "Roth",
        khrRate: 4100,
      },
      categoryLimits: { "Personal:Food": 250 },
      caseStudies: {},
    };

    registerSeedModule(null);
    try {
      const migrated = migrateAndValidateDB(savedPayload);
      expect(migrated.clients).toHaveLength(1);
      expect(migrated.clients[0]?.name).toBe("Saved Client Co");
      expect(migrated.expenses[0]?.exchangeRate).toBe(4000);
      expect(migrated.expenses[0]?.usdAmount).toBe(3);
      expect(migrated.personalIncome?.[0]?.amount).toBe(1800);
      expect(migrated.settings.khrRate).toBe(4100);
      expect(migrated.categoryLimits?.["Personal:Food"]).toBe(250);
    } finally {
      registerSeedModule(seedMod);
    }
  });
});


describe("Phase 2 financial integrity guardrails", () => {
  const expense = (patch: Partial<Expense> = {}): Expense => ({
    id: "phase2-expense",
    date: "2026-12-03",
    projectId: "",
    category: "Software and subscriptions",
    vendor: "Vendor",
    description: "Subscription",
    amount: 12.345,
    currency: "USD",
    receipt: "",
    account: "Studio",
    ...patch,
  });

  it("normalizes and stamps new USD and KHR expenses at their currency precision", () => {
    const db = getDB();
    const usd = saveExpense(db, expense());
    expect(usd.expenses[0]?.amount).toBe(12.35);
    expect(usd.expenses[0]?.usdAmount).toBe(12.35);
    const khr = saveExpense(db, expense({
      id: "phase2-khr",
      amount: 4100.6,
      currency: "KHR",
      category: "Transport",
    }));
    expect(khr.expenses[0]?.amount).toBe(4101);
    expect(khr.expenses[0]?.exchangeRate).toBeGreaterThan(0);
    expect(khr.expenses[0]?.usdAmount).toBe(1);
  });

  it("rejects invalid amount, currency, date, FX, category and dangling project references", () => {
    const db = getDB();
    expect(() => saveExpense(db, expense({ amount: 0 }))).toThrow(/greater than zero/i);
    expect(() => saveExpense(db, expense({ amount: 0.001 }))).toThrow(/minor currency unit/i);
    expect(() => saveExpense(db, expense({ amount: -1 }))).toThrow(/greater than zero/i);
    expect(() => saveExpense(db, expense({ amount: Number.NaN }))).toThrow(/greater than zero/i);
    expect(() => saveExpense(db, expense({ amount: 1e308 }))).toThrow(/supported range/i);
    expect(() => saveExpense(db, expense({ account: "Other" as unknown as NonNullable<Expense["account"]> }))).toThrow(/account/i);
    expect(() => saveExpense(db, expense({ currency: "EUR" as unknown as Expense["currency"] }))).toThrow(/currency/i);
    expect(() => saveExpense(db, expense({ date: "2026-02-30" }))).toThrow(/date/i);
    expect(() => saveExpense(db, expense({ exchangeRate: -1 }))).toThrow(/exchange rate/i);
    expect(() => saveExpense(db, expense({ category: "Food" }))).toThrow(/category/i);
    expect(() => saveExpense(db, expense({ projectId: "missing-project" }))).toThrow(/project/i);
    expect(() => saveExpense(db, expense({
      account: "Personal",
      category: "Food",
      projectId: "existing-project",
    }))).toThrow(/Personal expenses/i);
  });

  it("updates an existing expense without duplicating its ID and preserves historical FX when unchanged", () => {
    const db = getDB();
    const first = saveExpense(db, expense({ exchangeRate: 4000 }));
    const edited = saveExpense(first, expense({
      amount: 12.345,
      description: "Edited description",
    }));
    expect(edited.expenses.filter((item) => item.id === "phase2-expense")).toHaveLength(1);
    expect(edited.expenses.find((item) => item.id === "phase2-expense")?.exchangeRate).toBe(4000);
  });

  it("keeps invoice paid status exact to the currency's minor unit", () => {
    const document = inv({ currency: "USD", due: "2099-12-31" });
    expect(invoiceStatus(document, 99.99)).toBe("Partial");
    expect(invoiceStatus(document, 100)).toBe("Paid");
  });

  it("requires quotations to be sent before a response and prevents terminal response reversal", () => {
    const db = getDB();
    const draftAccepted = inv({
      id: "phase2-draft-accepted",
      kind: "Quotation",
      sent: false,
      response: "Accepted",
    });
    expect(() => saveDocument(db, draftAccepted)).toThrow(/must be sent/i);

    const pending = inv({
      id: "phase2-terminal-quote",
      kind: "Quotation",
      sent: true,
      response: "Pending",
    });
    const accepted = saveDocument(db, { ...pending, response: "Accepted" });
    const acceptedQuote = accepted.invoices.find((item) => item.id === pending.id)!;
    expect(() => saveDocument(accepted, {
      ...acceptedQuote,
      response: "Declined",
    })).toThrow(/response is final/i);
    expect(() => saveDocument(accepted, {
      ...acceptedQuote,
      sent: false,
    })).toThrow(/reverted to Draft/i);
  });

  it("does not permit changing a document kind in place", () => {
    const db = getDB();
    const quotation = inv({ id: "phase2-kind", kind: "Quotation" });
    const saved = saveDocument(db, quotation);
    const existing = saved.invoices.find((item) => item.id === quotation.id)!;
    expect(() => saveDocument(saved, { ...existing, kind: "Invoice" })).toThrow(/type cannot be changed/i);
  });
  it("rejects invalid document and payment FX snapshots", () => {
    const db = getDB();
    expect(() => saveDocument(db, inv({
      id: "phase2-invalid-doc-fx",
      exchangeRate: Number.NaN,
    }))).toThrow(/exchange rate/i);
    const invoice = saveDocument(db, inv({
      id: "phase2-invalid-payment-fx",
      sent: true,
      exchangeRate: 4100,
    }));
    const target = invoice.invoices.find((item) => item.id === "phase2-invalid-payment-fx")!;
    expect(() => recordPayment(invoice, {
      id: "phase2-invalid-fx-payment",
      invoiceId: target.id,
      date: "2026-12-03",
      amount: 1,
      currency: "USD",
      exchangeRate: -1,
      method: "Cash",
      reference: "",
    })).toThrow(/exchange rate/i);
  });

});
