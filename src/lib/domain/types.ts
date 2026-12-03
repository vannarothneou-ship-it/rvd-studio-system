/**
 * Pure domain model for the studio: constants, entity types and small pure
 * helpers. No React, no persistence. Re-exported from `../store` so existing
 * imports keep working.
 */
import type {
  ActivityLogRecord,
  CalendarEventRecord,
  HolidayOverrides,
  NoteRecord,
  RecurrencePattern,
} from "../schemas";
import { today } from "./dates";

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
  | "slide-16x9"
  | "story-9x16";
export type CaseStudyBlockType =
  | "header"
  | "subheader"
  | "paragraph"
  | "divider"
  | "image"
  | "gallery"
  | "metrics"
  | "quote"
  | "eyebrow"
  | "list"
  | "tag"
  | "stat";

export interface CaseStudyBlock {
  id: string;
  type: CaseStudyBlockType;
  title?: string;
  text?: string;
  caption?: string;
  showCaption?: boolean;
  mediaIds?: string[];
  stats?: { label: string; value: string }[];
  listStyle?: "circle" | "outline" | "plain";
  imageFit?: "contain" | "cover";
  imageZoom?: number;
  imageX?: number;
  imageY?: number;
  imageFlipX?: boolean;
  imageRadius?: number;
  imageWidth?: number;
  imageHeight?: number;
  align?: "left" | "center";
}

export interface CaseStudyPage {
  id: string;
  title: string;
  blocks: CaseStudyBlock[];
}

export interface CaseStudyDoc {
  id: string;
  itemId: string;
  source: "work" | "studio";
  title: string;
  subtitle: string;
  projectGroup: string;
  designType: string;
  preparedBy?: string;
  theme: CaseStudyTheme;
  aspect: CaseStudyAspect;
  blocks: CaseStudyBlock[];
  pages?: CaseStudyPage[];
  showFooter?: boolean;
  studioName?: string;
  studioWebsite?: string;
  pdfTitle?: string;
  pdfAuthor?: string;
  pdfSubject?: string;
  backgroundMode?: "solid" | "gradient";
  backgroundColor?: string;
  gradientStart?: string;
  gradientEnd?: string;
  headingFont?: "serif" | "sans";
  bodyFont?: "sans" | "serif";
  pagePadding?: number;
  blockGap?: number;
  cornerRadius?: number;
  stroke?: boolean;
  shadow?: boolean;
  frostedGlass?: boolean;
  smartOptions?: {
    autoAdaptLayout?: boolean;
    autoFitText?: boolean;
    autoPlaceImages?: boolean;
    autoFillGaps?: boolean;
  };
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
