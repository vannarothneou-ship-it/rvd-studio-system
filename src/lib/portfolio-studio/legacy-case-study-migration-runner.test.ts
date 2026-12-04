import { describe, expect, it, vi } from "vitest";
import type { LegacyCaseStudyMigrationEntry } from "./legacy-case-study-migration";
import { runLegacyCaseStudyMigration } from "./legacy-case-study-migration-runner";

const entry = (key: string, status: LegacyCaseStudyMigrationEntry["status"] = "ready") => ({
  key, title: key, itemId: key.split(":")[1] ?? key, source: "studio" as const,
  updatedAt: "2026-12-01", status, mediaCount: 1, cloudMediaCount: 1,
  localMediaCount: 0, reason: "test",
});

describe("runLegacyCaseStudyMigration", () => {
  it("checkpoints only after a verified document result", async () => {
    const saveCheckpoint = vi.fn().mockResolvedValue(undefined);
    const migrateOne = vi.fn().mockResolvedValue({
      verified: true as const,
      cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
      documentVersion: 1,
    });
    const result = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne,
      saveCheckpoint,
    });
    expect(result.failedKey).toBeNull();
    expect(result.checkpoint.completedKeys).toEqual(["studio:a"]);
    expect(saveCheckpoint).toHaveBeenCalledTimes(1);
  });

  it("stops on failure and resumes from the last saved checkpoint", async () => {
    const saveCheckpoint = vi.fn().mockResolvedValue(undefined);
    const migrateOne = vi.fn()
      .mockResolvedValueOnce({ verified: true as const, cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000", documentVersion: 1 })
      .mockRejectedValueOnce(new Error("asset verification failed"));
    const first = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a"), entry("studio:b"), entry("studio:c")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne,
      saveCheckpoint,
    });
    expect(first.checkpoint.completedKeys).toEqual(["studio:a"]);
    expect(first.failedKey).toBe("studio:b");
    expect(migrateOne).toHaveBeenCalledTimes(2);

    const resumedMigrate = vi.fn().mockResolvedValue({
      verified: true as const,
      cloudDocumentId: "750e8400-e29b-41d4-a716-446655440000",
      documentVersion: 1,
    });
    const resumed = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a"), entry("studio:b"), entry("studio:c")],
      checkpoint: first.checkpoint,
      migrateOne: resumedMigrate,
      saveCheckpoint,
    });
    expect(resumedMigrate).toHaveBeenCalledTimes(2);
    expect(resumed.checkpoint.completedKeys).toEqual(["studio:a", "studio:b", "studio:c"]);
  });

  it("does not checkpoint unverified or malformed results", async () => {
    const saveCheckpoint = vi.fn().mockResolvedValue(undefined);
    const result = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne: async () => ({ verified: true, cloudDocumentId: "", documentVersion: 1 }),
      saveCheckpoint,
    });
    expect(result.failedKey).toBe("studio:a");
    expect(result.checkpoint.completedKeys).toEqual([]);
    expect(saveCheckpoint).not.toHaveBeenCalled();
  });

  it("skips non-ready, already-synced, and checkpointed entries", async () => {
    const migrateOne = vi.fn().mockResolvedValue({
      verified: true as const,
      cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
      documentVersion: 1,
    });
    const result = await runLegacyCaseStudyMigration({
      entries: [entry("studio:local", "local-media"), entry("studio:remote", "already-synced"), entry("studio:done")],
      checkpoint: { version: 1, completedKeys: ["studio:done"], updatedAt: "" },
      migrateOne,
      saveCheckpoint: vi.fn(),
    });
    expect(migrateOne).not.toHaveBeenCalled();
    expect(result.outcomes).toHaveLength(3);
  });
});
