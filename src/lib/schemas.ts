import { z } from "zod";

export const currencySchema = z.enum(["USD", "KHR"]);
export const accountScopeSchema = z.enum(["Studio", "Personal"]);
export const documentTypeSchema = z.enum([
  "Invoice",
  "Quotation",
  "Agreement",
  "Delivery note",
]);
export const recurrenceSchema = z.enum([
  "none",
  "daily",
  "weekly",
  "monthly",
  "yearly",
]);

export const designMediaSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  kind: z.enum(["image", "pdf", "design"]),
  size: z.number().nonnegative(),
  dataUrl: z.string().optional(),
  createdAt: z.string(),
});

export const clientSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  name: z.string(),
  type: z.string(),
  industry: z.string(),
  contact: z.string(),
  email: z.string(),
  telegram: z.string(),
  phone: z.string(),
  source: z.string(),
  status: z.string(),
  notes: z.string(),
  avatar: z.string().optional(),
  position: z.string().optional(),
  address: z.string().optional(),
  website: z.string().optional(),
  preferredContact: z.string().optional(),
});

export const serviceSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  pillar: z.string(),
  name: z.string(),
  unit: z.string(),
  rate: z.number().nonnegative(),
  scope: z.string(),
  timeline: z.string(),
  overage: z.number().nonnegative(),
  tags: z.array(z.string()).optional(),
});

export const projectWorkflowStepKeySchema = z.enum([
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

export const projectWorkflowStepStatusSchema = z.enum([
  "pending",
  "active",
  "completed",
  "skipped",
]);

export const projectWorkflowSchema = z.object({
  stepStates: z
    .record(projectWorkflowStepKeySchema, projectWorkflowStepStatusSchema)
    .optional(),
  revisionCount: z.number().int().nonnegative().optional(),
  maxIncludedRevisions: z.number().int().positive().optional(),
  payAfterCompletion: z.boolean().optional(),
  deliveredFileLink: z.string().optional(),
  deliveredFileDate: z.string().optional(),
});

export const projectSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  clientId: z.string(),
  serviceId: z.string(),
  name: z.string(),
  status: z.string(),
  start: z.string(),
  due: z.string(),
  delivered: z.string(),
  quote: z.number().nonnegative(),
  artworkCount: z.number().nonnegative().optional(),
  notes: z.string().optional(),
  media: z.array(designMediaSchema).optional(),
  featured: z.boolean().optional(),
  workflow: projectWorkflowSchema.optional(),
});

export const taskSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  title: z.string(),
  status: z.string(),
  designType: z.string(),
  artworkCount: z.number().nonnegative(),
  projectName: z.string().optional(),
  company: z.string(),
  startDate: z.string().optional(),
  dueDate: z.string(),
  completedDate: z.string(),
  conceptOnly: z.boolean().optional(),
  notes: z.string(),
  media: z.array(designMediaSchema),
  featured: z.boolean().optional(),
  version: z.string().optional(),
  dimensions: z.string().optional(),
  fileFormats: z.string().optional(),
  productionSpec: z.string().optional(),
  scope: accountScopeSchema.optional(),
  priority: z.enum(["low", "normal", "high"]).optional(),
});

export const calendarEventSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  date: z.string(),
  endDate: z.string().optional(),
  allDay: z.boolean().default(true),
  scope: z.enum(["Studio", "Personal", "Work"]).default("Work"),
  kind: z.enum(["event", "milestone", "deadline", "holiday"]).default("event"),
  projectId: z.string().optional(),
  recurrence: recurrenceSchema.optional(),
  notifyDaysBefore: z.number().int().nonnegative().optional(),
  dismissedForDate: z.string().optional(),
  notes: z.string().default(""),
  createdAt: z.string().optional(),
});

export const accountRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  scope: accountScopeSchema,
  method: z.string(),
  currency: currencySchema.default("USD"),
  isDefault: z.boolean().optional(),
});

export const transactionKindSchema = z.enum([
  "expense",
  "personal-income",
  "studio-income",
  "invoice-payment",
  "transfer",
]);

