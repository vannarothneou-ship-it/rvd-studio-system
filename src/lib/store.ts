import { useSyncExternalStore } from "react";
import {
  applyDiscountMinor,
  buildMinorFxSnapshot,
  formatCompactMinorMoney,
  formatMinorMoney,
  fromMinorUnits,
  normalizeMajorAmount,
  sumMinor,
  toMinorUnits,
} from "./money";
import type {
  ActivityLogRecord,
  CalendarEventRecord,
  HolidayOverrideEntry,
  HolidayOverrides,
  NoteRecord,
  RecurrencePattern,
} from "./schemas";
export type {
  ActivityLogRecord,
  CalendarEventRecord,
  HolidayOverrideEntry,
  HolidayOverrides,
  NoteRecord,
  RecurrencePattern,
};
export {
  SUB_CATEGORIES,
  inferSubCategory,
  resolveExpenseSubCategory,
  subCategoriesFor,
  summarizeSubCategories,
  type SubCategorySummaryItem,
} from "./subcategories";

export const PROJECT_STATUSES = [
  "Inquiry",
  "Quoted",
  "In production",
  "Delivered",
  "Closed",
  "On hold",
  "Lost",
] as const;
export const CLIENT_TYPES = [
  "Owner-operated",
  "Enterprise",
  "Startup",
  "SME",
  "NGO",
];
export const CLIENT_STATUSES = ["Lead", "Active", "Past", "Dormant"];
export const CLIENT_SOURCES = [
  "Referral",
  "Social media",
  "Website",
  "Returning client",
  "Other",
];
type RothvanSeedModule = typeof import("./rothvan-seed");

export const PILLARS = [
  "Branding Design",
  "Creative & Digital",
  "Marketing & Packaging",
  "Spatial Design",
];

export function normalizeServicePillar(pillar: string): string {
  if (pillar === "Creative Assets" || pillar === "Web & App Design") {
    return "Creative & Digital";
  }
  if (pillar === "Marketing Collateral" || pillar === "Product Packaging") {
    return "Marketing & Packaging";
  }
  return pillar;
}

export const PRICING_UNITS = ["Fixed fee", "Per item", "Per hour", "Per sqm"];
export const PAY_METHODS = ["Bank transfer", "KHQR", "Wing", "Cash", "Other"];
export const CARD_METHODS = ["Debit", "Credit"] as const;
export const PERSONAL_INCOME_SOURCES = [
  "Salary",
  "Studio Draw",
  "Freelance",
  "Bonus",
  "Investment",
  "Gift & Refund",
  "Other",
] as const;
export const STUDIO_INCOME_SOURCES = [
  "Client Payment",
  "Retainer",
  "Deposit",
  "Design Fee",
  "Refund",
  "Other",
] as const;
export const PERSONAL_INCOME_METHODS = ["Debit", "Credit"] as const;
export const EXPENSE_CATEGORIES = [
  "Software and subscriptions",
  "Fonts and licenses",
  "Printing and production",
  "Fabrication and vendors",
  "Freelancers",
  "Transport",
  "Marketing",
  "Equipment",
  "Office and utilities",
  "Other",
];
export const PERSONAL_CATEGORIES = [
  "Food",
  "Transportation",
  "Kid",
  "Personal Spending",
  "Utilities",
  "Medical & Healthcare",
  "Saving & Investing",
  "Prius 2012",
  "Other",
];
export type Account = "Studio" | "Personal";

export const DEFAULT_PERSONAL_LIMITS: Record<string, number> = {
  Food: 250,
  Transportation: 120,
  Kid: 150,
  "Personal Spending": 200,
  Utilities: 80,
  "Medical & Healthcare": 100,
  "Saving & Investing": 300,
  "Prius 2012": 200,
  Other: 50,
};

export const DEFAULT_STUDIO_LIMITS: Record<string, number> = {
  "Software and subscriptions": 100,
  "Fonts and licenses": 80,
  "Printing and production": 150,
  "Fabrication and vendors": 250,
  Freelancers: 200,
  Transport: 60,
  Marketing: 80,
  Equipment: 200,
  "Office and utilities": 100,
  Other: 100,
};

export type Currency = "USD" | "KHR";
export interface Client {
  id: string;
  code: string;
  name: string;
  type: string;
  industry: string;
  contact: string;
  email: string;
  telegram: string;
  phone: string;
  source: string;
  status: string;
  notes: string;
  avatar?: string;
  position?: string;
  address?: string;
  website?: string;
  preferredContact?: string;
}
export interface Service {
  id: string;
  code: string;
  pillar: string;
  name: string;
  unit: string;
  rate: number;
  scope: string;
  timeline: string;
  overage: number;
  tags?: string[];
}
export const DESIGN_TYPES = [
  "Branding & Identity",
  "Creative & Digital",
  "Social & Campaign",
  "Marketing & Packaging",
  "Print & Collateral",
  "UI & Web",
  "Spatial & Signage",
  "Presentation & Deck",
  "Other",
] as const;

export const WORK_PIPELINE_STAGES = [
  "Request",
  "Design",
  "Review",
  "Approved",
  "Production",
  "Completed",
] as const;
export type WorkPipelineStage = (typeof WORK_PIPELINE_STAGES)[number];

export const WORK_STATUSES = [
  ...WORK_PIPELINE_STAGES,
  "Current",
  "In review",
  "Backlog",
] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];

export function normalizeWorkStage(status: string): WorkPipelineStage {
  if (status === "Backlog") return "Request";
  if (status === "Current") return "Design";
  if (status === "In review") return "Review";
  if ((WORK_PIPELINE_STAGES as readonly string[]).includes(status)) {
    return status as WorkPipelineStage;
  }
  return "Design";
}

export function nextWorkStage(
  task: Pick<WorkTask, "status" | "conceptOnly">,
): WorkPipelineStage {
  const stage = normalizeWorkStage(task.status);
  if (stage === "Request") return "Design";
  if (stage === "Design") return "Review";
  if (stage === "Review") return "Approved";
  if (stage === "Approved") {
    return task.conceptOnly ? "Completed" : "Production";
  }
  if (stage === "Production") return "Completed";
  return "Design";
}

export interface DesignMedia {
  id: string;
  name: string;
  mimeType: string;
  kind: "image" | "pdf" | "design";
  size: number;
  dataUrl?: string;
  createdAt: string;
}

export const DEFAULT_WORK_PROJECTS = [
  "DBG",
  "Connexion",
  "OCIC",
  "SDBPP",
] as const;

export interface WorkTask {
  id: string;
  code: string;
  title: string;
  status: WorkStatus;
  designType: string;
  artworkCount: number;
  projectName?: string;
  company: string;
  startDate?: string;
  dueDate: string;
  completedDate: string;
  conceptOnly?: boolean;
  notes: string;
  media: DesignMedia[];
  featured?: boolean;
  version?: string;
  dimensions?: string;
  fileFormats?: string;
  productionSpec?: string;
}

export type ProjectHealthStatus = "healthy" | "at-risk" | "delayed";

export interface ProjectHealth {
  status: ProjectHealthStatus;
  label: "Healthy" | "At risk" | "Delayed";
  reason: string;
  daysUntilDue: number | null;
}

export function getProjectHealth(
  project: Pick<Project, "status" | "due">,
  refDate = today(),
): ProjectHealth {
  if (
    project.status === "Delivered" ||
    project.status === "Closed" ||
    project.status === "Lost"
  ) {
    return {
      status: "healthy",
      label: "Healthy",
      reason: project.status === "Lost" ? "Closed" : project.status,
      daysUntilDue: null,
    };
  }
  if (project.status === "On hold") {
    return {
      status: "at-risk",
      label: "At risk",
      reason: "On hold",
      daysUntilDue: null,
    };
  }
  if (!project.due || !/^\d{4}-\d{2}-\d{2}$/.test(project.due)) {
    return {
      status: "healthy",
      label: "Healthy",
      reason: "No deadline",
      daysUntilDue: null,
    };
  }
  const dueMs = Date.parse(project.due + "T00:00:00Z");
  const refMs = Date.parse(refDate + "T00:00:00Z");
  const diffDays = Math.round((dueMs - refMs) / 86_400_000);
  if (diffDays < 0) {
    const overdue = Math.abs(diffDays);
    return {
      status: "delayed",
      label: "Delayed",
      reason: `${overdue}d overdue`,
      daysUntilDue: diffDays,
    };
  }
  if (diffDays <= 3) {
    return {
      status: "at-risk",
      label: "At risk",
      reason: diffDays === 0 ? "Due today" : `${diffDays}d left`,
      daysUntilDue: diffDays,
    };
  }
  return {
    status: "healthy",
    label: "Healthy",
    reason: `${diffDays}d left`,
    daysUntilDue: diffDays,
  };
}

export type ProjectWorkflowStepKey =
  | "inquiry"
  | "quotation"
  | "agreement"
  | "deposit"
  | "design-iterations"
  | "client-approve"
  | "invoice"
  | "delivery-note"
  | "final-payment"
  | "deliver-file"
  | "done";

export type ProjectWorkflowStepStatus =
  | "pending"
  | "active"
  | "completed"
  | "skipped";

export interface ProjectWorkflowState {
  stepStates?:
    | Partial<Record<ProjectWorkflowStepKey, ProjectWorkflowStepStatus>>
    | undefined;
  revisionCount?: number | undefined;
  maxIncludedRevisions?: number | undefined;
  payAfterCompletion?: boolean | undefined;
  deliveredFileLink?: string | undefined;
  deliveredFileDate?: string | undefined;
}

