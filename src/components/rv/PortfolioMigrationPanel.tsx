import { useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, CloudUpload, Database, FileSearch, Pause, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { DB } from "@/lib/domain/types";
import { formatBytes } from "@/lib/media-store";
import {
  inventoryLocalPortfolioMedia,
  migrateLocalPortfolioInventory,
  linkLocalPortfolioMigrationAsset,
  type LocalMigrationInventory,
  type LocalMigrationProgress,
  type LocalMigrationResult,
} from "@/lib/portfolio-local-migration";
import { isPortfolioCloudConfigured } from "@/lib/portfolio-upload";

export function PortfolioMigrationPanel({ db }: { db: DB }) {
  const [inventory, setInventory] = useState<LocalMigrationInventory | null>(null);
  const [scanning, setScanning] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [cloudReady, setCloudReady] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<LocalMigrationProgress | null>(null);
  const [result, setResult] = useState<LocalMigrationResult | null>(null);
  const controller = useRef<AbortController | null>(null);

  const studioMediaCount = useMemo(
    () => inventory?.items.filter((item) => item.source === "studio-media").length ?? 0,
    [inventory],
  );
  const portfolioStudioCount = useMemo(
    () => inventory?.items.filter((item) => item.source === "portfolio-studio").length ?? 0,
    [inventory],
  );

  const scan = async () => {
    setScanning(true);
    setResult(null);
    try {
      const [nextInventory, configured] = await Promise.all([
        inventoryLocalPortfolioMedia(db),
        isPortfolioCloudConfigured(),
      ]);
      setInventory(nextInventory);
      setCloudReady(configured);
      toast.success("Local media inventory completed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not scan local media.");
    } finally {
      setScanning(false);
    }
  };

  const startMigration = async () => {
    if (!inventory || migrating) return;
    const abortController = new AbortController();
    controller.current = abortController;
    setMigrating(true);
    setProgress(null);
    setResult(null);
    try {
      const summary = await migrateLocalPortfolioInventory(inventory, {
        signal: abortController.signal,
        onProgress: setProgress,
        onVerified: linkLocalPortfolioMigrationAsset,
      });
      setResult(summary);
      if (summary.failed === 0 && summary.metadataPending === 0) {
        toast.success("Local portfolio migration pass completed");
      } else {
        toast.warning("Migration paused with items requiring attention");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Portfolio migration failed.");
    } finally {
      controller.current = null;
      setMigrating(false);
    }
  };

  const stopMigration = () => controller.current?.abort();

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-border bg-muted p-2">
            <Database className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">Local Portfolio Migration</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Inventory and transfer existing browser-stored media into the private Cloud Library.
              Original IndexedDB records are never modified or deleted.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => void scan()} disabled={scanning || migrating}>
            <FileSearch className="mr-2 size-4" />
            {scanning ? "Scanning local storage…" : "Scan local media"}
          </button>
          {inventory && (
            <button type="button" className="btn btn-primary" onClick={() => void startMigration()} disabled={migrating || scanning || !cloudReady || inventory.items.length === 0}>
              <CloudUpload className="mr-2 size-4" />
              {migrating ? "Migrating…" : "Start / Resume migration"}
            </button>
          )}
          {migrating && (
            <button type="button" className="btn btn-secondary" onClick={stopMigration}>
              <Pause className="mr-2 size-4" /> Pause after current file
            </button>
          )}
        </div>
      </div>

      {inventory && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Files to migrate" value={String(inventory.items.length)} />
            <Metric label="Estimated size" value={formatBytes(inventory.totalBytes)} />
            <Metric label="Project & Work media" value={String(studioMediaCount)} />
            <Metric label="Deck Studio media" value={String(portfolioStudioCount)} />
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">Inventory report</h3>
              <span className="text-xs text-muted-foreground">{new Date(inventory.scannedAt).toLocaleString()}</span>
            </div>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <StatusLine label="IndexedDB enumeration" value={inventory.scanSupported ? "Supported" : "Not supported by this browser"} good={inventory.scanSupported} />
              <StatusLine label="Project / Work IndexedDB" value="Read-only scan" good />
              <StatusLine label="Portfolio Studio IndexedDB" value={inventory.studioSnapshotFound ? "Snapshot found" : "No snapshot found"} good={inventory.studioSnapshotFound} />
              <StatusLine label="Missing referenced media" value={String(inventory.missingMediaBlobIds.length)} good={inventory.missingMediaBlobIds.length === 0} />
              <StatusLine label="Unreadable media blobs" value={String(inventory.unreadableMediaBlobIds.length)} good={inventory.unreadableMediaBlobIds.length === 0} />
              <StatusLine label="Unreferenced media blobs" value={String(inventory.orphanMediaBlobIds.length)} good={inventory.orphanMediaBlobIds.length === 0} />
              <StatusLine label="Cloud storage" value={cloudReady ? "Connected" : "Not configured / sign-in required"} good={cloudReady === true} />
            </div>
            {(inventory.orphanMediaBlobIds.length > 0 || inventory.missingMediaBlobIds.length > 0 || inventory.unreadableMediaBlobIds.length > 0) && (
              <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
                Some source records need review. Orphaned blobs are reported but deliberately excluded from automatic migration; missing or unreadable references are not silently skipped.
              </p>
            )}
          </div>
        </>
      )}

      {progress && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{progress.item.name}</p>
              <p className="text-xs text-muted-foreground">{progress.index} of {progress.total} · {progress.stage}</p>
            </div>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{progress.upload?.percent ?? (progress.stage === "verified" ? 100 : 0)}%</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: (progress.upload?.percent ?? (progress.stage === "verified" ? 100 : 0)) + "%" }} />
          </div>
          {progress.upload && <p className="mt-2 text-xs text-muted-foreground">{formatBytes(progress.upload.loaded)} / {formatBytes(progress.upload.total)}</p>}
        </div>
      )}

      {result && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <h3 className="text-sm font-semibold">Migration pass result</h3>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="Verified / reused" value={String(result.verified)} />
            <Metric label="Already complete" value={String(result.skipped)} />
            <Metric label="Failed" value={String(result.failed)} />
            <Metric label="Metadata pending" value={String(result.metadataPending)} />
          </div>
          {result.stopped && <p className="mt-3 text-xs text-muted-foreground">Paused safely. Start again to resume from saved checkpoints.</p>}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-muted/30 p-4">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Uploads are sequential and resumable across reloads. Multipart checkpoints store completed part ETags and SHA-256 checksums; completed parts are re-hashed from the original local source before they are reused. The original is re-read from browser storage, so no re-selection is needed while that source remains available.
            Full-file SHA-256 deduplication is limited to files up to 32 MB to avoid large memory copies. Migration checkpoints are stored separately from the source databases. No cleanup or deletion operation is included.
          </p>
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function StatusLine({ label, value, good }: { label: string; value: string; good: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 text-right text-xs font-medium">
        {good ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <AlertCircle className="size-3.5 text-amber-600" />}
        {value}
      </span>
    </div>
  );
}
