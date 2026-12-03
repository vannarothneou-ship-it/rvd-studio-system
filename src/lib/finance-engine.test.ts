import { describe, expect, it } from "vitest";
import {
  buildAccountBalances,
  buildClientConcentration,
  buildProjectProfitability,
  buildReceivablesAgeing,
  buildRunwayMetrics,
  buildScopeSummaryTrace,
  buildThreeMonthCashForecast,
  detectRecurringExpenses,
} from "./finance-engine";
import { getDB, workspaceBalances, type Client, type DB } from "./store";

function makeClient(id: string, name: string, code: string): Client {
  return {
    id,
    code,
    name,
    type: "SME",
    industry: "Retail",
    contact: "Contact",
    email: `${id}@example.test`,
    telegram: "",
    phone: "",
    source: "Referral",
    status: "Active",
    notes: "",
  };
}

function makeFixtureDB(): DB {
  const base = getDB();
  return {
    ...base,
    settings: {
      ...base.settings,
      khrRate: 4000,
      planningReservePct: 10,
    },
    clients: [
      makeClient("cli-a", "Mekong Coffee", "CL-A"),
      makeClient("cli-b", "Borey Design Co", "CL-B"),
    ],
    projects: [
      {
        id: "prj-1",
        code: "RV-101",
        clientId: "cli-a",
        serviceId: "",
        name: "Mekong Identity",
        status: "In production",
        start: "2026-10-01",
        due: "2026-12-15",
        delivered: "",
        quote: 2000,
      },
      {
        id: "prj-2",
        code: "RV-102",
        clientId: "cli-b",
        serviceId: "",
        name: "Borey Packaging",
        status: "In production",
        start: "2026-10-15",
        due: "2026-12-20",
        delivered: "",
        quote: 500,
      },
    ],
    invoices: [
      // Paid $1,000 + $500 open due in Dec 2026 (Current as of 2026-11-26)
      {
        id: "inv-1",
        kind: "Invoice",
        no: "INV-2026-001",
        clientId: "cli-a",
        projectId: "prj-1",
        issue: "2026-11-01",
        due: "2026-12-05",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-1",
            description: "Brand identity",
            scope: "Logo & identity",
            timeline: "4 weeks",
            qty: 1,
            price: 1500,
          },
        ],
        images: [],
      },
      // Overdue 15 days (1-30d bucket): due 2026-11-11 vs ref 2026-11-26
      {
        id: "inv-2",
        kind: "Invoice",
        no: "INV-2026-002",
        clientId: "cli-b",
        projectId: "prj-2",
        issue: "2026-10-20",
        due: "2026-11-11",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-2",
            description: "Packaging sprint",
            scope: "Packaging",
            timeline: "2 weeks",
            qty: 1,
            price: 400,
          },
        ],
        images: [],
      },
      // Overdue 70 days (61+d bucket): due 2026-09-17 vs ref 2026-11-26
      {
        id: "inv-3",
        kind: "Invoice",
        no: "INV-2026-003",
        clientId: "cli-a",
        projectId: "prj-1",
        issue: "2026-09-01",
        due: "2026-09-17",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-3",
            description: "Print rollout",
            scope: "Print",
            timeline: "2 weeks",
            qty: 1,
            price: 300,
          },
        ],
        images: [],
      },
      // Draft invoice (sent: false) must NEVER enter Open A/R or client concentration
      {
        id: "inv-draft",
        kind: "Invoice",
        no: "INV-2026-DRAFT",
        clientId: "cli-b",
        projectId: "prj-2",
        issue: "2026-11-20",
        due: "2026-12-30",
        currency: "USD",
        discount: 0,
        sent: false,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-4",
            description: "Optional add-on",
            scope: "Extra",
            timeline: "1 week",
            qty: 1,
            price: 9000,
          },
        ],
        images: [],
      },
    ],
    payments: [
      {
        id: "pay-1",
        invoiceId: "inv-1",
        date: "2026-11-05",
        amount: 1000,
        currency: "USD",
        exchangeRate: 4000,
        usdAmount: 1000,
        method: "Bank transfer",
        reference: "ABA-1",
      },
    ],
    studioIncome: [
      {
        id: "sinc-1",
        date: "2026-10-10",
        source: "Retainer",
        accountMethod: "KHQR",
        method: "KHQR",
        description: "Monthly advisory",
        amount: 800000,
        currency: "KHR",
        exchangeRate: 4000,
        usdAmount: 200,
        reference: "",
      },
    ],
    personalIncome: [
      {
        id: "pinc-1",
        date: "2026-11-01",
        source: "Salary",
        accountMethod: "Debit",
        description: "Owner pay",
        amount: 600,
        currency: "USD",
        exchangeRate: 4000,
        usdAmount: 600,
      },
    ],
    expenses: [
      {
        id: "exp-s1",
        date: "2026-11-03",
        projectId: "prj-1",
        category: "Printing and production",
        vendor: "Bank transfer",
        description: "Sample book proof",
        amount: 250,
        currency: "USD",
        exchangeRate: 4000,
        usdAmount: 250,
        receipt: "",
        account: "Studio",
        recurrence: "none",
      },
      {
        id: "exp-s-sub",
        date: "2026-11-08",
        projectId: "",
        category: "Software and subscriptions",
        vendor: "Debit",
        description: "Figma Pro",
        amount: 15,
        currency: "USD",
        exchangeRate: 4000,
        usdAmount: 15,
        receipt: "",
        account: "Studio",
        recurrence: "monthly",
      },
      {
        id: "exp-p1",
        date: "2026-10-12",
        projectId: "",
        category: "Food",
        vendor: "Cash",
        description: "Grocery market",
        amount: 200000,
        currency: "KHR",
        exchangeRate: 4000,
        usdAmount: 50,
        receipt: "",
        account: "Personal",
        recurrence: "none",
      },
      {
        id: "exp-p2",
        date: "2026-11-12",
        projectId: "",
        category: "Food",
        vendor: "Cash",
        description: "Grocery market",
        amount: 200000,
        currency: "KHR",
        exchangeRate: 4000,
        usdAmount: 50,
        receipt: "",
        account: "Personal",
        recurrence: "none",
      },
    ],
    transfers: [
      // Cross-scope transfer: Studio Bank transfer -> Personal Debit ($300)
      {
        id: "tr-draw",
        date: "2026-11-15",
        fromScope: "Studio",
        toScope: "Personal",
        fromAccount: "Bank transfer",
        toAccount: "Debit",
        amount: 300,
        currency: "USD",
        exchangeRate: 4000,
        usdAmount: 300,
        note: "Owner draw",
      },
      // Intra-scope transfer: Personal Debit -> Personal Cash ($100)
      {
        id: "tr-atm",
        date: "2026-11-16",
        fromScope: "Personal",
        toScope: "Personal",
        fromAccount: "Debit",
        toAccount: "Cash",
        amount: 400000,
        currency: "KHR",
        exchangeRate: 4000,
        usdAmount: 100,
        note: "ATM withdrawal",
      },
    ],
    goals: [],
    workTasks: [],
    events: [],
    notes: [],
    reminders: [],
    activityLog: [],
  };
}