export interface Project {
  id: string;
  code: string;
  clientId: string;
  serviceId: string;
  name: string;
  status: string;
  start: string;
  due: string;
  delivered: string;
  quote: number;
  artworkCount?: number;
  notes?: string;
  media?: DesignMedia[];
  featured?: boolean;
  workflow?: ProjectWorkflowState | undefined;
}
export interface Item {
  id: string;
  description: string;
  scope: string;
  timeline: string;
  qty: number;
  price: number;
  serviceId?: string;
}
export type DocumentImageSize = "sm" | "md" | "lg" | "full";
export type DocumentImageFit = "contain" | "cover";
export type DocumentImageRatio = "auto" | "1:1" | "4:3" | "16:9" | "3:4";
export interface Img {
  id: string;
  src: string;
  caption: string;
  size?: DocumentImageSize | undefined;
  fit?: DocumentImageFit | undefined;
  ratio?: DocumentImageRatio | undefined;
  itemId?: string | undefined;
  bgRemoved?: boolean | undefined;
  originalSrc?: string | undefined;
}
export const DOCUMENT_TYPES = [
  "Invoice",
  "Quotation",
  "Agreement",
  "Delivery note",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const PAYMENT_MODES = [
  "standard",
  "deposit",
  "pay-upon-completion",
] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_STATUS_OVERRIDES = [
  "Auto",
  "Unpaid",
  "Pay Upon Completion",
  "Partially Paid",
  "Paid",
] as const;
export type PaymentStatusOverride = (typeof PAYMENT_STATUS_OVERRIDES)[number];
export const PAYMENT_STATUSES = [
  "Completed",
  "Deposit",
  "Partial",
  "Final Balance",
  "Pending",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export interface Invoice {
  id: string;
  no: string;
  clientId: string;
  projectId: string;
  issue: string;
  due: string;
  currency: Currency;
  exchangeRate?: number;
  discount: number;
  sent: boolean;
  showSchedule: boolean;
  includeTerms: boolean;
  includeRates: boolean;
  notes: string;
  items: Item[];
  images: Img[];
  kind?: DocumentType;
  sourceId?: string;
  response?: "Pending" | "Accepted" | "Declined";
  followUp?: string;
  followUps?: { date: string; note: string }[];
  agreementText?: string;
  confirmedBy?: string;
  confirmedOn?: string;
  clientSignature?: string;
  deliveryMethod?: string;
  deliveryLink?: string;
  paymentMode?: PaymentMode | undefined;
  paymentStatusOverride?: PaymentStatusOverride | undefined;
  sectionOrder?: string[] | undefined;
  texts?: DocTexts | undefined;
}
/**
 * Per-document copies of the studio's boilerplate text. When a field is set
 * it wins over the studio default, so editing one invoice's terms never
 * rewrites other (already sent) documents.
 */
export interface DocTexts {
  designTerms?: { label: string; text: string }[] | undefined;
  extraRates?: { label: string; detail: string; price: string }[] | undefined;
  paymentTerms?: string[] | undefined;
  thankYou?: string | undefined;
}

export interface ResolvedDocTexts {
  designTerms: { label: string; text: string }[];
  extraRates: { label: string; detail: string; price: string }[];
  paymentTerms: string[];
  thankYou: string;
}

export function docTexts(
  inv: { texts?: DocTexts | undefined },
  s: Pick<Settings, "designTerms" | "extraRates" | "paymentTerms" | "thankYou">,
): ResolvedDocTexts {
  return {
    designTerms: inv.texts?.designTerms ?? s.designTerms,
    extraRates: inv.texts?.extraRates ?? s.extraRates,
    paymentTerms: inv.texts?.paymentTerms ?? s.paymentTerms,
    thankYou: inv.texts?.thankYou ?? s.thankYou,
  };
}

export function hasDocTextOverrides(inv: {
  texts?: DocTexts | undefined;
}): boolean {
  const t = inv.texts;
  return Boolean(
    t &&
    (t.designTerms ||
      t.extraRates ||
      t.paymentTerms ||
      t.thankYou !== undefined),
  );
}
export interface Payment {
  id: string;
  invoiceId: string;
  date: string;
  amount: number;
  currency: Currency;
  exchangeRate?: number;
  usdAmount?: number;
  method: string;
  reference: string;
  status?: PaymentStatus | undefined;
  note?: string | undefined;
}
export interface Expense {
  id: string;
  date: string;
  projectId: string;
  category: string;
  subCategory?: string;
  vendor: string;
  description: string;
  amount: number;
  currency: Currency;
  exchangeRate?: number;
  usdAmount?: number;
  receipt: string;
  account?: Account;
  recurrence?: RecurrencePattern;
}
export interface AccountTransfer {
  id: string;
  date: string;
  fromScope: Account;
  toScope: Account;
  fromAccount: string;
  toAccount: string;
  amount: number;
  currency: Currency;
  exchangeRate?: number;
  usdAmount?: number;
  note: string;
}
export interface PersonalIncome {
  id: string;
  date: string;
  source: string;
  accountMethod: string;
  description: string;
  amount: number;
  currency: Currency;
  exchangeRate?: number;
  usdAmount?: number;
}
export interface StudioIncome {
  id: string;
  date: string;
  source: string;
  accountMethod: string;
  method?: string;
  description: string;
  amount: number;
  currency: Currency;
  reference?: string;
  receipt?: string;
  projectId?: string;
  invoiceId?: string;
  linkedPaymentId?: string;
  exchangeRate?: number;
  usdAmount?: number;
}
export type RecurringCadence = "daily" | "weekly" | "monthly" | "yearly";
export interface RecurringEntry {
  id: string;
  scope: Account;
  kind: "expense" | "income";
  title: string;
  amount: number;
  currency: Currency;
  categoryOrSource: string;
  subCategory?: string | undefined;
  method: string;
  cadence: RecurringCadence;
  nextDate: string;
  lastPostedDate?: string;
  active: boolean;
  notes: string;
}
export type GoalCadence = "daily" | "monthly" | "yearly";
export interface GoalContribution {
  id: string;
  date: string;
  amount: number;
  cadence?: GoalCadence;
  note?: string;
}
export interface Goal {
  id: string;
  name: string;
  kind: "cash" | "clients" | "manual";
  target: number;
  current: number;
  account?: Account;
  cadence?: GoalCadence;
  contributionAmount?: number;
  targetDate?: string;
  contributions?: GoalContribution[];
}
export interface Settings {
  businessName: string;
  logo: string;
  phones: string;
  email: string;
  website: string;
  address: string;
  abaName: string;
  abaNumber: string;
  khqr: string;
  bakongAccountId?: string;
  bakongMerchantName?: string;
  bakongCity?: string;
  signature: string;
  signatoryName: string;
  signatoryTitle: string;
  dueDays: number;
  khrRate: number;
  planningReservePct?: number;
  designTerms: { label: string; text: string }[];
  paymentTerms: string[];
  extraRates: { label: string; detail: string; price: string }[];
  thankYou: string;
  ownerName: string;
  workProjects?: string[];
  portfolioHeadline?: string;
  portfolioBio?: string;
  holidayOverrides?: HolidayOverrides | undefined;
  notifications?: {
    inAppPopups?: boolean;
    webPushEnabled?: boolean;
    telegramEnabled?: boolean;
    telegramChatId?: string;
    dailyBriefWebPush?: boolean;
    dailyBriefTelegram?: boolean;
    dailyBriefTime?: string;
    lastDailyBriefSentDate?: string;
    webPushSubscribedEndpoint?: string;
  };
}
export type CaseStudyTheme = "obsidian" | "paper" | "slate";
export type CaseStudyAspect =
  | "sheet"
  | "social-4x5"
  | "square-1x1"
  | "slide-16x9";
export type CaseStudyBlockType =
  | "header"
  | "subheader"
  | "paragraph"
  | "divider"
  | "image"
  | "gallery"
  | "metrics"
  | "quote";

export interface CaseStudyBlock {
  id: string;
  type: CaseStudyBlockType;
  title?: string;
  text?: string;
  caption?: string;
  mediaIds?: string[];
  stats?: { label: string; value: string }[];
  align?: "left" | "center";
}

export interface CaseStudyDoc {
  id: string;
  itemId: string;
  source: "work" | "studio";
  title: string;
  subtitle: string;
  projectGroup: string;
  designType: string;
  theme: CaseStudyTheme;
  aspect: CaseStudyAspect;
  blocks: CaseStudyBlock[];
  updatedAt: string;
}

export type ReminderCategory =
  | "car-odo"
  | "birthday"
  | "special"
  | "bill"
  | "general";

export interface CalendarReminder {
  id: string;
  title: string;
  date: string;
  category: ReminderCategory;
  odoKm?: number;
  currentOdoKm?: number;
  intervalKm?: number;
  notifyDaysBefore: number;
  repeatYearly?: boolean;
  recurrence?: RecurrencePattern;
  notes: string;
  media?: DesignMedia[];
  dismissedForDate?: string;
}

export interface LearnedReceiptRule {
  id: string;
  pattern: string;
  displayPattern: string;
  txType: "expense" | "income";
  category: string;
  method: "Debit" | "Credit";
  hits: number;
  updatedAt: string;
}

export const SCHEMA_VERSION = 8;

export interface DB {
  schemaVersion?: number;
  clients: Client[];
  services: Service[];
  projects: Project[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  personalIncome: PersonalIncome[];
  studioIncome?: StudioIncome[];
  transfers?: AccountTransfer[];
  workTasks: WorkTask[];
  reminders?: CalendarReminder[];
  learnedReceiptRules?: LearnedReceiptRule[];
  goals: Goal[];
  recurringEntries?: RecurringEntry[];
  settings: Settings;
  categoryLimits?: Record<string, number>;
  caseStudies?: Record<string, CaseStudyDoc>;
  notes?: NoteRecord[];
  events?: CalendarEventRecord[];
  activityLog?: ActivityLogRecord[];
  lastBackupAt?: string;
}

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const today = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
export const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

const defaultSettings: Settings = {
  businessName: "RothVan Design",
  logo: "",
  phones: "",
  email: "rothvandesign@gmail.com",
  website: "rothvan.framer.ai",
  address: "Kampuchea Krom Blvd (St. 128), Khan 7 Makara, Phnom Penh",
  abaName: "Vannaroth Neou",
  abaNumber: "",
  khqr: "",
  bakongAccountId: "",
  bakongMerchantName: "RothVan Design",
  bakongCity: "Phnom Penh",
  signature: "",
  signatoryName: "Neou Vannaroth",
  signatoryTitle: "Design Manager, RothVan Design",
  dueDays: 28,
  khrRate: 4100,
  planningReservePct: 0,
  ownerName: "Roth",
  designTerms: [
    {
      label: "Project Scope",
      text: "All design work will be based on the scope agreed upon in the quotation or proposal. Any additional work beyond the original scope may incur extra charges and timeline adjustments.",
    },
    {
      label: "Client Responsibilities",
      text: "The client agrees to provide clear feedback, timely approvals, and all required content. Delays in communication may result in an extended timeline.",
    },
    {
      label: "Cancellation & Refunds",
      text: "Any cancellation of a job after signing of this quotation, the client agrees to compensate 50% of the total price quoted.",
    },
    {
      label: "Liability",
      text: "RothVan Design is not liable for printing, third-party issues, or any damages arising from the use of the final design beyond its intended scope.",
    },
  ],
  paymentTerms: [
    "Payment 50% before starting design.",
    "Payment 50% after the final product is received.",
    "No refund if the client cancels.",
  ],
  extraRates: [
    {
      label: "Additional Design Revision",
      detail: "After included revision rounds are used",
      price: "$25.00 / round",
    },
    {
      label: "Urgent / Rush Project Fee",
      detail: "24 to 48 hour turnaround requests",
      price: "+30% of total cost",
    },
    {
      label: "Additional Concept Design",
      detail: "Beyond original concept options provided",
      price: "$50.00 / concept",
    },
    {
      label: "File Format Conversion / Resizing",
      detail: "Custom dimensions or print-ready",
      price: "$10.00 / file set",
    },
  ],
  thankYou:
    "Thank you for choosing RothVan Design. We're proud to support your brand with design excellence.",
  workProjects: [...DEFAULT_WORK_PROJECTS],
  portfolioHeadline: "Visual & Brand Design Portfolio",
  portfolioBio:
    "Selected commercial branding, packaging, campaign visuals, and spatial design delivered across full-time teams and independent studio engagements.",
};

export function emptyDB(): DB {
  return {
    schemaVersion: SCHEMA_VERSION,
    clients: [],
    services: [],
    projects: [],
    invoices: [],
    payments: [],
    expenses: [],
    personalIncome: [],
    studioIncome: [],
    transfers: [],
    workTasks: [],
    reminders: [],
    learnedReceiptRules: [],
    goals: [],
    settings: { ...defaultSettings },
    categoryLimits: {},
    caseStudies: {},
    notes: [],
    events: [],
    activityLog: [],
    lastBackupAt: "",
  };
}

function buildSeedDB(mod: RothvanSeedModule): DB {
  const m = (n: number, day = 10) => {
    const now = new Date();
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, day),
    );
    return d.toISOString().slice(0, 10);
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    clients: mod.rothvanClients.map((c) => ({ ...c })),
    services: mod.rothvanServices.map((s) => ({ ...s })),
    projects: mod.rothvanProjects.map((p) => ({ ...p })),
    invoices: mod.rothvanInvoices.map((i) => ({
      ...i,
      items: i.items.map((it) => ({ ...it })),
      images: i.images.map((im) => ({ ...im })),
    })),
    payments: mod.rothvanPayments.map((p) => ({ ...p })),
    expenses: mod.buildSampleExpenses(m),
    personalIncome: [],
    studioIncome: [],
    transfers: [],
    workTasks: [],
    reminders: [],
    learnedReceiptRules: [],
    goals: mod.rothvanGoals.map((g) => ({ ...g })),
    settings: { ...defaultSettings },
    categoryLimits: {},
    caseStudies: {},
    notes: [],
    events: [],
    activityLog: [],
    lastBackupAt: "",
  };
}

let cachedSeedModule: RothvanSeedModule | null = null;
let seedModulePromise: Promise<RothvanSeedModule> | null = null;

export function registerSeedModule(mod: RothvanSeedModule | null) {
  cachedSeedModule = mod;
}

export async function loadSeedModule(): Promise<RothvanSeedModule> {
  if (cachedSeedModule) return cachedSeedModule;
  if (!seedModulePromise) {
    seedModulePromise = import("./rothvan-seed")
      .then((mod) => {
        cachedSeedModule = mod;
        return mod;
      })
      .finally(() => {
        seedModulePromise = null;
      });
  }
  return seedModulePromise;
}

function seed(): DB {
  return cachedSeedModule ? buildSeedDB(cachedSeedModule) : emptyDB();
}

export const KEY = "rothvan-studio-v3";
const PREV_KEY = "rothvan-studio-v2";
const LEGACY_KEY = "rothvan-studio-v1";
export const PRE_RESTORE_KEY = "rothvan-studio-pre-restore";

export interface PersistStatus {
  dirty: boolean;
  lastError: string | null;
  lastSavedAt: string | null;
  quotaExceeded: boolean;
}

let state: DB = emptyDB();
let loaded = false;
let mutatedBeforeSeed = false;
const listeners = new Set<() => void>();
const persistListeners = new Set<() => void>();
let persistStatus: PersistStatus = {
  dirty: false,
  lastError: null,
  lastSavedAt: null,
  quotaExceeded: false,
};

function updatePersistStatus(next: PersistStatus) {
  persistStatus = next;
  persistListeners.forEach((l) => l());
}

export function getPersistStatus(): PersistStatus {
  return persistStatus;
}

export function subscribePersistStatus(fn: () => void): () => void {
  persistListeners.add(fn);
  return () => persistListeners.delete(fn);
}

export function usePersistStatus(): PersistStatus {
  return useSyncExternalStore(
    subscribePersistStatus,
    getPersistStatus,
    getPersistStatus,
  );
}

function sanitizeMoneyAmount(n: unknown): number {
  const num = Number(n);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function sanitizeCurrency(c: unknown): Currency {
  return c === "KHR" ? "KHR" : "USD";
}

function sanitizeIsoDate(d: unknown, fallback = today()): string {
  if (typeof d !== "string") return fallback;

  const match = d.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  if (!match) return fallback;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];

  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    !daysInMonth ||
    day < 1 ||
    day > daysInMonth
  ) {
    return fallback;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

const CORE_SEED_ARRAYS = [
  "clients",
  "services",
  "projects",
  "invoices",
  "payments",
  "expenses",
  "goals",
] as const;

function needsSeedFallback(p: Record<string, unknown>): boolean {
  return CORE_SEED_ARRAYS.some((key) => !Array.isArray(p[key]));
}

export function migrateAndValidateDB(raw: unknown, fallbackSeed?: DB): DB {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid RothVan database payload.");
  }
  const p = raw as Record<string, unknown>;
  const seeded = needsSeedFallback(p) ? (fallbackSeed ?? seed()) : emptyDB();

  const rawSettings =
    p["settings"] &&
    typeof p["settings"] === "object" &&
    !Array.isArray(p["settings"])
      ? (p["settings"] as Partial<Settings>)
      : {};

  const khrRate = safeKhrRate(rawSettings.khrRate);
  const reserveRaw = Number(rawSettings.planningReservePct);
  const planningReservePct =
    Number.isFinite(reserveRaw) && reserveRaw >= 0
      ? Math.min(50, Math.round(reserveRaw * 10) / 10)
      : 0;

  const rawOverrides = rawSettings.holidayOverrides;
  const holidayOverrides: HolidayOverrides | undefined =
    rawOverrides && typeof rawOverrides === "object"
      ? {
          hiddenIds: Array.isArray(rawOverrides.hiddenIds)
            ? rawOverrides.hiddenIds.filter(
                (id): id is string => typeof id === "string" && id.length > 0,
              )
            : [],
          custom: Array.isArray(rawOverrides.custom)
            ? rawOverrides.custom.filter(
                (entry): entry is HolidayOverrideEntry =>
                  Boolean(entry) &&
                  typeof entry === "object" &&
                  typeof entry.id === "string" &&
                  typeof entry.date === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
                  typeof entry.title === "string" &&
                  entry.title.trim().length > 0,
              )
            : [],
        }
      : undefined;

  const settings: Settings = {
    ...defaultSettings,
    ...rawSettings,
    dueDays: Math.max(
      0,
      Number.isFinite(Number(rawSettings.dueDays))
        ? Number(rawSettings.dueDays)
        : defaultSettings.dueDays,
    ),
    khrRate,
    planningReservePct,
    ...(holidayOverrides ? { holidayOverrides } : {}),
    workProjects:
      Array.isArray(rawSettings.workProjects) &&
      rawSettings.workProjects.length > 0
        ? rawSettings.workProjects
        : [...DEFAULT_WORK_PROJECTS],
  };

  const rawServices = Array.isArray(p["services"])
    ? (p["services"] as Service[])
    : seeded.services;

  const stampMissingFx = <
    T extends {
      amount: number;
      currency: Currency;
      exchangeRate?: number;
      usdAmount?: number;
    },
  >(
    item: T,
  ): T => {
    const cleanAmt = sanitizeMoneyAmount(item.amount);
    const cur = sanitizeCurrency(item.currency);
    const rate =
      typeof item.exchangeRate === "number" &&
      Number.isFinite(item.exchangeRate) &&
      item.exchangeRate > 0
        ? item.exchangeRate
        : khrRate;
    const usd =
      typeof item.usdAmount === "number" &&
      Number.isFinite(item.usdAmount) &&
      item.usdAmount >= 0
        ? item.usdAmount
        : cur === "KHR"
          ? Math.round((cleanAmt / rate) * 100) / 100
          : Math.round(cleanAmt * 100) / 100;
    return {
      ...item,
      amount: cleanAmt,
      currency: cur,
      exchangeRate: rate,
      usdAmount: usd,
    };
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    clients: Array.isArray(p["clients"])
      ? (p["clients"] as Client[])
      : seeded.clients,
    services: rawServices.map((s) => ({
      ...s,
      pillar: normalizeServicePillar(s.pillar),
    })),
    projects: (Array.isArray(p["projects"])
      ? (p["projects"] as Project[])
      : seeded.projects
    ).map((proj) => ({
      ...proj,
      ...(typeof proj.notes === "string" ? { notes: proj.notes } : {}),
      ...(proj.workflow && typeof proj.workflow === "object"
        ? {
            workflow: {
              ...proj.workflow,
              revisionCount: Math.max(
                0,
                Number(proj.workflow.revisionCount) || 0,
              ),
              maxIncludedRevisions: Math.max(
                1,
                Number(proj.workflow.maxIncludedRevisions) || 3,
              ),
              payAfterCompletion: Boolean(proj.workflow.payAfterCompletion),
            },
          }
        : {}),
    })),
    invoices: Array.isArray(p["invoices"])
      ? (p["invoices"] as Invoice[]).map((inv) => ({
          ...inv,
          currency: sanitizeCurrency(inv.currency),
          exchangeRate:
            typeof inv.exchangeRate === "number" &&
            Number.isFinite(inv.exchangeRate) &&
            inv.exchangeRate > 0
              ? inv.exchangeRate
              : khrRate,
          items: Array.isArray(inv.items) ? inv.items : [],
          images: Array.isArray(inv.images) ? inv.images : [],
          ...(inv.paymentMode ? { paymentMode: inv.paymentMode } : {}),
          ...(inv.paymentStatusOverride
            ? { paymentStatusOverride: inv.paymentStatusOverride }
            : {}),
          ...(Array.isArray(inv.sectionOrder)
            ? { sectionOrder: inv.sectionOrder }
            : {}),
        }))
      : seeded.invoices,
    payments: Array.isArray(p["payments"])
      ? (p["payments"] as Payment[]).map((pay) =>
          stampMissingFx({
            ...pay,
            date: sanitizeIsoDate(pay.date),
            ...(pay.status ? { status: pay.status } : {}),
            ...(typeof pay.note === "string" ? { note: pay.note } : {}),
          }),
        )
      : seeded.payments,
    expenses: Array.isArray(p["expenses"])
      ? (p["expenses"] as Expense[]).map((e) => {
          const rec: RecurrencePattern =
            e.recurrence === "daily" ||
            e.recurrence === "weekly" ||
            e.recurrence === "monthly" ||
            e.recurrence === "yearly" ||
            e.recurrence === "none"
              ? e.recurrence
              : "none";
          return stampMissingFx({
            ...e,
            date: sanitizeIsoDate(e.date),
            account: e.account === "Personal" ? "Personal" : "Studio",
            recurrence: rec,
          });
        })
      : seeded.expenses,
    personalIncome: Array.isArray(p["personalIncome"])
      ? (p["personalIncome"] as PersonalIncome[]).map((inc) =>
          stampMissingFx({
            ...inc,
            date: sanitizeIsoDate(inc.date),
          }),
        )
      : [],
    studioIncome: Array.isArray(p["studioIncome"])
      ? (p["studioIncome"] as StudioIncome[]).map((si) =>
          stampMissingFx({
            ...si,
            date: sanitizeIsoDate(si.date),
          }),
        )
      : [],
    transfers: Array.isArray(p["transfers"])
      ? (p["transfers"] as AccountTransfer[]).map((tr) =>
          stampMissingFx({
            ...tr,
            date: sanitizeIsoDate(tr.date),
            fromScope: tr.fromScope === "Personal" ? "Personal" : "Studio",
            toScope: tr.toScope === "Studio" ? "Studio" : "Personal",
            fromAccount: tr.fromAccount?.trim() || "Debit",
            toAccount: tr.toAccount?.trim() || "Debit",
            note: tr.note ?? "",
          }),
        )
      : [],
    workTasks: Array.isArray(p["workTasks"])
      ? (p["workTasks"] as WorkTask[]).map((t) => ({
          ...t,
          projectName: t.projectName ?? t.company ?? "",
          startDate: t.startDate ?? "",
          conceptOnly: Boolean(t.conceptOnly),
          featured: Boolean(t.featured),
          media: Array.isArray(t.media) ? t.media : [],
          artworkCount: Math.max(1, Number(t.artworkCount) || 1),
        }))
      : [],
    reminders: Array.isArray(p["reminders"])
      ? (p["reminders"] as CalendarReminder[]).map((rm) => {
          const rec: RecurrencePattern =
            rm.recurrence === "daily" ||
            rm.recurrence === "weekly" ||
            rm.recurrence === "monthly" ||
            rm.recurrence === "yearly" ||
            rm.recurrence === "none"
              ? rm.recurrence
              : rm.repeatYearly
                ? "yearly"
                : "none";
          return {
            ...rm,
            notifyDaysBefore: Math.max(0, Number(rm.notifyDaysBefore) || 0),
            recurrence: rec,
            repeatYearly: rec === "yearly" || Boolean(rm.repeatYearly),
            media: Array.isArray(rm.media) ? rm.media : [],
          };
        })
      : [],
    learnedReceiptRules: Array.isArray(p["learnedReceiptRules"])
      ? (p["learnedReceiptRules"] as LearnedReceiptRule[])
      : [],
    goals: Array.isArray(p["goals"]) ? (p["goals"] as Goal[]) : seeded.goals,
    recurringEntries: Array.isArray(p["recurringEntries"])
      ? (p["recurringEntries"] as RecurringEntry[]).map((re) => {
          const cadence: RecurringCadence =
            re.cadence === "daily" ||
            re.cadence === "weekly" ||
            re.cadence === "yearly"
              ? re.cadence
              : "monthly";
          return {
            ...re,
            id: re.id?.trim() || uid(),
            scope: re.scope === "Personal" ? "Personal" : "Studio",
            kind: re.kind === "income" ? "income" : "expense",
            title: re.title?.trim() || re.categoryOrSource || "Recurring item",
            amount: sanitizeMoneyAmount(re.amount),
            currency: sanitizeCurrency(re.currency),
            categoryOrSource: re.categoryOrSource?.trim() || "Other",
            method: re.method?.trim() || "Debit",
            cadence,
            nextDate: sanitizeIsoDate(re.nextDate),
            ...(re.lastPostedDate
              ? { lastPostedDate: sanitizeIsoDate(re.lastPostedDate) }
              : {}),
            active: re.active !== false,
            notes: re.notes ?? "",
          };
        })
      : [],
    settings,
    categoryLimits:
      p["categoryLimits"] &&
      typeof p["categoryLimits"] === "object" &&
      !Array.isArray(p["categoryLimits"])
        ? { ...(p["categoryLimits"] as Record<string, number>) }
        : {},
    caseStudies:
      p["caseStudies"] &&
      typeof p["caseStudies"] === "object" &&
      !Array.isArray(p["caseStudies"])
        ? (p["caseStudies"] as Record<string, CaseStudyDoc>)
        : {},
    notes: Array.isArray(p["notes"]) ? (p["notes"] as NoteRecord[]) : [],
    events: Array.isArray(p["events"])
      ? (p["events"] as CalendarEventRecord[]).map((ev) => ({
          ...ev,
          allDay: ev.allDay ?? true,
          scope:
            ev.scope === "Studio" ||
            ev.scope === "Personal" ||
            ev.scope === "Work"
              ? ev.scope
              : "Work",
          kind:
            ev.kind === "milestone" ||
            ev.kind === "deadline" ||
            ev.kind === "holiday"
              ? ev.kind
              : "event",
          recurrence: ev.recurrence ?? "none",
          notifyDaysBefore: Math.max(0, Number(ev.notifyDaysBefore) || 0),
          notes: ev.notes ?? "",
        }))
      : [],
    activityLog: Array.isArray(p["activityLog"])
      ? (p["activityLog"] as ActivityLogRecord[])
      : [],
    lastBackupAt:
      typeof p["lastBackupAt"] === "string"
        ? p["lastBackupAt"]
        : typeof rawSettings === "object" &&
            "lastBackupAt" in rawSettings &&
            typeof (rawSettings as { lastBackupAt?: unknown }).lastBackupAt ===
              "string"
          ? (rawSettings as { lastBackupAt: string }).lastBackupAt
          : "",
  };
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw =
      localStorage.getItem(KEY) ??
      localStorage.getItem(PREV_KEY) ??
      localStorage.getItem(LEGACY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      state = migrateAndValidateDB(parsed);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        needsSeedFallback(parsed as Record<string, unknown>) &&
        !cachedSeedModule
      ) {
        void loadSeedModule()
          .then((mod) => {
            if (mutatedBeforeSeed) return;
            state = migrateAndValidateDB(parsed, buildSeedDB(mod));
            listeners.forEach((l) => l());
          })
          .catch((err) => {
            console.warn("RothVan seed fallback warning:", err);
          });
      }
      return;
    }

    if (cachedSeedModule) {
      state = buildSeedDB(cachedSeedModule);
    } else {
      void loadSeedModule()
        .then((mod) => {
          if (mutatedBeforeSeed) return;
          state = buildSeedDB(mod);
          listeners.forEach((l) => l());
        })
        .catch((err) => {
          console.warn("RothVan initial seed warning:", err);
        });
    }
  } catch (err) {
    updatePersistStatus({
      ...persistStatus,
      lastError:
        err instanceof Error
          ? `Could not read saved browser data: ${err.message}`
          : "Could not read saved browser data.",
    });
  }
}
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistDirty = false;
let persistHooksAttached = false;