export const transactionRecordSchema = z.object({
  id: z.string().min(1),
  legacyId: z.string().optional(),
  txKind: transactionKindSchema,
  scope: accountScopeSchema,
  toScope: accountScopeSchema.optional(),
  date: z.string(),
  /** Integer minor units: USD cents or KHR riel. */
  amountMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  exchangeRate: z.number().positive(),
  /** Historical USD value stored as integer cents. */
  usdMinor: z.number().int().nonnegative(),
  categoryOrSource: z.string(),
  subCategory: z.string().optional(),
  accountMethod: z.string(),
  toAccountMethod: z.string().optional(),
  description: z.string(),
  projectId: z.string().optional(),
  invoiceId: z.string().optional(),
  linkedPaymentId: z.string().optional(),
  reference: z.string().optional(),
  receipt: z.string().optional(),
  recurrence: recurrenceSchema.optional(),
});

export const transferSchema = z.object({
  id: z.string().min(1),
  date: z.string(),
  fromScope: accountScopeSchema,
  toScope: accountScopeSchema,
  fromAccount: z.string().min(1),
  toAccount: z.string().min(1),
  amount: z.number().nonnegative(),
  currency: currencySchema,
  exchangeRate: z.number().positive().optional(),
  usdAmount: z.number().nonnegative().optional(),
  note: z.string().default(""),
});

export const categoryRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  scope: accountScopeSchema,
  kind: z.enum(["expense", "income"]),
  isCustom: z.boolean().optional(),
});

export const budgetRecordSchema = z.object({
  id: z.string().min(1),
  scope: accountScopeSchema,
  category: z.string(),
  limitMinor: z.number().int().nonnegative(),
  currency: currencySchema.default("USD"),
});

export const goalContributionSchema = z.object({
  id: z.string().min(1),
  date: z.string(),
  amount: z.number().nonnegative(),
  cadence: z.enum(["daily", "monthly", "yearly"]).optional(),
  note: z.string().optional(),
});

export const goalSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  kind: z.enum(["cash", "clients", "manual"]),
  target: z.number().nonnegative(),
  current: z.number().nonnegative(),
  account: accountScopeSchema.optional(),
  cadence: z.enum(["daily", "monthly", "yearly"]).optional(),
  contributionAmount: z.number().nonnegative().optional(),
  targetDate: z.string().optional(),
  contributions: z.array(goalContributionSchema).optional(),
});

export const documentItemSchema = z.object({
  id: z.string().min(1),
  description: z.string(),
  scope: z.string(),
  timeline: z.string(),
  qty: z.number().nonnegative(),
  price: z.number().nonnegative(),
  serviceId: z.string().optional(),
});

export const documentImageSizeSchema = z.enum(["sm", "md", "lg", "full"]);
export const documentImageFitSchema = z.enum(["contain", "cover"]);
export const documentImageRatioSchema = z.enum([
  "auto",
  "1:1",
  "4:3",
  "16:9",
  "3:4",
]);

export const documentImageSchema = z.object({
  id: z.string().min(1),
  src: z.string(),
  caption: z.string(),
  size: documentImageSizeSchema.optional(),
  fit: documentImageFitSchema.optional(),
  ratio: documentImageRatioSchema.optional(),
  itemId: z.string().optional(),
  bgRemoved: z.boolean().optional(),
  originalSrc: z.string().optional(),
});

export const paymentModeSchema = z.enum([
  "standard",
  "deposit",
  "pay-upon-completion",
]);

export const paymentStatusOverrideSchema = z.enum([
  "Auto",
  "Unpaid",
  "Pay Upon Completion",
  "Partially Paid",
  "Paid",
]);

export const documentSchema = z.object({
  id: z.string().min(1),
  no: z.string(),
  clientId: z.string(),
  projectId: z.string(),
  issue: z.string(),
  due: z.string(),
  currency: currencySchema,
  exchangeRate: z.number().positive().optional(),
  discount: z.number().min(0).max(100),
  sent: z.boolean(),
  showSchedule: z.boolean(),
  includeTerms: z.boolean(),
  includeRates: z.boolean(),
  notes: z.string(),
  items: z.array(documentItemSchema),
  images: z.array(documentImageSchema),
  kind: documentTypeSchema.optional(),
  sourceId: z.string().optional(),
  response: z.enum(["Pending", "Accepted", "Declined"]).optional(),
  followUp: z.string().optional(),
  followUps: z
    .array(z.object({ date: z.string(), note: z.string() }))
    .optional(),
  agreementText: z.string().optional(),
  confirmedBy: z.string().optional(),
  confirmedOn: z.string().optional(),
  clientSignature: z.string().optional(),
  deliveryMethod: z.string().optional(),
  deliveryLink: z.string().optional(),
  paymentMode: paymentModeSchema.optional(),
  paymentStatusOverride: paymentStatusOverrideSchema.optional(),
  sectionOrder: z.array(z.string()).optional(),
  texts: z
    .object({
      designTerms: z
        .array(z.object({ label: z.string(), text: z.string() }))
        .optional(),
      extraRates: z
        .array(
          z.object({
            label: z.string(),
            detail: z.string(),
            price: z.string(),
          }),
        )
        .optional(),
      paymentTerms: z.array(z.string()).optional(),
      thankYou: z.string().optional(),
    })
    .optional(),
});

