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

function findChangedId(
  prevList: readonly { id?: string }[],
  nextList: readonly { id?: string }[],
): string | undefined {
  if (nextList.length > prevList.length) {
    const prevIds = new Set(prevList.map((item) => item.id).filter(Boolean));
    return nextList.find((item) => item.id && !prevIds.has(item.id))?.id;
  }
  if (nextList.length < prevList.length) {
    const nextIds = new Set(nextList.map((item) => item.id).filter(Boolean));
    return prevList.find((item) => item.id && !nextIds.has(item.id))?.id;
  }
  for (let i = 0; i < nextList.length; i += 1) {
    if (nextList[i] !== prevList[i]) {
      return nextList[i]?.id ?? prevList[i]?.id;
    }
  }
  return undefined;
}

function summarizeDiffAction(prev: DB, next: DB): ActivityLogRecord | null {
  const ts = new Date().toISOString();
  const make = (
    action: ActivityLogRecord["action"],
    entity: string,
    summary: string,
    entityId?: string,
  ): ActivityLogRecord =>
    activityLogSchema.parse({
      id: `act-${uid()}`,
      timestamp: ts,
      action,
      entity,
      ...(entityId ? { entityId } : {}),
      summary,
    });

  const collections: Array<{
    key: keyof DB;
    entity: SyncQueueEntity;
    createMsg: (n: number) => string;
    deleteMsg: (n: number) => string;
    updateMsg: string;
  }> = [
    {
      key: "expenses",
      entity: "expense",
      createMsg: (n) => `Added expense (${n} total)`,
      deleteMsg: (n) => `Removed expense (${n} total)`,
      updateMsg: "Updated expense",
    },
    {
      key: "personalIncome",
      entity: "personalIncome",
      createMsg: () => "Logged personal income",
      deleteMsg: () => "Removed personal income",
      updateMsg: "Updated personal income",
    },
    {
      key: "studioIncome",
      entity: "studioIncome",
      createMsg: () => "Logged studio income",
      deleteMsg: () => "Removed studio income",
      updateMsg: "Updated studio income",
    },
    {
      key: "transfers",
      entity: "transfer",
      createMsg: () => "Recorded account transfer",
      deleteMsg: () => "Removed account transfer",
      updateMsg: "Updated account transfer",
    },
    {
      key: "payments",
      entity: "payment",
      createMsg: () => "Recorded invoice payment",
      deleteMsg: () => "Removed invoice payment",
      updateMsg: "Updated invoice payment",
    },
    {
      key: "invoices",
      entity: "document",
      createMsg: () => "Created commercial document",
      deleteMsg: () => "Deleted commercial document",
      updateMsg: "Updated commercial document",
    },
    {
      key: "workTasks",
      entity: "task",
      createMsg: () => "Added work task",
      deleteMsg: () => "Deleted work task",
      updateMsg: "Updated work task",
    },
    {
      key: "notes",
      entity: "note",
      createMsg: () => "Saved quick note",
      deleteMsg: () => "Deleted note",
      updateMsg: "Updated note",
    },
    {
      key: "reminders",
      entity: "reminder",
      createMsg: () => "Created reminder",
      deleteMsg: () => "Deleted reminder",
      updateMsg: "Updated reminder",
    },
    {
      key: "events",
      entity: "event",
      createMsg: () => "Added calendar event",
      deleteMsg: () => "Deleted calendar event",
      updateMsg: "Updated calendar event",
    },
    {
      key: "clients",
      entity: "client",
      createMsg: () => "Added client",
      deleteMsg: () => "Deleted client",
      updateMsg: "Updated client",
    },
    {
      key: "projects",
      entity: "project",
      createMsg: () => "Created project",
      deleteMsg: () => "Deleted project",
      updateMsg: "Updated project",
    },
    {
      key: "services",
      entity: "service",
      createMsg: () => "Added service",
      deleteMsg: () => "Deleted service",
      updateMsg: "Updated service",
    },
    {
      key: "goals",
      entity: "goal",
      createMsg: () => "Added goal",
      deleteMsg: () => "Deleted goal",
      updateMsg: "Updated goal",
    },
    {
      key: "recurringEntries",
      entity: "recurring",
      createMsg: () => "Added recurring entry",
      deleteMsg: () => "Deleted recurring entry",
      updateMsg: "Updated recurring entry",
    },
  ];

  for (const col of collections) {
    const prevList = (prev[col.key] as readonly { id?: string }[] | undefined) ?? [];
    const nextList = (next[col.key] as readonly { id?: string }[] | undefined) ?? [];
    if (nextList.length !== prevList.length) {
      const entityId = findChangedId(prevList, nextList);
      return nextList.length > prevList.length
        ? make("create", col.entity, col.createMsg(nextList.length), entityId)
        : make("delete", col.entity, col.deleteMsg(nextList.length), entityId);
    }
  }

  for (const col of collections) {
    if (next[col.key] === prev[col.key]) continue;
    const prevList = (prev[col.key] as readonly { id?: string }[] | undefined) ?? [];
    const nextList = (next[col.key] as readonly { id?: string }[] | undefined) ?? [];
    const changedId = findChangedId(prevList, nextList);
    if (changedId !== undefined) {
      return make("update", col.entity, col.updateMsg, changedId);
    }
  }

  if (next.caseStudies !== prev.caseStudies) {
    const prevMap = prev.caseStudies ?? {};
    const nextMap = next.caseStudies ?? {};
    const changedKey =
      Object.keys(nextMap).find((k) => nextMap[k] !== prevMap[k]) ??
      Object.keys(prevMap).find((k) => !(k in nextMap));
    if (changedKey || Object.keys(prevMap).length !== Object.keys(nextMap).length) {
      return make("update", "caseStudy", "Updated case study", changedKey);
    }
  }

  if (next.categoryLimits !== prev.categoryLimits) {
    return make("update", "category", "Updated category limits", "limits");
  }

  if (next.settings !== prev.settings) {
    return make("update", "settings", "Updated studio settings", "default");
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
          const parsedEntity = (logEntry?.entity as SyncQueueEntity) || "snapshot";
          const operation: SyncQueueOperation =
            logEntry?.action === "delete" ? "delete" : "upsert";
          try {
            await this.enqueueSyncMutation({
              entity: parsedEntity,
              entityId: logEntry?.entityId || "latest",
              operation,
            });
          } catch (queueErr) {
            console.warn(
              "RothVan sync queue entity fallback:",
              parsedEntity,
              queueErr,
            );
            await this.enqueueSyncMutation({
              entity: "snapshot",
              entityId: "latest",
              operation,
            });
          }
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
      const next = updater(current);
      const resolvedActivity = activity ?? summarizeDiffAction(current, next) ?? undefined;
      return this.persistSnapshot(next, resolvedActivity);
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

    // Restore blobs first (best-effort so a browser media quota issue never
    // blocks restoring the user's core financial/project ledger).
    let restoredMedia = 0;
    if (backupMediaCount > 0) {
      try {
        restoredMedia = await restoreMediaBlobs(mediaBlobs);
      } catch {
        restoredMedia = 0;
      }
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
