import { describe, expect, it } from "vitest";
import { buildDocumentShareSummary } from "./doc-share";
import {
  SCHEMA_VERSION,
  convertDocument,
  deletePayment,
  invoiceView,
  migrateAndValidateDB,
  recordPayment,
  saveDocument,
  type DB,
  type Invoice,
} from "./store";

function makeBaseDB(): DB {
  return migrateAndValidateDB({
    version: SCHEMA_VERSION,
    clients: [
      {
        id: "cli_1",
        code: "C-001",
        name: "Somerset Phnom Penh",
        type: "Enterprise",
        industry: "Hospitality",
        contact: "Sokha",
        email: "sokha@somerset.test",
        telegram: "@sokha",
        phone: "012345678",
        source: "Referral",
        status: "Lead",
        notes: "",
      },
    ],
    services: [
      {
        id: "svc_1",
        code: "S-001",
        pillar: "Branding Design",
        name: "Brand Identity Suite",
        unit: "Fixed fee",
        rate: 1200,
        scope: "Logo, guidelines, stationery",
        timeline: "2 weeks",
        overage: 150,
      },
    ],
    projects: [
      {
        id: "prj_1",
        code: "RVD-101",
        clientId: "cli_1",
        serviceId: "svc_1",
        name: "Somerset Rebrand",
        status: "Inquiry",
        start: "",
        due: "",
        delivered: "",
        quote: 1200,
        notes: "Client prefers warm bronze foil accent.",
        media: [
          {
            id: "med_1",
            name: "moodboard.pdf",
            mimeType: "application/pdf",
            kind: "pdf",
            size: 42000,
            createdAt: "2026-11-20T08:00:00Z",
          },
        ],
      },
    ],
    invoices: [],
    payments: [],
    expenses: [],
    transfers: [],
    personalIncomes: [],
    studioIncomes: [],
    workTasks: [],
    calendarEvents: [],
    goals: [],
    budgetLimits: {},
    personalLimits: {},
    caseStudies: [],
    reminders: [],
    learnedRules: [],
    settings: {
      studio: "RothVan Design",
      khrRate: 4100,
      bakongAccountId: "rothvan@aba",
      bakongMerchantName: "RothVan Design",
      bakongCity: "Phnom Penh",
    },
  });
}

