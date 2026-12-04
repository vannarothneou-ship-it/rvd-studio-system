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

  it("pauses between records and preserves the last verified checkpoint", async () => {
    let pause = false;
    const saveCheckpoint = vi.fn().mockResolvedValue(undefined);
    const migrateOne = vi.fn().mockResolvedValue({
      verified: true as const,
      cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
      documentVersion: 1,
    });
    const result = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a"), entry("studio:b")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne,
      saveCheckpoint,
      onProgress: () => { pause = true; },
      shouldPause: () => pause,
    });
    expect(result.paused).toBe(true);
    expect(result.checkpoint.completedKeys).toEqual(["studio:a"]);
    expect(result.failedKey).toBeNull();
    expect(migrateOne).toHaveBeenCalledTimes(1);
  });

  it("does not advance the checkpoint when checkpoint persistence fails after cloud verification", async () => {
    const saveCheckpoint = vi.fn().mockRejectedValue(new Error("local storage unavailable"));
    const migrateOne = vi.fn().mockResolvedValue({
      verified: true as const,
      cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
      documentVersion: 1,
    });
    const first = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne,
      saveCheckpoint,
    });
    expect(first.failedKey).toBe("studio:a");
    expect(first.checkpoint.completedKeys).toEqual([]);
    expect(first.error).toContain("local storage unavailable");

    const retry = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a")],
      checkpoint: first.checkpoint,
      migrateOne: vi.fn().mockResolvedValue({
        verified: true as const,
        cloudDocumentId: "650e8400-e29b-41d4-a716-446655440000",
        documentVersion: 1,
      }),
      saveCheckpoint: vi.fn().mockResolvedValue(undefined),
    });
    expect(retry.checkpoint.completedKeys).toEqual(["studio:a"]);
    expect(retry.failedKey).toBeNull();
  });

  it("preserves a typed conflict state for the review UI", async () => {
    const result = await runLegacyCaseStudyMigration({
      entries: [entry("studio:a")],
      checkpoint: { version: 1, completedKeys: [], updatedAt: "" },
      migrateOne: async () => {
        throw Object.assign(new Error("Cloud version is newer."), { state: "cloud-newer" });
      },
      saveCheckpoint: vi.fn(),
    });
    expect(result.failedState).toBe("cloud-newer");
    expect(result.failedKey).toBe("studio:a");
    expect(result.checkpoint.completedKeys).toEqual([]);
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
