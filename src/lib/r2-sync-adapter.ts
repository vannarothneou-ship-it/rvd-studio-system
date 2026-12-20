import { getOwnerToken, ownerHeaders } from "@/lib/api-auth";
import { ledgerRepository, type RepositorySyncAdapter } from "@/lib/repository";
import { getDB, savePreRestoreSnapshot, type DB } from "@/lib/store";
import { computeSnapshotDelta } from "@/lib/sync-delta";

const R2_SYNC_ENABLED_KEY = "rv-r2-sync-enabled-v1";
const R2_SYNC_REV_KEY = "rv-r2-sync-rev-v1";
const R2_SYNC_LAST_SYNC_KEY = "rv-r2-sync-last-sync-v1";

export interface R2SyncServerStatus {
  configured: boolean;
  hasOwnerToken: boolean;
  backendKind: "kv" | "binding" | "s3" | null;
  bucket: string;
  objectKey: string;
}

export interface R2CloudSnapshotStatus {
  exists: boolean;
  schemaVersion: number | null;
  updatedAt: string | null;
  counts: Record<string, number> | null;
}

export type R2SyncPhase =
  | "idle"
  | "syncing"
  | "synced"
  | "conflict"
  | "offline"
  | "error";

export interface R2SyncState {
  phase: R2SyncPhase;
  lastSyncedAt: string | null;
  cloudUpdatedAt: string | null;
  lastError: string | null;
  lastSyncMode?: "delta" | "full" | null;
  lastSyncBytes?: number | null;
}

export interface R2ReconcileResult {
  action:
    | "noop"
    | "pulled"
    | "pushed"
    | "conflict"
    | "offline"
    | "unauthenticated"
    | "disabled"
    | "error";
  syncedAt: string | null;
  cloudStatus?: R2CloudSnapshotStatus;
  error?: string;
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* ignore storage errors */
  }
}

let state: R2SyncState = {
  phase: "idle",
  lastSyncedAt: readStorage(R2_SYNC_LAST_SYNC_KEY),
  cloudUpdatedAt: readStorage(R2_SYNC_REV_KEY),
  lastError: null,
};

const listeners = new Set<() => void>();
const enabledListeners = new Set<(enabled: boolean) => void>();
let inFlightReconcile: Promise<R2ReconcileResult> | null = null;
let lastSyncedSnapshot: DB | null = null;

function cloneSnapshot(snapshot: DB): DB {
  if (typeof structuredClone === "function") {
    return structuredClone(snapshot);
  }
  return JSON.parse(JSON.stringify(snapshot)) as DB;
}

function updateState(patch: Partial<R2SyncState>) {
  state = { ...state, ...patch };
  if (patch.lastSyncedAt !== undefined) {
    writeStorage(R2_SYNC_LAST_SYNC_KEY, state.lastSyncedAt);
  }
  listeners.forEach((fn) => fn());
}

export function getR2SyncState(): R2SyncState {
  return state;
}

export function subscribeR2SyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function subscribeR2SyncEnabled(
  listener: (enabled: boolean) => void,
): () => void {
  enabledListeners.add(listener);
  return () => enabledListeners.delete(listener);
}

export function isR2SyncEnabled(): boolean {
  return readStorage(R2_SYNC_ENABLED_KEY) === "1";
}

export function setR2SyncEnabled(enabled: boolean): void {
  writeStorage(R2_SYNC_ENABLED_KEY, enabled ? "1" : null);
  ledgerRepository.setSyncAdapter(enabled ? createR2RepositoryAdapter() : null);
  enabledListeners.forEach((fn) => fn(enabled));
}

function getStoredCloudRev(): string | null {
  return readStorage(R2_SYNC_REV_KEY);
}

function setStoredCloudRev(updatedAt: string | null): void {
  writeStorage(R2_SYNC_REV_KEY, updatedAt);
}

export async function fetchR2SyncServerStatus(): Promise<R2SyncServerStatus> {
  const res = await fetch("/api/cloud-sync", { method: "GET" });
  const data = (await res.json().catch(() => null)) as
    | (R2SyncServerStatus & { ok?: boolean })
    | null;
  if (!res.ok || !data) {
    return {
      configured: false,
      hasOwnerToken: false,
      backendKind: null,
      bucket: "",
      objectKey: "",
    };
  }
  return {
    configured: Boolean(data.configured),
    hasOwnerToken: Boolean(data.hasOwnerToken),
    backendKind:
      data.backendKind === "kv" ||
      data.backendKind === "binding" ||
      data.backendKind === "s3"
        ? data.backendKind
        : null,
    bucket: data.bucket ?? "",
    objectKey: data.objectKey ?? "",
  };
}

