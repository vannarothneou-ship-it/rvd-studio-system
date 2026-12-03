import Dexie, { type Table } from "dexie";
import type {
  AccountRecord,
  ActivityLogRecord,
  BudgetRecord,
  CalendarEventRecord,
  CategoryRecord,
  ClientRecord,
  DocumentRecord,
  FileRecord,
  GoalRecord,
  LedgerMetaRecord,
  NoteRecord,
  PaymentRecord,
  ProjectRecord,
  RecurringEntryRecord,
  ReminderRecord,
  ServiceRecord,
  SettingsRecord,
  SyncQueueItem,
  TaskRecord,
  TransactionRecord,
} from "@/lib/schemas";
import type { CaseStudyDoc, LearnedReceiptRule } from "@/lib/store";

export const LEDGER_DB_NAME = "rothvan-ledger-db";

export interface CaseStudyRecord extends CaseStudyDoc {
  id: string;
}

export interface LearnedRuleRecord extends LearnedReceiptRule {
  id: string;
}

export class RothVanLedgerDB extends Dexie {
  clients!: Table<ClientRecord, string>;
  services!: Table<ServiceRecord, string>;
  projects!: Table<ProjectRecord, string>;
  tasks!: Table<TaskRecord, string>;
  events!: Table<CalendarEventRecord, string>;
  accounts!: Table<AccountRecord, string>;
  transactions!: Table<TransactionRecord, string>;
  payments!: Table<PaymentRecord, string>;
  categories!: Table<CategoryRecord, string>;
  budgets!: Table<BudgetRecord, string>;
  goals!: Table<GoalRecord, string>;
  recurringEntries!: Table<RecurringEntryRecord, string>;
  documents!: Table<DocumentRecord, string>;
  files!: Table<FileRecord, string>;
  notes!: Table<NoteRecord, string>;
  reminders!: Table<ReminderRecord, string>;
  settings!: Table<SettingsRecord, string>;
  activityLog!: Table<ActivityLogRecord, string>;
  caseStudies!: Table<CaseStudyRecord, string>;
  learnedRules!: Table<LearnedRuleRecord, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  meta!: Table<LedgerMetaRecord, string>;

  constructor(name = LEDGER_DB_NAME) {
    super(name);
    this.version(1).stores({
      clients: "id, code, name, status",
      services: "id, code, pillar, name",
      projects: "id, code, clientId, status, due",
      tasks: "id, code, status, projectName, dueDate",
      events: "id, date, scope, kind, projectId",
      accounts: "id, scope, method",
      transactions:
        "id, txKind, scope, date, categoryOrSource, invoiceId, projectId",
      categories: "id, scope, kind, name",
      budgets: "id, scope, category",
      goals: "id, account, kind",
      documents: "id, no, kind, clientId, projectId, issue, due",
      files: "id, kind, linkedType, linkedId, createdAt",
      notes: "id, scope, pinned, linkedProjectId, updatedAt",
      reminders: "id, date, category",
      settings: "id",
      activityLog: "id, timestamp, action, entity, entityId",
      caseStudies: "id, itemId, source, updatedAt",
      learnedRules: "id, pattern, txType",
      meta: "key",
    });

    this.version(2)
      .stores({
        clients: "id, code, name, status",
        services: "id, code, pillar, name",
        projects: "id, code, clientId, status, due",
        tasks: "id, code, status, projectName, dueDate",
        events: "id, date, scope, kind, projectId",
        accounts: "id, scope, method",
        transactions:
          "id, txKind, scope, date, categoryOrSource, invoiceId, projectId",
        payments: "id, invoiceId, date, method",
        categories: "id, scope, kind, name",
        budgets: "id, scope, category",
        goals: "id, account, kind",
        documents: "id, no, kind, clientId, projectId, issue, due",
        files: "id, kind, linkedType, linkedId, createdAt",
        notes: "id, scope, pinned, linkedProjectId, updatedAt",
        reminders: "id, date, category",
        settings: "id",
        activityLog: "id, timestamp, action, entity, entityId",
        caseStudies: "id, itemId, source, updatedAt",
        learnedRules: "id, pattern, txType",
        syncQueue: "id, entity, entityId, status, createdAt",
        meta: "key",
      })
      .upgrade(async (tx) => {
        // Non-destructive v1 -> v2 upgrade: backfill dedicated payments store from existing transactions.
        const existingTx = await tx.table("transactions").toArray();
        const paymentRows: PaymentRecord[] = [];
        for (const item of existingTx as TransactionRecord[]) {
          if (item.txKind !== "invoice-payment" || !item.invoiceId) continue;
          paymentRows.push({
            id: item.legacyId || item.id.replace(/^pay:/, ""),
            invoiceId: item.invoiceId,
            date: item.date,
            amountMinor: item.amountMinor,
            currency: item.currency,
            exchangeRate: item.exchangeRate,
            usdMinor: item.usdMinor,
            method: item.accountMethod,
            reference: item.reference ?? item.description ?? "",
          });
        }
        if (paymentRows.length > 0) {
          await tx.table("payments").bulkPut(paymentRows);
        }
        await tx.table("meta").put({
          key: "dexieVersion",
          value: 2,
        });
      });

    this.version(3)
      .stores({
        clients: "id, code, name, status",
        services: "id, code, pillar, name",
        projects: "id, code, clientId, status, due",
        tasks: "id, code, status, projectName, dueDate",
        events: "id, date, scope, kind, projectId",
        accounts: "id, scope, method",
        transactions:
          "id, txKind, scope, date, categoryOrSource, invoiceId, projectId",
        payments: "id, invoiceId, date, method",
        categories: "id, scope, kind, name",
        budgets: "id, scope, category",
        goals: "id, account, kind",
        recurringEntries: "id, scope, kind, cadence, nextDate, active",
        documents: "id, no, kind, clientId, projectId, issue, due",
        files: "id, kind, linkedType, linkedId, createdAt",
        notes: "id, scope, pinned, linkedProjectId, updatedAt",
        reminders: "id, date, category",
        settings: "id",
        activityLog: "id, timestamp, action, entity, entityId",
        caseStudies: "id, itemId, source, updatedAt",
        learnedRules: "id, pattern, txType",
        syncQueue: "id, entity, entityId, status, createdAt",
        meta: "key",
      })
      .upgrade(async (tx) => {
        await tx.table("meta").put({
          key: "dexieVersion",
          value: 3,
        });
      });
  }
}

export const ledgerDB = new RothVanLedgerDB();