export const fileRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  kind: z.enum(["image", "pdf", "design"]),
  size: z.number().nonnegative(),
  dataUrl: z.string().optional(),
  blobDataUrl: z.string().optional(),
  linkedType: z.enum(["project", "task", "reminder", "standalone"]).optional(),
  linkedId: z.string().optional(),
  createdAt: z.string(),
});

export const noteSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  body: z.string(),
  scope: z.enum(["Personal", "Studio", "Work"]).default("Personal"),
  pinned: z.boolean().default(false),
  linkedProjectId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const reminderSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  date: z.string(),
  category: z.enum(["car-odo", "birthday", "special", "bill", "general"]),
  odoKm: z.number().nonnegative().optional(),
  currentOdoKm: z.number().nonnegative().optional(),
  intervalKm: z.number().positive().optional(),
  notifyDaysBefore: z.number().int().nonnegative(),
  repeatYearly: z.boolean().optional(),
  recurrence: recurrenceSchema.optional(),
  notes: z.string(),
  media: z.array(designMediaSchema).optional(),
  dismissedForDate: z.string().optional(),
});

export const holidayKindSchema = z.enum(["kh-public", "sel", "popular"]);

export const holidayCustomEntrySchema = z.object({
  id: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(1).max(160),
  khTitle: z.string().trim().max(160).optional(),
  detail: z.string().trim().max(300).optional(),
  kind: holidayKindSchema.default("kh-public"),
  repeatYearly: z.boolean().optional(),
});

export const holidayOverridesSchema = z.object({
  hiddenIds: z.array(z.string()).default([]),
  custom: z.array(holidayCustomEntrySchema).default([]),
});

export const settingsRecordSchema = z.object({
  id: z.literal("default").default("default"),
  businessName: z.string(),
  logo: z.string(),
  phones: z.string(),
  email: z.string(),
  website: z.string(),
  address: z.string(),
  abaName: z.string(),
  abaNumber: z.string(),
  khqr: z.string(),
  bakongAccountId: z.string().optional(),
  bakongMerchantName: z.string().optional(),
  bakongCity: z.string().optional(),
  signature: z.string(),
  signatoryName: z.string(),
  signatoryTitle: z.string(),
  dueDays: z.number().int().nonnegative(),
  khrRate: z.number().positive(),
  planningReservePct: z.number().min(0).max(50).optional(),
  designTerms: z.array(z.object({ label: z.string(), text: z.string() })),
  paymentTerms: z.array(z.string()),
  extraRates: z.array(
    z.object({ label: z.string(), detail: z.string(), price: z.string() }),
  ),
  thankYou: z.string(),
  ownerName: z.string(),
  workProjects: z.array(z.string()).optional(),
  portfolioHeadline: z.string().optional(),
  portfolioBio: z.string().optional(),
  lastBackupAt: z.string().optional(),
  holidayOverrides: holidayOverridesSchema.optional(),
  notifications: z
    .object({
      inAppPopups: z.boolean().optional(),
      webPushEnabled: z.boolean().optional(),
      telegramEnabled: z.boolean().optional(),
      telegramChatId: z.string().optional(),
      dailyBriefWebPush: z.boolean().optional(),
      dailyBriefTelegram: z.boolean().optional(),
      dailyBriefTime: z.string().optional(),
      lastDailyBriefSentDate: z.string().optional(),
      webPushSubscribedEndpoint: z.string().optional(),
    })
    .optional(),
});

export const activityLogSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string(),
  action: z.enum([
    "create",
    "update",
    "delete",
    "restore",
    "backup",
    "import",
    "migration",
    "sync",
  ]),
  entity: z.string(),
  entityId: z.string().optional(),
  summary: z.string(),
});