export async function inspectR2CloudSnapshot(): Promise<R2CloudSnapshotStatus> {
  const res = await fetch("/api/cloud-sync", {
    method: "POST",
    headers: ownerHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ action: "inspect" }),
  });
  const data = (await res.json().catch(() => null)) as
    | (R2CloudSnapshotStatus & { ok?: boolean; error?: string })
    | null;
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error ?? `Cloud check failed (HTTP ${res.status})`);
  }
  updateState({ cloudUpdatedAt: data.updatedAt ?? null, lastError: null });
  return {
    exists: Boolean(data.exists),
    schemaVersion: data.schemaVersion ?? null,
    updatedAt: data.updatedAt ?? null,
    counts: data.counts ?? null,
  };
}

export async function pushSnapshotToR2(
  snapshot: DB,
  options?: { force?: boolean; expectedUpdatedAt?: string | null },
): Promise<{ syncedAt: string; mode?: "delta" | "full"; bytes?: number }> {
  updateState({ phase: "syncing", lastError: null });
  const expectedUpdatedAt = options?.force
    ? undefined
    : options?.expectedUpdatedAt !== undefined
      ? options.expectedUpdatedAt
      : getStoredCloudRev();

  const fullBodyStr = JSON.stringify({
    action: "push",
    snapshot,
    schemaVersion: snapshot.schemaVersion ?? 5,
    ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
    ...(options?.force ? { force: true } : {}),
  });

  // Attempt compact record-level delta upload when we have a baseline and revision
  if (!options?.force && lastSyncedSnapshot && expectedUpdatedAt) {
    const delta = computeSnapshotDelta(
      lastSyncedSnapshot as unknown as Record<string, unknown>,
      snapshot as unknown as Record<string, unknown>,
    );
    if (!delta.hasChanges) {
      const unchangedAt = state.lastSyncedAt ?? expectedUpdatedAt;
      updateState({
        phase: "synced",
        lastSyncedAt: unchangedAt,
        cloudUpdatedAt: expectedUpdatedAt,
        lastError: null,
        lastSyncMode: "delta",
        lastSyncBytes: 0,
      });
      return { syncedAt: unchangedAt, mode: "delta", bytes: 0 };
    }

    const deltaBodyStr = JSON.stringify({
      action: "delta",
      delta: { entries: delta.entries, changedKeys: delta.changedKeys },
      schemaVersion: snapshot.schemaVersion ?? 5,
      expectedUpdatedAt,
    });

    if (deltaBodyStr.length < fullBodyStr.length) {
      const deltaRes = await fetch("/api/cloud-sync", {
        method: "POST",
        headers: ownerHeaders({ "content-type": "application/json" }),
        body: deltaBodyStr,
      });
      const deltaData = (await deltaRes.json().catch(() => null)) as {
        ok?: boolean;
        syncedAt?: string;
        updatedAt?: string;
        conflict?: boolean;
        needsFullPush?: boolean;
        cloudUpdatedAt?: string;
        error?: string;
      } | null;

      if (deltaRes.status === 409 && deltaData?.conflict) {
        updateState({
          phase: "conflict",
          cloudUpdatedAt: deltaData.cloudUpdatedAt ?? null,
          lastError:
            deltaData.error ??
            "Cloud snapshot changed on another device. Pull latest or overwrite cloud.",
        });
        throw new Error(deltaData.error ?? "Another device pushed newer data.");
      }

      if (deltaRes.ok && deltaData?.ok) {
        const syncedAt =
          deltaData.syncedAt ?? deltaData.updatedAt ?? new Date().toISOString();
        lastSyncedSnapshot = cloneSnapshot(snapshot);
        setStoredCloudRev(syncedAt);
        updateState({
          phase: "synced",
          lastSyncedAt: syncedAt,
          cloudUpdatedAt: syncedAt,
          lastError: null,
          lastSyncMode: "delta",
          lastSyncBytes: deltaBodyStr.length,
        });
        return { syncedAt, mode: "delta", bytes: deltaBodyStr.length };
      }

      // If cloud snapshot was cleared or missing, seamlessly fall through to full push
      if (!(deltaRes.status === 404 && deltaData?.needsFullPush)) {
        const msg =
          deltaData?.error ?? `Cloud delta push failed (HTTP ${deltaRes.status})`;
        updateState({ phase: "error", lastError: msg });
        throw new Error(msg);
      }
    }
  }

  const res = await fetch("/api/cloud-sync", {
    method: "POST",
    headers: ownerHeaders({ "content-type": "application/json" }),
    body: fullBodyStr,
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    syncedAt?: string;
    updatedAt?: string;
    conflict?: boolean;
    cloudUpdatedAt?: string;
    error?: string;
  } | null;

  if (res.status === 409 && data?.conflict) {
    updateState({
      phase: "conflict",
      cloudUpdatedAt: data.cloudUpdatedAt ?? null,
      lastError:
        data.error ??
        "Cloud snapshot changed on another device. Pull latest or overwrite cloud.",
    });
    throw new Error(data.error ?? "Another device pushed newer data.");
  }

  if (!res.ok || !data?.ok) {
    const msg = data?.error ?? `Cloud push failed (HTTP ${res.status})`;
    updateState({ phase: "error", lastError: msg });
    throw new Error(msg);
  }

  const syncedAt = data.syncedAt ?? data.updatedAt ?? new Date().toISOString();
  lastSyncedSnapshot = cloneSnapshot(snapshot);
  setStoredCloudRev(syncedAt);
  updateState({
    phase: "synced",
    lastSyncedAt: syncedAt,
    cloudUpdatedAt: syncedAt,
    lastError: null,
    lastSyncMode: "full",
    lastSyncBytes: fullBodyStr.length,
  });
  return { syncedAt, mode: "full", bytes: fullBodyStr.length };
}

export async function pullSnapshotFromR2(): Promise<{
  snapshot: DB | null;
  updatedAt: string | null;
}> {
  updateState({ phase: "syncing", lastError: null });
  const res = await fetch("/api/cloud-sync", {
    method: "POST",
    headers: ownerHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ action: "pull" }),
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    exists?: boolean;
    snapshot?: DB | null;
    updatedAt?: string | null;
    error?: string;
  } | null;

  if (!res.ok || !data?.ok) {
    const msg = data?.error ?? `Cloud pull failed (HTTP ${res.status})`;
    updateState({ phase: "error", lastError: msg });
    throw new Error(msg);
  }

  if (!data.exists || !data.snapshot) {
    updateState({ phase: "idle", cloudUpdatedAt: null, lastError: null });
    return { snapshot: null, updatedAt: null };
  }

  const updatedAt = data.updatedAt ?? "1970-01-01T00:00:00.000Z";
  lastSyncedSnapshot = cloneSnapshot(data.snapshot);
  setStoredCloudRev(updatedAt);
  updateState({
    phase: "synced",
    lastSyncedAt: new Date().toISOString(),
    cloudUpdatedAt: updatedAt,
    lastError: null,
  });
  return { snapshot: data.snapshot, updatedAt };
}

