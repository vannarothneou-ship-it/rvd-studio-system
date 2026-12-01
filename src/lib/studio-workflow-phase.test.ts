import { describe, expect, it } from "vitest";
import {
  PROJECT_WORKFLOW_STEPS,
  adjustProjectRevisions,
  resolveProjectWorkflow,
  setWorkflowStepStatus,
  togglePayAfterCompletion,
} from "@/lib/project-workflow";
import {
  addDays,
  cashReceived,
  deletePayment,
  getDB,
  invoiceView,
  recordPayment,
  restorePayment,
  saveDocument,
  studioFinancialSummary,
  today,
  updatePayment,
  updateStudioIncome,
  type DB,
  type Invoice,
  type Payment,
  type Project,
  type StudioIncome,
} from "@/lib/store";

function seedWorkflowDB(): DB {
  const base = getDB();
  const issueDate = today();
  const dueDate = addDays(issueDate, 28);
  const client = {
    id: "cl-wf-1",
    code: "RVD-W1",
    name: "Kampuchea Roast Co.",
    type: "F&B",
    industry: "Coffee",
    contact: "Dara",
    email: "dara@example.com",
    telegram: "@dara",
    phone: "+85512345678",
    source: "Referral",
    status: "Active",
    notes: "",
  };
  const project: Project = {
    id: "prj-wf-1",
    code: "RVD-301",
    clientId: client.id,
    serviceId: base.services[0]?.id ?? "",
    name: "Brand Identity & Packaging",
    status: "Quoted",
    start: "2026-10-01",
    due: dueDate,
    delivered: "",
    quote: 1000,
    workflow: {
      revisionCount: 1,
      maxIncludedRevisions: 3,
      payAfterCompletion: false,
    },
  };
  const invoice: Invoice = {
    id: "inv-wf-1",
    no: "RVIN-261101",
    kind: "Invoice",
    clientId: client.id,
    projectId: project.id,
    issue: issueDate,
    due: dueDate,
    currency: "USD",
    discount: 0,
    sent: true,
    showSchedule: false,
    includeTerms: true,
    includeRates: false,
    notes: "",
    images: [],
    paymentMode: "deposit",
    paymentStatusOverride: "Auto",
    sectionOrder: ["details", "items", "payments", "totals"],
    items: [
      {
        id: "it-wf-1",
        description: "Brand Identity System",
        scope: "Logo, guidelines, packaging",
        timeline: "3 weeks",
        qty: 1,
        price: 1000,
      },
    ],
  };
  return {
    ...base,
    clients: [client],
    projects: [project],
    invoices: [invoice],
    payments: [],
    studioIncome: [],
    expenses: [],
  };
}

