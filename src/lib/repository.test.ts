import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { RothVanLedgerDB } from "./db";
import { runVersionedSchemaMigrations } from "./migration";
import {
  RothVanRepository,
  computeBackupStatus,
  type RepositorySyncAdapter,
} from "./repository";
import { SCHEMA_VERSION, emptyDB, setDB } from "./store";

describe("RothVanRepository over Dexie", () => {
  let dexieDb: RothVanLedgerDB;
  let repo: RothVanRepository;

  beforeEach(() => {
    localStorage.clear();
    dexieDb = new RothVanLedgerDB(`rothvan-repo-test-${Math.random()}`);
    repo = new RothVanRepository(dexieDb);
  });

  afterEach(async () => {
    await dexieDb.delete();
  });

  it("initializes, creates notes, logs activity, and exports/imports JSON backups", async () => {
    await repo.initialize();

    const note = await repo.addNote({
      title: "Print spec check",
      body: "CMYK + 3mm bleed",
      scope: "Studio",
      pinned: true,
    });
    expect(note.title).toBe("Print spec check");

    const snap = await repo.getSnapshot();
    expect(snap.notes?.some((n) => n.id === note.id)).toBe(true);
    expect(snap.activityLog?.some((a) => a.entity === "note")).toBe(true);

    const exported = await repo.exportBackupPayload();
    expect((exported.payload["_backup"] as { version: number }).version).toBe(
      SCHEMA_VERSION,
    );

    const statusAfterExport = await repo.getBackupStatus();
    expect(statusAfterExport.needsBackupNudge).toBe(false);
    expect(statusAfterExport.daysSinceBackup).toBe(0);

    // Clear and re-import in fresh repo instance
    const dexie2 = new RothVanLedgerDB(`rothvan-repo-import-${Math.random()}`);
    const repo2 = new RothVanRepository(dexie2);
    const imported = await repo2.importBackupPayload(exported.payload);
    expect(imported.db.notes?.some((n) => n.title === "Print spec check")).toBe(
      true,
    );
    await dexie2.delete();
  });

  it("does not mark a backup complete when referenced original attachments are missing", async () => {
    await repo.initialize();
    const snapshot = await repo.getSnapshot();
    await repo.saveSnapshot({
      ...snapshot,
      projects: [
        ...snapshot.projects,
        {
          id: "project-missing-original",
          code: "P-MISSING",
          clientId: "",
          serviceId: "",
          name: "Missing original attachment test",
          status: "active",
          start: "",
          due: "",
          delivered: "",
          quote: 0,
          media: [
            {
              id: "missing-original-attachment",
              name: "original.png",
              mimeType: "image/png",
              kind: "image",
              size: 128,
              createdAt: new Date().toISOString(),
            },
          ],
        },
      ],
    });

    const exported = await repo.exportBackupPayload();
    expect(exported.missingAttachments).toBe(1);
    const backupStatus = await repo.getBackupStatus();
    expect(backupStatus.needsBackupNudge).toBe(true);
    expect(backupStatus.daysSinceBackup).toBeNull();
  });

  it("upgrades existing Dexie v1 IndexedDB to v2 without wiping data and backfills payments", async () => {
    const dbName = `rothvan-upgrade-test-${Math.random()}`;
    const v1 = new Dexie(dbName);
    v1.version(1).stores({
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
    await v1.open();
    await v1.table("clients").put({
      id: "c-v1",
      code: "CL-001",
      name: "V1 Preserved Client",
      type: "SME",
      industry: "Retail",
      contact: "Dara",
      email: "",
      telegram: "",
      phone: "",
      source: "Referral",
      status: "Active",
      notes: "",
    });
    await v1.table("transactions").put({
      id: "pay:p-v1",
      legacyId: "p-v1",
      txKind: "invoice-payment",
      scope: "Studio",
      date: "2026-11-01",
      amountMinor: 25000,
      currency: "USD",
      exchangeRate: 4100,
      usdMinor: 25000,
      categoryOrSource: "Client Payment",
      accountMethod: "KHQR",
      description: "Deposit",
      invoiceId: "inv-v1",
      reference: "ABA-123",
    });
    await v1.table("settings").put({
      ...emptyDB().settings,
      id: "default",
    });
    await v1.table("meta").put({ key: "migration_v5_complete", value: true });
    v1.close();

    const upgraded = new RothVanLedgerDB(dbName);
    await upgraded.open();
    const preservedClient = await upgraded.clients.get("c-v1");
    const backfilledPayment = await upgraded.payments.get("p-v1");
    expect(preservedClient?.name).toBe("V1 Preserved Client");
    expect(backfilledPayment?.amountMinor).toBe(25000);
    expect(backfilledPayment?.invoiceId).toBe("inv-v1");

    await upgraded.delete();
  });

  it("recovers only abandoned syncing records before retrying the queue", async () => {
    await repo.initialize();
    const oldTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentTime = new Date().toISOString();
    await dexieDb.syncQueue.bulkPut([
      {
        id: "sq-abandoned",
        entity: "snapshot",
        entityId: "abandoned",
        operation: "upsert",
        status: "syncing",
        attempts: 2,
        createdAt: oldTime,
        updatedAt: oldTime,
      },
      {
        id: "sq-active",
        entity: "snapshot",
        entityId: "active",
        operation: "upsert",
        status: "syncing",
        attempts: 1,
        createdAt: recentTime,
        updatedAt: recentTime,
      },
    ]);
    repo.setSyncAdapter({
      id: "supabase",
      pushSnapshot: vi.fn().mockResolvedValue({ syncedAt: recentTime }),
      pullSnapshot: vi.fn().mockResolvedValue(null),
    });

    const result = await repo.flushSyncQueue();
    expect(result.flushed).toBe(1);
    expect((await dexieDb.syncQueue.get("sq-abandoned"))?.status).toBe("synced");
    expect((await dexieDb.syncQueue.get("sq-abandoned"))?.attempts).toBe(3);
    expect((await dexieDb.syncQueue.get("sq-active"))?.status).toBe("syncing");
    expect(await repo.getPendingSyncCount()).toBe(1);
  });

  it("queues offline mutations in syncQueue, handles failed sync retries, and flushes cleanly", async () => {
    await repo.initialize();
    repo.setSyncQueueActive(true);

    await repo.addNote({
      title: "Offline queued note",
      scope: "Studio",
    });

    let pendingCount = await repo.getPendingSyncCount();
    expect(pendingCount).toBeGreaterThanOrEqual(1);

    // Offline / failing adapter preserves item as failed with attempt count
    const failingAdapter: RepositorySyncAdapter = {
      id: "supabase",
      pushSnapshot: vi.fn().mockRejectedValue(new Error("Network offline")),
      pullSnapshot: vi.fn().mockResolvedValue(null),
    };
    repo.setSyncAdapter(failingAdapter);
    const failedRes = await repo.flushSyncQueue();
    expect(failedRes.flushed).toBe(0);
    expect(failedRes.failed).toBeGreaterThanOrEqual(1);
    expect(failedRes.error).toContain("Network offline");

    const failedQueue = await repo.getSyncQueue("failed");
    expect(failedQueue.length).toBeGreaterThanOrEqual(1);
    expect(failedQueue[0]?.attempts).toBe(1);

    // Online recovery flushes pending/failed items cleanly
    const healthyAdapter: RepositorySyncAdapter = {
      id: "supabase",
      pushSnapshot: vi
        .fn()
        .mockResolvedValue({ syncedAt: "2026-11-28T12:00:00.000Z" }),
      pullSnapshot: vi.fn().mockResolvedValue(null),
    };
    repo.setSyncAdapter(healthyAdapter);
    const okRes = await repo.flushSyncQueue();
    expect(okRes.flushed).toBeGreaterThanOrEqual(1);
    expect(okRes.failed).toBe(0);
    expect(okRes.syncedAt).toBe("2026-11-28T12:00:00.000Z");

    pendingCount = await repo.getPendingSyncCount();
    expect(pendingCount).toBe(0);
  });

  it("upgrades legacy v1 backup payloads sequentially to current SCHEMA_VERSION via runVersionedSchemaMigrations", () => {
    const legacyV1 = {
      schemaVersion: 1,
      clients: [],
      services: [],
      projects: [],
      invoices: [],
      payments: [],
      expenses: [],
      goals: [],
      settings: emptyDB().settings,
    };
    const { payload, appliedVersions } = runVersionedSchemaMigrations(legacyV1);
    expect(appliedVersions).toEqual([2, 3, 4, 5, SCHEMA_VERSION]);
    expect(payload["schemaVersion"]).toBe(SCHEMA_VERSION);
    expect(Array.isArray(payload["notes"])).toBe(true);
    expect(Array.isArray(payload["events"])).toBe(true);
    expect(Array.isArray(payload["activityLog"])).toBe(true);
    expect(Array.isArray(payload["recurringEntries"])).toBe(true);
  });

  it("nudges when backup is missing or older than 7 days", () => {
    expect(computeBackupStatus(null).needsBackupNudge).toBe(true);
    const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const oldStatus = computeBackupStatus(eightDaysAgo);
    expect(oldStatus.needsBackupNudge).toBe(true);
    expect(oldStatus.daysSinceBackup).toBeGreaterThanOrEqual(8);

    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    expect(computeBackupStatus(twoDaysAgo).needsBackupNudge).toBe(false);
  });


  it("reports failed IndexedDB writes and retries the latest snapshot", async () => {
    await repo.initialize();
    const note = await repo.addNote({
      title: "Before retry",
      scope: "Studio",
    });

    const transactionSpy = vi
      .spyOn(dexieDb, "transaction")
      .mockRejectedValueOnce(new Error("IndexedDB temporarily unavailable"));

    setDB((current) => ({
      ...current,
      notes: (current.notes ?? []).map((item) =>
        item.id === note.id ? { ...item, title: "Recovered after retry" } : item,
      ),
    }));

    await repo.waitForPendingWrites();
    expect(repo.getPersistenceStatus().state).toBe("failed");
    expect(repo.getPersistenceStatus().lastError).toContain(
      "IndexedDB temporarily unavailable",
    );

    transactionSpy.mockRestore();
    const recovered = await repo.retryPersistence();

    expect(recovered.state).toBe("saved");
    expect(recovered.lastError).toBeNull();
    const snapshot = await repo.getSnapshot();
    expect(
      snapshot.notes?.find((item) => item.id === note.id)?.title,
    ).toBe("Recovered after retry");
  });

  it("preserves concurrent note writes by applying each update to the latest snapshot", async () => {
    await repo.initialize();

    const [first, second] = await Promise.all([
      repo.addNote({ title: "Concurrent note A", scope: "Studio" }),
      repo.addNote({ title: "Concurrent note B", scope: "Studio" }),
    ]);

    const snapshot = await repo.getSnapshot();
    const savedTitles = new Set(snapshot.notes?.map((note) => note.title));

    expect(savedTitles.has(first.title)).toBe(true);
    expect(savedTitles.has(second.title)).toBe(true);
  });

  it("rejects malformed backup attachments before changing ledger data or UI preferences", async () => {
    await repo.initialize();
    const exported = await repo.exportBackupPayload();
    const before = await repo.getSnapshot();
    localStorage.setItem("rv-theme", "dark");

    await expect(
      repo.importBackupPayload({
        ...exported.payload,
        mediaBlobs: { "broken-attachment": "not-a-data-url" },
        uiPrefs: { "rv-theme": "light" },
      }),
    ).rejects.toThrow("Invalid attachment data");

    expect(localStorage.getItem("rv-theme")).toBe("dark");
    expect(await repo.getSnapshot()).toEqual(before);
  });

  it("blocks cloud restore when local changes are waiting to sync", async () => {
    await repo.initialize();
    repo.setSyncQueueActive(true);
    await repo.addNote({ title: "Unsynced local work", scope: "Studio" });

    const pullSnapshot = vi.fn().mockResolvedValue(emptyDB());
    repo.setSyncAdapter({
      id: "supabase-stub",
      pushSnapshot: vi.fn().mockResolvedValue({
        syncedAt: "2026-12-03T10:00:00.000Z",
      }),
      pullSnapshot,
    });

    await expect(repo.pullFromCloud()).rejects.toThrow(
      /unsynced changes.*sync local changes first/i,
    );
    expect(pullSnapshot).not.toHaveBeenCalled();

    const snapshot = await repo.getSnapshot();
    expect(snapshot.notes?.some((note) => note.title === "Unsynced local work")).toBe(
      true,
    );
  });

  it("rechecks local sync queue after cloud download before applying the snapshot", async () => {
    await repo.initialize();
    repo.setSyncQueueActive(true);
    const remote = {
      ...emptyDB(),
      notes: [
        {
          id: "note-cloud",
          title: "Remote note",
          body: "",
          scope: "Studio" as const,
          pinned: false,
          createdAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        },
      ],
    };

    repo.setSyncAdapter({
      id: "supabase-stub",
      pushSnapshot: vi.fn().mockResolvedValue({
        syncedAt: "2026-12-03T10:00:00.000Z",
      }),
      pullSnapshot: vi.fn(async () => {
        await repo.addNote({ title: "Edited during pull", scope: "Studio" });
        return remote;
      }),
    });

    await expect(repo.pullFromCloud()).rejects.toThrow(
      /local changes were made while downloading/i,
    );

    const snapshot = await repo.getSnapshot();
    expect(snapshot.notes?.some((note) => note.title === "Edited during pull")).toBe(
      true,
    );
    expect(snapshot.notes?.some((note) => note.id === "note-cloud")).toBe(false);
  });

  it("supports pluggable cloud sync adapter and pullFromCloud", async () => {
    await repo.initialize();
    const snap = await repo.getSnapshot();
    const remoteSnap = {
      ...snap,
      notes: [
        {
          id: "note-remote-1",
          title: "Synced from Supabase",
          body: "Cloud row",
          scope: "Studio" as const,
          pinned: false,
          createdAt: "2026-11-28T10:00:00.000Z",
          updatedAt: "2026-11-28T10:00:00.000Z",
        },
      ],
    };
    const pushSnapshot = vi
      .fn()
      .mockResolvedValue({ syncedAt: "2026-11-25T10:00:00.000Z" });
    const adapter: RepositorySyncAdapter = {
      id: "supabase-stub",
      pushSnapshot,
      pullSnapshot: vi.fn().mockResolvedValue(remoteSnap),
      onActivity: vi.fn(),
    };
    repo.setSyncAdapter(adapter);
    const res = await repo.pushToCloud();
    expect(res?.syncedAt).toBe("2026-11-25T10:00:00.000Z");
    expect(pushSnapshot).toHaveBeenCalledTimes(1);

    const pulled = await repo.pullFromCloud();
    expect(pulled?.notes?.some((n) => n.id === "note-remote-1")).toBe(true);
  });

  it("enqueues expenses and in-place updates in syncQueue without skipping subscribers", async () => {
    await repo.initialize();
    repo.setSyncQueueActive(true);

    const emitted: number[] = [];
    const unsub = repo.subscribe((snap) => emitted.push(snap.expenses.length));

    await repo.updateSnapshot((d) => ({
      ...d,
      expenses: [
        ...d.expenses,
        {
          id: "exp-sync-1",
          date: "2026-12-19",
          projectId: "",
          category: "Food",
          vendor: "Cafe",
          description: "Coffee",
          amount: 4.5,
          currency: "USD",
          receipt: "",
          account: "Personal",
        },
      ],
    }));

    let queue = await repo.getSyncQueue("pending");
    expect(queue.some((q) => q.entity === "expense" && q.entityId === "exp-sync-1")).toBe(true);
    expect(emitted.length).toBeGreaterThanOrEqual(1);

    // Clear queue so we prove the in-place edit (same array length) enqueues a fresh sync mutation
    await dexieDb.syncQueue.clear();
    const emitCountBefore = emitted.length;
    await repo.updateSnapshot((d) => ({
      ...d,
      expenses: d.expenses.map((e) =>
        e.id === "exp-sync-1" ? { ...e, amount: 5.25 } : e,
      ),
    }));
    queue = await repo.getSyncQueue("pending");
    expect(queue.some((q) => q.entity === "expense" && q.entityId === "exp-sync-1")).toBe(true);
    expect(emitted.length).toBeGreaterThan(emitCountBefore);

    unsub();
  });
});
