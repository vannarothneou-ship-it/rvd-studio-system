import type { RothVanLedgerDB } from "@/lib/db";
import {
  buildMinorFxSnapshot,
  fromMinorUnits,
  safeExchangeRate,
  toMinorUnits,
} from "@/lib/money";
import {
  accountRecordSchema,
  activityLogSchema,
  budgetRecordSchema,
  calendarEventSchema,
  categoryRecordSchema,
  clientSchema,
  documentSchema,
  fileRecordSchema,
  goalSchema,
  noteSchema,
  paymentRecordSchema,
  projectSchema,
  recurringEntrySchema,
  reminderSchema,
  serviceSchema,
  settingsRecordSchema,
  taskSchema,
  transactionRecordSchema,
  type AccountRecord,
  type ActivityLogRecord,
  type BudgetRecord,
  type CalendarEventRecord,
  type CategoryRecord,
  type ClientRecord,
  type DocumentRecord,
  type FileRecord,
  type GoalRecord,
  type NoteRecord,
  type PaymentRecord,
  type ProjectRecord,
  type RecurringEntryRecord,
  type ReminderRecord,
  type ServiceRecord,
  type SettingsRecord,
  type TaskRecord,
  type TransactionRecord,
} from "@/lib/schemas";
import {
  CARD_METHODS,
  EXPENSE_CATEGORIES,
  KEY,
  PAY_METHODS,
  PERSONAL_CATEGORIES,
  PERSONAL_INCOME_SOURCES,
  SCHEMA_VERSION,
  STUDIO_INCOME_SOURCES,
  collectReferencedMediaIds,
  getDB,
  loadSeedModule,
  migrateAndValidateDB,
  registerSeedModule,
  uid,
  type AccountTransfer,
  type DB,
  type Expense,
  type Payment,
  type PersonalIncome,
  type StudioIncome,
} from "@/lib/store";
import { exportMediaBlobs } from "@/lib/media-store";

export const MIGRATION_FLAG_KEY = "migration_v5_complete";
export const LAST_BACKUP_META_KEY = "lastBackupAt";

const LEGACY_STORAGE_KEYS = [
  KEY,
  "rothvan-studio-v2",
  "rothvan-studio-v1",
] as const;
const UI_PREF_KEYS = [
  "rv-theme",
  "rv-hide-bal",
  "rv-cal-holidays-v1",
  "rv-project-boards-v1",
  "rv-bento-layouts-v1",
  "rv-bento-autofill-v1",
  "rv-custom-tabs-v1",
] as const;

export interface NormalizedLedgerBundle {
  clients: ClientRecord[];
  services: ServiceRecord[];
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  events: CalendarEventRecord[];
  accounts: AccountRecord[];
  transactions: TransactionRecord[];
  payments: PaymentRecord[];
  categories: CategoryRecord[];
  budgets: BudgetRecord[];
  goals: GoalRecord[];
  recurringEntries: RecurringEntryRecord[];
  documents: DocumentRecord[];
  files: FileRecord[];
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  settings: SettingsRecord;
  activityLog: ActivityLogRecord[];
}

export interface SchemaMigrationStep {
  fromVersion: number;
  toVersion: number;
  description: string;
  migrate: (raw: Record<string, unknown>) => Record<string, unknown>;
}

