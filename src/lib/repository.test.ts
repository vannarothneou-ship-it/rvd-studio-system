import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RothVanLedgerDB } from "./db";
import {
  RothVanRepository,
  computeBackupStatus,
  type RepositorySyncAdapter,
} from "./repository";
import { SCHEMA_VERSION } from "./store";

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

  it("nudges when backup is missing or older than 7 days", () => {
    expect(computeBackupStatus(null).needsBackupNudge).toBe(true);
    const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const oldStatus = computeBackupStatus(eightDaysAgo);
    expect(oldStatus.needsBackupNudge).toBe(true);
    expect(oldStatus.daysSinceBackup).toBeGreaterThanOrEqual(8);

    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    expect(computeBackupStatus(twoDaysAgo).needsBackupNudge).toBe(false);
  });

  it("supports pluggable cloud sync adapter without touching UI screens", async () => {
    await repo.initialize();
    const pushSnapshot = vi
      .fn()
      .mockResolvedValue({ syncedAt: "2026-11-25T10:00:00.000Z" });
    const adapter: RepositorySyncAdapter = {
      id: "supabase-stub",
      pushSnapshot,
      pullSnapshot: vi.fn().mockResolvedValue(null),
      onActivity: vi.fn(),
    };
    repo.setSyncAdapter(adapter);
    const res = await repo.pushToCloud();
    expect(res?.syncedAt).toBe("2026-11-25T10:00:00.000Z");
    expect(pushSnapshot).toHaveBeenCalledTimes(1);
  });
});
