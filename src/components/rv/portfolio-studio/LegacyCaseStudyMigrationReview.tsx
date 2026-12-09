import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, Pause, Play, RefreshCw, X } from "lucide-react";
import type { DB } from "@/lib/domain/types";
import {
  PortfolioDocumentsClient,
} from "@/lib/portfolio-documents";
import { PortfolioMetadataClient } from "@/lib/portfolio-metadata";
import { isPortfolioCloudConfigured } from "@/lib/portfolio-upload";
import { getSupabaseSession } from "@/lib/supabase-adapter";
import {
  buildLegacyCaseStudyMigrationInventory,
  parseLegacyCaseStudyMigrationCheckpoint,
  type LegacyCaseStudyMigrationCheckpoint,
  type LegacyCaseStudyMigrationEntry,
} from "@/lib/portfolio-studio/legacy-case-study-migration";
import { runLegacyCaseStudyMigration } from "@/lib/portfolio-studio/legacy-case-study-migration-runner";
import { createLegacyCaseStudyMigrationHandler } from "@/lib/portfolio-studio/legacy-case-study-migration-adapter";
import { saveCaseStudy, setDB, type ShowcaseWorkItem } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useOverlayFocus } from "@/components/rv/ui";

type Props = {
  open: boolean;
  db: DB;
  items: ShowcaseWorkItem[];
  ownerName: string;
  onClose: () => void;
};

type MigrationSummary = {
  migrated: number;
  skipped: number;
  failed: number;
  conflicts: number;
  failedKey: string | null;
  error: string | null;
};

const EMPTY_CHECKPOINT: LegacyCaseStudyMigrationCheckpoint = {
  version: 1,
  completedKeys: [],
  updatedAt: "",
};

function checkpointKey(ownerId: string): string {
  return "rvd-legacy-case-study-migration:v1:" + ownerId;
}

function readCheckpoint(ownerId: string, validKeys: Set<string>): LegacyCaseStudyMigrationCheckpoint {
  const raw = window.localStorage.getItem(checkpointKey(ownerId));
  if (!raw) return EMPTY_CHECKPOINT;
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || (parsed as Record<string, unknown>)["version"] !== 1) {
    throw new Error("The saved migration checkpoint has an unsupported format. It was not changed.");
  }
  const record = parsed as Record<string, unknown>;
  if (
    !Array.isArray(record["completedKeys"]) ||
    record["completedKeys"].some((key) => typeof key !== "string" || !key.trim() || key.length > 240) ||
    typeof record["updatedAt"] !== "string" ||
    (record["updatedAt"] !== "" && Number.isNaN(Date.parse(record["updatedAt"])))
  ) {
    throw new Error("The saved migration checkpoint contains invalid keys or timestamps. It was not changed.");
  }
  const checkpoint = parseLegacyCaseStudyMigrationCheckpoint(parsed);
  return {
    ...checkpoint,
    completedKeys: checkpoint.completedKeys.filter((key) => validKeys.has(key)),
  };
}

type MigrationLockManager = {
  request<T>(
    name: string,
    options: { mode: "exclusive"; ifAvailable: true },
    callback: (lock: unknown | null) => Promise<T>,
  ): Promise<T>;
};

async function withOwnerMigrationLock<T>(ownerId: string, operation: () => Promise<T>): Promise<T> {
  const manager = (navigator as Navigator & { locks?: MigrationLockManager }).locks;
  if (!manager?.request) {
    throw new Error("This browser does not support safe cross-tab migration locking. Use a supported browser before migrating.");
  }
  return manager.request(
    "rvd:legacy-case-study-migration:" + ownerId,
    { mode: "exclusive", ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("A case-study migration is already running in another Portfolio Studio tab.");
      return operation();
    },
  );
}

