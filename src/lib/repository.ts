import { ledgerDB, type RothVanLedgerDB } from "@/lib/db";
import {
  LAST_BACKUP_META_KEY,
  MIGRATION_FLAG_KEY,
  dbToNormalizedBundle,
  migrateLegacyStorageToDexie,
  readDbSnapshotFromDexie,
  writeBundleToDexie,
} from "@/lib/migration";
import {
  activityLogSchema,
  noteSchema,
  type ActivityLogRecord,
  type NoteRecord,
} from "@/lib/schemas";
import { exportMediaBlobs, restoreMediaBlobs } from "@/lib/media-store";
import {
  SCHEMA_VERSION,
  collectReferencedMediaIds,
  getDB,
  hydrateStoreSnapshot,
  migrateAndValidateDB,
  registerRepositoryPersistSink,
  uid,
  type DB,
} from "@/lib/store";

import {
  BACKUP_NUDGE_DAYS,
  computeBackupStatus,
  dismissBackupNudgeFor24h,
  isBackupNudgeDismissedRecently,
  type BackupStatus,
} from "@/lib/backup-status";

/**
 * Cloud-sync contract so Supabase / Postgres / S3 sync can be attached later
 * without changing any UI screen.
 */
export interface RepositorySyncAdapter {
  readonly id: string;
  pushSnapshot: (snapshot: DB) => Promise<{ syncedAt: string }>;
  pullSnapshot: () => Promise<DB | null>;
  onActivity?: (entry: ActivityLogRecord) => Promise<void> | void;
}

export {
  BACKUP_NUDGE_DAYS,
  computeBackupStatus,
  dismissBackupNudgeFor24h,
  isBackupNudgeDismissedRecently,
  type BackupStatus,
};

function summarizeDiffAction(prev: DB, next: DB): ActivityLogRecord | null {
  const ts = new Date().toISOString();
  const make = (
    action: ActivityLogRecord["action"],
    entity: string,
    summary: string,
  ): ActivityLogRecord =>
    activityLogSchema.parse({
      id: `act-${uid()}`,
      timestamp: ts,
      action,
      entity,
      summary,
    });

  if (next.expenses.length !== prev.expenses.length) {
    return next.expenses.length > prev.expenses.length
      ? make(
          "create",
          "expense",
          `Added expense (${next.expenses.length} total)`,
        )
      : make(
          "delete",
          "expense",
          `Removed expense (${next.expenses.length} total)`,
        );
  }
  if (
    (next.personalIncome?.length ?? 0) !== (prev.personalIncome?.length ?? 0)
  ) {
    return (next.personalIncome?.length ?? 0) >
      (prev.personalIncome?.length ?? 0)
      ? make("create", "personalIncome", "Logged personal income")
      : make("delete", "personalIncome", "Removed personal income");
  }
  if ((next.studioIncome?.length ?? 0) !== (prev.studioIncome?.length ?? 0)) {
    return (next.studioIncome?.length ?? 0) > (prev.studioIncome?.length ?? 0)
      ? make("create", "studioIncome", "Logged studio income")
      : make("delete", "studioIncome", "Removed studio income");
  }
  if ((next.transfers?.length ?? 0) !== (prev.transfers?.length ?? 0)) {
    return (next.transfers?.length ?? 0) > (prev.transfers?.length ?? 0)
      ? make("create", "transfer", "Recorded account transfer")
      : make("delete", "transfer", "Removed account transfer");
  }
  if (next.payments.length !== prev.payments.length) {
    return next.payments.length > prev.payments.length
      ? make("create", "payment", "Recorded invoice payment")
      : make("delete", "payment", "Removed invoice payment");
  }
  if (next.invoices.length !== prev.invoices.length) {
    return next.invoices.length > prev.invoices.length
      ? make("create", "document", "Created commercial document")
      : make("delete", "document", "Deleted commercial document");
  }
  if ((next.workTasks?.length ?? 0) !== (prev.workTasks?.length ?? 0)) {
    return (next.workTasks?.length ?? 0) > (prev.workTasks?.length ?? 0)
      ? make("create", "task", "Added work task")
      : make("delete", "task", "Deleted work task");
  }
  if ((next.notes?.length ?? 0) !== (prev.notes?.length ?? 0)) {
    return (next.notes?.length ?? 0) > (prev.notes?.length ?? 0)
      ? make("create", "note", "Saved quick note")
      : make("delete", "note", "Deleted note");
  }
  if ((next.reminders?.length ?? 0) !== (prev.reminders?.length ?? 0)) {
    return (next.reminders?.length ?? 0) > (prev.reminders?.length ?? 0)
      ? make("create", "reminder", "Created reminder")
      : make("delete", "reminder", "Deleted reminder");
  }
  if ((next.events?.length ?? 0) !== (prev.events?.length ?? 0)) {
    return (next.events?.length ?? 0) > (prev.events?.length ?? 0)
      ? make("create", "event", "Added calendar event")
      : make("delete", "event", "Deleted calendar event");
  }
  if (next.clients.length !== prev.clients.length) {
    return next.clients.length > prev.clients.length
      ? make("create", "client", "Added client")
      : make("delete", "client", "Deleted client");
  }
  if (next.projects.length !== prev.projects.length) {
    return next.projects.length > prev.projects.length
      ? make("create", "project", "Created project")
      : make("delete", "project", "Deleted project");
  }
  return null;
}