export const LEDGER_SCHEMA_MIGRATIONS: SchemaMigrationStep[] = [
  {
    fromVersion: 1,
    toVersion: 2,
    description:
      "Ensure personalIncome, studioIncome, transfers, workTasks, and reminders arrays exist",
    migrate: (raw) => ({
      ...raw,
      schemaVersion: 2,
      personalIncome: Array.isArray(raw["personalIncome"])
        ? raw["personalIncome"]
        : [],
      studioIncome: Array.isArray(raw["studioIncome"])
        ? raw["studioIncome"]
        : [],
      transfers: Array.isArray(raw["transfers"]) ? raw["transfers"] : [],
      workTasks: Array.isArray(raw["workTasks"]) ? raw["workTasks"] : [],
      reminders: Array.isArray(raw["reminders"]) ? raw["reminders"] : [],
    }),
  },
  {
    fromVersion: 2,
    toVersion: 3,
    description:
      "Ensure categoryLimits, caseStudies, and learnedReceiptRules exist",
    migrate: (raw) => ({
      ...raw,
      schemaVersion: 3,
      categoryLimits:
        raw["categoryLimits"] && typeof raw["categoryLimits"] === "object"
          ? raw["categoryLimits"]
          : {},
      caseStudies:
        raw["caseStudies"] && typeof raw["caseStudies"] === "object"
          ? raw["caseStudies"]
          : {},
      learnedReceiptRules: Array.isArray(raw["learnedReceiptRules"])
        ? raw["learnedReceiptRules"]
        : [],
    }),
  },
  {
    fromVersion: 3,
    toVersion: 4,
    description: "Ensure notes, events, and activityLog arrays exist",
    migrate: (raw) => ({
      ...raw,
      schemaVersion: 4,
      notes: Array.isArray(raw["notes"]) ? raw["notes"] : [],
      events: Array.isArray(raw["events"]) ? raw["events"] : [],
      activityLog: Array.isArray(raw["activityLog"]) ? raw["activityLog"] : [],
    }),
  },
  {
    fromVersion: 4,
    toVersion: 5,
    description:
      "Normalize schemaVersion to v5 unified Dexie + Supabase repository schema",
    migrate: (raw) => ({
      ...raw,
      schemaVersion: 5,
      lastBackupAt:
        typeof raw["lastBackupAt"] === "string" ? raw["lastBackupAt"] : "",
    }),
  },
  {
    fromVersion: 7,
    toVersion: SCHEMA_VERSION,
    description: "Ensure recurringEntries array exists for Phase 4 schedules",
    migrate: (raw) => ({
      ...raw,
      schemaVersion: SCHEMA_VERSION,
      recurringEntries: Array.isArray(raw["recurringEntries"])
        ? raw["recurringEntries"]
        : [],
    }),
  },
];

/**
 * Deterministic step-by-step schema version upgrader before full Zod validation.
 * Safely advances legacy v1-v4 payloads to `SCHEMA_VERSION` without dropping data.
 */
export function runVersionedSchemaMigrations(raw: unknown): {
  payload: Record<string, unknown>;
  appliedVersions: number[];
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid RothVan backup payload");
  }
  let current: Record<string, unknown> = {
    ...(raw as Record<string, unknown>),
  };
  let version =
    typeof current["schemaVersion"] === "number" &&
    Number.isFinite(current["schemaVersion"])
      ? Math.max(1, Math.floor(current["schemaVersion"]))
      : 1;
  const appliedVersions: number[] = [];

  for (const step of LEDGER_SCHEMA_MIGRATIONS) {
    if (version <= step.fromVersion) {
      current = step.migrate(current);
      version = step.toVersion;
      appliedVersions.push(step.toVersion);
    }
  }
  return { payload: current, appliedVersions };
}

function buildDefaultAccounts(): AccountRecord[] {
  const accounts: AccountRecord[] = [];
  for (const method of CARD_METHODS) {
    accounts.push({
      id: `acc-personal-${method.toLowerCase()}`,
      name: `Personal ${method}`,
      scope: "Personal",
      method,
      currency: "USD",
      isDefault: method === "Debit",
    });
  }
  for (const method of PAY_METHODS) {
    accounts.push({
      id: `acc-studio-${method.toLowerCase().replace(/\s+/g, "-")}`,
      name: `Studio ${method}`,
      scope: "Studio",
      method,
      currency: "USD",
      isDefault: method === "Bank transfer",
    });
  }
  return accounts.map((a) => accountRecordSchema.parse(a));
}