export function flushDB(): boolean {
  if (!persistDirty || typeof window === "undefined") return true;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    persistDirty = false;
    updatePersistStatus({
      dirty: false,
      lastError: null,
      lastSavedAt: new Date().toISOString(),
      quotaExceeded: false,
    });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const quotaExceeded =
      (err instanceof Error && err.name === "QuotaExceededError") ||
      /quota|storage|exceeded/i.test(msg);
    updatePersistStatus({
      dirty: true,
      lastError: quotaExceeded
        ? "Browser localStorage quota reached. Changes remain in memory until you free space or download a backup."
        : `Failed to save changes locally: ${msg}`,
      lastSavedAt: persistStatus.lastSavedAt,
      quotaExceeded,
    });
    console.warn("RothVan persistence warning:", err);
    return false;
  }
}

export function retryPersistDB(): boolean {
  if (typeof window === "undefined") return true;
  persistDirty = true;
  return flushDB();
}

export function savePreRestoreSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(PRE_RESTORE_KEY, JSON.stringify(getDB()));
    return true;
  } catch {
    return false;
  }
}

export function hasPreRestoreSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(localStorage.getItem(PRE_RESTORE_KEY));
  } catch {
    return false;
  }
}

export function restorePreRestoreSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem(PRE_RESTORE_KEY);
    if (!raw) return false;
    const restored = migrateAndValidateDB(JSON.parse(raw));
    setDB(() => restored);
    return flushDB();
  } catch {
    return false;
  }
}

export function collectReferencedMediaIds(db: DB): Set<string> {
  const ids = new Set<string>();
  for (const p of db.projects) {
    for (const m of p.media ?? []) if (m.id) ids.add(m.id);
  }
  for (const t of db.workTasks ?? []) {
    for (const m of t.media ?? []) if (m.id) ids.add(m.id);
  }
  for (const r of db.reminders ?? []) {
    for (const m of r.media ?? []) if (m.id) ids.add(m.id);
  }
  return ids;
}

function schedulePersist() {
  if (typeof window === "undefined") return;
  persistDirty = true;
  if (!persistHooksAttached) {
    persistHooksAttached = true;
    window.addEventListener("pagehide", () => {
      flushDB();
    });
    window.addEventListener("beforeunload", () => {
      flushDB();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushDB();
    });
  }
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(() => {
    flushDB();
  }, 140);
}

type RepositoryPersistSink = (next: DB, prev: DB) => void;
let repositoryPersistSink: RepositoryPersistSink | null = null;

export function registerRepositoryPersistSink(
  sink: RepositoryPersistSink | null,
) {
  repositoryPersistSink = sink;
}

export function hydrateStoreSnapshot(snapshot: DB, markLoaded = true) {
  if (markLoaded) loaded = true;
  mutatedBeforeSeed = true;
  state = snapshot;
  listeners.forEach((l) => l());
}

export function getDB() {
  load();
  return state;
}
export function setDB(fn: (d: DB) => DB) {
  load();
  const prev = state;
  mutatedBeforeSeed = true;
  state = fn(state);
  listeners.forEach((l) => l());
  if (repositoryPersistSink) {
    try {
      repositoryPersistSink(state, prev);
    } catch (err) {
      console.warn("RothVan repository sink warning:", err);
    }
  }
  schedulePersist();
}
export async function resetDBAsync(): Promise<void> {
  const mod = cachedSeedModule ?? (await loadSeedModule());
  setDB(() => buildSeedDB(mod));
  flushDB();
}
export function resetDB() {
  const mod = cachedSeedModule;
  if (mod) {
    setDB(() => buildSeedDB(mod));
    flushDB();
    return;
  }
  void resetDBAsync();
}
export function useDB<T>(sel: (d: DB) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sel(getDB()),
    () => sel(state),
  );
}

/* ---------- Rules ---------- */
export function nextInvoiceNo(
  issue: string,
  existing: { no: string }[],
  kind: DocumentType = "Invoice",
) {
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
        .filter((i) => i.no.startsWith(prefix))
        .map((i) => Number(i.no.slice(prefix.length)) || 0),
    ) + 1;
  return prefix + String(n).padStart(2, "0");
}
/**
 * One line item's amount, rounded to the currency's smallest unit (cents for
 * USD, whole riel for KHR). Printed line amounts and the invoice total must
 * both come from this so the lines on the page always add up to the total.
 */
export function lineTotal(
  item: { qty: number; price: number },
  currency: Currency = "USD",
): number {
  const qty = Math.max(0, Number(item.qty) || 0);
  const price = Math.max(0, Number(item.price) || 0);
  return fromMinorUnits(toMinorUnits(qty * price, currency), currency);
}

export function invoiceTotals(
  inv: Pick<Invoice, "items" | "discount"> & { currency?: Currency },
) {
  const currency: Currency = inv.currency ?? "USD";
  const subtotalMinor = sumMinor(
    inv.items.map((it) => toMinorUnits(lineTotal(it, currency), currency)),
  );
  const pct = Math.min(100, Math.max(0, Number(inv.discount) || 0));
  const { discountMinor, totalMinor } = applyDiscountMinor(subtotalMinor, pct);
  return {
    subtotal: fromMinorUnits(subtotalMinor, currency),
    discountAmt: fromMinorUnits(discountMinor, currency),
    total: fromMinorUnits(totalMinor, currency),
  };
}
export function safeKhrRate(rate?: number | null): number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0
    ? rate
    : 4100;
}

export const toUSD = (amount: number, cur: Currency, rate: number) => {
  const clean = Number.isFinite(amount) ? amount : 0;
  return cur === "KHR" ? clean / safeKhrRate(rate) : clean;
};

export function recordToUSD(
  rec: {
    amount: number;
    currency: Currency;
    exchangeRate?: number;
    usdAmount?: number;
  },
  fallbackRate: number,
): number {
  const amt = Number.isFinite(rec.amount) ? rec.amount : 0;
  if (rec.currency === "USD") return amt;
  if (
    typeof rec.usdAmount === "number" &&
    Number.isFinite(rec.usdAmount) &&
    rec.usdAmount >= 0 &&
    (amt > 0 || rec.usdAmount === 0)
  ) {
    return rec.usdAmount;
  }
  return toUSD(
    amt,
    rec.currency,
    safeKhrRate(rec.exchangeRate ?? fallbackRate),
  );
}

export function stampFxSnapshot<
  T extends {
    amount: number;
    currency: Currency;
    exchangeRate?: number;
    usdAmount?: number;
  },
>(rec: T, currentRate: number, preserveRate = true): T {
  const snap = buildMinorFxSnapshot({
    amount: rec.amount,
    currency: rec.currency,
    exchangeRate: rec.exchangeRate,
    fallbackRate: currentRate,
    preserveExistingRate: preserveRate,
  });
  return {
    ...rec,
    amount: snap.amount,
    exchangeRate: snap.exchangeRate,
    usdAmount: snap.usdAmount,
  };
}

interface LedgerIndex {
  invIds: Set<string>;
  paymentsByInvoice: Map<string, Payment[]>;
  invoicePaymentsAll: Payment[];
  invoicePaymentsByMonth: Map<string, Payment[]>;
  invoicePaymentsByDay: Map<string, Payment[]>;
  studioIncomeAll: StudioIncome[];
  studioIncomeByMonth: Map<string, StudioIncome[]>;
  studioIncomeByDay: Map<string, StudioIncome[]>;
  studioExpensesAll: Expense[];
  personalExpensesAll: Expense[];
  studioExpensesByMonth: Map<string, Expense[]>;
  personalExpensesByMonth: Map<string, Expense[]>;
  studioExpensesByDay: Map<string, Expense[]>;
  personalExpensesByDay: Map<string, Expense[]>;
  incomeByMonth: Map<string, PersonalIncome[]>;
  incomeByDay: Map<string, PersonalIncome[]>;
  latestDateByMonth: Map<string, string>;
  earliestYM: string;
}

const ledgerIndexCache = new WeakMap<DB, LedgerIndex>();

function pushMap<K, V>(map: Map<K, V[]>, key: K, val: V) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(val);
}

function noteLatest(latestDateByMonth: Map<string, string>, date: string) {
  if (date.length < 7) return;
  const ym = date.slice(0, 7);
  const prev = latestDateByMonth.get(ym);
  if (!prev || date > prev) latestDateByMonth.set(ym, date);
}

function getLedgerIndex(db: DB): LedgerIndex {
  const cached = ledgerIndexCache.get(db);
  if (cached) return cached;

  const invIds = new Set<string>();
  for (const inv of db.invoices) {
    if (isInvoice(inv)) invIds.add(inv.id);
  }

  const paymentsByInvoice = new Map<string, Payment[]>();
  const invoicePaymentsAll: Payment[] = [];
  const invoicePaymentsByMonth = new Map<string, Payment[]>();
  const invoicePaymentsByDay = new Map<string, Payment[]>();
  const studioIncomeAll: StudioIncome[] = [];
  const studioIncomeByMonth = new Map<string, StudioIncome[]>();
  const studioIncomeByDay = new Map<string, StudioIncome[]>();
  const latestDateByMonth = new Map<string, string>();
  let earliestYM = today().slice(0, 7);

  const paymentIds = new Set(db.payments.map((p) => p.id));
  for (const p of db.payments) {
    pushMap(paymentsByInvoice, p.invoiceId, p);
    if (p.date.length >= 7) {
      noteLatest(latestDateByMonth, p.date);
    }
    if (invIds.has(p.invoiceId)) {
      invoicePaymentsAll.push(p);
      if (/^\d{4}-\d{2}/.test(p.date)) {
        const ym = p.date.slice(0, 7);
        if (ym < earliestYM) earliestYM = ym;
        pushMap(invoicePaymentsByMonth, ym, p);
        pushMap(invoicePaymentsByDay, p.date, p);
      }
    }
  }

  for (const si of db.studioIncome ?? []) {
    // Auto-created StudioIncome entries mirror invoice payments; skip here so cash aggregators never double-count.
    if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
    studioIncomeAll.push(si);
    if (/^\d{4}-\d{2}/.test(si.date)) {
      const ym = si.date.slice(0, 7);
      if (ym < earliestYM) earliestYM = ym;
      noteLatest(latestDateByMonth, si.date);
      pushMap(studioIncomeByMonth, ym, si);
      pushMap(studioIncomeByDay, si.date, si);
    }
  }

  const studioExpensesAll: Expense[] = [];
  const personalExpensesAll: Expense[] = [];
  const studioExpensesByMonth = new Map<string, Expense[]>();
  const personalExpensesByMonth = new Map<string, Expense[]>();
  const studioExpensesByDay = new Map<string, Expense[]>();
  const personalExpensesByDay = new Map<string, Expense[]>();

  for (const e of db.expenses) {
    const isStudio = (e.account ?? "Studio") === "Studio";
    if (isStudio) studioExpensesAll.push(e);
    else personalExpensesAll.push(e);

    if (/^\d{4}-\d{2}/.test(e.date)) {
      const ym = e.date.slice(0, 7);
      if (ym < earliestYM) earliestYM = ym;
      noteLatest(latestDateByMonth, e.date);
      if (isStudio) {
        pushMap(studioExpensesByMonth, ym, e);
        pushMap(studioExpensesByDay, e.date, e);
      } else {
        pushMap(personalExpensesByMonth, ym, e);
        pushMap(personalExpensesByDay, e.date, e);
      }
    }
  }

  const incomeByMonth = new Map<string, PersonalIncome[]>();
  const incomeByDay = new Map<string, PersonalIncome[]>();
  for (const inc of db.personalIncome ?? []) {
    if (/^\d{4}-\d{2}/.test(inc.date)) {
      const ym = inc.date.slice(0, 7);
      if (ym < earliestYM) earliestYM = ym;
      noteLatest(latestDateByMonth, inc.date);
      pushMap(incomeByMonth, ym, inc);
      pushMap(incomeByDay, inc.date, inc);
    }
  }

  const idx: LedgerIndex = {
    invIds,
    paymentsByInvoice,
    invoicePaymentsAll,
    invoicePaymentsByMonth,
    invoicePaymentsByDay,
    studioIncomeAll,
    studioIncomeByMonth,
    studioIncomeByDay,
    studioExpensesAll,
    personalExpensesAll,
    studioExpensesByMonth,
    personalExpensesByMonth,
    studioExpensesByDay,
    personalExpensesByDay,
    incomeByMonth,
    incomeByDay,
    latestDateByMonth,
    earliestYM,
  };
  ledgerIndexCache.set(db, idx);
  return idx;
}

