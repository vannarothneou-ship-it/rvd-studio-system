import type {
  DB,
  DocumentType,
  Invoice,
  Payment,
  Project,
  ProjectWorkflowState,
  ProjectWorkflowStepKey,
  ProjectWorkflowStepStatus,
} from "./domain/types";
import {
  documentKind,
  invoiceTotals,
  isInvoice,
  recordToUSD,
  safeKhrRate,
  toUSD,
} from "./domain/document-finance";

export interface WorkflowStepDefinition {
  key: ProjectWorkflowStepKey;
  order: number;
  label: string;
  shortLabel: string;
  optional: boolean;
  linkedDocKind?: DocumentType | undefined;
}

export const PROJECT_WORKFLOW_STEPS: readonly WorkflowStepDefinition[] = [
  {
    key: "inquiry",
    order: 1,
    label: "Client Inquiry",
    shortLabel: "Inquiry",
    optional: false,
  },
  {
    key: "quotation",
    order: 2,
    label: "Quotation",
    shortLabel: "Quotation",
    optional: false,
    linkedDocKind: "Quotation",
  },
  {
    key: "agreement",
    order: 3,
    label: "Agreement (Optional)",
    shortLabel: "Agreement",
    optional: true,
    linkedDocKind: "Agreement",
  },
  {
    key: "deposit",
    order: 4,
    label: "Client Deposit (Optional)",
    shortLabel: "Deposit",
    optional: true,
  },
  {
    key: "design-iterations",
    order: 5,
    label: "Design Iterations (Revision 2–3 times)",
    shortLabel: "Iterations",
    optional: false,
  },
  {
    key: "client-approve",
    order: 6,
    label: "Client Approve",
    shortLabel: "Approve",
    optional: false,
  },
  {
    key: "invoice",
    order: 7,
    label: "Invoice",
    shortLabel: "Invoice",
    optional: false,
    linkedDocKind: "Invoice",
  },
  {
    key: "delivery-note",
    order: 8,
    label: "Delivery Note (Optional)",
    shortLabel: "Delivery Note",
    optional: true,
    linkedDocKind: "Delivery note",
  },
  {
    key: "final-payment",
    order: 9,
    label: "Client Final Payment",
    shortLabel: "Final Payment",
    optional: false,
  },
  {
    key: "deliver-file",
    order: 10,
    label: "Deliver File to Client",
    shortLabel: "Deliver File",
    optional: false,
  },
  {
    key: "done",
    order: 11,
    label: "Done",
    shortLabel: "Done",
    optional: false,
  },
] as const;

export interface ResolvedWorkflowStep extends WorkflowStepDefinition {
  status: ProjectWorkflowStepStatus;
  autoReason: string;
  overridden: boolean;
  linkedDoc?: Invoice | undefined;
}

export interface ResolvedProjectWorkflow {
  steps: ResolvedWorkflowStep[];
  currentStep: ResolvedWorkflowStep;
  completedCount: number;
  skippedCount: number;
  activeTotalCount: number;
  progressPct: number;
  revisionCount: number;
  maxIncludedRevisions: number;
  extraRevisions: number;
  revisionLabel: string;
  payAfterCompletion: boolean;
  totalInvoicedUSD: number;
  totalPaidUSD: number;
  remainingBalanceUSD: number;
  paidPct: number;
  paymentSummaryLabel: string;
  docsByKind: Partial<Record<DocumentType, Invoice[]>>;
}

