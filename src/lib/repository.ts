import { ledgerDB, type RothVanLedgerDB } from "@/lib/db";
import {
  LAST_BACKUP_META_KEY,
  MIGRATION_FLAG_KEY,
  dbToNormalizedBundle,
  migrateLegacyStorageToDexie,
  readDbSnapshotFromDexie,
  runVersionedSchemaMigrations,
  writeBundleToDexie,
} from "@/lib/migration";
import {
  activityLogSchema,
  noteSchema,
  syncQueueItemSchema,
  type ActivityLogRecord,
  type NoteRecord,
  type SyncQueueEntity,
  type SyncQueueItem,
  type SyncQueueOperation,
  type SyncQueueStatus,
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

export interface RepositoryPersistenceStatus {
  state: "idle" | "saving" | "saved" | "failed";
  lastSavedAt: string | null;
  lastError: string | null;
}

export class RothVanRepository {
  private readonly dexieDb: RothVanLedgerDB;
  private syncAdapter: RepositorySyncAdapter | null = null;
  private initPromise: Promise<DB> | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private snapshotMutationQueue: Promise<void> = Promise.resolve();
  private changeListeners = new Set<(snapshot: DB) => void>();
  private queueListeners = new Set<(items: SyncQueueItem[]) => void>();
  private persistenceListeners = new Set<() => void>();
  private persistenceStatus: RepositoryPersistenceStatus = {
    state: "idle",
    lastSavedAt: null,
    lastError: null,
  };
  private latestQueuedSnapshot: DB | null = null;
  private persistRevision = 0;
  private syncQueueActive = false;
  private syncFlushPromise: Promise<{
    flushed: number;
    failed: number;
    syncedAt: string | null;
    error?: string;
  }> | null = null;

  private sinkAttached = false;

  constructor(dexieDb: RothVanLedgerDB = ledgerDB) {
    this.dexieDb = dexieDb;
  }

  get database(): RothVanLedgerDB {
    return this.dexieDb;
  }

  setSyncAdapter(adapter: RepositorySyncAdapter | null) {
    this.syncAdapter = adapter;
    if (adapter) {
      this.syncQueueActive = true;
    }
  }

  setSyncQueueActive(active: boolean) {
    this.syncQueueActive = active;
  }

  isSyncQueueActive(): boolean {
    return this.syncQueueActive || Boolean(this.syncAdapter);
  }

  getSyncAdapter(): RepositorySyncAdapter | null {
    return this.syncAdapter;
  }

  subscribe(listener: (snapshot: DB) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  subscribeSyncQueue(listener: (items: SyncQueueItem[]) => void): () => void {
    this.queueListeners.add(listener);
    return () => this.queueListeners.delete(listener);
  }

  subscribePersistenceStatus = (listener: () => void) => {
    this.persistenceListeners.add(listener);
    return () => this.persistenceListeners.delete(listener);
  };

  getPersistenceStatus = () => this.persistenceStatus;

  private updatePersistenceStatus(next: RepositoryPersistenceStatus) {
    this.persistenceStatus = next;
    this.persistenceListeners.forEach((listener) => listener());
  }

  private emit(snapshot: DB) {
    this.changeListeners.forEach((l) => l(snapshot));
  }

  private async emitSyncQueue() {
    if (this.queueListeners.size === 0) return;
    const items = await this.getSyncQueue();
    this.queueListeners.forEach((l) => l(items));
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

  async enqueueSyncMutation(input: {
    entity: SyncQueueEntity;
    entityId: string;
    operation?: SyncQueueOperation;
    payload?: unknown;
  }): Promise<SyncQueueItem> {
    const now = new Date().toISOString();
    const operation: SyncQueueOperation = input.operation ?? "upsert";
    // Coalesce pending/failed mutations for the same entity+entityId to keep queue compact offline
    const existing = await this.dexieDb.syncQueue
      .where("entityId")
      .equals(input.entityId)
      .filter(
        (item) =>
          item.entity === input.entity &&
          (item.status === "pending" || item.status === "failed"),
      )
      .first();

    const record = syncQueueItemSchema.parse({
      id: existing?.id ?? `sq-${uid()}`,
      entity: input.entity,
      entityId: input.entityId,
      operation,
      payload: input.payload,
      status: "pending",
      attempts: existing?.attempts ?? 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    await this.dexieDb.syncQueue.put(record);
    await this.emitSyncQueue();
    return record;
  }

  async getSyncQueue(status?: SyncQueueStatus): Promise<SyncQueueItem[]> {
    const all = await this.dexieDb.syncQueue
      .orderBy("createdAt")
      .toArray()
      .catch(() => []);
    return status ? all.filter((i) => i.status === status) : all;
  }

  async getPendingSyncCount(): Promise<number> {
    const items = await this.getSyncQueue();
    return items.filter(
      (i) =>
        i.status === "pending" ||
        i.status === "failed" ||
        i.status === "syncing",
    ).length;
  }

  private enqueueWrite(snapshot: DB, logEntry?: ActivityLogRecord) {
    this.latestQueuedSnapshot = snapshot;
    const revision = ++this.persistRevision;
    this.updatePersistenceStatus({
      ...this.persistenceStatus,
      state: "saving",
      lastError: null,
    });

    this.persistQueue = this.persistQueue
      .then(async () => {
        try {
          const bundle = dbToNormalizedBundle(snapshot);
          await writeBundleToDexie(this.dexieDb, snapshot, bundle);
          if (revision === this.persistRevision) {
            this.updatePersistenceStatus({
              state: "saved",
              lastSavedAt: new Date().toISOString(),
              lastError: null,
            });
          }
        } catch (err) {
          if (revision === this.persistRevision) {
            this.updatePersistenceStatus({
              ...this.persistenceStatus,
              state: "failed",
              lastError:
                err instanceof Error
                  ? err.message
                  : "Could not save the local database.",
            });
          }
          throw err;
        }

        if (this.isSyncQueueActive()) {
          await this.enqueueSyncMutation({
            entity: (logEntry?.entity as SyncQueueEntity) || "snapshot",
            entityId: logEntry?.entityId || "latest",
            operation: logEntry?.action === "delete" ? "delete" : "upsert",
          });
        }
        this.emit(snapshot);
        if (this.syncAdapter && logEntry) {
          await this.syncAdapter.onActivity?.(logEntry);
        }
      })
      .catch((err) => {
        console.warn("RothVan Dexie write warning:", err);
      });
  }

  async retryPersistence(): Promise<RepositoryPersistenceStatus> {
    const snapshot = this.latestQueuedSnapshot;
    if (!snapshot || this.persistenceStatus.state !== "failed") {
      return this.persistenceStatus;
    }

    const revision = ++this.persistRevision;
    this.updatePersistenceStatus({
      ...this.persistenceStatus,
      state: "saving",
      lastError: null,
    });

    this.persistQueue = this.persistQueue.then(async () => {
      try {
        const bundle = dbToNormalizedBundle(snapshot);
        await writeBundleToDexie(this.dexieDb, snapshot, bundle);
        if (revision === this.persistRevision) {
          this.updatePersistenceStatus({
            state: "saved",
            lastSavedAt: new Date().toISOString(),
            lastError: null,
          });
        }
      } catch (err) {
        if (revision === this.persistRevision) {
          this.updatePersistenceStatus({
            ...this.persistenceStatus,
            state: "failed",
            lastError:
              err instanceof Error
                ? err.message
                : "Could not save the local database.",
          });
        }
        console.warn("RothVan Dexie retry warning:", err);
      }
    });

    await this.persistQueue;
    return this.persistenceStatus;
  }

  async waitForPendingWrites(): Promise<void> {
    while (true) {
      const snapshotQueue = this.snapshotMutationQueue;
      const persistQueue = this.persistQueue;
      await Promise.all([snapshotQueue, persistQueue]);
      if (
        snapshotQueue === this.snapshotMutationQueue &&
        persistQueue === this.persistQueue
      ) {
        return;
      }
    }
  }

  async getSnapshot(): Promise<DB> {
    await this.initialize();
    await this.waitForPendingWrites();
    return readDbSnapshotFromDexie(this.dexieDb);
  }

  private enqueueSnapshotMutation<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    const result = this.snapshotMutationQueue.then(operation, operation);
    this.snapshotMutationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async saveSnapshot(
    next: DB,
    activity?: Omit<ActivityLogRecord, "id" | "timestamp">,
  ): Promise<DB> {
    return this.enqueueSnapshotMutation(() =>
      this.persistSnapshot(next, activity),
    );
  }

  /**
   * Apply a database transformation against the latest committed snapshot.
   * Concurrent mutations are serialized so an older read cannot overwrite a
   * newer transaction.
   */
  async updateSnapshot(
    updater: (current: DB) => DB,
    activity?: Omit<ActivityLogRecord, "id" | "timestamp">,
  ): Promise<DB> {
    return this.enqueueSnapshotMutation(async () => {
      await this.initialize();
      await this.persistQueue;
      const current = await readDbSnapshotFromDexie(this.dexieDb);
      return this.persistSnapshot(updater(current), activity);
    });
  }

  private async persistSnapshot(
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
    if (this.isSyncQueueActive() && activity?.action !== "sync") {
      await this.enqueueSyncMutation({
        entity: (activity?.entity as SyncQueueEntity | undefined) ?? "snapshot",
        entityId: activity?.entityId ?? "latest",
        operation: activity?.action === "delete" ? "delete" : "upsert",
      });
    }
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
    await this.updateSnapshot(
      (current) => ({
        ...current,
        notes: [note, ...(current.notes ?? [])],
      }),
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
    await this.updateSnapshot((current) => ({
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
    }));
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
    const attachmentCount = Object.keys(mediaBlobs).length;
    const missingAttachments = Math.max(
      0,
      new Set(mediaIds).size - attachmentCount,
    );
    // Only a backup containing every referenced original attachment counts
    // as a completed backup. Partial exports remain downloadable but keep the
    // previous successful-backup timestamp so the reminder stays visible.
    if (missingAttachments === 0) {
      await this.markBackupCompleted(exportedAt);
    }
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

    // Validate every attachment before writing to either IndexedDB database.
    // Silently dropping malformed blobs would leave restored records pointing at
    // attachments that were present in the backup but could not be recovered.
    const mediaBlobs: Record<string, string> = {};
    if (isObject(p["mediaBlobs"])) {
      for (const [id, value] of Object.entries(p["mediaBlobs"])) {
        if (
          !id.trim() ||
          typeof value !== "string" ||
          !/^data:[^,\s]+,.+$/s.test(value)
        ) {
          throw new Error("Invalid attachment data");
        }
        mediaBlobs[id] = value;
      }
    }

    const { payload: migratedPayload } = runVersionedSchemaMigrations(p);
    const validated = migrateAndValidateDB(migratedPayload);
    const backupMediaCount = Object.keys(mediaBlobs).length;

    // Restore blobs first. If browser storage is unavailable or the media
    // transaction fails, do not replace the current ledger snapshot.
    const restoredMedia =
      backupMediaCount > 0 ? await restoreMediaBlobs(mediaBlobs) : 0;
    if (restoredMedia !== backupMediaCount) {
      throw new Error("Could not restore all backup attachments");
    }

    // Commit the validated ledger before applying optional UI preferences.
    // A failed ledger save must never leave the app's preferences half-restored.
    const saved = await this.saveSnapshot(validated, {
      action: "import",
      entity: "database",
      summary: `Restored backup v${validated.schemaVersion ?? SCHEMA_VERSION} (${restoredMedia} attachments)`,
    });

    if (isObject(p["uiPrefs"])) {
      if (typeof localStorage !== "undefined") {
        for (const [k, val] of Object.entries(p["uiPrefs"])) {
          if (typeof val === "string") {
            try {
              localStorage.setItem(k, val);
            } catch {
              /* ignore UI preference quota errors */
            }
          }
        }
      }
      try {
        await this.dexieDb.meta.put({ key: "uiPrefs", value: p["uiPrefs"] });
      } catch {
        /* UI preferences are optional; the restored ledger is already committed. */
      }
    }

    return { db: saved, restoredMedia, backupMediaCount };
  }

  /**
   * Flush pending & failed offline syncQueue mutations through the active cloud adapter.
   * Preserves queued records and records retry metadata if offline or rejected.
   */
  async flushSyncQueue(): Promise<{
    flushed: number;
    failed: number;
    syncedAt: string | null;
    error?: string;
  }> {
    if (this.syncFlushPromise) return this.syncFlushPromise;
    this.syncFlushPromise = this.performFlushSyncQueue().finally(() => {
      this.syncFlushPromise = null;
    });
    return this.syncFlushPromise;
  }

  private async performFlushSyncQueue(): Promise<{
    flushed: number;
    failed: number;
    syncedAt: string | null;
    error?: string;
  }> {
    if (!this.syncAdapter) {
      const pending = await this.getPendingSyncCount();
      return {
        flushed: 0,
        failed: pending,
        syncedAt: null,
        error: "Cloud sync adapter is not connected.",
      };
    }

    await this.waitForPendingWrites();
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const staleBefore = nowDate.getTime() - 30 * 60 * 1000;
    const queueItems = await this.getSyncQueue();
    const abandoned = queueItems.filter(
      (item) =>
        item.status === "syncing" &&
        Number.isFinite(Date.parse(item.updatedAt)) &&
        Date.parse(item.updatedAt) < staleBefore,
    );
    if (abandoned.length > 0) {
      await this.dexieDb.syncQueue.bulkPut(
        abandoned.map((item) => ({
          ...item,
          status: "failed",
          lastError: "Previous sync was interrupted; safely queued for retry.",
          updatedAt: now,
        })),
      );
    }
    const pendingItems = (await this.getSyncQueue()).filter(
      (i) => i.status === "pending" || i.status === "failed",
    );

    if (pendingItems.length > 0) {
      await this.dexieDb.syncQueue.bulkPut(
        pendingItems.map((i) => ({ ...i, status: "syncing", updatedAt: now })),
      );
    }

    try {
      const snapshot = await this.getSnapshot();
      const res = await this.syncAdapter.pushSnapshot(snapshot);
      const doneAt = res.syncedAt || new Date().toISOString();

      if (pendingItems.length > 0) {
        await this.dexieDb.syncQueue.bulkPut(
          pendingItems.map((i) => ({
            ...i,
            status: "synced",
            attempts: i.attempts + 1,
            lastError: undefined,
            updatedAt: doneAt,
          })),
        );
      }

      await this.dexieDb.meta.put({ key: "lastSyncedAt", value: doneAt });
      await this.emitSyncQueue();
      return { flushed: pendingItems.length, failed: 0, syncedAt: doneAt };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Cloud sync failed";
      const errAt = new Date().toISOString();
      if (pendingItems.length > 0) {
        await this.dexieDb.syncQueue.bulkPut(
          pendingItems.map((i) => ({
            ...i,
            status: "failed",
            attempts: i.attempts + 1,
            lastError: msg,
            updatedAt: errAt,
          })),
        );
      }
      await this.emitSyncQueue();
      return {
        flushed: 0,
        failed: pendingItems.length,
        syncedAt: null,
        error: msg,
      };
    }
  }

  async clearSyncedQueueItems(): Promise<number> {
    const synced = await this.getSyncQueue("synced");
    if (synced.length === 0) return 0;
    await this.dexieDb.syncQueue.bulkDelete(synced.map((s) => s.id));
    await this.emitSyncQueue();
    return synced.length;
  }

  async pushToCloud(): Promise<{ syncedAt: string } | null> {
    if (!this.syncAdapter) return null;
    await this.waitForPendingWrites();
    const snapshot = await this.getSnapshot();
    const pendingItems = (await this.getSyncQueue()).filter(
      (i) => i.status === "pending" || i.status === "failed",
    );
    const res = await this.syncAdapter.pushSnapshot(snapshot);
    if (pendingItems.length > 0) {
      await this.dexieDb.syncQueue.bulkPut(
        pendingItems.map((i) => ({
          ...i,
          status: "synced",
          attempts: i.attempts + 1,
          lastError: undefined,
          updatedAt: res.syncedAt,
        })),
      );
    }
    await this.dexieDb.meta.put({ key: "lastSyncedAt", value: res.syncedAt });
    await this.saveSnapshot(snapshot, {
      action: "sync",
      entity: "cloud",
      summary: `Synced snapshot via ${this.syncAdapter.id}`,
    });
    await this.emitSyncQueue();
    return res;
  }

  async pullFromCloud(): Promise<DB | null> {
    if (!this.syncAdapter) return null;

    // Never replace the local ledger while unsent changes are waiting to sync.
    // Check before and after the network request to cover edits made during pull.
    await this.waitForPendingWrites();
    const hasUnsentChanges = async () => {
      const queue = await this.getSyncQueue();
      return queue.some(
        (item) =>
          item.status === "pending" ||
          item.status === "failed" ||
          item.status === "syncing",
      );
    };

    if (await hasUnsentChanges()) {
      throw new Error(
        "Cloud restore blocked: this device has unsynced changes. Sync local changes first, then try pulling again.",
      );
    }

    const adapter = this.syncAdapter;
    const remote = await adapter.pullSnapshot();
    if (!remote) return null;

    await this.waitForPendingWrites();
    if (await hasUnsentChanges()) {
      throw new Error(
        "Cloud restore blocked: local changes were made while downloading. Sync local changes first, then try pulling again.",
      );
    }

    const { payload: migrated } = runVersionedSchemaMigrations(remote);
    const validated = migrateAndValidateDB(migrated);
    return this.saveSnapshot(validated, {
      action: "sync",
      entity: "cloud",
      summary: `Pulled snapshot from ${adapter.id}`,
    });
  }
}

export const ledgerRepository = new RothVanRepository(ledgerDB);
