import { useEffect, useState, useSyncExternalStore } from "react";
import { Cloud, CloudOff, Download, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { Btn, Glass } from "@/components/rv/ui";
import { getOwnerToken, setOwnerToken } from "@/lib/api-auth";
import {
  fetchR2SyncServerStatus,
  getR2SyncState,
  inspectR2CloudSnapshot,
  isR2SyncEnabled,
  pullR2AndReplaceLocal,
  pushSnapshotToR2,
  setR2SyncEnabled,
  subscribeR2SyncState,
  type R2CloudSnapshotStatus,
  type R2SyncServerStatus,
} from "@/lib/r2-sync-adapter";
import { getDB } from "@/lib/store";
import { cn } from "@/lib/utils";

export function R2CloudSyncCard({ hidden = false }: { hidden?: boolean }) {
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
  const [busy, setBusy] = useState<null | "inspect" | "push" | "pull">(null);

  useEffect(() => {
    void fetchR2SyncServerStatus().then(setServerStatus);
  }, []);

  const handleSavePasscode = () => {
    setOwnerToken(passcodeDraft);
    toast.success(
      passcodeDraft.trim()
        ? "Studio Sync Passcode saved on this device"
        : "Studio Sync Passcode cleared",
    );
  };

  const handleToggleAutoSync = () => {
    const next = !enabled;
    if (next && !getOwnerToken()) {
      setOwnerToken(passcodeDraft);
    }
    setR2SyncEnabled(next);
    setEnabled(next);
    toast.success(
      next
        ? "Cloudflare R2 auto-sync enabled on this device"
        : "Cloudflare R2 auto-sync paused",
    );
  };

  const handleInspect = async () => {
    setBusy("inspect");
    try {
      const info = await inspectR2CloudSnapshot();
      setCloudInfo(info);
      toast.success(
        info.exists
          ? "Cloudflare R2 snapshot verified"
          : "Connected to R2 — no snapshot uploaded yet",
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
      const res = await pushSnapshotToR2(getDB(), { force });
      toast.success(`Synced to Cloudflare R2 (${new Date(res.syncedAt).toLocaleTimeString()})`);
      void inspectR2CloudSnapshot().then(setCloudInfo).catch(() => null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Push to R2 failed");
    } finally {
      setBusy(null);
    }
  };

  const handlePull = async () => {
    setBusy("pull");
    try {
      const res = await pullR2AndReplaceLocal();
      if (!res.restored) {
        toast.info("No cloud snapshot found in Cloudflare R2 yet.");
      } else {
        toast.success("Pulled latest studio data from Cloudflare R2");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pull from R2 failed");
    } finally {
      setBusy(null);
    }
  };

  const ready = Boolean(serverStatus?.configured && serverStatus?.hasOwnerToken);

  return (
    <Glass
      className={cn(
        "mb-4 min-w-0 border-accent-red/25",
        hidden && "hidden",
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-accent-red/35 bg-accent-red/12 text-accent-red">
            {ready ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-bold">
              Cloudflare R2 Direct Sync
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              Sync across desktop &amp; mobile with zero Supabase dependency ($0 free tier)
            </p>
          </div>
        </div>
        <span
          className={cn(
            "font-num shrink-0 rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold",
            ready
              ? "border-positive/35 bg-positive/12 text-positive"
              : "border-warning/35 bg-warning/12 text-warning",
          )}
        >
          {ready ? `R2 Ready · ${serverStatus?.bucket}` : "Setup Required"}
        </span>
      </div>

      {!ready && (
        <div className="mb-3 rounded-xl border border-border bg-surface-2/50 p-3 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">
            One-time server setup (Cloudflare Worker / .env):
          </p>
          <p className="mt-1 font-mono text-[0.7rem] leading-relaxed">
            R2_ACCOUNT_ID · R2_ACCESS_KEY_ID · R2_SECRET_ACCESS_KEY ·
            R2_BUCKET_NAME · OWNER_API_TOKEN
          </p>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-accent-red" />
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
            onClick={handleSavePasscode}
            className="h-10 shrink-0 px-4 text-xs"
          >
            Save Passcode
          </Btn>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface-2/40 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              Auto-Sync this device
            </p>
            <p className="text-[0.7rem] text-muted-foreground">
              {syncState.lastSyncedAt
                ? `Last synced ${new Date(syncState.lastSyncedAt).toLocaleString()}`
                : "Automatically push ledger updates to Cloudflare R2"}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={handleToggleAutoSync}
            className={cn(
              "ios-tap relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors",
              enabled
                ? "border-accent-red bg-accent-red"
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

        {syncState.lastError && (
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
            {busy === "push" ? "Pushing…" : "Push to R2"}
          </Btn>
          <Btn
            type="button"
            disabled={busy !== null}
            onClick={() => void handlePull()}
            className="text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            {busy === "pull" ? "Pulling…" : "Pull from R2"}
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
          {syncState.phase === "conflict" && (
            <Btn
              type="button"
              variant="danger"
              disabled={busy !== null}
              onClick={() => void handlePush(true)}
              className="text-xs"
            >
              Force Push Overwrite
            </Btn>
          )}
        </div>
      </div>
    </Glass>
  );
}