export function resolveProjectWorkflow(
  project: Project,
  db: Pick<DB, "invoices" | "payments" | "settings">,
): ResolvedProjectWorkflow {
  const wf = project.workflow ?? {};
  const overrides = wf.stepStates ?? {};
  const docs = db.invoices.filter((d) => d.projectId === project.id);

  const docsByKind: Partial<Record<DocumentType, Invoice[]>> = {};
  for (const doc of docs) {
    const k = documentKind(doc);
    const list = docsByKind[k] ?? [];
    list.push(doc);
    docsByKind[k] = list;
  }

  const quotations = docsByKind["Quotation"] ?? [];
  const agreements = docsByKind["Agreement"] ?? [];
  const invoices = docsByKind["Invoice"] ?? [];
  const deliveryNotes = docsByKind["Delivery note"] ?? [];

  const invIds = new Set(invoices.map((i) => i.id));
  const projectPayments: Payment[] = db.payments.filter((p) =>
    invIds.has(p.invoiceId),
  );
  const khrRate = safeKhrRate(db.settings.khrRate);

  let totalInvoicedUSD = 0;
  for (const inv of invoices) {
    if (!isInvoice(inv)) continue;
    const invRate = safeKhrRate(inv.exchangeRate ?? khrRate);
    totalInvoicedUSD += toUSD(invoiceTotals(inv).total, inv.currency, invRate);
  }
  const totalPaidUSD = projectPayments.reduce(
    (s, p) => s + recordToUSD(p, safeKhrRate(p.exchangeRate ?? khrRate)),
    0,
  );
  const remainingBalanceUSD = Math.max(0, totalInvoicedUSD - totalPaidUSD);
  const paidPct =
    totalInvoicedUSD > 0.005
      ? Math.min(100, Math.round((totalPaidUSD / totalInvoicedUSD) * 100))
      : 0;

  const payAfterCompletion =
    Boolean(wf.payAfterCompletion) ||
    invoices.some((i) => i.paymentMode === "pay-upon-completion");

  const hasDeposit =
    projectPayments.some(
      (p) =>
        p.status === "Deposit" ||
        /deposit|30%|50%/i.test(`${p.reference} ${p.note ?? ""}`),
    ) ||
    (totalPaidUSD > 0.005 && remainingBalanceUSD > 0.005);

  const isFullyPaid = totalInvoicedUSD > 0.005 && remainingBalanceUSD <= 0.005;

  const hasQuote = quotations.length > 0 || project.status !== "Inquiry";
  const quoteAccepted =
    quotations.some((q) => q.response === "Accepted") ||
    ["In production", "Delivered", "Closed"].includes(project.status);
  const hasAgreement = agreements.length > 0;
  const agreementSigned = agreements.some(
    (a) => a.response === "Accepted" || Boolean(a.confirmedOn),
  );
  const hasInvoice = invoices.length > 0;
  const hasDeliveryNote = deliveryNotes.length > 0;
  const deliveryReceived =
    deliveryNotes.some((d) => d.response === "Accepted") ||
    ["Delivered", "Closed"].includes(project.status);

  const revisionCount = Math.max(0, wf.revisionCount ?? 0);
  const maxIncludedRevisions = Math.max(1, wf.maxIncludedRevisions ?? 3);
  const extraRevisions = Math.max(0, revisionCount - maxIncludedRevisions);
  const revisionLabel =
    extraRevisions > 0
      ? `${revisionCount}/${maxIncludedRevisions} (+${extraRevisions} extra)`
      : `${revisionCount}/${maxIncludedRevisions}`;

  const rawAutoStatus = (
    key: ProjectWorkflowStepKey,
  ): { status: ProjectWorkflowStepStatus; reason: string } => {
    switch (key) {
      case "inquiry":
        return { status: "completed", reason: "Project brief logged" };
      case "quotation":
        if (quotations.some((q) => q.response === "Accepted")) {
          return { status: "completed", reason: "Quotation accepted" };
        }
        if (quotations.some((q) => q.sent)) {
          return { status: "active", reason: "Quotation sent" };
        }
        if (hasQuote) {
          return {
            status:
              project.status === "Quoted" || quotations.length > 0
                ? "active"
                : "completed",
            reason: quotations[0]?.no || project.status,
          };
        }
        return { status: "pending", reason: "Create quotation" };
      case "agreement":
        if (agreementSigned) {
          return { status: "completed", reason: "Agreement signed" };
        }
        if (hasAgreement) {
          return {
            status: "active",
            reason: agreements[0]?.no || "Awaiting sign-off",
          };
        }
        return { status: "pending", reason: "Optional agreement" };
      case "deposit":
        if (payAfterCompletion && totalPaidUSD <= 0.005) {
          return {
            status: "skipped",
            reason: "Pay After Completion enabled",
          };
        }
        if (hasDeposit || isFullyPaid) {
          return {
            status: "completed",
            reason: isFullyPaid
              ? "Paid in full"
              : `${paidPct}% paid ($${Math.round(totalPaidUSD)})`,
          };
        }
        return { status: "pending", reason: "Optional upfront deposit" };
      case "design-iterations":
        if (
          ["Delivered", "Closed"].includes(project.status) ||
          deliveryReceived
        ) {
          return {
            status: "completed",
            reason: `Approved after ${revisionLabel} rounds`,
          };
        }
        if (project.status === "In production" || revisionCount > 0) {
          return {
            status: "active",
            reason: `Revisions ${revisionLabel}`,
          };
        }
        return {
          status: "pending",
          reason: `Up to ${maxIncludedRevisions} included rounds`,
        };
      case "client-approve":
        if (
          ["Delivered", "Closed"].includes(project.status) ||
          deliveryReceived
        ) {
          return { status: "completed", reason: "Client approved" };
        }
        if (quoteAccepted && project.status === "In production") {
          return { status: "active", reason: "Awaiting final approval" };
        }
        return { status: "pending", reason: "Pending design approval" };
      case "invoice":
        if (isFullyPaid) {
          return {
            status: "completed",
            reason: invoices[0]?.no || "Invoice paid",
          };
        }
        if (invoices.some((i) => i.sent || totalPaidUSD > 0.005)) {
          return {
            status: totalPaidUSD > 0.005 ? "completed" : "active",
            reason: payAfterCompletion
              ? "Pay upon completion"
              : invoices[0]?.no || "Invoice issued",
          };
        }
        if (hasInvoice) {
          return {
            status: "active",
            reason: `${invoices[0]?.no || "Invoice"} draft`,
          };
        }
        return { status: "pending", reason: "Issue project invoice" };
      case "delivery-note":
        if (deliveryNotes.some((d) => d.response === "Accepted")) {
          return { status: "completed", reason: "Delivery signed" };
        }
        if (hasDeliveryNote) {
          return {
            status: "active",
            reason: deliveryNotes[0]?.no || "Sent for receipt",
          };
        }
        return { status: "pending", reason: "Optional handover note" };
      case "final-payment":
        if (isFullyPaid) {
          return { status: "completed", reason: "100% settled" };
        }
        if (totalPaidUSD > 0.005) {
          return {
            status: "active",
            reason: `${paidPct}% paid · balance left`,
          };
        }
        if (payAfterCompletion) {
          return {
            status:
              deliveryReceived || project.status === "Delivered"
                ? "active"
                : "pending",
            reason: "Pay After Completion (unblocked)",
          };
        }
        return { status: "pending", reason: "Awaiting final balance" };
      case "deliver-file":
        if (
          Boolean(wf.deliveredFileDate || wf.deliveredFileLink) ||
          ["Delivered", "Closed"].includes(project.status) ||
          deliveryReceived
        ) {
          return {
            status: "completed",
            reason: wf.deliveredFileDate
              ? `Sent ${wf.deliveredFileDate}`
              : "Files delivered",
          };
        }
        if (hasDeliveryNote || isFullyPaid || payAfterCompletion) {
          return {
            status: "pending",
            reason: payAfterCompletion
              ? "Ready to deliver before final payment"
              : "Prepare final source files",
          };
        }
        return { status: "pending", reason: "Deliver final assets" };
      case "done":
        if (
          project.status === "Closed" ||
          (isFullyPaid &&
            (["Delivered", "Closed"].includes(project.status) ||
              Boolean(wf.deliveredFileDate)))
        ) {
          return { status: "completed", reason: "Project closed" };
        }
        return { status: "pending", reason: "Final closure" };
    }
  };

  const steps: ResolvedWorkflowStep[] = PROJECT_WORKFLOW_STEPS.map((def) => {
    const manual = overrides[def.key];
    const auto = rawAutoStatus(def.key);
    let status: ProjectWorkflowStepStatus = manual ?? auto.status;
    if (!def.optional && status === "skipped") {
      status = auto.status;
    }
    const linkedDoc = def.linkedDocKind
      ? docsByKind[def.linkedDocKind]?.[0]
      : undefined;
    return {
      ...def,
      status,
      autoReason:
        status === "skipped"
          ? "Optional / Skipped"
          : manual === "completed"
            ? "Marked completed"
            : auto.reason,
      overridden: manual !== undefined,
      linkedDoc,
    };
  });

  const nonSkipped = steps.filter((s) => s.status !== "skipped");
  const completedCount = nonSkipped.filter(
    (s) => s.status === "completed",
  ).length;
  const skippedCount = steps.filter((s) => s.status === "skipped").length;
  const activeTotalCount = Math.max(1, nonSkipped.length);
  const progressPct = Math.round((completedCount / activeTotalCount) * 100);

  const currentStep =
    steps.find((s) => s.status === "active") ??
    steps.find((s) => s.status === "pending") ??
    steps[steps.length - 1]!;

  let paymentSummaryLabel = "No Invoice";
  if (invoices.length > 0 && totalInvoicedUSD > 0.005) {
    if (remainingBalanceUSD <= 0.005) {
      paymentSummaryLabel = "Paid";
    } else if (totalPaidUSD > 0.005) {
      paymentSummaryLabel = `Partially Paid (${paidPct}%)`;
    } else if (payAfterCompletion) {
      paymentSummaryLabel = "Pay Upon Completion";
    } else {
      paymentSummaryLabel = "Unpaid";
    }
  } else if (payAfterCompletion) {
    paymentSummaryLabel = "Pay After Completion";
  }

  return {
    steps,
    currentStep,
    completedCount,
    skippedCount,
    activeTotalCount,
    progressPct,
    revisionCount,
    maxIncludedRevisions,
    extraRevisions,
    revisionLabel,
    payAfterCompletion,
    totalInvoicedUSD,
    totalPaidUSD,
    remainingBalanceUSD,
    paidPct,
    paymentSummaryLabel,
    docsByKind,
  };
}

export function setWorkflowStepStatus(
  workflow: ProjectWorkflowState | undefined,
  stepKey: ProjectWorkflowStepKey,
  status: ProjectWorkflowStepStatus | null,
): ProjectWorkflowState {
  const prevSteps = { ...(workflow?.stepStates ?? {}) };
  if (status === null) {
    delete prevSteps[stepKey];
  } else {
    prevSteps[stepKey] = status;
  }
  return {
    ...(workflow ?? {}),
    stepStates: prevSteps,
  };
}

export function adjustProjectRevisions(
  workflow: ProjectWorkflowState | undefined,
  delta: number,
): ProjectWorkflowState {
  const cur = Math.max(0, workflow?.revisionCount ?? 0);
  return {
    ...(workflow ?? {}),
    revisionCount: Math.max(0, cur + delta),
    maxIncludedRevisions: Math.max(1, workflow?.maxIncludedRevisions ?? 3),
  };
}

export function togglePayAfterCompletion(
  workflow: ProjectWorkflowState | undefined,
  enabled: boolean,
): ProjectWorkflowState {
  return {
    ...(workflow ?? {}),
    payAfterCompletion: enabled,
  };
}