function buildDefaultCategories(db: DB): CategoryRecord[] {
  const map = new Map<string, CategoryRecord>();
  const add = (
    name: string,
    scope: "Personal" | "Studio",
    kind: "expense" | "income",
    isCustom = false,
  ) => {
    const clean = name.trim() || "Other";
    const id = `cat-${scope.toLowerCase()}-${kind}-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    if (!map.has(id)) {
      map.set(
        id,
        categoryRecordSchema.parse({ id, name: clean, scope, kind, isCustom }),
      );
    }
  };
  for (const c of PERSONAL_CATEGORIES) add(c, "Personal", "expense");
  for (const c of EXPENSE_CATEGORIES) add(c, "Studio", "expense");
  for (const s of PERSONAL_INCOME_SOURCES) add(s, "Personal", "income");
  for (const s of STUDIO_INCOME_SOURCES) add(s, "Studio", "income");
  for (const e of db.expenses) {
    add(
      e.category,
      e.account === "Personal" ? "Personal" : "Studio",
      "expense",
      true,
    );
  }
  return Array.from(map.values());
}

/**
 * Convert a legacy/in-memory DB snapshot into strictly Zod-validated normalized tables
 * across all 16 stores, storing transaction monetary values in integer minor units.
 */
export function dbToNormalizedBundle(
  db: DB,
  mediaBlobs: Record<string, string> = {},
): NormalizedLedgerBundle {
  const fallbackRate = safeExchangeRate(db.settings.khrRate);

  const clients = db.clients.map((c) => clientSchema.parse(c));
  const services = db.services.map((s) => serviceSchema.parse(s));
  const projects = db.projects.map((p) => projectSchema.parse(p));
  const tasks = (db.workTasks ?? []).map((t) =>
    taskSchema.parse({ ...t, media: t.media ?? [] }),
  );
  const events = (db.events ?? []).map((ev) => calendarEventSchema.parse(ev));
  const accounts = buildDefaultAccounts();

  const transactions: TransactionRecord[] = [];
  for (const e of db.expenses) {
    const scope = e.account === "Personal" ? "Personal" : "Studio";
    const snap = buildMinorFxSnapshot({
      amount: e.amount,
      currency: e.currency,
      exchangeRate: e.exchangeRate,
      fallbackRate,
      preserveExistingRate: true,
    });
    transactions.push(
      transactionRecordSchema.parse({
        id: `exp:${e.id}`,
        legacyId: e.id,
        txKind: "expense",
        scope,
        date: e.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        categoryOrSource: e.category || "Other",
        accountMethod: e.vendor || "Debit",
        description: e.description || "",
        projectId: e.projectId || "",
        receipt: e.receipt || "",
        recurrence: e.recurrence ?? "none",
      }),
    );
  }

  for (const inc of db.personalIncome ?? []) {
    const snap = buildMinorFxSnapshot({
      amount: inc.amount,
      currency: inc.currency,
      exchangeRate: inc.exchangeRate,
      fallbackRate,
      preserveExistingRate: true,
    });
    transactions.push(
      transactionRecordSchema.parse({
        id: `pinc:${inc.id}`,
        legacyId: inc.id,
        txKind: "personal-income",
        scope: "Personal",
        date: inc.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        categoryOrSource: inc.source || "Other",
        accountMethod: inc.accountMethod || "Debit",
        description: inc.description || "",
      }),
    );
  }

  for (const si of db.studioIncome ?? []) {
    const snap = buildMinorFxSnapshot({
      amount: si.amount,
      currency: si.currency,
      exchangeRate: si.exchangeRate,
      fallbackRate,
      preserveExistingRate: true,
    });
    transactions.push(
      transactionRecordSchema.parse({
        id: `sinc:${si.id}`,
        legacyId: si.id,
        txKind: "studio-income",
        scope: "Studio",
        date: si.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        categoryOrSource: si.source || "Other",
        accountMethod: si.accountMethod || si.method || "Bank Transfer",
        description: si.description || "",
        projectId: si.projectId || "",
        ...(si.invoiceId ? { invoiceId: si.invoiceId } : {}),
        ...(si.linkedPaymentId ? { linkedPaymentId: si.linkedPaymentId } : {}),
        reference: si.reference || "",
        receipt: si.receipt || "",
      }),
    );
  }

  const payments: PaymentRecord[] = [];
  for (const p of db.payments) {
    const snap = buildMinorFxSnapshot({
      amount: p.amount,
      currency: p.currency,
      exchangeRate: p.exchangeRate,
      fallbackRate,
      preserveExistingRate: true,
    });
    payments.push(
      paymentRecordSchema.parse({
        id: p.id,
        invoiceId: p.invoiceId,
        date: p.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        method: p.method || "Bank transfer",
        reference: p.reference || "",
        ...(p.status ? { status: p.status } : {}),
        ...(typeof p.note === "string" ? { note: p.note } : {}),
      }),
    );
    transactions.push(
      transactionRecordSchema.parse({
        id: `pay:${p.id}`,
        legacyId: p.id,
        txKind: "invoice-payment",
        scope: "Studio",
        date: p.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        categoryOrSource: "Client Payment",
        accountMethod: p.method || "Bank transfer",
        description: p.reference || "",
        invoiceId: p.invoiceId,
        reference: p.reference || "",
      }),
    );
  }

  for (const tr of db.transfers ?? []) {
    const snap = buildMinorFxSnapshot({
      amount: tr.amount,
      currency: tr.currency,
      exchangeRate: tr.exchangeRate,
      fallbackRate,
      preserveExistingRate: true,
    });
    transactions.push(
      transactionRecordSchema.parse({
        id: `tr:${tr.id}`,
        legacyId: tr.id,
        txKind: "transfer",
        scope: tr.fromScope,
        toScope: tr.toScope,
        date: tr.date,
        amountMinor: snap.minor,
        currency: snap.currency,
        exchangeRate: snap.exchangeRate,
        usdMinor: snap.usdMinor,
        categoryOrSource: "Account Transfer",
        accountMethod: tr.fromAccount,
        toAccountMethod: tr.toAccount,
        description: tr.note || "",
      }),
    );
  }

  const categories = buildDefaultCategories(db);

  const budgets: BudgetRecord[] = Object.entries(db.categoryLimits ?? {}).map(
    ([compositeKey, limitUsd]) => {
      const [rawScope, ...rest] = compositeKey.split(":");
      const scope = rawScope === "Personal" ? "Personal" : "Studio";
      const category = rest.join(":") || compositeKey;
      return budgetRecordSchema.parse({
        id: compositeKey,
        scope,
        category,
        limitMinor: toMinorUnits(Number(limitUsd) || 0, "USD"),
        currency: "USD",
      });
    },
  );

  const goals = db.goals.map((g) => goalSchema.parse(g));
  const recurringEntries = (db.recurringEntries ?? []).map((re) =>
    recurringEntrySchema.parse(re),
  );
  const documents = db.invoices.map((d) => documentSchema.parse(d));

  const filesMap = new Map<string, FileRecord>();
  const registerMedia = (
    media: NonNullable<ProjectRecord["media"]>,
    linkedType: "project" | "task" | "reminder",
    linkedId: string,
  ) => {
    for (const m of media) {
      filesMap.set(
        m.id,
        fileRecordSchema.parse({
          ...m,
          blobDataUrl: mediaBlobs[m.id],
          linkedType,
          linkedId,
        }),
      );
    }
  };
  for (const p of projects) {
    if (p.media?.length) registerMedia(p.media, "project", p.id);
  }
  for (const t of tasks) {
    if (t.media.length) registerMedia(t.media, "task", t.id);
  }
  const reminders = (db.reminders ?? []).map((rm) => {
    if (rm.media?.length) registerMedia(rm.media, "reminder", rm.id);
    return reminderSchema.parse({ ...rm, media: rm.media ?? [] });
  });
  for (const [id, blobDataUrl] of Object.entries(mediaBlobs)) {
    if (!filesMap.has(id)) {
      filesMap.set(
        id,
        fileRecordSchema.parse({
          id,
          name: id,
          mimeType: "application/octet-stream",
          kind: "image",
          size: blobDataUrl.length,
          blobDataUrl,
          linkedType: "standalone",
          createdAt: new Date().toISOString(),
        }),
      );
    }
  }

  const notes = (db.notes ?? []).map((n) => noteSchema.parse(n));
  const settings = settingsRecordSchema.parse({
    ...db.settings,
    id: "default",
    lastBackupAt: db.lastBackupAt ?? "",
  });
  const activityLog = (db.activityLog ?? []).map((entry) =>
    activityLogSchema.parse(entry),
  );

  return {
    clients,
    services,
    projects,
    tasks,
    events,
    accounts,
    transactions,
    payments,
    categories,
    budgets,
    goals,
    recurringEntries,
    documents,
    files: Array.from(filesMap.values()),
    notes,
    reminders,
    settings,
    activityLog,
  };
}

/**
 * Reconstruct canonical in-memory DB snapshot from Dexie tables so all UI screens
 * share a single source of truth without duplicate state.
 */
export function normalizedTablesToDb(params: {
  clients: ClientRecord[];
  services: ServiceRecord[];
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  events: CalendarEventRecord[];
  transactions: TransactionRecord[];
  payments?: PaymentRecord[] | undefined;
  budgets: BudgetRecord[];
  goals: GoalRecord[];
  recurringEntries?: RecurringEntryRecord[] | undefined;
  documents: DocumentRecord[];
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  settings?: SettingsRecord | undefined;
  activityLog: ActivityLogRecord[];
  caseStudies?: DB["caseStudies"] | undefined;
  learnedReceiptRules?: DB["learnedReceiptRules"] | undefined;
  lastBackupAt?: string | undefined;
}): DB {
  const expenses: Expense[] = [];
  const personalIncome: PersonalIncome[] = [];
  const studioIncome: StudioIncome[] = [];
  const payments: Payment[] = [];
  const paymentSeen = new Set<string>();
  const transfers: AccountTransfer[] = [];

  for (const p of params.payments ?? []) {
    if (paymentSeen.has(p.id)) continue;
    paymentSeen.add(p.id);
    payments.push({
      id: p.id,
      invoiceId: p.invoiceId,
      date: p.date,
      amount: fromMinorUnits(p.amountMinor, p.currency),
      currency: p.currency,
      exchangeRate: p.exchangeRate,
      usdAmount: fromMinorUnits(p.usdMinor, "USD"),
      method: p.method,
      reference: p.reference ?? "",
      ...(p.status ? { status: p.status } : {}),
      ...(typeof p.note === "string" ? { note: p.note } : {}),
    });
  }

  for (const tx of params.transactions) {
    const id = tx.legacyId || tx.id.replace(/^(exp|pinc|sinc|pay|tr):/, "");
    const amount = fromMinorUnits(tx.amountMinor, tx.currency);
    const usdAmount = fromMinorUnits(tx.usdMinor, "USD");
    if (tx.txKind === "expense") {
      expenses.push({
        id,
        date: tx.date,
        projectId: tx.projectId ?? "",
        category: tx.categoryOrSource,
        vendor: tx.accountMethod,
        description: tx.description,
        amount,
        currency: tx.currency,
        exchangeRate: tx.exchangeRate,
        usdAmount,
        receipt: tx.receipt ?? "",
        account: tx.scope,
        recurrence: tx.recurrence ?? "none",
      });
    } else if (tx.txKind === "personal-income") {
      personalIncome.push({
        id,
        date: tx.date,
        source: tx.categoryOrSource,
        accountMethod: tx.accountMethod,
        description: tx.description,
        amount,
        currency: tx.currency,
        exchangeRate: tx.exchangeRate,
        usdAmount,
      });
    } else if (tx.txKind === "studio-income") {
      studioIncome.push({
        id,
        date: tx.date,
        source: tx.categoryOrSource,
        accountMethod: tx.accountMethod,
        method: tx.accountMethod,
        description: tx.description,
        amount,
        currency: tx.currency,
        reference: tx.reference ?? "",
        receipt: tx.receipt ?? "",
        projectId: tx.projectId ?? "",
        ...(tx.invoiceId ? { invoiceId: tx.invoiceId } : {}),
        ...(tx.linkedPaymentId ? { linkedPaymentId: tx.linkedPaymentId } : {}),
        exchangeRate: tx.exchangeRate,
        usdAmount,
      });
    } else if (tx.txKind === "invoice-payment") {
      if (!paymentSeen.has(id)) {
        paymentSeen.add(id);
        payments.push({
          id,
          invoiceId: tx.invoiceId ?? "",
          date: tx.date,
          amount,
          currency: tx.currency,
          exchangeRate: tx.exchangeRate,
          usdAmount,
          method: tx.accountMethod,
          reference: tx.reference ?? tx.description ?? "",
        });
      }
    } else if (tx.txKind === "transfer") {
      transfers.push({
        id,
        date: tx.date,
        fromScope: tx.scope,
        toScope: tx.toScope ?? tx.scope,
        fromAccount: tx.accountMethod,
        toAccount: tx.toAccountMethod ?? tx.accountMethod,
        amount,
        currency: tx.currency,
        exchangeRate: tx.exchangeRate,
        usdAmount,
        note: tx.description,
      });
    }
  }

  const categoryLimits: Record<string, number> = {};
  for (const b of params.budgets) {
    categoryLimits[`${b.scope}:${b.category}`] = fromMinorUnits(
      b.limitMinor,
      "USD",
    );
  }

  const rawSettings = params.settings ?? getDB().settings;
  const {
    id: _id,
    lastBackupAt: settingsBackupAt,
    ...cleanSettings
  } = rawSettings as SettingsRecord;

  return migrateAndValidateDB({
    schemaVersion: SCHEMA_VERSION,
    clients: params.clients,
    services: params.services,
    projects: params.projects,
    invoices: params.documents,
    payments,
    expenses,
    personalIncome,
    studioIncome,
    transfers,
    workTasks: params.tasks,
    reminders: params.reminders,
    learnedReceiptRules: params.learnedReceiptRules ?? [],
    goals: params.goals,
    recurringEntries: params.recurringEntries ?? [],
    settings: cleanSettings,
    categoryLimits,
    caseStudies: params.caseStudies ?? {},
    notes: params.notes,
    events: params.events,
    activityLog: params.activityLog,
    lastBackupAt: params.lastBackupAt ?? settingsBackupAt ?? "",
  });
}

function readLegacyLocalStorageSnapshot(): DB | null {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return null;
  }
  for (const key of LEGACY_STORAGE_KEYS) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      return migrateAndValidateDB(parsed);
    } catch {
      /* try next legacy key */
    }
  }
  return null;
}

function readLegacyUiPrefs(): Record<string, string> {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return {};
  }
  const prefs: Record<string, string> = {};
  for (const k of UI_PREF_KEYS) {
    const val = localStorage.getItem(k);
    if (val !== null) prefs[k] = val;
  }
  return prefs;
}

export async function writeBundleToDexie(
  dexieDb: RothVanLedgerDB,
  db: DB,
  bundle: NormalizedLedgerBundle,
): Promise<void> {
  const caseStudies = Object.values(db.caseStudies ?? {});
  const learnedRules = db.learnedReceiptRules ?? [];

  await dexieDb.transaction(
    "rw",
    [
      dexieDb.clients,
      dexieDb.services,
      dexieDb.projects,
      dexieDb.tasks,
      dexieDb.events,
      dexieDb.accounts,
      dexieDb.transactions,
      dexieDb.payments,
      dexieDb.categories,
      dexieDb.budgets,
      dexieDb.goals,
      dexieDb.recurringEntries,
      dexieDb.documents,
      dexieDb.files,
      dexieDb.notes,
      dexieDb.reminders,
      dexieDb.settings,
      dexieDb.activityLog,
      dexieDb.caseStudies,
      dexieDb.learnedRules,
      dexieDb.meta,
    ],
    async () => {
      await Promise.all([
        dexieDb.clients.clear(),
        dexieDb.services.clear(),
        dexieDb.projects.clear(),
        dexieDb.tasks.clear(),
        dexieDb.events.clear(),
        dexieDb.accounts.clear(),
        dexieDb.transactions.clear(),
        dexieDb.payments.clear(),
        dexieDb.categories.clear(),
        dexieDb.budgets.clear(),
        dexieDb.goals.clear(),
        dexieDb.recurringEntries.clear(),
        dexieDb.documents.clear(),
        dexieDb.files.clear(),
        dexieDb.notes.clear(),
        dexieDb.reminders.clear(),
        dexieDb.settings.clear(),
        dexieDb.activityLog.clear(),
        dexieDb.caseStudies.clear(),
        dexieDb.learnedRules.clear(),
      ]);

      await Promise.all([
        bundle.clients.length
          ? dexieDb.clients.bulkPut(bundle.clients)
          : undefined,
        bundle.services.length
          ? dexieDb.services.bulkPut(bundle.services)
          : undefined,
        bundle.projects.length
          ? dexieDb.projects.bulkPut(bundle.projects)
          : undefined,
        bundle.tasks.length ? dexieDb.tasks.bulkPut(bundle.tasks) : undefined,
        bundle.events.length
          ? dexieDb.events.bulkPut(bundle.events)
          : undefined,
        bundle.accounts.length
          ? dexieDb.accounts.bulkPut(bundle.accounts)
          : undefined,
        bundle.transactions.length
          ? dexieDb.transactions.bulkPut(bundle.transactions)
          : undefined,
        bundle.payments.length
          ? dexieDb.payments.bulkPut(bundle.payments)
          : undefined,
        bundle.categories.length
          ? dexieDb.categories.bulkPut(bundle.categories)
          : undefined,
        bundle.budgets.length
          ? dexieDb.budgets.bulkPut(bundle.budgets)
          : undefined,
        bundle.goals.length ? dexieDb.goals.bulkPut(bundle.goals) : undefined,
        bundle.recurringEntries.length
          ? dexieDb.recurringEntries.bulkPut(bundle.recurringEntries)
          : undefined,
        bundle.documents.length
          ? dexieDb.documents.bulkPut(bundle.documents)
          : undefined,
        bundle.files.length ? dexieDb.files.bulkPut(bundle.files) : undefined,
        bundle.notes.length ? dexieDb.notes.bulkPut(bundle.notes) : undefined,
        bundle.reminders.length
          ? dexieDb.reminders.bulkPut(bundle.reminders)
          : undefined,
        dexieDb.settings.put(bundle.settings),
        bundle.activityLog.length
          ? dexieDb.activityLog.bulkPut(bundle.activityLog)
          : undefined,
        caseStudies.length
          ? dexieDb.caseStudies.bulkPut(caseStudies)
          : undefined,
        learnedRules.length
          ? dexieDb.learnedRules.bulkPut(learnedRules)
          : undefined,
      ]);
    },
  );
}

/**
 * One-time idempotent migration from legacy localStorage + rv-design-media-v1 IndexedDB
 * into the unified Dexie 16-store schema. Never overwrites existing Dexie data once migrated.
 */
export async function migrateLegacyStorageToDexie(
  dexieDb: RothVanLedgerDB,
): Promise<{
  migrated: boolean;
  source: "dexie" | "localStorage" | "seed";
  db: DB;
}> {
  const existingFlag = await dexieDb.meta.get(MIGRATION_FLAG_KEY);
  const existingSettings = await dexieDb.settings.get("default");

  if (existingFlag?.value === true && existingSettings) {
    const snapshot = await readDbSnapshotFromDexie(dexieDb);
    return { migrated: false, source: "dexie", db: snapshot };
  }

  let legacyDb = readLegacyLocalStorageSnapshot();
  let source: "localStorage" | "seed" = "localStorage";

  if (!legacyDb) {
    source = "seed";
    const seedMod = await loadSeedModule();
    registerSeedModule(seedMod);
    legacyDb = migrateAndValidateDB(getDB());
  }

  const referencedIds = Array.from(collectReferencedMediaIds(legacyDb));
  const mediaBlobs =
    referencedIds.length > 0 ? await exportMediaBlobs(referencedIds) : {};

  const migrationEntry: ActivityLogRecord = {
    id: `act-${uid()}`,
    timestamp: new Date().toISOString(),
    action: "migration",
    entity: "database",
    summary: `Migrated ${source} data into Dexie Schema v${SCHEMA_VERSION} (${legacyDb.clients.length} clients, ${legacyDb.invoices.length} documents, ${legacyDb.expenses.length} expenses).`,
  };

  const withMigrationLog: DB = {
    ...legacyDb,
    schemaVersion: SCHEMA_VERSION,
    activityLog: [migrationEntry, ...(legacyDb.activityLog ?? [])].slice(
      0,
      250,
    ),
  };

  const bundle = dbToNormalizedBundle(withMigrationLog, mediaBlobs);
  await writeBundleToDexie(dexieDb, withMigrationLog, bundle);

  const uiPrefs = readLegacyUiPrefs();
  await dexieDb.meta.bulkPut([
    { key: MIGRATION_FLAG_KEY, value: true },
    { key: "schemaVersion", value: SCHEMA_VERSION },
    { key: "migratedAt", value: new Date().toISOString() },
    { key: "uiPrefs", value: uiPrefs },
  ]);

  // Preserve safety snapshot in localStorage under latest key as fallback mirror
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(KEY, JSON.stringify(withMigrationLog));
    }
  } catch {
    /* ignore quota errors when Dexie already holds authoritative data */
  }

  return { migrated: true, source, db: withMigrationLog };
}

export async function readDbSnapshotFromDexie(
  dexieDb: RothVanLedgerDB,
): Promise<DB> {
  const [
    clients,
    services,
    projects,
    tasks,
    events,
    transactions,
    payments,
    budgets,
    goals,
    recurringEntries,
    documents,
    notes,
    reminders,
    settings,
    activityLog,
    caseStudiesList,
    learnedRules,
    lastBackupMeta,
  ] = await Promise.all([
    dexieDb.clients.toArray(),
    dexieDb.services.toArray(),
    dexieDb.projects.toArray(),
    dexieDb.tasks.toArray(),
    dexieDb.events.toArray(),
    dexieDb.transactions.toArray(),
    dexieDb.payments.toArray(),
    dexieDb.budgets.toArray(),
    dexieDb.goals.toArray(),
    dexieDb.recurringEntries
      ? dexieDb.recurringEntries.toArray().catch(() => [])
      : Promise.resolve([]),
    dexieDb.documents.toArray(),
    dexieDb.notes.toArray(),
    dexieDb.reminders.toArray(),
    dexieDb.settings.get("default"),
    dexieDb.activityLog.orderBy("timestamp").reverse().limit(250).toArray(),
    dexieDb.caseStudies.toArray(),
    dexieDb.learnedRules.toArray(),
    dexieDb.meta.get(LAST_BACKUP_META_KEY),
  ]);

  const caseStudies: NonNullable<DB["caseStudies"]> = {};
  for (const cs of caseStudiesList) {
    caseStudies[cs.id] = cs;
  }

  return normalizedTablesToDb({
    clients,
    services,
    projects,
    tasks,
    events,
    transactions,
    payments,
    budgets,
    goals,
    recurringEntries,
    documents,
    notes,
    reminders,
    settings,
    activityLog,
    caseStudies,
    learnedReceiptRules: learnedRules,
    lastBackupAt:
      typeof lastBackupMeta?.value === "string"
        ? lastBackupMeta.value
        : (settings?.lastBackupAt ?? ""),
  });
}