function formatUpdatedAt(value: string): string {
  if (!value) return "Not started";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

export function LegacyCaseStudyMigrationReview({ open, db, items, ownerName, onClose }: Props) {
  const inventory = useMemo(
    () => buildLegacyCaseStudyMigrationInventory(db, items),
    [db, items],
  );
  const eligibleEntries = useMemo(
    () => inventory.entries.filter((entry) => entry.status === "ready"),
    [inventory.entries],
  );
  const validKeys = useMemo(() => new Set(inventory.entries.map((entry) => entry.key)), [inventory.entries]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pausePending, setPausePending] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; title: string } | null>(null);
  const [summary, setSummary] = useState<MigrationSummary | null>(null);
  const [checkpointCompleted, setCheckpointCompleted] = useState(0);
  const [checkpointUpdatedAt, setCheckpointUpdatedAt] = useState("");
  const [checkpointError, setCheckpointError] = useState<string | null>(null);
  const runLockRef = useRef(false);
  const pauseRequestedRef = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  const confirmDialogRef = useRef<HTMLElement>(null);
  useOverlayFocus(open && !confirmOpen, onClose, dialogRef);
  useOverlayFocus(confirmOpen, () => setConfirmOpen(false), confirmDialogRef);

  useEffect(() => {
    if (!open) return;
    const session = getSupabaseSession();
    if (!session?.user.id) {
      setCheckpointCompleted(0);
      setCheckpointUpdatedAt("");
      return;
    }
    try {
      const checkpoint = readCheckpoint(session.user.id, validKeys);
      setCheckpointCompleted(checkpoint.completedKeys.length);
      setCheckpointUpdatedAt(checkpoint.updatedAt);
      setCheckpointError(null);
    } catch (error) {
      setCheckpointError(error instanceof Error ? error.message : "Could not read the saved checkpoint.");
    }
  }, [open, validKeys]);

  const startMigration = async () => {
    if (runLockRef.current || selectedKeys.length === 0) return;
    const session = getSupabaseSession();
    if (!session?.accessToken || !session.user.id) {
      setSummary({
        migrated: 0, skipped: 0, failed: 1, conflicts: 0, failedKey: null,
        error: "Sign in to the cloud account before migrating case studies.",
      });
      return;
    }
    runLockRef.current = true;
    pauseRequestedRef.current = false;
    setPausePending(false);
    setPaused(false);
    setRunning(true);
    setSummary(null);
    setCheckpointError(null);

    try {
      if (!(await isPortfolioCloudConfigured())) {
        setSummary({
          migrated: 0, skipped: 0, failed: 1, conflicts: 0, failedKey: null,
          error: "Cloud portfolio storage is not configured. No migration writes were attempted.",
        });
        return;
      }
      await withOwnerMigrationLock(session.user.id, async () => {
        const selected = new Set(selectedKeys);
        const entries: LegacyCaseStudyMigrationEntry[] = eligibleEntries.filter((entry) => selected.has(entry.key));
        const tokenProvider = async () => {
          const active = getSupabaseSession();
          return active?.accessToken && active.user.id === session.user.id
            ? active.accessToken
            : null;
        };
        const documents = new PortfolioDocumentsClient(tokenProvider);
        const metadata = new PortfolioMetadataClient(tokenProvider);
        const migrateOne = createLegacyCaseStudyMigrationHandler({
          db,
          items,
          ownerId: session.user.id,
          ownerName,
          dependencies: { documents, metadata },
        });
        let checkpoint: LegacyCaseStudyMigrationCheckpoint;
        try {
          checkpoint = readCheckpoint(session.user.id, validKeys);
        } catch (error) {
          setCheckpointError(error instanceof Error ? error.message : "The saved checkpoint is invalid.");
          throw new Error("Migration stopped because the saved checkpoint could not be validated.");
        }

        const result = await runLegacyCaseStudyMigration({
          entries,
          checkpoint,
          migrateOne,
          saveCheckpoint: async (next) => {
            // A checkpoint is written only after the adapter has fetched and verified the cloud document.
            window.localStorage.setItem(checkpointKey(session.user.id), JSON.stringify(next));
            setCheckpointCompleted(next.completedKeys.length);
            setCheckpointUpdatedAt(next.updatedAt);
          },
          shouldPause: () => pauseRequestedRef.current,
          onProgress: (value) => {
            setProgress({
              current: value.current,
              total: value.total,
              title: value.entry.title,
            });
          },
        });

        for (const outcome of result.outcomes) {
          if (outcome.status !== "migrated") continue;
          setDB((current) => {
            const localDoc = current.caseStudies?.[outcome.key];
            if (!localDoc) return current;
            return saveCaseStudy(current, {
              ...localDoc,
              cloudDocumentId: outcome.cloudDocumentId,
              cloudDocumentVersion: outcome.documentVersion,
            });
          });
        }

        const conflictStates = new Set([
          "cloud-newer", "local-newer", "ownership-mismatch",
          "ambiguous-existing-record",
        ]);
        const conflicts = result.failedState && conflictStates.has(result.failedState) ? 1 : 0;
        setSummary({
          migrated: result.outcomes.filter((outcome) => outcome.status === "migrated").length,
          skipped: result.outcomes.filter((outcome) => outcome.status === "skipped").length,
          failed: result.failedKey ? 1 : 0,
          conflicts,
          failedKey: result.failedKey,
          error: result.error,
        });
        if (result.paused) {
          setPaused(true);
          setPausePending(false);
        } else {
          setPaused(false);
        }
        setSelectedKeys((current) => current.filter((key) => !result.checkpoint.completedKeys.includes(key)));
      });
    } catch (error) {
      setSummary({
        migrated: 0,
        skipped: 0,
        failed: 1,
        conflicts: 0,
        failedKey: null,
        error: error instanceof Error ? error.message : "Migration could not start.",
      });
    } finally {
      runLockRef.current = false;
      setRunning(false);
      setPausePending(false);
    }
  };

  const selectAll = () => {
    setSelectedKeys(eligibleEntries.map((entry) => entry.key));
    setSummary(null);
  };
  const clearSelection = () => {
    setSelectedKeys([]);
    setSummary(null);
  };
  const toggleSelection = (entry: LegacyCaseStudyMigrationEntry, checked: boolean) => {
    if (entry.status !== "ready" || running) return;
    setSelectedKeys((current) => checked
      ? Array.from(new Set([...current, entry.key]))
      : current.filter((key) => key !== entry.key));
    setSummary(null);
  };

  if (!open) return null;

  const selectedCount = selectedKeys.filter((key) => eligibleEntries.some((entry) => entry.key === key)).length;
  const progressPercent = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.current / progress.total) * 100))
    : 0;

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-3 sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !running) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legacy-migration-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 id="legacy-migration-title" className="text-base font-semibold text-foreground">Legacy case study migration</h2>
            <p className="mt-1 text-xs text-muted-foreground">Review eligible records, select the items, then explicitly confirm cloud writes. Original local media is retained.</p>
          </div>
          <button type="button" onClick={onClose} disabled={running} aria-label="Close migration review" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-surface-2 disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 border-b border-border p-4 sm:grid-cols-5">
          {[
            { label: "Total", value: inventory.total },
            { label: "Ready", value: inventory.ready },
            { label: "Local media", value: inventory.localMedia },
            { label: "Missing source", value: inventory.missingSource },
            { label: "Already synced", value: inventory.alreadySynced },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-border bg-surface-2 px-3 py-2">
              <p className="text-[0.68rem] text-muted-foreground">{stat.label}</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{stat.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={selectAll} disabled={running || eligibleEntries.length === 0} className="min-h-8 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-surface-2 disabled:opacity-40">Select all eligible</button>
            <button type="button" onClick={clearSelection} disabled={running || selectedKeys.length === 0} className="min-h-8 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-surface-2 disabled:opacity-40">Clear selection</button>
          </div>
          <p className="text-xs tabular-nums text-muted-foreground">{selectedCount} selected / {eligibleEntries.length} eligible</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {inventory.entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">No saved legacy case studies found</p>
              <p className="mt-1 text-xs text-muted-foreground">New case studies can continue using the existing save and cloud-sync workflow.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {inventory.entries.map((entry) => {
                const selectable = entry.status === "ready";
                const checked = selectedKeys.includes(entry.key);
                return (
                  <article key={entry.key} className={cn("rounded-xl border px-3 py-3", checked ? "border-primary/50 bg-primary/5" : "border-border")}>
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!selectable || running}
                        onChange={(event) => toggleSelection(entry, event.target.checked)}
                        aria-label={"Select " + entry.title + " for migration"}
                        className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">{entry.title}</p>
                            <p className="mt-0.5 text-[0.68rem] text-muted-foreground">{entry.source === "studio" ? "Studio project" : "Work task"} · {entry.itemId}</p>
                          </div>
                          <span className={cn(
                            "rounded-full border px-2 py-1 text-[0.65rem] font-medium",
                            entry.status === "ready" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" :
                            entry.status === "already-synced" ? "border-border bg-surface-2 text-muted-foreground" :
                            "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                          )}>
                            {entry.status === "already-synced" ? "Already synced" : entry.status === "local-media" ? "Local media" : entry.status === "missing-source" ? "Missing source" : "Ready"}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">{entry.reason}</p>
                        <p className="mt-1 text-[0.68rem] tabular-nums text-muted-foreground">{entry.cloudMediaCount} cloud images · {entry.localMediaCount} local images</p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-border bg-surface-2 px-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-foreground">Migration checkpoint</p>
              <p className="text-xs tabular-nums text-muted-foreground">{checkpointCompleted} completed</p>
            </div>
            <p className="mt-1 text-[0.68rem] text-muted-foreground">Last verified checkpoint: {formatUpdatedAt(checkpointUpdatedAt)}</p>
            {checkpointError && <p role="alert" className="mt-2 text-xs text-destructive">{checkpointError}</p>}
          </div>

          {running && (
            <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 px-3 py-3" aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" /> {pausePending ? "Pausing after the current item…" : "Migrating case studies"}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">{progress?.current ?? 0}/{progress?.total ?? selectedCount}</p>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: progressPercent + "%" }} />
              </div>
              <p className="mt-2 truncate text-[0.68rem] text-muted-foreground">{progress?.title || "Preparing migration…"}</p>
            </div>
          )}

          {paused && !running && (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-xs text-foreground" role="status">
              Migration paused safely. Completed items are checkpointed; resume continues with the remaining selected items.
            </div>
          )}

          {summary && (
            <div className="mt-4 rounded-xl border border-border px-3 py-3" aria-live="polite">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                {summary.failed ? <CircleAlert className="h-4 w-4 text-amber-500" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                Migration summary
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Succeeded", value: summary.migrated },
                  { label: "Skipped", value: summary.skipped },
                  { label: "Failed", value: summary.failed },
                  { label: "Conflicts", value: summary.conflicts },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg bg-surface-2 px-2.5 py-2">
                    <p className="text-[0.65rem] text-muted-foreground">{item.label}</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{item.value}</p>
                  </div>
                ))}
              </div>
              {summary.error && <p role="alert" className="mt-3 text-xs text-destructive">{summary.error}</p>}
              {summary.failedKey && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKeys([summary.failedKey!]);
                    setSummary(null);
                    setConfirmOpen(true);
                  }}
                  disabled={running}
                  className="mt-3 inline-flex min-h-8 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-surface-2"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry failed item
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
          <p className="max-w-xl text-[0.68rem] text-muted-foreground">Only ready records can be selected. Local-media records require a separate upload and verification workflow.</p>
          <div className="flex flex-wrap items-center gap-2">
            {running ? (
              <button type="button" onClick={() => { pauseRequestedRef.current = true; setPausePending(true); }} disabled={pausePending} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-border px-3 text-xs font-semibold text-foreground hover:bg-surface-2 disabled:opacity-50">
                <Pause className="h-3.5 w-3.5" /> Pause
              </button>
            ) : paused ? (
              <button type="button" onClick={() => void startMigration()} disabled={selectedCount === 0} className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40">
                <Play className="h-3.5 w-3.5" /> Resume
              </button>
            ) : (
              <button type="button" onClick={() => setConfirmOpen(true)} disabled={selectedCount === 0 || Boolean(checkpointError)} className="min-h-9 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40">
                Migrate selected ({selectedCount})
              </button>
            )}
            <button type="button" onClick={onClose} disabled={running} className="min-h-9 rounded-xl border border-border px-3 text-xs font-medium text-foreground hover:bg-surface-2 disabled:opacity-40">Close</button>
          </div>
        </div>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4" role="presentation">
          <section ref={confirmDialogRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="confirm-legacy-migration" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl">
            <h3 id="confirm-legacy-migration" className="text-sm font-semibold text-foreground">Confirm cloud migration</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">You are about to migrate {selectedCount} selected case {selectedCount === 1 ? "study" : "studies"}. Each asset will be checked, each cloud document will be verified after saving, and a checkpoint will be written only after verification succeeds. Original local records and files will not be deleted.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-surface-2">Cancel</button>
              <button type="button" onClick={() => { setConfirmOpen(false); void startMigration(); }} className="min-h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90">Confirm and migrate</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