describe("Phase 3 Finance Engine", () => {
  it("keeps Personal and Studio scopes isolated and adjusts transfers without inflating P&L", () => {
    const db = makeFixtureDB();
    const bal = workspaceBalances(db, "2026-11");

    // Studio P&L inflows = $1000 (payment) + $200 (KHR retainer) = $1200
    // Studio outflows = $250 + $15 = $265
    // Cross-scope draw out = -$300 -> Studio cash balance = $1200 - $265 - $300 = $635
    expect(bal.studioInAll).toBe(1200);
    expect(bal.studioOutAll).toBe(265);
    expect(bal.studioTransferDelta).toBe(-300);
    expect(bal.studioBalance).toBe(635);

    // Personal P&L inflows = $600
    // Personal outflows = $50 + $50 = $100
    // Cross-scope draw in = +$300 (intra-scope $100 ATM transfer nets to 0)
    // Personal cash balance = $600 - $100 + $300 = $800
    expect(bal.personalInAll).toBe(600);
    expect(bal.personalOutAll).toBe(100);
    expect(bal.personalTransferDelta).toBe(300);
    expect(bal.personalBalance).toBe(800);

    // Combined transfers net to $0 P&L; combinedBalance = 635 + 800 = 1435
    expect(bal.combinedInAll).toBe(1800);
    expect(bal.combinedOutAll).toBe(365);
    expect(bal.combinedBalance).toBe(1435);

    const accounts = buildAccountBalances(db, "Combined");
    const personalDebit = accounts.find((a) => a.key === "Personal:Debit");
    const personalCash = accounts.find((a) => a.key === "Personal:Cash");
    const studioBank = accounts.find((a) => a.key === "Studio:Bank transfer");

    // Personal Debit: +600 salary +300 draw -100 ATM = +800
    expect(personalDebit?.balanceUSD).toBe(800);
    // Personal Cash: +100 ATM - 50 - 50 = 0
    expect(personalCash?.balanceUSD).toBe(0);
    // Studio Bank transfer: +1000 payment - 250 project cost - 300 draw = 450
    expect(studioBank?.balanceUSD).toBe(450);
  });

  it("buckets Open A/R ageing accurately and ignores Draft invoices", () => {
    const db = makeFixtureDB();
    const ageing = buildReceivablesAgeing(db, "2026-11-26");

    // inv-1 ($500 current), inv-2 ($400 1-30d), inv-3 ($300 61+d); draft ignored
    expect(ageing.openCount).toBe(3);
    expect(ageing.totalOpenARUSD).toBe(1200);
    expect(ageing.overdueCount).toBe(2);
    expect(ageing.totalOverdueARUSD).toBe(700);

    const byId = Object.fromEntries(ageing.buckets.map((b) => [b.id, b]));
    expect(byId["current"]?.amountUSD).toBe(500);
    expect(byId["1-30"]?.amountUSD).toBe(400);
    expect(byId["31-60"]?.amountUSD).toBe(0);
    expect(byId["61+"]?.amountUSD).toBe(300);
  });

  it("computes Project Profitability from quotes, invoices, payments, and tagged direct costs", () => {
    const db = makeFixtureDB();
    const rows = buildProjectProfitability(db);
    const prj1 = rows.find((r) => r.projectId === "prj-1");
    expect(prj1).toBeDefined();
    expect(prj1?.quoteUSD).toBe(2000);
    // inv-1 (1500) + inv-3 (300) = 1800
    expect(prj1?.invoicedUSD).toBe(1800);
    expect(prj1?.collectedUSD).toBe(1000);
    expect(prj1?.directCostUSD).toBe(250);
    expect(prj1?.netCollectedProfitUSD).toBe(750);
    expect(prj1?.unbilledQuoteUSD).toBe(200);
    expect(prj1?.marginPct).toBe(75);
  });

  it("flags client concentration when one client accounts for >= 40% of billed revenue or open A/R", () => {
    const db = makeFixtureDB();
    const conc = buildClientConcentration(db, 40);
    // cli-a billed: 1500 + 300 = 1800 / 2200 = 81.8%
    expect(conc.totalBilledUSD).toBe(2200);
    expect(conc.flagged).toBe(true);
    expect(conc.topBilledClient?.clientId).toBe("cli-a");
    expect(conc.topBilledClient?.billedSharePct).toBeGreaterThanOrEqual(81);
    expect(conc.flagReason).toBeTruthy();

    // Even split (300, 350, 350 across 3 clients) -> max 35% -> not flagged at 40%
    const evenDb: DB = {
      ...db,
      clients: [...db.clients, makeClient("cli-c", "Client C", "CL-C")],
      invoices: [
        {
          id: "e1",
          kind: "Invoice",
          no: "1",
          clientId: "cli-a",
          projectId: "",
          issue: "2026-11-01",
          due: "2026-12-01",
          currency: "USD",
          discount: 0,
          sent: true,
          showSchedule: false,
          includeTerms: false,
          includeRates: false,
          notes: "",
          items: [
            {
              id: "ei-1",
              description: "A",
              scope: "",
              timeline: "",
              qty: 1,
              price: 300,
            },
          ],
          images: [],
        },
        {
          id: "e2",
          kind: "Invoice",
          no: "2",
          clientId: "cli-b",
          projectId: "",
          issue: "2026-11-01",
          due: "2026-12-01",
          currency: "USD",
          discount: 0,
          sent: true,
          showSchedule: false,
          includeTerms: false,
          includeRates: false,
          notes: "",
          items: [
            {
              id: "ei-2",
              description: "B",
              scope: "",
              timeline: "",
              qty: 1,
              price: 350,
            },
          ],
          images: [],
        },
        {
          id: "e3",
          kind: "Invoice",
          no: "3",
          clientId: "cli-c",
          projectId: "",
          issue: "2026-11-01",
          due: "2026-12-01",
          currency: "USD",
          discount: 0,
          sent: true,
          showSchedule: false,
          includeTerms: false,
          includeRates: false,
          notes: "",
          items: [
            {
              id: "ei-3",
              description: "C",
              scope: "",
              timeline: "",
              qty: 1,
              price: 350,
            },
          ],
          images: [],
        },
      ],
      payments: [],
    };
    expect(buildClientConcentration(evenDb, 40).flagged).toBe(false);
  });

  it("calculates distinct Personal, Studio, and Combined runway estimates", () => {
    const db = makeFixtureDB();
    const runways = buildRunwayMetrics(db, "2026-11-26");

    expect(runways.Personal.liquidBalanceUSD).toBe(800);
    expect(runways.Studio.liquidBalanceUSD).toBe(635);
    expect(runways.Combined.liquidBalanceUSD).toBe(1435);
    expect(runways.Personal.statusLabel).toBeTruthy();
    expect(runways.Studio.grossBurnRunwayMonths).toBeGreaterThan(0);
  });

  it("detects both explicitly tagged recurring bills and repeated multi-month expenses", () => {
    const db = makeFixtureDB();
    const combinedRec = detectRecurringExpenses(db, "Combined", "2026-11-26");
    const tagged = combinedRec.items.find((i) => i.expenseId === "exp-s-sub");
    const detected = combinedRec.items.find(
      (i) => i.source === "detected" && i.label === "Grocery market",
    );

    expect(tagged).toBeDefined();
    expect(tagged?.source).toBe("tagged");
    expect(tagged?.monthlyEquivalentUSD).toBe(15);

    expect(detected).toBeDefined();
    expect(detected?.occurrences).toBe(2);
    expect(detected?.monthlyEquivalentUSD).toBe(50);
    expect(combinedRec.monthlyTotalUSD).toBe(65);
  });

  it("produces an Estimate-labeled 3-month forecast with reserve deduction and transparent calculation inputs", () => {
    const db = makeFixtureDB();
    const fc = buildThreeMonthCashForecast(db, "Studio", "2026-11-26");

    expect(fc.isEstimate).toBe(true);
    expect(fc.startingBalanceUSD).toBe(635);
    expect(fc.reservePct).toBe(10);
    expect(fc.months).toHaveLength(3);

    // Month 1 (2026-12):
    // avgIn = 1200 / 3 = $400
    // scheduledAR = $500 (due 2026-12-05) + 70% of $700 overdue ($490) = $990
    // totalProjectedIn = $1390
    // baselineOut = max(265/3=88.33, recurring 15) = $88.33
    // gross net = 1390 - 88.33 = 1301.67; 10% reserve = 130.17
    const m1 = fc.months[0]!;
    expect(m1.isEstimate).toBe(true);
    expect(m1.baselineInUSD).toBe(400);
    expect(m1.scheduledArUSD).toBe(990);
    expect(m1.totalProjectedInUSD).toBe(1390);
    expect(m1.reserveSetAsideUSD).toBeCloseTo(130.17, 2);
    expect(fc.calculationInputs.length).toBeGreaterThanOrEqual(4);
    expect(fc.calculationSummary.toLowerCase()).toContain("estimate");
  });

  it("reconciles every scope summary trace back to source transactions", () => {
    const db = makeFixtureDB();
    for (const scope of ["Personal", "Studio", "Combined"] as const) {
      const trace = buildScopeSummaryTrace(db, scope, "2026-11-26");
      const reconciled =
        Math.round(
          (trace.inflowsUSD - trace.outflowsUSD + trace.netTransferDeltaUSD) *
            100,
        ) / 100;
      expect(reconciled).toBe(trace.liquidBalanceUSD);
      expect(trace.items.length).toBeGreaterThan(0);
    }
  });
});