export class RothVanRepository {
  private readonly dexieDb: RothVanLedgerDB;
  private syncAdapter: RepositorySyncAdapter | null = null;
  private initPromise: Promise<DB> | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private changeListeners = new Set<(snapshot: DB) => void>();

  private sinkAttached = false;

  constructor(dexieDb: RothVanLedgerDB = ledgerDB) {
    this.dexieDb = dexieDb;
  }

  get database(): RothVanLedgerDB {
    return this.dexieDb;
  }

  setSyncAdapter(adapter: RepositorySyncAdapter | null) {
    this.syncAdapter = adapter;
  }

  getSyncAdapter(): RepositorySyncAdapter | null {
    return this.syncAdapter;
  }

  subscribe(listener: (snapshot: DB) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private emit(snapshot: DB) {
    this.changeListeners.forEach((l) => l(snapshot));
  }

  private ensurePersistSinkAttached() {
    if (this.sinkAttached) return;
    this.sinkAttached = true;
    registerRepositoryPersistSink((next, prev) => {
      const diffEntry = summarizeDiffAction(prev, next);
      const enriched: DB = diffEntry
        ? {
            ...next,
            activityLog: [diffEntry, ...(next.activityLog ?? [])].slice(0, 250),
          }
        : next;
      this.enqueueWrite(enriched, diffEntry ?? undefined);
    });
  }

  /**
   * Initialize IndexedDB, run one-time safe migration from legacy localStorage/IDB,
   * hydrate `store.ts` in-memory cache, and attach live persistence sink.
   */
  async initialize(): Promise<DB> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const result = await migrateLegacyStorageToDexie(this.dexieDb);
      hydrateStoreSnapshot(result.db, true);
      this.ensurePersistSinkAttached();

      this.emit(result.db);
      return result.db;
    })();
    return this.initPromise;
  }

  private enqueueWrite(snapshot: DB, logEntry?: ActivityLogRecord) {
    this.persistQueue = this.persistQueue
      .then(async () => {
        const bundle = dbToNormalizedBundle(snapshot);
        await writeBundleToDexie(this.dexieDb, snapshot, bundle);
        this.emit(snapshot);
        if (this.syncAdapter && logEntry) {
          await this.syncAdapter.onActivity?.(logEntry);
        }
      })
      .catch((err) => {
        console.warn("RothVan Dexie write warning:", err);
      });
  }

  async waitForPendingWrites(): Promise<void> {
    await this.persistQueue;
  }

  async getSnapshot(): Promise<DB> {
    await this.initialize();
    await this.waitForPendingWrites();
    return readDbSnapshotFromDexie(this.dexieDb);
  }

  async saveSnapshot(
    next: DB,
    activity?: Omit<ActivityLogRecord, "id" | "timestamp">,
  ): Promise<DB> {
    const validated = migrateAndValidateDB(next);
    const entry = activity
      ? activityLogSchema.parse({
          id: `act-${uid()}`,
          timestamp: new Date().toISOString(),
          ...activity,
        })
      : null;
    const withLog: DB = entry
      ? {
          ...validated,
          activityLog: [entry, ...(validated.activityLog ?? [])].slice(0, 250),
        }
      : validated;

    const bundle = dbToNormalizedBundle(withLog);
    await writeBundleToDexie(this.dexieDb, withLog, bundle);
    await this.dexieDb.meta.bulkPut([
      { key: MIGRATION_FLAG_KEY, value: true },
      { key: "schemaVersion", value: SCHEMA_VERSION },
    ]);
    hydrateStoreSnapshot(withLog, true);
    this.ensurePersistSinkAttached();
    this.emit(withLog);
    if (this.syncAdapter && entry) {
      await this.syncAdapter.onActivity?.(entry);
    }
    return withLog;
  }

  async addNote(input: {
    title: string;
    body?: string;
    scope?: NoteRecord["scope"];
    pinned?: boolean;
    linkedProjectId?: string;
  }): Promise<NoteRecord> {
    const now = new Date().toISOString();
    const note = noteSchema.parse({
      id: `note-${uid()}`,
      title: input.title.trim() || "Quick note",
      body: input.body?.trim() ?? "",
      scope: input.scope ?? "Personal",
      pinned: Boolean(input.pinned),
      linkedProjectId: input.linkedProjectId,
      createdAt: now,
      updatedAt: now,
    });
    const current = getDB();
    await this.saveSnapshot(
      { ...current, notes: [note, ...(current.notes ?? [])] },
      {
        action: "create",
        entity: "note",
        entityId: note.id,
        summary: `Added note "${note.title}"`,
      },
    );
    return note;
  }

  async getBackupStatus(): Promise<BackupStatus> {
    const meta = await this.dexieDb.meta.get(LAST_BACKUP_META_KEY);
    const settings = await this.dexieDb.settings.get("default");
    const lastBackupAt =
      (typeof meta?.value === "string" && meta.value) ||
      settings?.lastBackupAt ||
      getDB().lastBackupAt ||
      null;
    return computeBackupStatus(lastBackupAt);
  }

  async markBackupCompleted(
    isoTimestamp = new Date().toISOString(),
  ): Promise<void> {
    await this.dexieDb.meta.put({
      key: LAST_BACKUP_META_KEY,
      value: isoTimestamp,
    });
    const current = getDB();
    const next: DB = {
      ...current,
      lastBackupAt: isoTimestamp,
      activityLog: [
        activityLogSchema.parse({
          id: `act-${uid()}`,
          timestamp: isoTimestamp,
          action: "backup",
          entity: "database",
          summary: "Downloaded JSON backup",
        }),
        ...(current.activityLog ?? []),
      ].slice(0, 250),
    };
    await this.saveSnapshot(next);
  }

  async exportBackupPayload(): Promise<{
    payload: Record<string, unknown>;
    attachmentCount: number;
    missingAttachments: number;
  }> {
    const snapshot = await this.getSnapshot();
    const mediaIds = Array.from(collectReferencedMediaIds(snapshot));
    const mediaBlobs = await exportMediaBlobs(mediaIds);
    const uiPrefsMeta = await this.dexieDb.meta.get("uiPrefs");
    const uiPrefs: Record<string, string> =
      uiPrefsMeta?.value && typeof uiPrefsMeta.value === "object"
        ? { ...(uiPrefsMeta.value as Record<string, string>) }
        : {};
    if (typeof localStorage !== "undefined") {
      for (const k of [
        "rv-bento-layouts-v1",
        "rv-custom-tabs-v1",
        "rv-project-boards-v1",
        "rv-hide-bal",
        "rv-theme",
      ]) {
        const val = localStorage.getItem(k);
        if (val !== null) uiPrefs[k] = val;
      }
    }
    const exportedAt = new Date().toISOString();
    const payload: Record<string, unknown> = {
      ...snapshot,
      _backup: {
        format: "rothvan-studio",
        engine: "dexie-v5",
        version: SCHEMA_VERSION,
        exportedAt,
      },
      mediaBlobs,
      uiPrefs,
    };
    await this.markBackupCompleted(exportedAt);
    const attachmentCount = Object.keys(mediaBlobs).length;
    const missingAttachments = Math.max(
      0,
      new Set(mediaIds).size - attachmentCount,
    );
    return { payload, attachmentCount, missingAttachments };
  }

  async importBackupPayload(raw: unknown): Promise<{
    db: DB;
    restoredMedia: number;
    backupMediaCount: number;
  }> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Invalid backup file");
    }
    const p = raw as Record<string, unknown>;
    const isObject = (v: unknown): v is Record<string, unknown> =>
      Boolean(v) && typeof v === "object" && !Array.isArray(v);
    const requiredArrays = [
      "clients",
      "services",
      "projects",
      "invoices",
      "payments",
      "expenses",
      "goals",
    ];
    if (
      !isObject(p["settings"]) ||
      requiredArrays.some((k) => !Array.isArray(p[k]))
    ) {
      throw new Error("Incomplete backup file");
    }
    if (p["mediaBlobs"] !== undefined && !isObject(p["mediaBlobs"])) {
      throw new Error("Invalid attachment data");
    }

    const validated = migrateAndValidateDB(p);
    const backupMediaCount = isObject(p["mediaBlobs"])
      ? Object.keys(p["mediaBlobs"]).length
      : 0;
    const restoredMedia = isObject(p["mediaBlobs"])
      ? await restoreMediaBlobs(p["mediaBlobs"])
      : 0;

    if (isObject(p["uiPrefs"]) && typeof localStorage !== "undefined") {
      for (const [k, val] of Object.entries(p["uiPrefs"])) {
        if (typeof val === "string") {
          try {
            localStorage.setItem(k, val);
          } catch {
            /* ignore UI pref storage errors */
          }
        }
      }
      await this.dexieDb.meta.put({ key: "uiPrefs", value: p["uiPrefs"] });
    }

    const saved = await this.saveSnapshot(validated, {
      action: "import",
      entity: "database",
      summary: `Restored backup v${validated.schemaVersion ?? SCHEMA_VERSION} (${restoredMedia} attachments)`,
    });
    return { db: saved, restoredMedia, backupMediaCount };
  }

  async pushToCloud(): Promise<{ syncedAt: string } | null> {
    if (!this.syncAdapter) return null;
    const snapshot = await this.getSnapshot();
    const res = await this.syncAdapter.pushSnapshot(snapshot);
    await this.saveSnapshot(snapshot, {
      action: "sync",
      entity: "cloud",
      summary: `Synced snapshot via ${this.syncAdapter.id}`,
    });
    return res;
  }
}

export const ledgerRepository = new RothVanRepository(ledgerDB);