export async function pullR2AndReplaceLocal(): Promise<{
  updatedAt: string | null;
  restored: boolean;
}> {
  const prevAdapter = ledgerRepository.getSyncAdapter();
  savePreRestoreSnapshot();
  ledgerRepository.setSyncAdapter(createR2RepositoryAdapter());
  try {
    const pulled = await ledgerRepository.pullFromCloud();
    if (pulled) {
      await ledgerRepository.clearSyncedQueueItems();
    }
    return {
      updatedAt: getR2SyncState().cloudUpdatedAt,
      restored: Boolean(pulled),
    };
  } finally {
    if (!isR2SyncEnabled()) {
      ledgerRepository.setSyncAdapter(prevAdapter);
    }
  }
}

export async function forcePushSnapshotToR2(): Promise<{ syncedAt: string }> {
  const res = await pushSnapshotToR2(getDB(), { force: true });
  await ledgerRepository.clearSyncedQueueItems();
  return res;
}

export async function forcePullSnapshotFromR2(): Promise<{
  updatedAt: string | null;
  restored: boolean;
}> {
  return pullR2AndReplaceLocal();
}

export async function reconcileWithR2(options?: {
  onPulled?: (db: DB) => void;
}): Promise<R2ReconcileResult> {
  if (inFlightReconcile) return inFlightReconcile;
  inFlightReconcile = (async (): Promise<R2ReconcileResult> => {
    if (!isR2SyncEnabled()) {
      return { action: "disabled", syncedAt: null };
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      updateState({ phase: "offline", lastError: null });
      return { action: "offline", syncedAt: null };
    }
    if (!getOwnerToken().trim()) {
      updateState({
        phase: "error",
        lastError: "Enter your Studio Sync Passcode to enable Cloudflare auto-sync.",
      });
      return {
        action: "unauthenticated",
        syncedAt: null,
        error: "Missing Studio Sync Passcode.",
      };
    }

    if (ledgerRepository.getSyncAdapter()?.id !== "cloudflare-r2") {
      ledgerRepository.setSyncAdapter(createR2RepositoryAdapter());
    }

    updateState({ phase: "syncing", lastError: null });

    try {
      const cloud = await inspectR2CloudSnapshot();
      const pendingCount = await ledgerRepository.getPendingSyncCount();
      const storedRev = getStoredCloudRev();

      if (!cloud.exists) {
        setStoredCloudRev(null);
        const { syncedAt } = await pushSnapshotToR2(getDB(), {
          expectedUpdatedAt: null,
        });
        await ledgerRepository.clearSyncedQueueItems();
        return { action: "pushed", syncedAt, cloudStatus: cloud };
      }

      if (pendingCount === 0) {
        if (cloud.updatedAt && cloud.updatedAt !== storedRev) {
          savePreRestoreSnapshot();
          const pulled = await ledgerRepository.pullFromCloud();
          if (pulled) {
            options?.onPulled?.(pulled);
            setStoredCloudRev(cloud.updatedAt);
            const nowIso = new Date().toISOString();
            updateState({
              phase: "synced",
              lastSyncedAt: nowIso,
              cloudUpdatedAt: cloud.updatedAt,
              lastError: null,
            });
            return { action: "pulled", syncedAt: nowIso, cloudStatus: cloud };
          }
        }
        updateState({
          phase: "synced",
          lastSyncedAt: state.lastSyncedAt ?? cloud.updatedAt,
          cloudUpdatedAt: cloud.updatedAt,
          lastError: null,
        });
        return { action: "noop", syncedAt: cloud.updatedAt, cloudStatus: cloud };
      }

      if (storedRev && cloud.updatedAt === storedRev) {
        const res = await ledgerRepository.flushSyncQueue();
        if (res.error) {
          const isConflict =
            getR2SyncState().phase === "conflict" ||
            res.error.toLowerCase().includes("conflict") ||
            res.error.toLowerCase().includes("another device");
          updateState({
            phase: isConflict ? "conflict" : "error",
            lastError: res.error,
          });
          return {
            action: isConflict ? "conflict" : "error",
            syncedAt: null,
            cloudStatus: cloud,
            error: res.error,
          };
        }
        await ledgerRepository.clearSyncedQueueItems();
        const syncedAt = res.syncedAt ?? new Date().toISOString();
        updateState({
          phase: "synced",
          lastSyncedAt: syncedAt,
          cloudUpdatedAt: syncedAt,
          lastError: null,
        });
        return { action: "pushed", syncedAt, cloudStatus: cloud };
      }

      updateState({
        phase: "conflict",
        cloudUpdatedAt: cloud.updatedAt,
        lastError:
          "Cloudflare has a different snapshot than this device. Choose Use Cloud Data (Pull) or Keep This Device (Push).",
      });
      return { action: "conflict", syncedAt: null, cloudStatus: cloud };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Cloudflare auto-sync failed.";
      updateState({ phase: "error", lastError: msg });
      return { action: "error", syncedAt: null, error: msg };
    }
  })().finally(() => {
    inFlightReconcile = null;
  });
  return inFlightReconcile;
}

export function createR2RepositoryAdapter(): RepositorySyncAdapter {
  return {
    id: "cloudflare-r2",
    pushSnapshot: (snapshot: DB) => pushSnapshotToR2(snapshot),
    pullSnapshot: async () => {
      const { snapshot } = await pullSnapshotFromR2();
      return snapshot;
    },
  };
}

export function __resetR2SyncStateForTest() {
  state = {
    phase: "idle",
    lastSyncedAt: readStorage(R2_SYNC_LAST_SYNC_KEY),
    cloudUpdatedAt: readStorage(R2_SYNC_REV_KEY),
    lastError: null,
  };
  inFlightReconcile = null;
  lastSyncedSnapshot = null;
}
