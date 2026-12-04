import type { LegacyCaseStudyMigrationEntry, LegacyCaseStudyMigrationCheckpoint } from "./legacy-case-study-migration";

export type LegacyCaseStudyMigrationOutcome =
  | { status: "migrated"; key: string; cloudDocumentId: string; documentVersion: number }
  | { status: "skipped"; key: string; reason: "not-ready" | "already-completed" | "already-synced" };

export type LegacyCaseStudyMigrationProgress = {
  current: number;
  total: number;
  entry: LegacyCaseStudyMigrationEntry;
  outcomes: LegacyCaseStudyMigrationOutcome[];
};

export type VerifiedLegacyCaseStudyMigration = {
  cloudDocumentId: string;
  documentVersion: number;
  verified: true;
};

/**
 * Runs one case study at a time. The caller must verify every referenced cloud
 * asset, refuse ambiguous existing cloud documents, save the document, reopen
 * it, and return only after fetch-back verification succeeds.
 *
 * A key is checkpointed only after that callback returns a verified result.
 * If checkpoint persistence fails after a cloud save, rerunning is safe only
 * when the callback independently detects and verifies the existing document.
 */
export async function runLegacyCaseStudyMigration(options: {
  entries: LegacyCaseStudyMigrationEntry[];
  checkpoint: LegacyCaseStudyMigrationCheckpoint;
  migrateOne: (entry: LegacyCaseStudyMigrationEntry) => Promise<VerifiedLegacyCaseStudyMigration>;
  saveCheckpoint: (checkpoint: LegacyCaseStudyMigrationCheckpoint) => Promise<void>;
  onProgress?: (progress: LegacyCaseStudyMigrationProgress) => void;
  shouldPause?: () => boolean;
}): Promise<{
  checkpoint: LegacyCaseStudyMigrationCheckpoint;
  outcomes: LegacyCaseStudyMigrationOutcome[];
  failedKey: string | null;
  failedState: string | null;
  error: string | null;
  paused: boolean;
}> {
  const completed = new Set(options.checkpoint.completedKeys);
  const outcomes: LegacyCaseStudyMigrationOutcome[] = [];
  const candidates = options.entries.filter((entry) => entry.status === "ready");
  let failedKey: string | null = null;
  let migratedThisRun = 0;
  let failedState: string | null = null;
  let errorMessage: string | null = null;
  let paused = false;
  let checkpointUpdatedAt = options.checkpoint.updatedAt;

  for (const entry of options.entries) {
    if (options.shouldPause?.()) {
      paused = true;
      break;
    }
    if (entry.status === "already-synced") {
      outcomes.push({ status: "skipped", key: entry.key, reason: "already-synced" });
      continue;
    }
    if (entry.status !== "ready") {
      outcomes.push({ status: "skipped", key: entry.key, reason: "not-ready" });
      continue;
    }
    if (completed.has(entry.key)) {
      outcomes.push({ status: "skipped", key: entry.key, reason: "already-completed" });
      continue;
    }

    try {
      const result = await options.migrateOne(entry);
      if (
        result.verified !== true ||
        !result.cloudDocumentId ||
        !Number.isInteger(result.documentVersion) ||
        result.documentVersion < 1
      ) {
        throw new Error("Cloud document verification did not return a valid document ID and version.");
      }

      const nextCheckpoint: LegacyCaseStudyMigrationCheckpoint = {
        version: 1,
        completedKeys: [...completed, entry.key],
        updatedAt: new Date().toISOString(),
      };
      await options.saveCheckpoint(nextCheckpoint);
      checkpointUpdatedAt = nextCheckpoint.updatedAt;
      completed.add(entry.key);
      migratedThisRun += 1;
      outcomes.push({
        status: "migrated",
        key: entry.key,
        cloudDocumentId: result.cloudDocumentId,
        documentVersion: result.documentVersion,
      });
      options.onProgress?.({
        current: migratedThisRun,
        total: candidates.length,
        entry,
        outcomes: [...outcomes],
      });
    } catch (error) {
      failedKey = entry.key;
      failedState =
        error && typeof error === "object" && "state" in error && typeof error.state === "string"
          ? error.state
          : null;
      errorMessage = error instanceof Error ? error.message : "Case-study migration failed.";
      break;
    }
  }

  return {
    checkpoint: {
      version: 1,
      completedKeys: [...completed],
      updatedAt: checkpointUpdatedAt,
    },
    outcomes,
    failedKey,
    failedState,
    error: errorMessage,
    paused,
  };
}