export function invoicePaid(inv: Invoice, payments: Payment[], rate: number) {
  const baseRate = safeKhrRate(inv.exchangeRate ?? rate);
  let sum = 0;
  for (const p of payments) {
    if (p.invoiceId !== inv.id) continue;
    const payRate = safeKhrRate(p.exchangeRate ?? baseRate);
    sum +=
      p.currency === inv.currency
        ? p.amount
        : inv.currency === "USD"
          ? recordToUSD(p, payRate)
          : Math.round(p.amount * payRate);
  }
  return inv.currency === "KHR"
    ? Math.round(sum)
    : normalizeMajorAmount(sum, "USD");
}
export const documentKind = (inv: Invoice): DocumentType =>
  inv.kind ?? "Invoice";
export const isInvoice = (inv: Invoice) => documentKind(inv) === "Invoice";
export function needsFollowUp(inv: Invoice, now = today()) {
  return (
    documentKind(inv) === "Quotation" &&
    inv.sent &&
    (!inv.response || inv.response === "Pending") &&
    Boolean(inv.followUp && inv.followUp <= now)
  );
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
    items: source.items.map((it) => ({ ...it, id: uid() })),
    showSchedule: kind !== "Delivery note" && source.showSchedule,
  };
}
export type InvStatus =
  | "Draft"
  | "Sent"
  | "Partial"
  | "Paid"
  | "Overdue"
  | "Accepted"
  | "Declined"
  | "Expired"
  | "Signed"
  | "Received";
export function invoiceStatus(
  inv: Invoice,
  paid: number,
  now = today(),
): InvStatus {
  if (!isInvoice(inv)) {
    if (inv.response === "Declined") return "Declined";
    if (inv.response === "Accepted")
      return documentKind(inv) === "Agreement"
        ? "Signed"
        : documentKind(inv) === "Delivery note"
          ? "Received"
          : "Accepted";
    if (!inv.sent) return "Draft";
    if (documentKind(inv) === "Quotation" && inv.due && inv.due < now)
      return "Expired";
    return "Sent";
  }
  const { total } = invoiceTotals(inv);
  if (total > 0 && paid >= total - 0.005) return "Paid";
  if (!inv.sent && paid <= 0) return "Draft";
  if (inv.due && inv.due < now) return "Overdue";
  if (paid > 0) return "Partial";
  return "Sent";
}
export function invoiceView(inv: Invoice, db: DB) {
  const t = invoiceTotals(inv);
  const idx = getLedgerIndex(db);
  const invPayments = idx.paymentsByInvoice.get(inv.id) ?? [];
  const r = safeKhrRate(inv.exchangeRate ?? db.settings.khrRate);
  const paid = isInvoice(inv) ? invoicePaid(inv, invPayments, r) : 0;
  const paidUSD = isInvoice(inv)
    ? invPayments.reduce((s, p) => s + recordToUSD(p, r), 0)
    : 0;
  const balance = isInvoice(inv) ? Math.max(0, t.total - paid) : 0;
  const status = invoiceStatus(inv, paid);
  const paidPct =
    isInvoice(inv) && t.total > 0.005
      ? Math.min(100, Math.round((paid / t.total) * 100))
      : 0;
  let paymentStatusLabel: string = status;
  if (isInvoice(inv)) {
    const override = inv.paymentStatusOverride;
    if (override && override !== "Auto") {
      paymentStatusLabel =
        override === "Partially Paid" && paidPct > 0
          ? `Partially Paid (${paidPct}%)`
          : override;
    } else if (t.total > 0 && balance <= 0.005) {
      paymentStatusLabel = "Paid";
    } else if (paid > 0.005) {
      paymentStatusLabel = `Partially Paid (${paidPct}%)`;
    } else if (inv.paymentMode === "pay-upon-completion") {
      paymentStatusLabel = "Pay Upon Completion";
    } else {
      paymentStatusLabel = "Unpaid";
    }
  }
  return {
    ...t,
    paid,
    totalPaid: paid,
    paidUSD,
    paidPct,
    balance,
    remainingBalance: balance,
    status,
    paymentStatusLabel,
    totalUSD: isInvoice(inv) ? toUSD(t.total, inv.currency, r) : 0,
    balanceUSD: isInvoice(inv) ? toUSD(balance, inv.currency, r) : 0,
  };
}

export const expenseAccount = (expense: Expense): Account =>
  expense.account ?? "Studio";
export const goalAccount = (goal: Goal): Account => goal.account ?? "Studio";
export const expenseCategoriesFor = (account: Account) =>
  account === "Personal" ? PERSONAL_CATEGORIES : EXPENSE_CATEGORIES;
export function cashReceived(db: DB, period: string) {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  const paySource =
    period.length === 7
      ? (idx.invoicePaymentsByMonth.get(period) ?? [])
      : idx.invoicePaymentsAll;
  let sum = 0;
  for (const p of paySource) {
    if (period && period.length !== 7 && !p.date.startsWith(period)) continue;
    sum += recordToUSD(p, r);
  }
  const studioIncSource =
    period.length === 7
      ? (idx.studioIncomeByMonth.get(period) ?? [])
      : idx.studioIncomeAll;
  for (const si of studioIncSource) {
    if (period && period.length !== 7 && !si.date.startsWith(period)) continue;
    sum += recordToUSD(si, r);
  }
  return sum;
}
export function expenseTotal(db: DB, account: Account, period: string) {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  const source =
    period.length === 7
      ? ((account === "Studio"
          ? idx.studioExpensesByMonth.get(period)
          : idx.personalExpensesByMonth.get(period)) ?? [])
      : account === "Studio"
        ? idx.studioExpensesAll
        : idx.personalExpensesAll;
  let sum = 0;
  for (const e of source) {
    if (period && period.length !== 7 && !e.date.startsWith(period)) continue;
    sum += recordToUSD(e, r);
  }
  return sum;
}
export function categoryTotals(db: DB, account: Account, period: string) {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  const source =
    period.length === 7
      ? ((account === "Studio"
          ? idx.studioExpensesByMonth.get(period)
          : idx.personalExpensesByMonth.get(period)) ?? [])
      : account === "Studio"
        ? idx.studioExpensesAll
        : idx.personalExpensesAll;
  const map = new Map<
    string,
    { category: string; totalUSD: number; count: number }
  >();
  for (const e of source) {
    if (period && period.length !== 7 && !e.date.startsWith(period)) continue;
    const prev = map.get(e.category) ?? {
      category: e.category || "Other",
      totalUSD: 0,
      count: 0,
    };
    prev.totalUSD += recordToUSD(e, r);
    prev.count += 1;
    map.set(e.category, prev);
  }
  return Array.from(map.values()).sort((a, b) => b.totalUSD - a.totalUSD);
}

export interface StudioFinancialSummary {
  period: string;
  invoicePaymentsUSD: number;
  unmatchedStudioIncomeUSD: number;
  cashReceivedUSD: number;
  revenueInvoicedUSD: number;
  outstandingReceivablesUSD: number;
  overdueReceivablesUSD: number;
  directProjectCostsUSD: number;
  operatingExpensesUSD: number;
  totalExpensesUSD: number;
  estimatedProjectProfitUSD: number;
  netCashFlowUSD: number;
  planningReservePct: number;
  planningReserveUSD: number;
}

