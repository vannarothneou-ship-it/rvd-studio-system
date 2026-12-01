import { z } from "zod";
import type {
  Account,
  Currency,
  DocumentType,
  RecurrencePattern,
  WorkPipelineStage,
} from "@/lib/store";

export type AiSource = "local" | "gemini";

export interface ProposalPreviewField {
  label: string;
  value: string;
}

export type QuickAddProposal =
  | {
      id: string;
      kind: "expense";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      matchedRule?: string | undefined;
      fields: ProposalPreviewField[];
      data: {
        account: Account;
        amount: number;
        currency: Currency;
        category: string;
        subCategory?: string | undefined;
        vendor: "Debit" | "Credit";
        description: string;
        date: string;
      };
    }
  | {
      id: string;
      kind: "income";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        account: Account;
        amount: number;
        currency: Currency;
        source: string;
        accountMethod: "Debit" | "Credit";
        description: string;
        date: string;
      };
    }
  | {
      id: string;
      kind: "invoice";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        docKind: Extract<DocumentType, "Invoice" | "Quotation">;
        clientId: string;
        clientName: string;
        isNewClient: boolean;
        projectId: string;
        projectName: string;
        amount: number;
        currency: Currency;
        description: string;
        issue: string;
        due: string;
      };
    }
  | {
      id: string;
      kind: "reminder";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        category: "car-odo" | "birthday" | "bill" | "general";
        title: string;
        date: string;
        recurrence: RecurrencePattern;
        notifyDaysBefore: number;
        odoKm?: number | undefined;
        currentOdoKm?: number | undefined;
        notes: string;
      };
    }
  | {
      id: string;
      kind: "work-task";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        title: string;
        projectName: string;
        designType: string;
        artworkCount: number;
        dueDate: string;
        status: WorkPipelineStage;
      };
    }
  | {
      id: string;
      kind: "event";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        title: string;
        date: string;
        scope: "Studio" | "Personal" | "Work";
        kind: "event" | "milestone" | "deadline";
        notes: string;
      };
    }
  | {
      id: string;
      kind: "convert-doc";
      confidence: "high" | "medium";
      source: AiSource;
      summary: string;
      fields: ProposalPreviewField[];
      data: {
        sourceDocId: string;
        sourceDocNo: string;
        sourceKind: DocumentType;
        targetKind: Extract<
          DocumentType,
          "Agreement" | "Invoice" | "Delivery note"
        >;
        clientName: string;
        amount: number;
        currency: Currency;
      };
    };

export type AiReadToolName =
  | "get_financial_summary"
  | "list_overdue_invoices"
  | "list_projects_health"
  | "summarize_project"
  | "list_upcoming_schedule"
  | "lookup_client_summary"
  | "list_category_spending";

export interface AiAskFact {
  label: string;
  value: string;
}

export interface AiAskResponse {
  answer: string;
  facts: AiAskFact[];
  routeHint?: { label: string; to: string } | undefined;
  toolsUsed: AiReadToolName[];
  source: AiSource;
}

export interface DailyBriefReport {
  refDate: string;
  headline: string;
  priorities: {
    id: string;
    label: string;
    detail: string;
    severity: "critical" | "warn" | "good" | "info";
    to: string;
  }[];
  metrics: {
    dueTodayCount: number;
    overdueInvoiceCount: number;
    overdueARUSD: number;
    todaySpendUSD: number;
    activeWorkCount: number;
    carOdoAlert?: string | undefined;
  };
}

export interface WeeklyReviewReport {
  startDate: string;
  endDate: string;
  headline: string;
  highlights: string[];
  metrics: {
    collectedUSD: number;
    studioSpendUSD: number;
    personalSpendUSD: number;
    tasksCompletedCount: number;
    invoicesIssuedCount: number;
    upcoming7dCount: number;
    overdueARUSD: number;
  };
}

export interface SmartSuggestion {
  id: string;
  priority: "high" | "medium" | "low";
  area: "Studio" | "Cash" | "Work" | "Life";
  title: string;
  detail: string;
  metric?: string | undefined;
  actionLabel: string;
  to?: string | undefined;
  quickAddPrompt?: string | undefined;
}

export type DraftKind =
  | "invoice-notes"
  | "quotation-notes"
  | "agreement-clauses"
  | "payment-reminder"
  | "follow-up-message";

export interface DraftRequest {
  kind: DraftKind;
  docNo?: string | undefined;
  clientName?: string | undefined;
  projectName?: string | undefined;
  amountFormatted?: string | undefined;
  balanceFormatted?: string | undefined;
  dueDate?: string | undefined;
  currency?: Currency | undefined;
  existingText?: string | undefined;
  tone?: "warm" | "formal" | undefined;
}

export interface DraftResult {
  text: string;
  source: AiSource;
}

export const aiQuickAddRequestSchema = z.object({
  mode: z.literal("quick-add"),
  prompt: z.string().trim().min(1).max(500),
  refDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  clients: z
    .array(z.object({ id: z.string(), name: z.string() }))
    .max(200)
    .default([]),
  documents: z
    .array(
      z.object({
        id: z.string(),
        no: z.string(),
        kind: z.string(),
        clientName: z.string(),
      }),
    )
    .max(100)
    .default([]),
  workProjects: z.array(z.string()).max(40).default([]),
  dueDays: z.number().int().min(1).max(180).default(14),
});

export const aiAskRequestSchema = z.object({
  mode: z.literal("ask"),
  question: z.string().trim().min(1).max(600),
  refDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toolSnapshot: z.record(z.string(), z.unknown()),
});

export const aiBriefRequestSchema = z.object({
  mode: z.literal("brief"),
  briefKind: z.enum(["daily", "weekly"]),
  refDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  metrics: z.record(z.string(), z.unknown()),
});

export const aiDraftRequestSchema = z.object({
  mode: z.literal("draft"),
  draftKind: z.enum([
    "invoice-notes",
    "quotation-notes",
    "agreement-clauses",
    "payment-reminder",
    "follow-up-message",
  ]),
  context: z.object({
    docNo: z.string().max(40).optional(),
    clientName: z.string().max(120).optional(),
    projectName: z.string().max(120).optional(),
    amountFormatted: z.string().max(40).optional(),
    balanceFormatted: z.string().max(40).optional(),
    dueDate: z.string().max(30).optional(),
    currency: z.enum(["USD", "KHR"]).optional(),
    existingText: z.string().max(1200).optional(),
    tone: z.enum(["warm", "formal"]).optional(),
  }),
});

export const aiApiRequestSchema = z.discriminatedUnion("mode", [
  aiQuickAddRequestSchema,
  aiAskRequestSchema,
  aiBriefRequestSchema,
  aiDraftRequestSchema,
]);

export type AiApiRequest = z.infer<typeof aiApiRequestSchema>;
