import { ownerHeaders } from "@/lib/api-auth";
import { ledgerRepository, type RepositorySyncAdapter } from "@/lib/repository";
import { savePreRestoreSnapshot, type DB } from "@/lib/store";

const R2_SYNC_ENABLED_KEY = "rv-r2-sync-enabled-v1";
const R2_SYNC_REV_KEY = "rv-r2-sync-rev-v1";

export interface R2SyncServerStatus {
  configured: boolean;
  hasOwnerToken: boolean;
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
  | "error";

export interface R2SyncState {
  phase: R2SyncPhase;
  lastSyncedAt: string | null;
  cloudUpdatedAt: string | null;
  lastError: string | null;
}

let state: R2SyncState = {
  phase: "idle",
  lastSyncedAt: null,
  cloudUpdatedAt: null,
  lastError: null,
};
const listeners = new Set<() => void>();

function updateState(patch: Partial<R2SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

export function getR2SyncState(): R2SyncState {
  return state;
}

export function subscribeR2SyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isR2SyncEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(R2_SYNC_ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setR2SyncEnabled(enabled: boolean): void {
  if (typeof window !== "undefined") {
    try {
      if (enabled) window.localStorage.setItem(R2_SYNC_ENABLED_KEY, "1");
      else window.localStorage.removeItem(R2_SYNC_ENABLED_KEY);
    } catch {
      /* ignore storage errors */
    }
  }
  ledgerRepository.setSyncAdapter(enabled ? createR2RepositoryAdapter() : null);
}

function getStoredCloudRev(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(R2_SYNC_REV_KEY);
  } catch {
    return null;
  }
}

function setStoredCloudRev(updatedAt: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (updatedAt) window.localStorage.setItem(R2_SYNC_REV_KEY, updatedAt);
    else window.localStorage.removeItem(R2_SYNC_REV_KEY);
  } catch {
    /* ignore */
  }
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
      bucket: "",
      objectKey: "",
    };
  }
  return {
    configured: Boolean(data.configured),
    hasOwnerToken: Boolean(data.hasOwnerToken),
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
  updateState({ cloudUpdatedAt: data.updatedAt, lastError: null });
  return {
    exists: Boolean(data.exists),
    schemaVersion: data.schemaVersion ?? null,
    updatedAt: data.updatedAt ?? null,
    counts: data.counts ?? null,
  };
}

export async function pushSnapshotToR2(
  snapshot: DB,
  options?: { force?: boolean },
): Promise<{ syncedAt: string }> {
  updateState({ phase: "syncing", lastError: null });
  const expectedUpdatedAt = options?.force ? undefined : getStoredCloudRev();
  const res = await fetch("/api/cloud-sync", {
    method: "POST",
    headers: ownerHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({
      action: "push",
      snapshot,
      schemaVersion: snapshot.schemaVersion ?? 5,
      ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
      ...(options?.force ? { force: true } : {}),
    }),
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
      lastError: data.error ?? "Cloud conflict detected.",
    });
    throw new Error(data.error ?? "Another device pushed newer data.");
  }

  if (!res.ok || !data?.ok) {
    const msg = data?.error ?? `Cloud push failed (HTTP ${res.status})`;
    updateState({ phase: "error", lastError: msg });
    throw new Error(msg);
  }

  const syncedAt = data.syncedAt ?? data.updatedAt ?? new Date().toISOString();
  setStoredCloudRev(syncedAt);
  updateState({
    phase: "synced",
    lastSyncedAt: syncedAt,
    cloudUpdatedAt: syncedAt,
    lastError: null,
  });
  return { syncedAt };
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

  const updatedAt = data.updatedAt ?? new Date().toISOString();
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
