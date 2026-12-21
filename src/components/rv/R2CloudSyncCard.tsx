import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  Download,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Btn, Glass } from "@/components/rv/ui";
import { getOwnerToken, setOwnerToken } from "@/lib/api-auth";
import { LEDGER_QUERY_KEYS } from "@/lib/ledger-queries";
import {
  fetchR2SyncServerStatus,
  forcePullSnapshotFromR2,
  forcePushSnapshotToR2,
  getR2SyncState,
  inspectR2CloudSnapshot,
  isR2SyncEnabled,
  pullR2AndReplaceLocal,
  pushSnapshotToR2,
  reconcileWithR2,
  setR2SyncEnabled,
  subscribeR2SyncEnabled,
  subscribeR2SyncState,
  type R2CloudSnapshotStatus,
  type R2SyncServerStatus,
} from "@/lib/r2-sync-adapter";
import { getDB } from "@/lib/store";
import { cn } from "@/lib/utils";

export function R2CloudSyncCard({ hidden = false }: { hidden?: boolean }) {
  const queryClient = useQueryClient();
  const syncState = useSyncExternalStore(
    subscribeR2SyncState,
    getR2SyncState,
    getR2SyncState,
  );
  const [serverStatus, setServerStatus] = useState<R2SyncServerStatus | null>(
    null,
  );
  const [passcodeDraft, setPasscodeDraft] = useState(() => getOwnerToken());
  const [enabled, setEnabled] = useState(() => isR2SyncEnabled());
  const [cloudInfo, setCloudInfo] = useState<R2CloudSnapshotStatus | null>(
    null,
  );
  const [busy, setBusy] = useState<null | "inspect" | "push" | "pull" | "auth">(
    null,
  );

  useEffect(() => {
    void fetchR2SyncServerStatus().then(setServerStatus);
    return subscribeR2SyncEnabled(setEnabled);
  }, []);

  const invalidateLedgerQueries = async () => {
    await queryClient.invalidateQueries({
      queryKey: LEDGER_QUERY_KEYS.root,
    });
  };

  const handleSavePasscode = async () => {
    const trimmed = passcodeDraft.trim();
    setOwnerToken(trimmed);
    if (!trimmed) {
      setCloudInfo(null);
      toast.info("Studio Sync Passcode cleared from this device");
      return;
    }

    if (serverStatus?.configured && serverStatus?.hasOwnerToken) {
      setBusy("auth");
      try {
        const info = await inspectR2CloudSnapshot();
        setCloudInfo(info);
        toast.success(
          info.exists
            ? "Passcode verified — Cloudflare snapshot found"
            : "Passcode verified — ready to sync",
        );
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Passcode could not be verified with Cloudflare",
        );
        return;
      } finally {
        setBusy(null);
      }
    } else {
      toast.success("Studio Sync Passcode saved on this device");
    }

    if (enabled) {
      const res = await reconcileWithR2({
        onPulled: () => {
          void invalidateLedgerQueries();
        },
      });
      if (res.cloudStatus) setCloudInfo(res.cloudStatus);
      if (res.action === "pulled") {
        await invalidateLedgerQueries();
        toast.success("Pulled latest studio data from Cloudflare");
      } else if (res.action === "pushed") {
        toast.success("Uploaded studio data to Cloudflare");
      } else if (res.action === "conflict") {
        toast.warning("Cloud conflict found — choose which copy to keep below");
      }
    }
  };

  const handleToggleAutoSync = async () => {
    const next = !enabled;
    if (next) {
      const trimmed = passcodeDraft.trim();
      if (trimmed && trimmed !== getOwnerToken()) {
        setOwnerToken(trimmed);
      }
      if (!getOwnerToken().trim()) {
        setR2SyncEnabled(true);
        setEnabled(true);
        toast.warning(
          "Auto-sync enabled — enter and save your Studio Sync Passcode above to start syncing.",
        );
        return;
      }
    }
    setR2SyncEnabled(next);
    setEnabled(next);
    if (next) {
      toast.success("Cloudflare auto-sync enabled on this device");
      const res = await reconcileWithR2({
        onPulled: () => {
          void invalidateLedgerQueries();
        },
      });
      if (res.cloudStatus) setCloudInfo(res.cloudStatus);
      if (res.action === "pulled") {
        await invalidateLedgerQueries();
        toast.success("Pulled latest studio data from Cloudflare");
      } else if (res.action === "pushed") {
        toast.success("Uploaded studio data to Cloudflare");
      } else if (res.action === "conflict") {
        toast.warning("Cloud conflict found — choose which copy to keep below");
      }
    } else {
      toast.info("Cloudflare auto-sync paused on this device");
    }
  };

  const handleInspect = async () => {
    setBusy("inspect");
    try {
      const info = await inspectR2CloudSnapshot();
      setCloudInfo(info);
      toast.success(
        info.exists
          ? "Cloudflare snapshot verified"
          : "Connected to Cloudflare — no snapshot uploaded yet",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cloud check failed");
    } finally {
      setBusy(null);
    }
  };

  const handlePush = async (force = false) => {
    setBusy("push");
    try {
      const res = force
        ? await forcePushSnapshotToR2()
        : await pushSnapshotToR2(getDB());
      toast.success(
        `Synced to Cloudflare (${new Date(res.syncedAt).toLocaleTimeString()})`,
      );
      void inspectR2CloudSnapshot().then(setCloudInfo).catch(() => null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Push to Cloudflare failed",
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePull = async (force = false) => {
    setBusy("pull");
    try {
      const res = force
        ? await forcePullSnapshotFromR2()
        : await pullR2AndReplaceLocal();
      if (!res.restored) {
        toast.info("No cloud snapshot found in Cloudflare yet.");
      } else {
        await invalidateLedgerQueries();
        void inspectR2CloudSnapshot().then(setCloudInfo).catch(() => null);
        toast.success("Pulled latest studio data from Cloudflare");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Pull from Cloudflare failed",
      );
    } finally {
      setBusy(null);
    }
  };

  const ready = Boolean(serverStatus?.configured && serverStatus?.hasOwnerToken);
  const backendLabel =
    serverStatus?.backendKind === "kv"
      ? "KV Ready"
      : serverStatus?.backendKind === "binding"
        ? "R2 Binding Ready"
        : serverStatus?.backendKind === "s3"
          ? "R2 Ready"
          : "Cloudflare Ready";

  const statusText =
    syncState.phase === "syncing"
      ? "Syncing…"
      : syncState.phase === "conflict"
        ? "Conflict"
        : syncState.phase === "offline"
          ? "Offline"
          : syncState.phase === "error"
            ? "Sync Error"
            : syncState.lastSyncedAt
              ? `Synced ${new Date(syncState.lastSyncedAt).toLocaleString()}`
              : "Auto-syncs on edit, focus, reconnect, and every 30s";

  return (
    <div id="cloud-sync" className={cn("scroll-mt-20", hidden && "hidden")}>
      <Glass className="mb-4 min-w-0 border-primary/25">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/12 text-primary">
              {ready ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold">
                Cloudflare Auto-Sync (KV / R2)
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                Zero-click sync across desktop &amp; mobile powered by Cloudflare Workers
              </p>
            </div>
          </div>
          <span
            className={cn(
              "font-num shrink-0 rounded-lg border px-2.5 py-0.5 text-[0.7rem] font-semibold",
              ready
                ? syncState.phase === "conflict"
                  ? "border-warning/35 bg-warning/12 text-warning"
                  : syncState.phase === "error"
                    ? "border-destructive/35 bg-destructive/12 text-destructive"
                    : "border-positive/35 bg-positive/12 text-positive"
                : "border-warning/35 bg-warning/12 text-warning",
            )}
          >
            {ready ? `${backendLabel}${serverStatus?.bucket ? ` · ${serverStatus.bucket}` : ""}` : "Setup Required"}
          </span>
        </div>

        {!ready && (
          <div className="mb-3 rounded-xl border border-border bg-surface-2/50 p-3 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">
              One-time Cloudflare server setup:
            </p>
            <p className="mt-1 font-mono text-[0.7rem] leading-relaxed">
              Workers KV/R2 binding: STUDIO_SYNC_KV (or STUDIO_SYNC_BUCKET) + OWNER_API_TOKEN secret
            </p>
            <p className="mt-0.5 font-mono text-[0.7rem] leading-relaxed">
              S3 R2 fallback: R2_ACCOUNT_ID · R2_ACCESS_KEY_ID · R2_SECRET_ACCESS_KEY · R2_BUCKET_NAME · OWNER_API_TOKEN
            </p>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="min-w-0 flex-1">
              <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Studio Sync Passcode (matches OWNER_API_TOKEN)
              </span>
              <input
                type="password"
                value={passcodeDraft}
                onChange={(e) => setPasscodeDraft(e.target.value)}
                placeholder="Enter your studio sync passcode…"
                className="field h-10 text-base sm:text-xs"
              />
            </label>
            <Btn
              type="button"
              disabled={busy !== null}
              onClick={() => void handleSavePasscode()}
              className="h-10 shrink-0 px-4 text-xs"
            >
              {busy === "auth" ? "Verifying…" : "Save Passcode"}
            </Btn>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface-2/40 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground">
                Auto-Sync this device
              </p>
              <p
                className={cn(
                  "text-[0.7rem]",
                  syncState.phase === "conflict"
                    ? "text-warning"
                    : syncState.phase === "error"
                      ? "text-destructive"
                      : "text-muted-foreground",
                )}
              >
                {statusText}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Enable Cloudflare auto-sync"
              onClick={() => void handleToggleAutoSync()}
              className={cn(
                "ios-tap relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors",
                enabled
                  ? "border-primary bg-primary"
                  : "border-border bg-muted",
              )}
            >
              <span
                className={cn(
                  "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
                  enabled ? "translate-x-6" : "translate-x-1",
                )}
              />
            </button>
          </div>

          {syncState.phase === "conflict" && (
            <div className="space-y-2.5 rounded-xl border border-warning/45 bg-warning/10 p-3.5 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div>
                  <p className="font-semibold text-foreground">
                    Both this device and Cloudflare have different changes
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    No data was overwritten. Pulling saves an automatic local undo backup first.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handlePull(true)}
                  className="min-h-[40px] text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Use Cloud Data (Pull)
                </Btn>
                <Btn
                  type="button"
                  variant="danger"
                  disabled={busy !== null}
                  onClick={() => void handlePush(true)}
                  className="min-h-[40px] text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Keep This Device (Push)
                </Btn>
              </div>
            </div>
          )}

          {syncState.lastError && syncState.phase !== "conflict" && (
            <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {syncState.lastError}
            </p>
          )}

          {cloudInfo?.exists && (
            <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Cloud snapshot:</span>{" "}
              {cloudInfo.updatedAt
                ? new Date(cloudInfo.updatedAt).toLocaleString()
                : "Available"}
              {cloudInfo.counts && (
                <span className="font-num ml-2">
                  ({cloudInfo.counts["clients"] ?? 0} clients ·{" "}
                  {cloudInfo.counts["projects"] ?? 0} projects ·{" "}
                  {cloudInfo.counts["invoices"] ?? 0} docs)
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Btn
              type="button"
              variant="gold"
              disabled={busy !== null}
              onClick={() => void handlePush(false)}
              className="text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy === "push" ? "Pushing…" : "Push Now"}
            </Btn>
            <Btn
              type="button"
              disabled={busy !== null}
              onClick={() => void handlePull(false)}
              className="text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              {busy === "pull" ? "Pulling…" : "Pull Latest"}
            </Btn>
            <Btn
              type="button"
              disabled={busy !== null}
              onClick={() => void handleInspect()}
              className="text-xs"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", busy === "inspect" && "animate-spin")}
              />
              Check Cloud
            </Btn>
          </div>
        </div>
      </Glass>
    </div>
  );
}