describe("Editable Studio Income Dates, Flexible Payments, & Project Workflow", () => {
  it("supports backdating Studio Income and updates monthly totals immediately", () => {
    const db = seedWorkflowDB();
    const directIncome: StudioIncome = {
      id: "sinc-manual-1",
      date: "2026-11-15",
      source: "Wayfinding consult",
      description: "On-site audit",
      amount: 250,
      currency: "USD",
      method: "KHQR",
      accountMethod: "KHQR",
      reference: "Audit-01",
    };

    const withIncome = updateStudioIncome(db, directIncome);
    expect(cashReceived(withIncome, "2026-11")).toBeCloseTo(250, 2);
    expect(cashReceived(withIncome, "2026-09")).toBe(0);

    // Backdate from Nov to Sep
    const backdated = updateStudioIncome(withIncome, {
      ...directIncome,
      date: "2026-09-20",
    });
    expect(cashReceived(backdated, "2026-11")).toBe(0);
    expect(cashReceived(backdated, "2026-09")).toBeCloseTo(250, 2);
    expect(
      studioFinancialSummary(backdated, "2026-09").unmatchedStudioIncomeUSD,
    ).toBeCloseTo(250, 2);
  });

  it("tracks multiple partial payments (30% deposit, 50% milestone, 20% final) and syncs dates with Studio Income", () => {
    let db = seedWorkflowDB();
    const inv = db.invoices[0]!;

    expect(invoiceView(inv, db).paymentStatusLabel).toBe("Unpaid");

    // 30% deposit
    const p1: Payment = {
      id: "pay-wf-30",
      invoiceId: inv.id,
      date: "2026-11-02",
      amount: 300,
      currency: "USD",
      method: "KHQR",
      status: "Deposit",
      reference: "30% Deposit",
      note: "Initial kickoff",
    };
    db = recordPayment(db, p1);
    let view = invoiceView(db.invoices[0]!, db);
    expect(view.totalPaid).toBeCloseTo(300, 2);
    expect(view.remainingBalance).toBeCloseTo(700, 2);
    expect(view.paidPct).toBe(30);
    expect(view.status).toBe("Partial");
    expect(view.paymentStatusLabel).toBe("Partially Paid (30%)");

    // Edit date via linked Studio Income row and ensure bidirectional sync
    const linkedSi = (db.studioIncome ?? []).find(
      (s) => s.linkedPaymentId === p1.id || s.id === `sinc-pay-${p1.id}`,
    );
    expect(linkedSi).toBeDefined();
    db = updateStudioIncome(db, {
      ...linkedSi!,
      date: "2026-10-28",
      method: "ABA Transfer",
    });
    const updatedP1 = db.payments.find((p) => p.id === p1.id)!;
    expect(updatedP1.date).toBe("2026-10-28");
    expect(updatedP1.method).toBe("ABA Transfer");
    expect(cashReceived(db, "2026-10")).toBeCloseTo(300, 2);
    expect(cashReceived(db, "2026-11")).toBe(0);

    // 50% second installment -> 80% paid
    const p2: Payment = {
      id: "pay-wf-50",
      invoiceId: inv.id,
      date: "2026-11-12",
      amount: 500,
      currency: "USD",
      method: "Credit",
      status: "Partial",
      reference: "50% Progress",
    };
    db = recordPayment(db, p2);
    view = invoiceView(db.invoices[0]!, db);
    expect(view.totalPaid).toBeCloseTo(800, 2);
    expect(view.remainingBalance).toBeCloseTo(200, 2);
    expect(view.paidPct).toBe(80);
    expect(view.paymentStatusLabel).toBe("Partially Paid (80%)");

    // Final 20% payment -> Paid
    const p3: Payment = {
      id: "pay-wf-20",
      invoiceId: inv.id,
      date: "2026-11-25",
      amount: 200,
      currency: "USD",
      method: "Cash",
      status: "Final Balance",
      reference: "Final 20%",
    };
    db = recordPayment(db, p3);
    view = invoiceView(db.invoices[0]!, db);
    expect(view.totalPaid).toBeCloseTo(1000, 2);
    expect(view.remainingBalance).toBeCloseTo(0, 2);
    expect(view.status).toBe("Paid");
    expect(view.paymentStatusLabel).toBe("Paid");

    // Update payment metadata directly
    db = updatePayment(db, {
      ...p2,
      date: "2026-11-14",
      note: "Updated receipt date",
    });
    expect(db.payments.find((p) => p.id === p2.id)?.date).toBe("2026-11-14");
    expect(
      db.studioIncome?.find((s) => s.linkedPaymentId === p2.id)?.date,
    ).toBe("2026-11-14");
  });

  it("keeps payment and Studio Income mirrors consistent through delete and restore", () => {
    let db = seedWorkflowDB();
    const inv = db.invoices[0]!;
    const payment: Payment = {
      id: "pay-wf-delete-1",
      invoiceId: inv.id,
      date: "2026-11-08",
      amount: 300,
      currency: "USD",
      method: "KHQR",
      status: "Deposit",
      reference: "Kickoff deposit",
      note: "30% to start",
    };

    db = recordPayment(db, payment);
    const linkedId = `sinc-pay-${payment.id}`;
    expect(db.studioIncome?.some((entry) => entry.id === linkedId)).toBe(true);
    expect(invoiceView(inv, db).totalPaid).toBe(300);

    db = deletePayment(db, payment.id);
    expect(db.payments.some((entry) => entry.id === payment.id)).toBe(false);
    expect(db.studioIncome?.some((entry) => entry.id === linkedId)).toBe(false);
    expect(invoiceView(inv, db).totalPaid).toBe(0);

    db = restorePayment(db, payment);
    expect(db.payments.some((entry) => entry.id === payment.id)).toBe(true);
    expect(
      db.studioIncome?.filter((entry) => entry.linkedPaymentId === payment.id),
    ).toHaveLength(1);
    expect(invoiceView(inv, db).totalPaid).toBe(300);
  });

  it("supports Pay Upon Completion mode, explicit status override, and Bento sectionOrder persistence", () => {
    let db = seedWorkflowDB();
    const inv: Invoice = {
      ...db.invoices[0]!,
      paymentMode: "pay-upon-completion",
      paymentStatusOverride: "Auto",
      sectionOrder: ["totals", "items", "details", "payments"],
    };
    db = saveDocument(db, inv);

    const saved = db.invoices.find((i) => i.id === inv.id)!;
    expect(saved.sectionOrder).toEqual([
      "totals",
      "items",
      "details",
      "payments",
    ]);
    expect(invoiceView(saved, db).paymentStatusLabel).toBe(
      "Pay Upon Completion",
    );

    // Explicit status override
    const overridden = saveDocument(db, {
      ...saved,
      paymentStatusOverride: "Paid",
    });
    expect(
      invoiceView(
        overridden.invoices.find((i) => i.id === inv.id)!,
        overridden,
      ).paymentStatusLabel,
    ).toBe("Paid");
  });

  it("resolves the 11-step workflow, revision tracking, optional skips, and Pay After Completion", () => {
    const db = seedWorkflowDB();
    const project = db.projects[0]!;

    expect(PROJECT_WORKFLOW_STEPS.map((s) => s.key)).toEqual([
      "inquiry",
      "quotation",
      "agreement",
      "deposit",
      "design-iterations",
      "client-approve",
      "invoice",
      "delivery-note",
      "final-payment",
      "deliver-file",
      "done",
    ]);

    // Revisions: 1/3 -> bump +3 -> 4/3 (+1 extra)
    let wf = adjustProjectRevisions(project.workflow, 3);
    let resolved = resolveProjectWorkflow({ ...project, workflow: wf }, db);
    expect(resolved.revisionCount).toBe(4);
    expect(resolved.extraRevisions).toBe(1);
    expect(resolved.revisionLabel).toBe("4/3 (+1 extra)");

    // Optional steps can be marked skipped; Pay After Completion unblocks deposit & delivery
    wf = setWorkflowStepStatus(wf, "agreement", "skipped");
    wf = setWorkflowStepStatus(wf, "delivery-note", "skipped");
    wf = togglePayAfterCompletion(wf, true);
    resolved = resolveProjectWorkflow(
      { ...project, status: "In production", workflow: wf },
      db,
    );

    const agreementStep = resolved.steps.find((s) => s.key === "agreement")!;
    const depositStep = resolved.steps.find((s) => s.key === "deposit")!;
    const deliveryNoteStep = resolved.steps.find(
      (s) => s.key === "delivery-note",
    )!;
    const deliverFileStep = resolved.steps.find(
      (s) => s.key === "deliver-file",
    )!;

    expect(agreementStep.status).toBe("skipped");
    expect(deliveryNoteStep.status).toBe("skipped");
    expect(depositStep.status).toBe("skipped");
    expect(resolved.payAfterCompletion).toBe(true);
    expect(deliverFileStep.autoReason).toContain("before final payment");
  });
});