export const paymentStatusSchema = z.enum([
  "Completed",
  "Pending",
  "Deposit",
  "Final Balance",
  "Partial",
]);

export const paymentRecordSchema = z.object({
  id: z.string().min(1),
  invoiceId: z.string().min(1),
  date: z.string(),
  /** Integer minor units: USD cents or KHR riel. */
  amountMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  exchangeRate: z.number().positive(),
  /** Historical USD value stored as integer cents. */
  usdMinor: z.number().int().nonnegative(),
  method: z.string(),
  reference: z.string().default(""),
  status: paymentStatusSchema.optional(),
  note: z.string().optional(),
});

export const attachmentSchema = fileRecordSchema;

export const syncQueueEntitySchema = z.enum([
  "snapshot",
  "client",
  "project",
  "service",
  "task",
  "document",
  "payment",
  "expense",
  "personalIncome",
  "studioIncome",
  "transfer",
  "transaction",
  "account",
  "category",
  "budget",
  "goal",
  "recurring",
  "reminder",
  "attachment",
  "note",
  "event",
  "caseStudy",
  "settings",
]);

export const syncQueueOperationSchema = z.enum(["upsert", "delete"]);

export const syncQueueStatusSchema = z.enum([
  "pending",
  "syncing",
  "synced",
  "failed",
]);

export const syncQueueItemSchema = z.object({
  id: z.string().min(1),
  entity: syncQueueEntitySchema,
  entityId: z.string().min(1),
  operation: syncQueueOperationSchema,
  payload: z.unknown().optional(),
  status: syncQueueStatusSchema.default("pending"),
  attempts: z.number().int().nonnegative().default(0),
  lastError: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ledgerMetaSchema = z.object({
  key: z.string().min(1),
  value: z.unknown(),
});

export const recurringEntrySchema = z.object({
  id: z.string().min(1),
  scope: accountScopeSchema,
  kind: z.enum(["expense", "income"]),
  title: z.string().min(1),
  amount: z.number().nonnegative(),
  currency: currencySchema.default("USD"),
  categoryOrSource: z.string().min(1),
  subCategory: z.string().optional(),
  method: z.string().default("Debit"),
  cadence: z.enum(["daily", "weekly", "monthly", "yearly"]),
  nextDate: z.string(),
  lastPostedDate: z.string().optional(),
  active: z.boolean().default(true),
  notes: z.string().default(""),
});

export type ClientRecord = z.infer<typeof clientSchema>;
export type ServiceRecord = z.infer<typeof serviceSchema>;
export type ProjectRecord = z.infer<typeof projectSchema>;
export type TaskRecord = z.infer<typeof taskSchema>;
export type CalendarEventRecord = z.infer<typeof calendarEventSchema>;
export type AccountRecord = z.infer<typeof accountRecordSchema>;
export type TransactionRecord = z.infer<typeof transactionRecordSchema>;
export type TransferRecord = z.infer<typeof transferSchema>;
export type CategoryRecord = z.infer<typeof categoryRecordSchema>;
export type BudgetRecord = z.infer<typeof budgetRecordSchema>;
export type GoalRecord = z.infer<typeof goalSchema>;
export type RecurringEntryRecord = z.infer<typeof recurringEntrySchema>;
export type DocumentRecord = z.infer<typeof documentSchema>;
export type PaymentRecord = z.infer<typeof paymentRecordSchema>;
export type FileRecord = z.infer<typeof fileRecordSchema>;
export type AttachmentRecord = FileRecord;
export type NoteRecord = z.infer<typeof noteSchema>;
export type ReminderRecord = z.infer<typeof reminderSchema>;
export type SettingsRecord = z.infer<typeof settingsRecordSchema>;
export type HolidayOverrideEntry = z.infer<typeof holidayCustomEntrySchema>;
export type HolidayOverrides = z.infer<typeof holidayOverridesSchema>;
export type ActivityLogRecord = z.infer<typeof activityLogSchema>;
export type SyncQueueEntity = z.infer<typeof syncQueueEntitySchema>;
export type SyncQueueOperation = z.infer<typeof syncQueueOperationSchema>;
export type SyncQueueStatus = z.infer<typeof syncQueueStatusSchema>;
export type SyncQueueItem = z.infer<typeof syncQueueItemSchema>;
export type LedgerMetaRecord = z.infer<typeof ledgerMetaSchema>;
export type RecurrencePattern = z.infer<typeof recurrenceSchema>;