export function studioFinancialSummary(
  db: DB,
  period = "",
): StudioFinancialSummary {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  const matchesPeriod = (dt: string) => !period || dt.startsWith(period);

  let invoicePaymentsUSD = 0;
  for (const p of idx.invoicePaymentsAll) {
    if (matchesPeriod(p.date)) invoicePaymentsUSD += recordToUSD(p, r);
  }

  let unmatchedStudioIncomeUSD = 0;
  for (const si of idx.studioIncomeAll) {
    if (matchesPeriod(si.date)) unmatchedStudioIncomeUSD += recordToUSD(si, r);
  }

  const cashReceivedUSD = invoicePaymentsUSD + unmatchedStudioIncomeUSD;

  let revenueInvoicedUSD = 0;
  let outstandingReceivablesUSD = 0;
  let overdueReceivablesUSD = 0;
  for (const inv of db.invoices) {
    if (!isInvoice(inv)) continue;
    const v = invoiceView(inv, db);
    if (v.status === "Draft") continue;
    if (matchesPeriod(inv.issue)) {
      revenueInvoicedUSD += v.totalUSD;
    }
    if (v.balanceUSD > 0) {
      outstandingReceivablesUSD += v.balanceUSD;
      if (v.status === "Overdue") overdueReceivablesUSD += v.balanceUSD;
    }
  }

  let directProjectCostsUSD = 0;
  let operatingExpensesUSD = 0;
  for (const e of idx.studioExpensesAll) {
    if (!matchesPeriod(e.date)) continue;
    const usd = recordToUSD(e, r);
    if (e.projectId && e.projectId.trim()) {
      directProjectCostsUSD += usd;
    } else {
      operatingExpensesUSD += usd;
    }
  }

  const totalExpensesUSD = directProjectCostsUSD + operatingExpensesUSD;
  const estimatedProjectProfitUSD = revenueInvoicedUSD - directProjectCostsUSD;
  const netCashFlowUSD = cashReceivedUSD - totalExpensesUSD;
  const rawPct = Number(db.settings.planningReservePct);
  const planningReservePct =
    Number.isFinite(rawPct) && rawPct > 0 ? Math.min(50, rawPct) : 0;
  const planningReserveUSD =
    planningReservePct > 0 && netCashFlowUSD > 0
      ? Math.round(netCashFlowUSD * (planningReservePct / 100) * 100) / 100
      : 0;

  return {
    period,
    invoicePaymentsUSD,
    unmatchedStudioIncomeUSD,
    cashReceivedUSD,
    revenueInvoicedUSD,
    outstandingReceivablesUSD,
    overdueReceivablesUSD,
    directProjectCostsUSD,
    operatingExpensesUSD,
    totalExpensesUSD,
    estimatedProjectProfitUSD,
    netCashFlowUSD,
    planningReservePct,
    planningReserveUSD,
  };
}
export function categoryLimit(db: DB, account: Account, category: string) {
  const key = `${account}:${category}`;
  const custom = db.categoryLimits?.[key];
  if (typeof custom === "number" && Number.isFinite(custom) && custom >= 0) {
    return custom;
  }
  const defaults =
    account === "Personal" ? DEFAULT_PERSONAL_LIMITS : DEFAULT_STUDIO_LIMITS;
  return defaults[category] ?? 100;
}
export function setCategoryLimit(
  account: Account,
  category: string,
  limit: number,
) {
  const clean = Math.max(0, Math.round(limit * 100) / 100);
  setDB((d) => ({
    ...d,
    categoryLimits: {
      ...(d.categoryLimits ?? {}),
      [`${account}:${category}`]: clean,
    },
  }));
}
export function previousMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}
export type CashRange = "today" | "week" | "1m" | "6m" | "12m" | "all";
export type PersonalRange = "today" | "week" | "1m" | "6m" | "12m";
export interface CashFlowPoint {
  m: string;
  label: string;
  fullDate: string;
  inn: number;
  out: number;
  personalOut: number;
  net: number;
  combinedNet: number;
  inCount: number;
  outCount: number;
}
function trailingMonths(n: number, anchorMonth?: string) {
  const out: string[] = [];
  const ref =
    anchorMonth && /^\d{4}-\d{2}$/.test(anchorMonth)
      ? anchorMonth
      : today().slice(0, 7);
  const [y, m] = ref.split("-").map(Number);
  const baseY = y || new Date().getUTCFullYear();
  const baseM = (m || new Date().getUTCMonth() + 1) - 1;
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(baseY, baseM - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

function resolveAnchorDay(db: DB, anchorMonth: string): string {
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth
    : today().slice(0, 7);
  const nowDay = today();
  if (nowDay.startsWith(ym)) return nowDay;
  const latest = getLedgerIndex(db).latestDateByMonth.get(ym);
  if (latest) return latest;
  const [y, m] = ym.split("-").map(Number);
  const lastDay = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 28;
  return `${ym}-${String(lastDay).padStart(2, "0")}`;
}

function trailingDays(endDay: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(addDays(endDay, -i));
  }
  return out;
}

export interface PersonalSeriesPoint {
  key: string;
  label: string;
  fullDate: string;
  personalIn: number;
  personalOut: number;
  studioOut: number;
  net: number;
  inCount: number;
  count: number;
}

export function personalIncomeTotal(db: DB, period: string) {
  const r = safeKhrRate(db.settings.khrRate);
  return (db.personalIncome ?? [])
    .filter((i) => !period || i.date.startsWith(period))
    .reduce((s, i) => s + recordToUSD(i, r), 0);
}

function personalDateMatch(
  date: string,
  range: PersonalRange,
  anchorMonth: string,
  anchorDay: string,
  weekSet: Set<string>,
  monthSet: Set<string>,
): boolean {
  if (range === "today") return date === anchorDay;
  if (range === "week") return weekSet.has(date);
  return monthSet.has(date.slice(0, 7));
}

export function personalIncomeSourceTotals(
  db: DB,
  range: PersonalRange,
  anchorMonth = today().slice(0, 7),
) {
  const anchorDay = resolveAnchorDay(db, anchorMonth);
  const weekSet = new Set(trailingDays(anchorDay, 7));
  const monthsCount =
    range === "today" || range === "week" || range === "1m"
      ? 1
      : range === "6m"
        ? 6
        : 12;
  const monthSet = new Set(trailingMonths(monthsCount, anchorMonth));
  const map = new Map<
    string,
    { source: string; totalUSD: number; count: number }
  >();
  const r = safeKhrRate(db.settings.khrRate);
  for (const inc of db.personalIncome ?? []) {
    if (
      !personalDateMatch(
        inc.date,
        range,
        anchorMonth,
        anchorDay,
        weekSet,
        monthSet,
      )
    )
      continue;
    const key = inc.source || "Other";
    const prev = map.get(key) ?? { source: key, totalUSD: 0, count: 0 };
    prev.totalUSD += recordToUSD(inc, r);
    prev.count += 1;
    map.set(key, prev);
  }
  return Array.from(map.values()).sort((a, b) => b.totalUSD - a.totalUSD);
}

export function personalSeries(
  db: DB,
  range: PersonalRange,
  anchorMonth = today().slice(0, 7),
): PersonalSeriesPoint[] {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth
    : today().slice(0, 7);
  const anchorDay = resolveAnchorDay(db, ym);

  if (range === "today") {
    const dayExpenses = idx.personalExpensesByDay.get(anchorDay) ?? [];
    const dayIncomes = idx.incomeByDay.get(anchorDay) ?? [];
    const slots = [
      { key: `${anchorDay}-01`, label: "Morning", out: 0, inn: 0, c: 0, ic: 0 },
      { key: `${anchorDay}-02`, label: "Midday", out: 0, inn: 0, c: 0, ic: 0 },
      {
        key: `${anchorDay}-03`,
        label: "Afternoon",
        out: 0,
        inn: 0,
        c: 0,
        ic: 0,
      },
      { key: `${anchorDay}-04`, label: "Evening", out: 0, inn: 0, c: 0, ic: 0 },
    ];
    dayExpenses.forEach((e, i) => {
      const slot = slots[i % slots.length]!;
      slot.out += recordToUSD(e, r);
      slot.c += 1;
    });
    dayIncomes.forEach((inc, i) => {
      const slot = slots[i % slots.length]!;
      slot.inn += recordToUSD(inc, r);
      slot.ic += 1;
    });
    const fullDay = new Date(anchorDay + "T00:00:00Z").toLocaleDateString(
      "en-US",
      {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      },
    );
    return slots.map((s) => ({
      key: s.key,
      label: s.label,
      fullDate: `${fullDay} · ${s.label}`,
      personalIn: s.inn,
      personalOut: s.out,
      studioOut: 0,
      net: s.inn - s.out,
      inCount: s.ic,
      count: s.c,
    }));
  }

  if (range === "week") {
    const days = trailingDays(anchorDay, 7);
    return days.map((iso) => {
      const dt = new Date(iso + "T00:00:00Z");
      const dayExps = idx.personalExpensesByDay.get(iso) ?? [];
      const dayIncs = idx.incomeByDay.get(iso) ?? [];
      let personalOut = 0;
      for (const e of dayExps) personalOut += recordToUSD(e, r);
      let personalIn = 0;
      for (const inc of dayIncs) personalIn += recordToUSD(inc, r);
      return {
        key: iso,
        label: dt.toLocaleDateString("en-US", {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        personalIn,
        personalOut,
        studioOut: 0,
        net: personalIn - personalOut,
        inCount: dayIncs.length,
        count: dayExps.length,
      };
    });
  }

  if (range === "1m") {
    const [y, m] = ym.split("-").map(Number);
    const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
    const outByDay = new Map<string, { usd: number; count: number }>();
    const inByDay = new Map<string, { usd: number; count: number }>();

    for (const e of idx.personalExpensesByMonth.get(ym) ?? []) {
      const prev = outByDay.get(e.date) ?? { usd: 0, count: 0 };
      prev.usd += recordToUSD(e, r);
      prev.count += 1;
      outByDay.set(e.date, prev);
    }
    for (const inc of idx.incomeByMonth.get(ym) ?? []) {
      const prev = inByDay.get(inc.date) ?? { usd: 0, count: 0 };
      prev.usd += recordToUSD(inc, r);
      prev.count += 1;
      inByDay.set(inc.date, prev);
    }

    const pts: PersonalSeriesPoint[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${ym}-${String(day).padStart(2, "0")}`;
      const dt = new Date(iso + "T00:00:00Z");
      const outAgg = outByDay.get(iso);
      const inAgg = inByDay.get(iso);
      const personalOut = outAgg?.usd ?? 0;
      const personalIn = inAgg?.usd ?? 0;
      pts.push({
        key: iso,
        label: dt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        personalIn,
        personalOut,
        studioOut: 0,
        net: personalIn - personalOut,
        inCount: inAgg?.count ?? 0,
        count: outAgg?.count ?? 0,
      });
    }
    return pts;
  }

  const months = trailingMonths(range === "6m" ? 6 : 12, ym);
  const outByMonth = new Map<string, { usd: number; count: number }>();
  const inByMonth = new Map<string, { usd: number; count: number }>();

  for (const m of months) {
    const exps = idx.personalExpensesByMonth.get(m);
    if (exps && exps.length > 0) {
      let usd = 0;
      for (const e of exps) usd += recordToUSD(e, r);
      outByMonth.set(m, { usd, count: exps.length });
    }
    const incs = idx.incomeByMonth.get(m);
    if (incs && incs.length > 0) {
      let usd = 0;
      for (const inc of incs) usd += recordToUSD(inc, r);
      inByMonth.set(m, { usd, count: incs.length });
    }
  }

  return months.map((m) => {
    const outAgg = outByMonth.get(m);
    const inAgg = inByMonth.get(m);
    const personalOut = outAgg?.usd ?? 0;
    const personalIn = inAgg?.usd ?? 0;
    const dt = new Date(m + "-01T00:00:00Z");
    return {
      key: m,
      label: dt.toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      fullDate: dt.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      personalIn,
      personalOut,
      studioOut: 0,
      net: personalIn - personalOut,
      inCount: inAgg?.count ?? 0,
      count: outAgg?.count ?? 0,
    };
  });
}

export function personalCategoryTotals(
  db: DB,
  range: PersonalRange,
  anchorMonth = today().slice(0, 7),
) {
  const idx = getLedgerIndex(db);
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth
    : today().slice(0, 7);
  const anchorDay = resolveAnchorDay(db, ym);
  const weekDays = trailingDays(anchorDay, 7);
  const weekSet = new Set(weekDays);
  const monthsCount =
    range === "today" || range === "week" || range === "1m"
      ? 1
      : range === "6m"
        ? 6
        : 12;
  const monthList = trailingMonths(monthsCount, ym);
  const monthSet = new Set(monthList);
  const dateSet =
    range === "today"
      ? new Set([anchorDay])
      : range === "week"
        ? weekSet
        : null;
  const map = new Map<
    string,
    { category: string; totalUSD: number; count: number }
  >();
  const r = safeKhrRate(db.settings.khrRate);
  const addExp = (e: Expense) => {
    const prev = map.get(e.category) ?? {
      category: e.category || "Other",
      totalUSD: 0,
      count: 0,
    };
    prev.totalUSD += recordToUSD(e, r);
    prev.count += 1;
    map.set(e.category, prev);
  };
  if (range === "today") {
    for (const e of idx.personalExpensesByDay.get(anchorDay) ?? []) addExp(e);
  } else if (range === "week") {
    for (const d of weekDays) {
      for (const e of idx.personalExpensesByDay.get(d) ?? []) addExp(e);
    }
  } else {
    for (const m of monthList) {
      for (const e of idx.personalExpensesByMonth.get(m) ?? []) addExp(e);
    }
  }
  const monthLabel = new Date(ym + "-01T00:00:00Z").toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
  const dayLabel = shortDate(anchorDay);
  const scopeLabel =
    range === "today"
      ? dayLabel
      : range === "week"
        ? `7 days to ${dayLabel}`
        : range === "1m"
          ? monthLabel
          : range === "6m"
            ? "last 6 months"
            : "last 12 months";
  return {
    items: Array.from(map.values()).sort((a, b) => b.totalUSD - a.totalUSD),
    monthsCount,
    scopeLabel,
    monthSet,
    dateSet,
    anchorDay,
  };
}

export interface CardSpendPoint {
  key: string;
  label: string;
  fullDate: string;
  debit: number;
  credit: number;
  other: number;
  total: number;
  debitCount: number;
  creditCount: number;
  count: number;
}

export function cardKind(vendor: string): "Debit" | "Credit" | "Other" {
  const v = vendor.trim().toLowerCase();
  if (v.includes("debit")) return "Debit";
  if (v.includes("credit")) return "Credit";
  return "Other";
}

export function cardSpendSeries(
  db: DB,
  range: PersonalRange,
  anchorMonth = today().slice(0, 7),
) {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  let points: CardSpendPoint[];
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth
    : today().slice(0, 7);
  const anchorDay = resolveAnchorDay(db, ym);

  type Bucket = {
    debit: number;
    credit: number;
    other: number;
    debitCount: number;
    creditCount: number;
    count: number;
  };
  const emptyBucket = (): Bucket => ({
    debit: 0,
    credit: 0,
    other: 0,
    debitCount: 0,
    creditCount: 0,
    count: 0,
  });

  if (range === "today") {
    const slotDefs = [
      { key: `${anchorDay}-01`, label: "Morning", ...emptyBucket() },
      { key: `${anchorDay}-02`, label: "Midday", ...emptyBucket() },
      { key: `${anchorDay}-03`, label: "Afternoon", ...emptyBucket() },
      { key: `${anchorDay}-04`, label: "Evening", ...emptyBucket() },
    ];
    const dayExps = idx.personalExpensesByDay.get(anchorDay) ?? [];
    dayExps.forEach((e, i) => {
      const b = slotDefs[i % slotDefs.length]!;
      const usd = recordToUSD(e, r);
      const kind = cardKind(e.vendor);
      if (kind === "Debit") {
        b.debit += usd;
        b.debitCount += 1;
      } else if (kind === "Credit") {
        b.credit += usd;
        b.creditCount += 1;
      } else {
        b.other += usd;
      }
      b.count += 1;
    });
    const fullDay = new Date(anchorDay + "T00:00:00Z").toLocaleDateString(
      "en-US",
      {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      },
    );
    points = slotDefs.map((b) => ({
      key: b.key,
      label: b.label,
      fullDate: `${fullDay} · ${b.label}`,
      debit: b.debit,
      credit: b.credit,
      other: b.other,
      total: b.debit + b.credit + b.other,
      debitCount: b.debitCount,
      creditCount: b.creditCount,
      count: b.count,
    }));
  } else if (range === "week") {
    const days = trailingDays(anchorDay, 7);
    const byDay = new Map<string, Bucket>();
    for (const iso of days) {
      const exps = idx.personalExpensesByDay.get(iso);
      if (!exps || exps.length === 0) continue;
      const b = emptyBucket();
      for (const e of exps) {
        const usd = recordToUSD(e, r);
        const kind = cardKind(e.vendor);
        if (kind === "Debit") {
          b.debit += usd;
          b.debitCount += 1;
        } else if (kind === "Credit") {
          b.credit += usd;
          b.creditCount += 1;
        } else {
          b.other += usd;
        }
        b.count += 1;
      }
      byDay.set(iso, b);
    }
    points = days.map((iso) => {
      const dt = new Date(iso + "T00:00:00Z");
      const b = byDay.get(iso);
      const debit = b?.debit ?? 0;
      const credit = b?.credit ?? 0;
      const other = b?.other ?? 0;
      return {
        key: iso,
        label: dt.toLocaleDateString("en-US", {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        debit,
        credit,
        other,
        total: debit + credit + other,
        debitCount: b?.debitCount ?? 0,
        creditCount: b?.creditCount ?? 0,
        count: b?.count ?? 0,
      };
    });
  } else if (range === "1m") {
    const [y, m] = ym.split("-").map(Number);
    const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
    const byDay = new Map<string, Bucket>();

    for (const e of idx.personalExpensesByMonth.get(ym) ?? []) {
      const b = byDay.get(e.date) ?? emptyBucket();
      const usd = recordToUSD(e, r);
      const kind = cardKind(e.vendor);
      if (kind === "Debit") {
        b.debit += usd;
        b.debitCount += 1;
      } else if (kind === "Credit") {
        b.credit += usd;
        b.creditCount += 1;
      } else {
        b.other += usd;
      }
      b.count += 1;
      byDay.set(e.date, b);
    }

    points = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${ym}-${String(day).padStart(2, "0")}`;
      const dt = new Date(iso + "T00:00:00Z");
      const b = byDay.get(iso);
      const debit = b?.debit ?? 0;
      const credit = b?.credit ?? 0;
      const other = b?.other ?? 0;
      points.push({
        key: iso,
        label: dt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        debit,
        credit,
        other,
        total: debit + credit + other,
        debitCount: b?.debitCount ?? 0,
        creditCount: b?.creditCount ?? 0,
        count: b?.count ?? 0,
      });
    }
  } else {
    const months = trailingMonths(range === "6m" ? 6 : 12, ym);
    const byMonth = new Map<string, Bucket>();

    for (const m of months) {
      const exps = idx.personalExpensesByMonth.get(m);
      if (!exps || exps.length === 0) continue;
      const b = emptyBucket();
      for (const e of exps) {
        const usd = recordToUSD(e, r);
        const kind = cardKind(e.vendor);
        if (kind === "Debit") {
          b.debit += usd;
          b.debitCount += 1;
        } else if (kind === "Credit") {
          b.credit += usd;
          b.creditCount += 1;
        } else {
          b.other += usd;
        }
        b.count += 1;
      }
      byMonth.set(m, b);
    }

    points = months.map((m) => {
      const b = byMonth.get(m);
      const debit = b?.debit ?? 0;
      const credit = b?.credit ?? 0;
      const other = b?.other ?? 0;
      const dt = new Date(m + "-01T00:00:00Z");
      return {
        key: m,
        label: dt.toLocaleDateString("en-US", {
          month: "short",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }),
        debit,
        credit,
        other,
        total: debit + credit + other,
        debitCount: b?.debitCount ?? 0,
        creditCount: b?.creditCount ?? 0,
        count: b?.count ?? 0,
      };
    });
  }

  const debitUSD = points.reduce((s, x) => s + x.debit, 0);
  const creditUSD = points.reduce((s, x) => s + x.credit, 0);
  const otherUSD = points.reduce((s, x) => s + x.other, 0);
  const debitCount = points.reduce((s, x) => s + x.debitCount, 0);
  const creditCount = points.reduce((s, x) => s + x.creditCount, 0);
  const monthLabel = new Date(ym + "-01T00:00:00Z").toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
  const scopeLabel =
    range === "today"
      ? `Today (${shortDate(anchorDay)})`
      : range === "week"
        ? `7 days to ${shortDate(anchorDay)}`
        : range === "1m"
          ? monthLabel
          : range === "6m"
            ? "last 6 months"
            : "last 12 months";

  return {
    points,
    debitUSD,
    creditUSD,
    otherUSD,
    totalUSD: debitUSD + creditUSD + otherUSD,
    debitCount,
    creditCount,
    scopeLabel,
  };
}

export interface PeriodBreakdownPoint {
  label: string;
  fullDate: string;
  primary: number;
  secondary: number;
  net: number;
  count: number;
}

export function periodBreakdownBars(
  db: DB,
  scope: "Personal" | "Studio" | "Combined",
  range: PersonalRange | CashRange,
  anchorMonth = today().slice(0, 7),
  groupBy: "category" | "method" = "category",
  direction: "spending" | "income" = "spending",
): PeriodBreakdownPoint[] {
  const r = safeKhrRate(db.settings.khrRate);
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth
    : today().slice(0, 7);
  const anchorDay = resolveAnchorDay(db, ym);
  const weekSet = new Set(trailingDays(anchorDay, 7));
  const monthCount =
    range === "all" ? 120 : range === "12m" ? 12 : range === "6m" ? 6 : 1;
  const monthSet =
    range === "all" ? null : new Set(trailingMonths(monthCount, ym));

  const matchesDate = (date: string) => {
    if (!date) return false;
    if (range === "today") return date === anchorDay;
    if (range === "week") return weekSet.has(date);
    if (!monthSet) return true;
    return monthSet.has(date.slice(0, 7));
  };

  const buckets = new Map<
    string,
    { inUsd: number; outUsd: number; count: number }
  >();
  const add = (key: string, kind: "in" | "out", usd: number) => {
    const clean = key.trim() || "Other";
    const b = buckets.get(clean) ?? { inUsd: 0, outUsd: 0, count: 0 };
    if (kind === "in") b.inUsd += usd;
    else b.outUsd += usd;
    b.count += 1;
    buckets.set(clean, b);
  };

  if (direction === "spending") {
    for (const e of db.expenses) {
      const acc = expenseAccount(e);
      if (scope !== "Combined" && acc !== scope) continue;
      if (!matchesDate(e.date)) continue;
      const usd = recordToUSD(e, r);
      const key =
        groupBy === "method" ? e.vendor || "Other" : e.category || "Other";
      add(key, "out", usd);
    }
  }

  if (direction === "income" || groupBy === "method") {
    if (scope !== "Studio") {
      for (const inc of db.personalIncome ?? []) {
        if (!matchesDate(inc.date)) continue;
        const usd = recordToUSD(inc, r);
        const key =
          groupBy === "method"
            ? inc.accountMethod || "Bank"
            : inc.source || "Other";
        add(key, "in", usd);
      }
    }
    if (scope !== "Personal") {
      const invIds = new Set(db.invoices.filter(isInvoice).map((i) => i.id));
      for (const p of db.payments) {
        if (!invIds.has(p.invoiceId) || !matchesDate(p.date)) continue;
        const usd = recordToUSD(p, r);
        const key =
          groupBy === "method" ? p.method || "Bank" : "Client invoices";
        add(key, "in", usd);
      }
      const paymentIds = new Set(db.payments.map((p) => p.id));
      for (const si of db.studioIncome ?? []) {
        if (isLinkedPaymentStudioIncome(si, paymentIds)) continue;
        if (!matchesDate(si.date)) continue;
        const usd = recordToUSD(si, r);
        const key =
          groupBy === "method"
            ? si.accountMethod || "Bank"
            : si.source || "Studio income";
        add(key, "in", usd);
      }
    }
  }

  return Array.from(buckets.entries())
    .map(([label, b]) => {
      const primary = direction === "income" ? b.inUsd : b.outUsd;
      const secondary = direction === "income" ? b.outUsd : b.inUsd;
      return {
        label: label.length > 14 ? `${label.slice(0, 12)}…` : label,
        fullDate: label,
        primary: Math.round(primary * 100) / 100,
        secondary: Math.round(secondary * 100) / 100,
        net: Math.round((b.inUsd - b.outUsd) * 100) / 100,
        count: b.count,
      };
    })
    .sort(
      (a, b) =>
        Math.max(b.primary, b.secondary) - Math.max(a.primary, a.secondary),
    )
    .slice(0, 8);
}

export function revenueByPillar(db: DB) {
  const map = new Map<
    string,
    { label: string; totalUSD: number; count: number }
  >();
  const svcMap = new Map(db.services.map((s) => [s.id, s]));
  const projMap = new Map(db.projects.map((p) => [p.id, p]));
  for (const inv of db.invoices) {
    if (!isInvoice(inv)) continue;
    const v = invoiceView(inv, db);
    if (v.status === "Draft" || v.totalUSD <= 0) continue;
    const proj = projMap.get(inv.projectId);
    const firstSvcId =
      inv.items.find((it) => it.serviceId)?.serviceId ?? proj?.serviceId;
    const pillar =
      (firstSvcId ? svcMap.get(firstSvcId)?.pillar : undefined) ||
      "Custom / Other";
    const cur = map.get(pillar) ?? { label: pillar, totalUSD: 0, count: 0 };
    cur.totalUSD += v.totalUSD;
    cur.count += 1;
    map.set(pillar, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.totalUSD - a.totalUSD);
}

export function cashFlowSeries(
  db: DB,
  range: CashRange,
  anchorMonth = today().slice(0, 7),
): CashFlowPoint[] {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);

  if (range === "today") {
    const anchorDay = resolveAnchorDay(db, anchorMonth);
    const pays = idx.invoicePaymentsByDay.get(anchorDay) ?? [];
    const studioIncs = idx.studioIncomeByDay.get(anchorDay) ?? [];
    const studioExps = idx.studioExpensesByDay.get(anchorDay) ?? [];
    const personalExps = idx.personalExpensesByDay.get(anchorDay) ?? [];
    const slots = [
      {
        key: `${anchorDay}-01`,
        label: "Morning",
        inn: 0,
        out: 0,
        personalOut: 0,
        inCount: 0,
        outCount: 0,
      },
      {
        key: `${anchorDay}-02`,
        label: "Midday",
        inn: 0,
        out: 0,
        personalOut: 0,
        inCount: 0,
        outCount: 0,
      },
      {
        key: `${anchorDay}-03`,
        label: "Afternoon",
        inn: 0,
        out: 0,
        personalOut: 0,
        inCount: 0,
        outCount: 0,
      },
      {
        key: `${anchorDay}-04`,
        label: "Evening",
        inn: 0,
        out: 0,
        personalOut: 0,
        inCount: 0,
        outCount: 0,
      },
    ];
    pays.forEach((p, i) => {
      const s = slots[i % slots.length]!;
      s.inn += recordToUSD(p, r);
      s.inCount += 1;
    });
    studioIncs.forEach((si, i) => {
      const s = slots[i % slots.length]!;
      s.inn += recordToUSD(si, r);
      s.inCount += 1;
    });
    studioExps.forEach((e, i) => {
      const s = slots[i % slots.length]!;
      s.out += recordToUSD(e, r);
      s.outCount += 1;
    });
    personalExps.forEach((e, i) => {
      const s = slots[i % slots.length]!;
      s.personalOut += recordToUSD(e, r);
    });
    const fullDay = new Date(anchorDay + "T00:00:00Z").toLocaleDateString(
      "en-US",
      {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      },
    );
    return slots.map((s) => ({
      m: s.key,
      label: s.label,
      fullDate: `${fullDay} · ${s.label}`,
      inn: s.inn,
      out: s.out,
      personalOut: s.personalOut,
      net: s.inn - s.out,
      combinedNet: s.inn - s.out - s.personalOut,
      inCount: s.inCount,
      outCount: s.outCount,
    }));
  }

  if (range === "week") {
    const anchorDay = resolveAnchorDay(db, anchorMonth);
    const days = trailingDays(anchorDay, 7);
    return days.map((iso) => {
      const pays = idx.invoicePaymentsByDay.get(iso) ?? [];
      const studioIncs = idx.studioIncomeByDay.get(iso) ?? [];
      const studioExps = idx.studioExpensesByDay.get(iso) ?? [];
      const personalExps = idx.personalExpensesByDay.get(iso) ?? [];
      let inn = 0;
      for (const p of pays) inn += recordToUSD(p, r);
      for (const si of studioIncs) inn += recordToUSD(si, r);
      let out = 0;
      for (const e of studioExps) out += recordToUSD(e, r);
      let personalOut = 0;
      for (const e of personalExps) personalOut += recordToUSD(e, r);
      const dt = new Date(iso + "T00:00:00Z");
      return {
        m: iso,
        label: dt.toLocaleDateString("en-US", {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        inn,
        out,
        personalOut,
        net: inn - out,
        combinedNet: inn - out - personalOut,
        inCount: pays.length + studioIncs.length,
        outCount: studioExps.length,
      };
    });
  }

  let earliest = anchorMonth || today().slice(0, 7);
  if (idx.earliestYM < earliest) earliest = idx.earliestYM;

  let months: string[];
  if (range === "all") {
    const last = today().slice(0, 7);
    const [fy, fm] = earliest.split("-").map(Number);
    const [ly, lm] = last.split("-").map(Number);
    months = [];
    if (fy && fm && ly && lm) {
      let y = fy;
      let m = fm;
      while (y < ly || (y === ly && m <= lm)) {
        months.push(`${y}-${String(m).padStart(2, "0")}`);
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
    }
  } else {
    months = trailingMonths(
      range === "1m" ? 1 : range === "6m" ? 6 : 12,
      anchorMonth,
    );
  }
  const showYear = range === "all";
  return months.map((m) => {
    const pays = idx.invoicePaymentsByMonth.get(m) ?? [];
    const studioIncs = idx.studioIncomeByMonth.get(m) ?? [];
    const studioExps = idx.studioExpensesByMonth.get(m) ?? [];
    const personalExps = idx.personalExpensesByMonth.get(m) ?? [];
    let inn = 0;
    for (const p of pays) inn += recordToUSD(p, r);
    for (const si of studioIncs) inn += recordToUSD(si, r);
    let out = 0;
    for (const e of studioExps) out += recordToUSD(e, r);
    let personalOut = 0;
    for (const e of personalExps) personalOut += recordToUSD(e, r);
    const dt = new Date(m + "-01T00:00:00Z");
    const label = dt.toLocaleDateString("en-US", {
      month: "short",
      ...(showYear ? { year: "2-digit" } : {}),
      timeZone: "UTC",
    });
    const fullDate = dt.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    return {
      m,
      label,
      fullDate,
      inn,
      out,
      personalOut,
      net: inn - out,
      combinedNet: inn - out - personalOut,
      inCount: pays.length + studioIncs.length,
      outCount: studioExps.length,
    };
  });
}

export interface CombinedCashPoint {
  m: string;
  label: string;
  fullDate: string;
  studioIn: number;
  personalIn: number;
  totalIn: number;
  studioOut: number;
  personalOut: number;
  totalOut: number;
  studioNet: number;
  personalNet: number;
  combinedNet: number;
  count: number;
}

export function combinedCashFlowSeries(
  db: DB,
  range: CashRange,
  anchorMonth = today().slice(0, 7),
): CombinedCashPoint[] {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);

  if (range === "today") {
    const anchorDay = resolveAnchorDay(db, anchorMonth);
    const sPays = idx.invoicePaymentsByDay.get(anchorDay) ?? [];
    const sIncs = idx.studioIncomeByDay.get(anchorDay) ?? [];
    const pIncs = idx.incomeByDay.get(anchorDay) ?? [];
    const sExps = idx.studioExpensesByDay.get(anchorDay) ?? [];
    const pExps = idx.personalExpensesByDay.get(anchorDay) ?? [];
    const slots = [
      {
        key: `${anchorDay}-01`,
        label: "Morning",
        studioIn: 0,
        personalIn: 0,
        studioOut: 0,
        personalOut: 0,
        count: 0,
      },
      {
        key: `${anchorDay}-02`,
        label: "Midday",
        studioIn: 0,
        personalIn: 0,
        studioOut: 0,
        personalOut: 0,
        count: 0,
      },
      {
        key: `${anchorDay}-03`,
        label: "Afternoon",
        studioIn: 0,
        personalIn: 0,
        studioOut: 0,
        personalOut: 0,
        count: 0,
      },
      {
        key: `${anchorDay}-04`,
        label: "Evening",
        studioIn: 0,
        personalIn: 0,
        studioOut: 0,
        personalOut: 0,
        count: 0,
      },
    ];
    sPays.forEach((p, i) => {
      const s = slots[i % slots.length]!;
      s.studioIn += recordToUSD(p, r);
      s.count += 1;
    });
    sIncs.forEach((si, i) => {
      const s = slots[i % slots.length]!;
      s.studioIn += recordToUSD(si, r);
      s.count += 1;
    });
    pIncs.forEach((inc, i) => {
      const s = slots[i % slots.length]!;
      s.personalIn += recordToUSD(inc, r);
      s.count += 1;
    });
    sExps.forEach((e, i) => {
      const s = slots[i % slots.length]!;
      s.studioOut += recordToUSD(e, r);
      s.count += 1;
    });
    pExps.forEach((e, i) => {
      const s = slots[i % slots.length]!;
      s.personalOut += recordToUSD(e, r);
      s.count += 1;
    });
    const fullDay = new Date(anchorDay + "T00:00:00Z").toLocaleDateString(
      "en-US",
      {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      },
    );
    return slots.map((s) => {
      const totalIn = s.studioIn + s.personalIn;
      const totalOut = s.studioOut + s.personalOut;
      return {
        m: s.key,
        label: s.label,
        fullDate: `${fullDay} · ${s.label}`,
        studioIn: s.studioIn,
        personalIn: s.personalIn,
        totalIn,
        studioOut: s.studioOut,
        personalOut: s.personalOut,
        totalOut,
        studioNet: s.studioIn - s.studioOut,
        personalNet: s.personalIn - s.personalOut,
        combinedNet: totalIn - totalOut,
        count: s.count,
      };
    });
  }

  if (range === "week") {
    const anchorDay = resolveAnchorDay(db, anchorMonth);
    const days = trailingDays(anchorDay, 7);
    return days.map((iso) => {
      const sPays = idx.invoicePaymentsByDay.get(iso) ?? [];
      const sIncs = idx.studioIncomeByDay.get(iso) ?? [];
      const pIncs = idx.incomeByDay.get(iso) ?? [];
      const sExps = idx.studioExpensesByDay.get(iso) ?? [];
      const pExps = idx.personalExpensesByDay.get(iso) ?? [];
      let studioIn = 0;
      for (const p of sPays) studioIn += recordToUSD(p, r);
      for (const si of sIncs) studioIn += recordToUSD(si, r);
      let personalIn = 0;
      for (const inc of pIncs) personalIn += recordToUSD(inc, r);
      let studioOut = 0;
      for (const e of sExps) studioOut += recordToUSD(e, r);
      let personalOut = 0;
      for (const e of pExps) personalOut += recordToUSD(e, r);
      const totalIn = studioIn + personalIn;
      const totalOut = studioOut + personalOut;
      const dt = new Date(iso + "T00:00:00Z");
      return {
        m: iso,
        label: dt.toLocaleDateString("en-US", {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        fullDate: dt.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }),
        studioIn,
        personalIn,
        totalIn,
        studioOut,
        personalOut,
        totalOut,
        studioNet: studioIn - studioOut,
        personalNet: personalIn - personalOut,
        combinedNet: totalIn - totalOut,
        count:
          sPays.length +
          sIncs.length +
          pIncs.length +
          sExps.length +
          pExps.length,
      };
    });
  }

  let earliest = anchorMonth || today().slice(0, 7);
  if (idx.earliestYM < earliest) earliest = idx.earliestYM;

  let months: string[];
  if (range === "all") {
    const last = today().slice(0, 7);
    const [fy, fm] = earliest.split("-").map(Number);
    const [ly, lm] = last.split("-").map(Number);
    months = [];
    if (fy && fm && ly && lm) {
      let y = fy;
      let m = fm;
      while (y < ly || (y === ly && m <= lm)) {
        months.push(`${y}-${String(m).padStart(2, "0")}`);
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
      }
    }
  } else {
    months = trailingMonths(
      range === "1m" ? 1 : range === "6m" ? 6 : 12,
      anchorMonth,
    );
  }

  const showYear = range === "all";
  return months.map((m) => {
    const sPays = idx.invoicePaymentsByMonth.get(m) ?? [];
    const sIncs = idx.studioIncomeByMonth.get(m) ?? [];
    const pIncs = idx.incomeByMonth.get(m) ?? [];
    const sExps = idx.studioExpensesByMonth.get(m) ?? [];
    const pExps = idx.personalExpensesByMonth.get(m) ?? [];
    let studioIn = 0;
    for (const p of sPays) studioIn += recordToUSD(p, r);
    for (const si of sIncs) studioIn += recordToUSD(si, r);
    let personalIn = 0;
    for (const inc of pIncs) personalIn += recordToUSD(inc, r);
    let studioOut = 0;
    for (const e of sExps) studioOut += recordToUSD(e, r);
    let personalOut = 0;
    for (const e of pExps) personalOut += recordToUSD(e, r);
    const totalIn = studioIn + personalIn;
    const totalOut = studioOut + personalOut;
    const dt = new Date(m + "-01T00:00:00Z");
    return {
      m,
      label: dt.toLocaleDateString("en-US", {
        month: "short",
        ...(showYear ? { year: "2-digit" } : {}),
        timeZone: "UTC",
      }),
      fullDate: dt.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      studioIn,
      personalIn,
      totalIn,
      studioOut,
      personalOut,
      totalOut,
      studioNet: studioIn - studioOut,
      personalNet: personalIn - personalOut,
      combinedNet: totalIn - totalOut,
      count:
        sPays.length +
        sIncs.length +
        pIncs.length +
        sExps.length +
        pExps.length,
    };
  });
}

export function workspaceBalances(db: DB, period = today().slice(0, 7)) {
  const idx = getLedgerIndex(db);
  const r = safeKhrRate(db.settings.khrRate);
  let studioInAll = 0;
  let studioInMonth = 0;
  for (const p of idx.invoicePaymentsAll) {
    const usd = recordToUSD(p, r);
    studioInAll += usd;
    if (period && p.date.startsWith(period)) studioInMonth += usd;
  }
  for (const si of idx.studioIncomeAll) {
    const usd = recordToUSD(si, r);
    studioInAll += usd;
    if (period && si.date.startsWith(period)) studioInMonth += usd;
  }

  let personalInAll = 0;
  let personalInMonth = 0;
  for (const inc of db.personalIncome ?? []) {
    const usd = recordToUSD(inc, r);
    personalInAll += usd;
    if (period && inc.date.startsWith(period)) personalInMonth += usd;
  }

  let studioOutAll = 0;
  let studioOutMonth = 0;
  for (const e of idx.studioExpensesAll) {
    const usd = recordToUSD(e, r);
    studioOutAll += usd;
    if (period && e.date.startsWith(period)) studioOutMonth += usd;
  }

  let personalOutAll = 0;
  let personalOutMonth = 0;
  for (const e of idx.personalExpensesAll) {
    const usd = recordToUSD(e, r);
    personalOutAll += usd;
    if (period && e.date.startsWith(period)) personalOutMonth += usd;
  }

  let openAR = 0;
  for (const inv of db.invoices) {
    if (!isInvoice(inv)) continue;
    const v = invoiceView(inv, db);
    if (v.status !== "Draft") openAR += v.balanceUSD;
  }

  let personalGoalsSaved = 0;
  for (const g of db.goals) {
    if (goalAccount(g) === "Personal") personalGoalsSaved += g.current;
  }

  let studioTransferDelta = 0;
  let personalTransferDelta = 0;
  for (const tr of db.transfers ?? []) {
    if (tr.fromScope === tr.toScope) continue;
    const usd = recordToUSD(tr, r);
    if (tr.fromScope === "Studio" && tr.toScope === "Personal") {
      studioTransferDelta -= usd;
      personalTransferDelta += usd;
    } else if (tr.fromScope === "Personal" && tr.toScope === "Studio") {
      personalTransferDelta -= usd;
      studioTransferDelta += usd;
    }
  }

  const studioBalance = studioInAll - studioOutAll + studioTransferDelta;
  const personalBalance =
    personalInAll - personalOutAll + personalTransferDelta;

  return {
    studioBalance,
    studioInAll,
    studioOutAll,
    studioInMonth,
    studioOutMonth,
    studioMonthNet: studioInMonth - studioOutMonth,
    studioTransferDelta,
    openAR,
    personalBalance,
    personalInAll,
    personalOutAll,
    personalInMonth,
    personalOutMonth,
    personalMonthNet: personalInMonth - personalOutMonth,
    personalTransferDelta,
    personalGoalsSaved,
    combinedInAll: studioInAll + personalInAll,
    combinedOutAll: studioOutAll + personalOutAll,
    combinedBalance: studioBalance + personalBalance,
    combinedMonthNet:
      studioInMonth + personalInMonth - (studioOutMonth + personalOutMonth),
  };
}

export function clientBillingStats(
  db: DB,
): Map<string, { billed: number; owed: number; projects: number }> {
  const map = new Map<
    string,
    { billed: number; owed: number; projects: number }
  >();
  const ensure = (id: string) => {
    let cur = map.get(id);
    if (!cur) {
      cur = { billed: 0, owed: 0, projects: 0 };
      map.set(id, cur);
    }
    return cur;
  };
  for (const i of db.invoices) {
    if (!i.clientId) continue;
    const v = invoiceView(i, db);
    const cur = ensure(i.clientId);
    if (v.status !== "Draft") {
      cur.billed += v.totalUSD;
      cur.owed += v.balanceUSD;
    }
  }
  for (const p of db.projects) {
    if (!p.clientId) continue;
    ensure(p.clientId).projects += 1;
  }
  return map;
}

export function inferStudioDesignType(
  project: Project,
  service?: Service,
): string {
  const txt =
    `${project.name} ${service?.name ?? ""} ${(service?.tags ?? []).join(" ")}`.toLowerCase();
  const pillar = normalizeServicePillar(service?.pillar ?? "");
  if (/\bui\b|ux|web|landing|homepage|app|figma/.test(txt)) {
    return "UI & Web";
  }
  if (/deck|presentation|pitch|slide|profile/.test(txt)) {
    return "Presentation & Deck";
  }
  if (/social|campaign|post|poster|banner|promo|ad\b/.test(txt)) {
    return "Social & Campaign";
  }
  if (
    /print|brochure|flyer|folder|letterhead|card|catalog|leaflet|menu/.test(txt)
  ) {
    return "Print & Collateral";
  }
  if (/pack|box|label|bottle|pouch|dieline|bag/.test(txt)) {
    return "Marketing & Packaging";
  }
  if (pillar === "Branding Design") return "Branding & Identity";
  if (pillar === "Spatial Design") return "Spatial & Signage";
  if (pillar === "Marketing & Packaging") return "Marketing & Packaging";
  if (pillar === "Creative & Digital") return "Creative & Digital";
  return "Other";
}

export interface ShowcaseWorkItem {
  id: string;
  source: "work" | "studio";
  code: string;
  title: string;
  subtitle: string;
  projectGroup: string;
  designType: string;
  status: string;
  completed: boolean;
  date: string;
  artworkCount: number;
  media: DesignMedia[];
  notes: string;
  featured: boolean;
  version?: string;
  dimensions?: string;
  fileFormats?: string;
  productionSpec?: string;
}

export function designOutputSummary(db: DB) {
  const svcMap = new Map(db.services.map((s) => [s.id, s]));
  const clientMap = new Map(db.clients.map((c) => [c.id, c]));
  const items: ShowcaseWorkItem[] = [];

  for (const t of db.workTasks ?? []) {
    const projectGroup = (t.projectName || t.company || "General").trim();
    items.push({
      id: t.id,
      source: "work",
      code: t.code,
      title: t.title || "Untitled task",
      subtitle:
        t.projectName && t.company && t.projectName !== t.company
          ? `${t.projectName} · ${t.company}`
          : projectGroup,
      projectGroup,
      designType: t.designType || "Other",
      status: t.status,
      completed: t.status === "Completed",
      date: t.completedDate || t.dueDate || t.startDate || "",
      artworkCount: Math.max(1, Number(t.artworkCount) || 1),
      media: Array.isArray(t.media) ? t.media : [],
      notes: t.notes || "",
      featured: Boolean(t.featured),
      ...(t.version ? { version: t.version } : {}),
      ...(t.dimensions ? { dimensions: t.dimensions } : {}),
      ...(t.fileFormats ? { fileFormats: t.fileFormats } : {}),
      ...(t.productionSpec ? { productionSpec: t.productionSpec } : {}),
    });
  }

  for (const p of db.projects) {
    if (p.status === "Lost") continue;
    const svc = p.serviceId ? svcMap.get(p.serviceId) : undefined;
    const client = p.clientId ? clientMap.get(p.clientId) : undefined;
    const completed = p.status === "Delivered" || p.status === "Closed";
    const clientLabel = client?.name || "Freelance Studio";
    items.push({
      id: p.id,
      source: "studio",
      code: p.code,
      title: p.name || p.code,
      subtitle: clientLabel,
      projectGroup: clientLabel,
      designType: inferStudioDesignType(p, svc),
      status: p.status,
      completed,
      date: p.delivered || p.due || p.start || "",
      artworkCount: Math.max(1, Number(p.artworkCount) || 1),
      media: Array.isArray(p.media) ? p.media : [],
      notes: svc?.name ?? "",
      featured: Boolean(p.featured),
    });
  }

  const byTypeMap = new Map<
    string,
    {
      designType: string;
      workProjects: number;
      studioProjects: number;
      totalProjects: number;
      completedProjects: number;
      artworkCount: number;
    }
  >();

  const byProjectMap = new Map<
    string,
    {
      projectGroup: string;
      workProjects: number;
      studioProjects: number;
      totalProjects: number;
      completedProjects: number;
      artworkCount: number;
      mediaCount: number;
      latestDate: string;
    }
  >();

  let completedTotal = 0;
  let activeTotal = 0;
  let totalArtworks = 0;
  let mediaCount = 0;
  let workCompleted = 0;
  let workActive = 0;
  let studioCompleted = 0;
  let studioActive = 0;
  let featuredCount = 0;

  for (const it of items) {
    totalArtworks += it.artworkCount;
    mediaCount += it.media.length;
    if (it.featured) featuredCount += 1;
    if (it.completed) {
      completedTotal += 1;
      if (it.source === "work") workCompleted += 1;
      else studioCompleted += 1;
    } else if (it.status !== "Backlog" && it.status !== "On hold") {
      activeTotal += 1;
      if (it.source === "work") workActive += 1;
      else studioActive += 1;
    }

    const row = byTypeMap.get(it.designType) ?? {
      designType: it.designType,
      workProjects: 0,
      studioProjects: 0,
      totalProjects: 0,
      completedProjects: 0,
      artworkCount: 0,
    };
    if (it.source === "work") row.workProjects += 1;
    else row.studioProjects += 1;
    row.totalProjects += 1;
    if (it.completed) row.completedProjects += 1;
    row.artworkCount += it.artworkCount;
    byTypeMap.set(it.designType, row);

    const groupRow = byProjectMap.get(it.projectGroup) ?? {
      projectGroup: it.projectGroup,
      workProjects: 0,
      studioProjects: 0,
      totalProjects: 0,
      completedProjects: 0,
      artworkCount: 0,
      mediaCount: 0,
      latestDate: "",
    };
    if (it.source === "work") groupRow.workProjects += 1;
    else groupRow.studioProjects += 1;
    groupRow.totalProjects += 1;
    if (it.completed) groupRow.completedProjects += 1;
    groupRow.artworkCount += it.artworkCount;
    groupRow.mediaCount += it.media.length;
    if (it.date && it.date > groupRow.latestDate) {
      groupRow.latestDate = it.date;
    }
    byProjectMap.set(it.projectGroup, groupRow);
  }

  const months = trailingMonths(12);
  const monthMap = new Map<
    string,
    { work: number; studio: number; artworks: number }
  >();
  for (const m of months) {
    monthMap.set(m, { work: 0, studio: 0, artworks: 0 });
  }
  for (const it of items) {
    if (!it.completed || !it.date) continue;
    const ym = it.date.slice(0, 7);
    const bucket = monthMap.get(ym);
    if (!bucket) continue;
    if (it.source === "work") bucket.work += 1;
    else bucket.studio += 1;
    bucket.artworks += it.artworkCount;
  }

  const monthlyTrend = months.map((m) => {
    const b = monthMap.get(m)!;
    const dt = new Date(m + "-01T00:00:00Z");
    return {
      m,
      label: dt.toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      fullDate: dt.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      work: b.work,
      studio: b.studio,
      total: b.work + b.studio,
      artworks: b.artworks,
    };
  });

  const byType = Array.from(byTypeMap.values()).sort(
    (a, b) =>
      b.totalProjects - a.totalProjects || b.artworkCount - a.artworkCount,
  );

  const byProjectGroup = Array.from(byProjectMap.values()).sort(
    (a, b) =>
      b.artworkCount - a.artworkCount || b.totalProjects - a.totalProjects,
  );

  const sortedItems = [...items].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    const hasMediaA = a.media.length > 0 ? 1 : 0;
    const hasMediaB = b.media.length > 0 ? 1 : 0;
    if (hasMediaA !== hasMediaB) return hasMediaB - hasMediaA;
    return (b.date || "").localeCompare(a.date || "");
  });

  return {
    items: sortedItems,
    completedTotal,
    activeTotal,
    totalProjects: items.length,
    totalArtworks,
    mediaCount,
    featuredCount,
    workCompleted,
    workActive,
    studioCompleted,
    studioActive,
    byType,
    byProjectGroup,
    monthlyTrend,
  };
}

export function caseStudyKey(source: "work" | "studio", itemId: string) {
  return `${source}:${itemId}`;
}

export function autoBuildCaseStudy(
  item: ShowcaseWorkItem,
  existing?: CaseStudyDoc,
): CaseStudyDoc {
  const id = caseStudyKey(item.source, item.id);
  const imgs = item.media.filter((m) => m.kind === "image");
  const pdfs = item.media.filter((m) => m.kind === "pdf");
  const blocks: CaseStudyBlock[] = [
    {
      id: uid(),
      type: "header",
      title: item.title || "Design Case Study",
      text: `${item.projectGroup} · ${item.designType}`,
      align: "left",
    },
    {
      id: uid(),
      type: "metrics",
      stats: [
        { label: "Client / Brand", value: item.projectGroup || "RothVan" },
        { label: "Discipline", value: item.designType },
        {
          label: "Deliverables",
          value: `${item.artworkCount} ${item.artworkCount === 1 ? "piece" : "pieces"}`,
        },
        {
          label: "Status",
          value: item.date ? shortDate(item.date) : item.status,
        },
      ],
    },
    {
      id: uid(),
      type: "subheader",
      title: "Project Brief & Creative Direction",
      text: "Overview & Visual Execution",
    },
    {
      id: uid(),
      type: "paragraph",
      text:
        item.notes.trim() ||
        `Crafted for ${item.projectGroup} under ${item.designType}, delivering ${item.artworkCount} production-ready ${item.artworkCount === 1 ? "asset" : "assets"} aligned with brand consistency and campaign impact.`,
    },
    { id: uid(), type: "divider" },
  ];

  if (imgs.length === 1) {
    blocks.push({
      id: uid(),
      type: "image",
      mediaIds: [imgs[0]!.id],
      caption: imgs[0]!.name.replace(/\.[^.]+$/, ""),
    });
  } else if (imgs.length === 2) {
    blocks.push({
      id: uid(),
      type: "gallery",
      mediaIds: imgs.map((m) => m.id),
      caption: "Visual Showcase",
    });
  } else if (imgs.length > 2) {
    blocks.push({
      id: uid(),
      type: "image",
      mediaIds: [imgs[0]!.id],
      caption: `Hero Visual — ${imgs[0]!.name.replace(/\.[^.]+$/, "")}`,
    });
    for (let i = 1; i < imgs.length; i += 2) {
      const pair = imgs.slice(i, i + 2);
      blocks.push({
        id: uid(),
        type: pair.length > 1 ? "gallery" : "image",
        mediaIds: pair.map((m) => m.id),
        caption: pair.map((m) => m.name.replace(/\.[^.]+$/, "")).join(" · "),
      });
    }
  }

  if (pdfs.length > 0) {
    blocks.push({
      id: uid(),
      type: "quote",
      title: "Attached Documentation",
      text: `${pdfs.length} print/presentation PDF ${pdfs.length === 1 ? "document" : "documents"} included: ${pdfs.map((p) => p.name).join(", ")}`,
    });
  }

  return {
    id,
    itemId: item.id,
    source: item.source,
    title: existing?.title || item.title || "Design Case Study",
    subtitle: existing?.subtitle || `${item.projectGroup} · ${item.designType}`,
    projectGroup: item.projectGroup,
    designType: item.designType,
    theme: existing?.theme ?? "obsidian",
    aspect: existing?.aspect ?? "sheet",
    blocks,
    updatedAt: new Date().toISOString(),
  };
}

export function saveCaseStudy(db: DB, doc: CaseStudyDoc): DB {
  return {
    ...db,
    caseStudies: {
      ...(db.caseStudies ?? {}),
      [doc.id]: { ...doc, updatedAt: new Date().toISOString() },
    },
  };
}
export function serviceItem(
  service: Service,
  currency: Currency,
  rate: number,
): Item {
  return {
    id: uid(),
    serviceId: service.id,
    description: service.name,
    scope: service.scope,
    timeline: service.timeline,
    qty: 1,
    price: currency === "KHR" ? Math.round(service.rate * rate) : service.rate,
  };
}
export function effectiveServiceTags(service: Service): string[] {
  if (service.tags && service.tags.length > 0) {
    return Array.from(
      new Set(service.tags.map((t) => t.trim()).filter(Boolean)),
    );
  }
  const tags: string[] = [];
  const txt = `${service.name} ${service.scope}`.toLowerCase();
  if (/\blogo\b|monogram|rebrand/.test(txt)) tags.push("Logo");
  if (/brand|identity|guidestyle|guideline/.test(txt)) tags.push("Brand Guide");
  if (/web|homepage|landing|ui\/ux|figma/.test(txt)) tags.push("Web & UI");
  if (/pack|box|label|dieline|eco bag|tote/.test(txt)) tags.push("Packaging");
  if (/social|promo|post|invitation/.test(txt)) tags.push("Social & Digital");
  if (/3d|led|signage|booth|backdrop|pylon|totem|arc|wayfinding/.test(txt))
    tags.push("Signage & 3D");
  if (tags.length === 0) {
    tags.push(normalizeServicePillar(service.pillar) || "Print & Collateral");
  }
  return Array.from(new Set(tags)).slice(0, 2);
}
export function parseTimelineDays(timeline: string, fallback = 14): number {
  const m = timeline.match(/(\d+)\s*(?:-\s*(\d+))?\s*(day|week|month)/i);
  if (!m) return fallback;
  const n = Number(m[2] ?? m[1]) || fallback;
  const unit = (m[3] ?? "day").toLowerCase();
  return unit.startsWith("month")
    ? n * 30
    : unit.startsWith("week")
      ? n * 7
      : n;
}
function estimateDue(inv: Invoice, start: string): string {
  const days = inv.items.reduce(
    (mx, it) =>
      Math.max(mx, it.timeline ? parseTimelineDays(it.timeline, 0) : 0),
    0,
  );
  if (days > 0) return addDays(start, days);
  return inv.due && inv.due >= start ? inv.due : addDays(start, 14);
}
/** Save a document and its milestone together; drafts do not start production. */
export function saveDocument(db: DB, document: Invoice): DB {
  const rate = safeKhrRate(db.settings.khrRate);
  const inv = { ...document, exchangeRate: document.exchangeRate ?? rate };
  let projects = [...db.projects];
  const existingProject = projects.find((p) => p.id === inv.projectId);
  if (existingProject && existingProject.clientId !== inv.clientId)
    throw new Error("Choose a project belonging to this client.");
  if (!existingProject && inv.projectId) inv.projectId = "";
  const kind = documentKind(inv);
  const totalUSD = toUSD(
    invoiceTotals(inv).total,
    inv.currency,
    inv.exchangeRate ?? rate,
  );
  const itemServiceId = inv.items.find((i) => i.serviceId)?.serviceId ?? "";
  if (!inv.projectId && (inv.sent || inv.response === "Accepted")) {
    const code =
      "RVD-" +
      (Math.max(
        100,
        ...projects.map((p) => Number(p.code.replace("RVD-", "")) || 0),
      ) +
        1);
    const project: Project = {
      id: uid(),
      code,
      clientId: inv.clientId,
      serviceId: itemServiceId,
      name: inv.items[0]?.description || "Design project",
      status: "Inquiry",
      start: "",
      due: "",
      delivered: "",
      quote: totalUSD,
    };
    projects.push(project);
    inv.projectId = project.id;
  }
  projects = projects.map((p) => {
    if (p.id !== inv.projectId) return p;
    const synced = {
      ...p,
      serviceId: p.serviceId || itemServiceId,
      quote:
        totalUSD > 0 &&
        (kind === "Quotation" || kind === "Invoice" || !p.quote) &&
        !["Delivered", "Closed"].includes(p.status)
          ? totalUSD
          : p.quote,
    };
    if (
      kind === "Quotation" &&
      (inv.sent || inv.response === "Accepted") &&
      synced.status === "Inquiry"
    ) {
      return { ...synced, status: "Quoted", quote: totalUSD || synced.quote };
    }
    if (
      (kind === "Agreement" && inv.response === "Accepted") ||
      (kind === "Invoice" && inv.sent)
    ) {
      if (["Inquiry", "Quoted"].includes(synced.status)) {
        const start = synced.start || inv.confirmedOn || inv.issue;
        return {
          ...synced,
          status: "In production",
          start,
          due: synced.due || estimateDue(inv, start),
        };
      }
    }
    if (kind === "Delivery note" && (inv.sent || inv.response === "Accepted")) {
      const delivered = inv.confirmedOn || inv.due || inv.issue;
      return {
        ...synced,
        status: "Delivered",
        start: synced.start || inv.issue,
        due: synced.due || delivered,
        delivered,
      };
    }
    return synced;
  });
  const invoices = db.invoices.some((i) => i.id === inv.id)
    ? db.invoices.map((i) => (i.id === inv.id ? inv : i))
    : [...db.invoices, inv];
  const won = inv.response === "Accepted" || (kind === "Invoice" && inv.sent);
  const clients = won
    ? db.clients.map((c) =>
        c.id === inv.clientId && c.status === "Lead"
          ? { ...c, status: "Active" }
          : c,
      )
    : db.clients;
  return reconcileProjects({ ...db, invoices, projects, clients });
}
export function reconcileProjects(db: DB): DB {
  return {
    ...db,
    projects: db.projects.map((p) => {
      const bills = db.invoices.filter(
        (i) => isInvoice(i) && i.projectId === p.id,
      );
      const paid =
        bills.length > 0 &&
        bills.every(
          (i) =>
            invoiceTotals(i).total > 0 && invoiceView(i, db).balance <= 0.005,
        );
      if (p.status === "Delivered" && paid) return { ...p, status: "Closed" };
      if (p.status === "Closed" && p.delivered && !paid)
        return { ...p, status: "Delivered" };
      if (
        ["Inquiry", "Quoted"].includes(p.status) &&
        bills.some((i) => invoiceView(i, db).paid > 0)
      ) {
        const start = p.start || today();
        return {
          ...p,
          status: "In production",
          start,
          due: p.due || addDays(start, 14),
        };
      }
      return p;
    }),
  };
}
export function isLinkedPaymentStudioIncome(
  si: Pick<StudioIncome, "id" | "linkedPaymentId">,
  paymentIds: ReadonlySet<string>,
): boolean {
  if (si.linkedPaymentId && paymentIds.has(si.linkedPaymentId)) return true;
  if (si.id.startsWith("sinc-pay-")) {
    const stripped = si.id.slice("sinc-pay-".length);
    if (paymentIds.has(stripped)) return true;
  }
  return false;
}

function buildLinkedStudioIncomeForPayment(
  db: DB,
  inv: Invoice,
  payment: Payment,
): StudioIncome {
  const rate = safeKhrRate(
    payment.exchangeRate ?? inv.exchangeRate ?? db.settings.khrRate,
  );
  const client = db.clients.find((c) => c.id === inv.clientId);
  const method = payment.method?.trim() || "Bank transfer";
  const suffix =
    payment.reference ||
    payment.note ||
    (payment.status !== "Completed" ? payment.status : "");
  return stampFxSnapshot(
    {
      id: `sinc-pay-${payment.id}`,
      linkedPaymentId: payment.id,
      invoiceId: inv.id,
      date: sanitizeIsoDate(payment.date),
      source: payment.status === "Deposit" ? "Deposit" : "Client work",
      accountMethod: method,
      method,
      description: `${client?.name ? `${client.name} · ` : ""}${inv.no}${suffix ? ` (${suffix})` : ""}`,
      amount: payment.amount,
      currency: payment.currency,
      reference: payment.reference ?? "",
      projectId: inv.projectId,
    },
    rate,
    true,
  );
}

export function recordPayment(db: DB, payment: Payment): DB {
  const inv = db.invoices.find((i) => i.id === payment.invoiceId);
  if (!inv || !isInvoice(inv))
    throw new Error("Payments must belong to an invoice.");
  const rate = safeKhrRate(
    payment.exchangeRate ?? inv.exchangeRate ?? db.settings.khrRate,
  );
  const amount =
    payment.currency === inv.currency
      ? payment.amount
      : inv.currency === "USD"
        ? toUSD(payment.amount, payment.currency, rate)
        : Math.round(payment.amount * rate);
  if (
    !(amount > 0) ||
    !Number.isFinite(amount) ||
    amount > invoiceView(inv, db).balance + 0.005
  )
    throw new Error("Enter a payment within the outstanding balance.");
  const stampedPayment = stampFxSnapshot(
    {
      ...payment,
      date: sanitizeIsoDate(payment.date),
    },
    rate,
    true,
  );
  const linkedEntry = buildLinkedStudioIncomeForPayment(
    db,
    inv,
    stampedPayment,
  );
  const studioIncome = [
    ...(db.studioIncome ?? []).filter(
      (si) =>
        si.id !== linkedEntry.id && si.linkedPaymentId !== stampedPayment.id,
    ),
    linkedEntry,
  ];
  const invoices = db.invoices.map((i) =>
    i.id === inv.id && !i.sent ? { ...i, sent: true } : i,
  );
  const clients = db.clients.map((c) =>
    c.id === inv.clientId && c.status === "Lead"
      ? { ...c, status: "Active" }
      : c,
  );
  return reconcileProjects({
    ...db,
    invoices,
    clients,
    payments: [...db.payments, stampedPayment],
    studioIncome,
  });
}

export function updatePayment(db: DB, updatedPayment: Payment): DB {
  const existing = db.payments.find((p) => p.id === updatedPayment.id);
  if (!existing) {
    return recordPayment(db, updatedPayment);
  }
  const inv = db.invoices.find((i) => i.id === updatedPayment.invoiceId);
  if (!inv || !isInvoice(inv)) {
    throw new Error("Payments must belong to an invoice.");
  }
  const rate = safeKhrRate(
    updatedPayment.exchangeRate ??
      existing.exchangeRate ??
      inv.exchangeRate ??
      db.settings.khrRate,
  );
  const withoutExisting: DB = {
    ...db,
    payments: db.payments.filter((p) => p.id !== updatedPayment.id),
  };
  const availableBalance = invoiceView(inv, withoutExisting).balance;
  const convertedAmt =
    updatedPayment.currency === inv.currency
      ? updatedPayment.amount
      : inv.currency === "USD"
        ? toUSD(updatedPayment.amount, updatedPayment.currency, rate)
        : Math.round(updatedPayment.amount * rate);
  if (
    !(convertedAmt > 0) ||
    !Number.isFinite(convertedAmt) ||
    convertedAmt > availableBalance + 0.005
  ) {
    throw new Error("Enter a payment within the invoice total.");
  }
  const preserveRate =
    existing.currency === updatedPayment.currency &&
    existing.amount === updatedPayment.amount &&
    updatedPayment.exchangeRate === undefined;
  const stampedPayment = stampFxSnapshot(
    {
      ...existing,
      ...updatedPayment,
      date: sanitizeIsoDate(updatedPayment.date, existing.date),
      method: updatedPayment.method.trim() || existing.method || "KHQR",
      reference: updatedPayment.reference ?? "",
    },
    rate,
    preserveRate,
  );
  const linkedEntry = buildLinkedStudioIncomeForPayment(
    db,
    inv,
    stampedPayment,
  );
  const payments = db.payments.map((p) =>
    p.id === stampedPayment.id ? stampedPayment : p,
  );
  const hasLinked = (db.studioIncome ?? []).some(
    (si) =>
      si.id === linkedEntry.id || si.linkedPaymentId === stampedPayment.id,
  );
  const studioIncome = hasLinked
    ? (db.studioIncome ?? []).map((si) =>
        si.id === linkedEntry.id || si.linkedPaymentId === stampedPayment.id
          ? linkedEntry
          : si,
      )
    : [...(db.studioIncome ?? []), linkedEntry];
  return reconcileProjects({
    ...db,
    payments,
    studioIncome,
  });
}

export function updateStudioIncome(db: DB, studioIncomeItem: StudioIncome): DB {
  const existing = (db.studioIncome ?? []).find(
    (si) => si.id === studioIncomeItem.id,
  );
  const rate = safeKhrRate(
    studioIncomeItem.exchangeRate ??
      existing?.exchangeRate ??
      db.settings.khrRate,
  );
  const preserveRate =
    existing !== undefined &&
    existing.currency === studioIncomeItem.currency &&
    existing.amount === studioIncomeItem.amount;
  const clean = stampFxSnapshot(
    {
      ...studioIncomeItem,
      date: sanitizeIsoDate(studioIncomeItem.date, existing?.date ?? today()),
      accountMethod:
        studioIncomeItem.accountMethod ||
        studioIncomeItem.method ||
        "Bank transfer",
      method:
        studioIncomeItem.method ||
        studioIncomeItem.accountMethod ||
        "Bank transfer",
    },
    rate,
    preserveRate,
  );

  const linkedId =
    clean.linkedPaymentId ??
    (clean.id.startsWith("sinc-pay-")
      ? clean.id.slice("sinc-pay-".length)
      : undefined);
  if (linkedId) {
    const linkedPay = db.payments.find((p) => p.id === linkedId);
    if (linkedPay) {
      return updatePayment(db, {
        ...linkedPay,
        date: clean.date,
        amount: clean.amount,
        currency: clean.currency,
        method: clean.method || clean.accountMethod || linkedPay.method,
        reference: clean.reference ?? linkedPay.reference,
      });
    }
  }

  const nextStudioIncome = (db.studioIncome ?? []).some(
    (si) => si.id === clean.id,
  )
    ? (db.studioIncome ?? []).map((si) => (si.id === clean.id ? clean : si))
    : [...(db.studioIncome ?? []), clean];

  return {
    ...db,
    studioIncome: nextStudioIncome,
  };
}

export function deletePayment(db: DB, paymentId: string): DB {
  return reconcileProjects({
    ...db,
    payments: db.payments.filter((x) => x.id !== paymentId),
    studioIncome: (db.studioIncome ?? []).filter(
      (si) =>
        si.linkedPaymentId !== paymentId && si.id !== `sinc-pay-${paymentId}`,
    ),
  });
}
export function restorePayment(db: DB, payment: Payment): DB {
  if (db.payments.some((x) => x.id === payment.id)) return db;
  const inv = db.invoices.find((i) => i.id === payment.invoiceId);
  const studioIncome =
    inv && isInvoice(inv)
      ? [
          ...(db.studioIncome ?? []).filter(
            (si) =>
              si.id !== `sinc-pay-${payment.id}` &&
              si.linkedPaymentId !== payment.id,
          ),
          buildLinkedStudioIncomeForPayment(db, inv, payment),
        ]
      : (db.studioIncome ?? []);
  return reconcileProjects({
    ...db,
    payments: [...db.payments, payment],
    studioIncome,
  });
}

export function advanceRecurrenceDate(
  isoDate: string,
  cadence: RecurringCadence,
): string {
  const clean = sanitizeIsoDate(isoDate);
  if (cadence === "daily") return addDays(clean, 1);
  if (cadence === "weekly") return addDays(clean, 7);
  const [y, m, d] = clean.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  if (cadence === "monthly") dt.setUTCMonth(dt.getUTCMonth() + 1);
  else dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  return dt.toISOString().slice(0, 10);
}

export function dueRecurringEntries(
  db: DB,
  refDate = today(),
): RecurringEntry[] {
  return (db.recurringEntries ?? [])
    .filter((r) => r.active && r.nextDate <= refDate)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

export function postRecurringEntry(
  db: DB,
  entryId: string,
  postDate = today(),
): DB {
  const entry = (db.recurringEntries ?? []).find((r) => r.id === entryId);
  if (!entry) return db;
  const date = sanitizeIsoDate(postDate);
  const rate = safeKhrRate(db.settings.khrRate);
  let nextNextDate = advanceRecurrenceDate(
    entry.nextDate || date,
    entry.cadence,
  );
  let guard = 0;
  while (nextNextDate <= date && guard < 36) {
    nextNextDate = advanceRecurrenceDate(nextNextDate, entry.cadence);
    guard += 1;
  }

  const nextEntries = (db.recurringEntries ?? []).map((r) =>
    r.id === entry.id
      ? { ...r, lastPostedDate: date, nextDate: nextNextDate }
      : r,
  );

  if (entry.kind === "expense") {
    const exp = stampFxSnapshot(
      {
        id: uid(),
        date,
        projectId: "",
        category: entry.categoryOrSource,
        ...(entry.subCategory ? { subCategory: entry.subCategory } : {}),
        vendor: entry.method || "Debit",
        description: entry.title,
        amount: entry.amount,
        currency: entry.currency,
        receipt: "",
        account: entry.scope,
        recurrence: entry.cadence,
      },
      rate,
      true,
    );
    return {
      ...db,
      expenses: [exp, ...db.expenses],
      recurringEntries: nextEntries,
    };
  }

  if (entry.scope === "Personal") {
    const inc = stampFxSnapshot(
      {
        id: uid(),
        date,
        source: entry.categoryOrSource,
        accountMethod: entry.method || "Debit",
        description: entry.title,
        amount: entry.amount,
        currency: entry.currency,
      },
      rate,
      true,
    );
    return {
      ...db,
      personalIncome: [inc, ...(db.personalIncome ?? [])],
      recurringEntries: nextEntries,
    };
  }

  const sinc = stampFxSnapshot(
    {
      id: uid(),
      date,
      source: entry.categoryOrSource,
      accountMethod: entry.method || "Bank transfer",
      method: entry.method || "Bank transfer",
      description: entry.title,
      amount: entry.amount,
      currency: entry.currency,
    },
    rate,
    true,
  );
  return {
    ...db,
    studioIncome: [sinc, ...(db.studioIncome ?? [])],
    recurringEntries: nextEntries,
  };
}
export function invoiceDeleteBlocker(db: DB, invoiceId: string): string | null {
  const count = db.payments.filter((p) => p.invoiceId === invoiceId).length;
  if (count > 0) {
    const doc = db.invoices.find((i) => i.id === invoiceId);
    const kind = doc ? documentKind(doc).toLowerCase() : "invoice";
    return `This ${kind} has ${count} recorded payment${count === 1 ? "" : "s"}. Remove the payment${count === 1 ? "" : "s"} first before deleting it.`;
  }
  return null;
}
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
  return null;
}

export function serviceDeleteBlocker(db: DB, serviceId: string): string | null {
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

export function updateProject(db: DB, project: Project): DB {
  if (project.start && project.due && project.due < project.start)
    throw new Error("End date must not be before the start date.");
  const start =
    project.start || (project.status === "In production" ? today() : "");
  const next = {
    ...project,
    start,
    due:
      project.due ||
      (start && project.status === "In production" ? addDays(start, 14) : ""),
    delivered:
      project.delivered ||
      (["Delivered", "Closed"].includes(project.status) ? today() : ""),
  };
  return reconcileProjects({
    ...db,
    projects: db.projects.some((p) => p.id === next.id)
      ? db.projects.map((p) => (p.id === next.id ? next : p))
      : [...db.projects, next],
  });
}

/* ---------- Format ---------- */
export function money(n: number, cur: Currency = "USD", signed = false) {
  return formatMinorMoney(toMinorUnits(n, cur), cur, { signed });
}
export function compactMoney(n: number, cur: Currency = "USD", signed = false) {
  return formatCompactMinorMoney(toMinorUnits(n, cur), cur, { signed });
}
export const longDate = (d: string) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "—";
export const shortDate = (d: string) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    : "—";

export async function fileToDataUrl(file: File, max = 1200): Promise<string> {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d");
  if (!ctx) {
    URL.revokeObjectURL(url);
    throw new Error("Image processing is unavailable.");
  }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL(
    file.type === "image/png" ? "image/png" : "image/jpeg",
    0.82,
  );
}

/* ---------- Monthly Ledger Grouping & Filtering ---------- */

export interface MonthlyLedgerGroup<T> {
  month: string;
  label: string;
  shortLabel: string;
  rows: T[];
  incomeUSD: number;
  expenseUSD: number;
  netUSD: number;
}

export function formatMonthShort(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  return new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatMonthLong(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  return new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function collectLedgerMonths(
  dates: readonly string[],
  anchorMonth?: string,
): string[] {
  const set = new Set<string>();
  if (anchorMonth && /^\d{4}-\d{2}$/.test(anchorMonth)) {
    set.add(anchorMonth);
  }
  for (const dt of dates) {
    const ym = dt.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function groupLedgerRowsByMonth<T extends { date: string }>(
  rows: readonly T[],
  getInUSD: (row: T) => number,
  getOutUSD: (row: T) => number,
): MonthlyLedgerGroup<T>[] {
  const map = new Map<string, MonthlyLedgerGroup<T>>();
  for (const row of rows) {
    const ym = /^\d{4}-\d{2}/.test(row.date) ? row.date.slice(0, 7) : "unknown";
    let grp = map.get(ym);
    if (!grp) {
      grp = {
        month: ym,
        label: ym === "unknown" ? "Undated" : formatMonthLong(ym),
        shortLabel: ym === "unknown" ? "Undated" : formatMonthShort(ym),
        rows: [],
        incomeUSD: 0,
        expenseUSD: 0,
        netUSD: 0,
      };
      map.set(ym, grp);
    }
    grp.rows.push(row);
    const inn = Math.max(0, getInUSD(row));
    const out = Math.max(0, getOutUSD(row));
    grp.incomeUSD += inn;
    grp.expenseUSD += out;
    grp.netUSD = grp.incomeUSD - grp.expenseUSD;
  }
  return Array.from(map.values()).sort((a, b) =>
    b.month.localeCompare(a.month),
  );
}