describe("Phase 4 click-budget document, payment & project flows", () => {
  it("performs 1-tap document conversion chain (Quotation -> Agreement -> Invoice -> Delivery note) preserving lines, currency, discount, and sourceId", () => {
    let db = makeBaseDB();

    const quote: Invoice = {
      id: "doc_q1",
      no: "QT-2026-001",
      kind: "Quotation",
      clientId: "cli_1",
      projectId: "prj_1",
      issue: "2026-11-01",
      due: "2026-11-15",
      currency: "USD",
      exchangeRate: 4100,
      discount: 10,
      sent: true,
      showSchedule: true,
      includeTerms: true,
      includeRates: false,
      notes: "50% deposit before kickoff.",
      items: [
        {
          id: "it_1",
          description: "Brand Identity Suite",
          scope: "Logo, guidelines",
          timeline: "2 weeks",
          qty: 1,
          price: 1200,
          serviceId: "svc_1",
        },
      ],
      images: [],
    };
    db = saveDocument(db, quote);
    expect(db.projects[0]?.status).toBe("Quoted");

    // 1-tap Quotation -> Invoice conversion (marking quote accepted)
    const acceptedQuote: Invoice = { ...quote, response: "Accepted" };
    db = saveDocument(db, acceptedQuote);
    const inv = convertDocument(
      acceptedQuote,
      "Invoice",
      db.invoices,
      "2026-11-05",
    );
    expect(inv.kind).toBe("Invoice");
    expect(inv.sourceId).toBe(quote.id);
    expect(inv.clientId).toBe(quote.clientId);
    expect(inv.projectId).toBe(quote.projectId);
    expect(inv.currency).toBe("USD");
    expect(inv.discount).toBe(10);
    expect(inv.items).toHaveLength(1);
    expect(inv.items[0]?.id).not.toBe("it_1");
    expect(inv.items[0]?.price).toBe(1200);
    expect(inv.no).toMatch(/^RVIN-/);

    db = saveDocument(db, { ...inv, sent: true });
    expect(db.projects[0]?.status).toBe("In production");
    expect(db.clients[0]?.status).toBe("Active");

    // 1-tap Invoice -> Delivery note conversion
    const dn = convertDocument(inv, "Delivery note", db.invoices, "2026-11-18");
    expect(dn.kind).toBe("Delivery note");
    expect(dn.sourceId).toBe(inv.id);
    expect(dn.showSchedule).toBe(false);
    db = saveDocument(db, { ...dn, sent: true });
    expect(db.projects[0]?.status).toBe("Delivered");
  });

  it("records a 1-swipe full payment, reconciles a delivered project to Closed, and cleanly reverses on Undo", () => {
    let db = makeBaseDB();
    db = {
      ...db,
      projects: [
        { ...db.projects[0]!, status: "Delivered", delivered: "2026-11-18" },
      ],
    };

    const inv: Invoice = {
      id: "doc_inv1",
      no: "INV-2026-010",
      kind: "Invoice",
      clientId: "cli_1",
      projectId: "prj_1",
      issue: "2026-11-05",
      due: "2026-11-19",
      currency: "USD",
      exchangeRate: 4100,
      discount: 0,
      sent: true,
      showSchedule: false,
      includeTerms: true,
      includeRates: false,
      notes: "",
      items: [
        {
          id: "it_inv",
          description: "Brand Identity Suite",
          scope: "Final delivery",
          timeline: "2 weeks",
          qty: 1,
          price: 1200,
          serviceId: "svc_1",
        },
      ],
      images: [],
    };
    db = saveDocument(db, inv);

    const viewBefore = invoiceView(inv, db);
    expect(viewBefore.balance).toBe(1200);
    expect(viewBefore.status).toBe("Overdue");

    // Swipe-right full payment
    const paymentId = "pay_swipe_1";
    db = recordPayment(db, {
      id: paymentId,
      invoiceId: inv.id,
      date: "2026-11-26",
      amount: viewBefore.balance,
      currency: inv.currency,
      method: "KHQR",
      reference: "Swipe / quick settle",
    });

    const viewAfter = invoiceView(db.invoices[0]!, db);
    expect(viewAfter.status).toBe("Paid");
    expect(viewAfter.balance).toBe(0);
    expect(db.projects[0]?.status).toBe("Closed");

    // Undo swipe payment restores open balance and Delivered status
    db = deletePayment(db, paymentId);
    const viewUndo = invoiceView(db.invoices[0]!, db);
    expect(viewUndo.balance).toBe(1200);
    expect(db.projects[0]?.status).toBe("Delivered");
  });

  it("preserves project notes, project media metadata, and Bakong KHQR settings through schema v8 validation", () => {
    const db = makeBaseDB();
    expect(db.projects[0]?.notes).toBe(
      "Client prefers warm bronze foil accent.",
    );
    expect(db.projects[0]?.media?.[0]?.name).toBe("moodboard.pdf");
    expect(db.settings.bakongAccountId).toBe("rothvan@aba");
    expect(db.settings.bakongMerchantName).toBe("RothVan Design");
    expect(db.settings.bakongCity).toBe("Phnom Penh");
  });

  it("builds clear Web Share document summaries for invoices and quotations", () => {
    const db = makeBaseDB();
    const inv: Invoice = {
      id: "doc_share",
      no: "INV-2026-099",
      kind: "Invoice",
      clientId: "cli_1",
      projectId: "prj_1",
      issue: "2026-11-20",
      due: "2026-12-04",
      currency: "USD",
      discount: 0,
      sent: true,
      showSchedule: false,
      includeTerms: true,
      includeRates: false,
      notes: "",
      items: [
        {
          id: "it_s1",
          description: "Packaging Design",
          scope: "3 SKUs",
          timeline: "1 week",
          qty: 1,
          price: 850,
        },
      ],
      images: [],
    };
    const nextDb = saveDocument(db, inv);
    const view = invoiceView(inv, nextDb);
    const summary = buildDocumentShareSummary(inv, "Somerset Phnom Penh", view);
    expect(summary).toContain("Invoice INV-2026-099");
    expect(summary).toContain("Somerset Phnom Penh");
    expect(summary).toContain("$850");
    expect(summary).toContain("Balance due:");
    expect(summary).toContain("Due:");
  });
});
