import type { RepositorySyncAdapter } from "@/lib/repository";
import { ledgerRepository } from "@/lib/repository";
import { savePreRestoreSnapshot, type DB } from "@/lib/store";

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: {
    id: string;
    email: string | null;
  };
}

export interface CloudSnapshotStatus {
  exists: boolean;
  schemaVersion: number | null;
  updatedAt: string | null;
  counts: Record<string, number> | null;
}

export interface SupabaseServerStatus {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  storageBucket: string;
  hasServiceRole: boolean;
}

export type CloudSyncPhase =
  | "idle"
  | "syncing"
  | "synced"
  | "conflict"
  | "offline"
  | "error";

export interface CloudSyncState {
  phase: CloudSyncPhase;
  lastSyncedAt: string | null;
  cloudUpdatedAt: string | null;
  lastError: string | null;
}

const CLOUD_REV_STORAGE_PREFIX = "rv-cloud-rev-v1:";
const CLOUD_LAST_SYNC_KEY = "rv-cloud-last-sync-v1";

function readPersistedLastSync(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CLOUD_LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

function writePersistedLastSync(ts: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (ts) window.localStorage.setItem(CLOUD_LAST_SYNC_KEY, ts);
    else window.localStorage.removeItem(CLOUD_LAST_SYNC_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Memory-only session store: JWT tokens never touch localStorage or sessionStorage.
 */
let activeSession: SupabaseSession | null = null;
const sessionListeners = new Set<(session: SupabaseSession | null) => void>();

let syncState: CloudSyncState = {
  phase: "idle",
  lastSyncedAt: readPersistedLastSync(),
  cloudUpdatedAt: null,
  lastError: null,
};
const syncStateListeners = new Set<() => void>();
let inFlightRestore: Promise<SupabaseSession | null> | null = null;
let inFlightReconcile: Promise<CloudReconcileResult> | null = null;

function notifySession() {
  sessionListeners.forEach((listener) => listener(activeSession));
}

function setCloudSyncState(patch: Partial<CloudSyncState>) {
  syncState = { ...syncState, ...patch };
  if (patch.lastSyncedAt !== undefined) {
    writePersistedLastSync(syncState.lastSyncedAt);
  }
  syncStateListeners.forEach((listener) => listener());
}

export function getCloudSyncState(): CloudSyncState {
  return syncState;
}

export function subscribeCloudSyncState(listener: () => void): () => void {
  syncStateListeners.add(listener);
  return () => syncStateListeners.delete(listener);
}

export function getStoredCloudRevision(userId: string): string | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    return window.localStorage.getItem(`${CLOUD_REV_STORAGE_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function setStoredCloudRevision(
  userId: string,
  updatedAt: string | null,
): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    const key = `${CLOUD_REV_STORAGE_PREFIX}${userId}`;
    if (updatedAt) {
      window.localStorage.setItem(key, updatedAt);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    /* ignore storage quota errors */
  }
}

export function getSupabaseSession(): SupabaseSession | null {
  return activeSession;
}

export function setSupabaseSession(session: SupabaseSession | null) {
  activeSession = session;
  if (!session) {
    setCloudSyncState({
      phase: "idle",
      lastError: null,
    });
  }
  notifySession();
}

export function subscribeSupabaseSession(
  listener: (session: SupabaseSession | null) => void,
): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

export async function fetchSupabaseServerStatus(): Promise<SupabaseServerStatus> {
  try {
    const res = await fetch("/api/supabase", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await res.json()) as Partial<SupabaseServerStatus>;
    return {
      configured: Boolean(data.configured),
      hasUrl: Boolean(data.hasUrl),
      hasAnonKey: Boolean(data.hasAnonKey),
      storageBucket: data.storageBucket || "rothvan-attachments",
      hasServiceRole: Boolean(data.hasServiceRole),
    };
  } catch {
    return {
      configured: false,
      hasUrl: false,
      hasAnonKey: false,
      storageBucket: "rothvan-attachments",
      hasServiceRole: false,
    };
  }
}

export async function restoreSupabaseSession(): Promise<SupabaseSession | null> {
  if (inFlightRestore) return inFlightRestore;
  inFlightRestore = (async () => {
    try {
      const res = await fetch("/api/supabase", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "restoreSession" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        session?: Omit<SupabaseSession, "refreshToken"> | null;
      };
      if (
        !res.ok ||
        !data.ok ||
        !data.session?.accessToken ||
        !data.session.user?.id
      ) {
        setSupabaseSession(null);
        return null;
      }
      const session: SupabaseSession = { ...data.session, refreshToken: "" };
      setSupabaseSession(session);
      return session;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightRestore = null;
  });
  return inFlightRestore;
}

export async function signInSupabase(
  email: string,
  password: string,
): Promise<
  { ok: true; session: SupabaseSession } | { ok: false; error: string }
> {
  try {
    const res = await fetch("/api/supabase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ action: "signIn", email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      session?: SupabaseSession;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.session) {
      return { ok: false, error: data.error || "Sign-in failed." };
    }
    const session: SupabaseSession = { ...data.session, refreshToken: "" };
    setSupabaseSession(session);
    return { ok: true, session };
  } catch {
    return { ok: false, error: "Network error reaching /api/supabase." };
  }
}

export async function signUpSupabase(
  email: string,
  password: string,
): Promise<
  | {
      ok: true;
      needsEmailConfirmation: boolean;
      session: SupabaseSession | null;
    }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch("/api/supabase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ action: "signUp", email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      needsEmailConfirmation?: boolean;
      session?: SupabaseSession | null;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || "Sign-up failed." };
    }
    const session = data.session ? { ...data.session, refreshToken: "" } : null;
    if (session) setSupabaseSession(session);
    return {
      ok: true,
      needsEmailConfirmation: Boolean(data.needsEmailConfirmation),
      session,
    };
  } catch {
    return { ok: false, error: "Network error reaching /api/supabase." };
  }
}

export async function signOutSupabase(): Promise<void> {
  const token = activeSession?.accessToken;
  setSupabaseSession(null);
  try {
    await fetch("/api/supabase", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      credentials: "same-origin",
      body: JSON.stringify({ action: "signOut" }),
    });
  } catch {
    /* local memory session already cleared */
  }
}

/**
 * Executes an authenticated `/api/supabase` request and automatically rotates
 * an expired 1-hour access token once via the HttpOnly refresh cookie on 401.
 */
async function fetchAuthedSupabase(
  payload: Record<string, unknown>,
  getSession: () => SupabaseSession | null = getSupabaseSession,
): Promise<{ res: Response; session: SupabaseSession }> {
  let session = getSession();
  if (!session?.accessToken) {
    session = await restoreSupabaseSession();
  }
  if (!session?.accessToken) {
    throw new Error("Sign in to Cloud Sync before syncing changes.");
  }

  const send = (accessToken: string) =>
    fetch("/api/supabase", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
      },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });

  let res = await send(session.accessToken);
  if (res.status === 401) {
    const refreshed = await restoreSupabaseSession();
    if (refreshed?.accessToken) {
      session = refreshed;
      res = await send(refreshed.accessToken);
    }
  }
  return { res, session };
}

export function createSupabaseRepositoryAdapter(
  getSession: () => SupabaseSession | null = getSupabaseSession,
): RepositorySyncAdapter {
  let inMemoryRevision: string | null = null;

  const readRevision = (userId: string) =>
    inMemoryRevision ?? getStoredCloudRevision(userId);
  const writeRevision = (userId: string, updatedAt: string | null) => {
    inMemoryRevision = updatedAt;
    setStoredCloudRevision(userId, updatedAt);
  };

  return {
    id: "supabase",
    async pushSnapshot(snapshot: DB): Promise<{ syncedAt: string }> {
      const currentSession = getSession() ?? (await restoreSupabaseSession());
      if (!currentSession?.accessToken) {
        throw new Error("Sign in to Cloud Sync before pushing changes.");
      }
      const expectedUpdatedAt = readRevision(currentSession.user.id);
      const { res, session } = await fetchAuthedSupabase(
        {
          action: "pushSnapshot",
          schemaVersion: snapshot.schemaVersion ?? 5,
          snapshot,
          expectedUpdatedAt,
        },
        () => currentSession,
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        syncedAt?: string;
        conflict?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.syncedAt) {
        if (res.status === 409 || data.conflict) {
          setCloudSyncState({
            phase: "conflict",
            lastError:
              data.error ||
              "Cloud snapshot changed on another device. Pull latest or overwrite cloud.",
          });
        }
        throw new Error(data.error || "Failed to push snapshot to Supabase.");
      }
      writeRevision(session.user.id, data.syncedAt);
      setCloudSyncState({
        phase: "synced",
        lastSyncedAt: data.syncedAt,
        cloudUpdatedAt: data.syncedAt,
        lastError: null,
      });
      return { syncedAt: data.syncedAt };
    },
    async pullSnapshot(): Promise<DB | null> {
      const { res, session } = await fetchAuthedSupabase(
        { action: "pullSnapshot" },
        getSession,
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        snapshot?: DB | null;
        updatedAt?: string | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to pull snapshot from Supabase.");
      }
      writeRevision(session.user.id, data.updatedAt ?? null);
      setCloudSyncState({
        phase: "synced",
        lastSyncedAt: new Date().toISOString(),
        cloudUpdatedAt: data.updatedAt ?? null,
        lastError: null,
      });
      return data.snapshot ?? null;
    },
  };
}

export async function inspectCloudSnapshot(): Promise<CloudSnapshotStatus> {
  const { res } = await fetchAuthedSupabase({ action: "inspectSnapshot" });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    exists?: boolean;
    schemaVersion?: number | null;
    updatedAt?: string | null;
    counts?: Record<string, number> | null;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "Could not inspect cloud snapshot.");
  }
  return {
    exists: Boolean(data.exists),
    schemaVersion: data.schemaVersion ?? null,
    updatedAt: data.updatedAt ?? null,
    counts: data.counts ?? null,
  };
}

export interface CloudReconcileResult {
  action: "noop" | "pulled" | "pushed" | "conflict" | "offline" | "unauthenticated" | "error";
  syncedAt: string | null;
  cloudStatus?: CloudSnapshotStatus;
  error?: string;
}

/**
 * Smart bidirectional cross-device sync:
 * - Pulls automatically when cloud has a newer revision and this device has no unsynced local edits.
 * - Pushes automatically when this device has pending edits and cloud hasn't diverged.
 * - Flags a safe non-destructive conflict if both devices changed independently.
 */
export async function reconcileWithCloud(options?: {
  onPulled?: (db: DB) => void;
}): Promise<CloudReconcileResult> {
  if (inFlightReconcile) return inFlightReconcile;
  inFlightReconcile = (async (): Promise<CloudReconcileResult> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setCloudSyncState({ phase: "offline", lastError: null });
      return { action: "offline", syncedAt: null };
    }

    const session = getSupabaseSession() ?? (await restoreSupabaseSession());
    if (!session) {
      return { action: "unauthenticated", syncedAt: null };
    }

    if (!ledgerRepository.getSyncAdapter()) {
      ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
    }

    setCloudSyncState({ phase: "syncing", lastError: null });

    try {
      const cloud = await inspectCloudSnapshot();
      const pendingCount = await ledgerRepository.getPendingSyncCount();
      const storedRev = getStoredCloudRevision(session.user.id);

      // 1. First-time cloud initialization when no remote snapshot exists yet
      if (!cloud.exists) {
        setStoredCloudRevision(session.user.id, null);
        const res = await ledgerRepository.flushSyncQueue();
        if (res.error) {
          setCloudSyncState({ phase: "error", lastError: res.error });
          return { action: "error", syncedAt: null, cloudStatus: cloud, error: res.error };
        }
        await ledgerRepository.clearSyncedQueueItems();
        setCloudSyncState({
          phase: "synced",
          lastSyncedAt: res.syncedAt,
          cloudUpdatedAt: res.syncedAt,
          lastError: null,
        });
        return { action: "pushed", syncedAt: res.syncedAt, cloudStatus: cloud };
      }

      // 2. Clean local state (no unsynced local mutations): auto-pull if cloud changed
      if (pendingCount === 0) {
        if (cloud.updatedAt && cloud.updatedAt !== storedRev) {
          savePreRestoreSnapshot();
          const pulled = await ledgerRepository.pullFromCloud();
          if (pulled) {
            options?.onPulled?.(pulled);
            setStoredCloudRevision(session.user.id, cloud.updatedAt);
            const nowIso = new Date().toISOString();
            setCloudSyncState({
              phase: "synced",
              lastSyncedAt: nowIso,
              cloudUpdatedAt: cloud.updatedAt,
              lastError: null,
            });
            return { action: "pulled", syncedAt: nowIso, cloudStatus: cloud };
          }
        }
        setCloudSyncState({
          phase: "synced",
          lastSyncedAt: syncState.lastSyncedAt ?? cloud.updatedAt,
          cloudUpdatedAt: cloud.updatedAt,
          lastError: null,
        });
        return { action: "noop", syncedAt: cloud.updatedAt, cloudStatus: cloud };
      }

      // 3. Local has pending edits: safe conflict check before pushing
      if (!storedRev || (cloud.updatedAt && cloud.updatedAt !== storedRev)) {
        const msg =
          "Another device updated your cloud data. Choose Pull Cloud or Push This Device in Settings.";
        setCloudSyncState({
          phase: "conflict",
          cloudUpdatedAt: cloud.updatedAt,
          lastError: msg,
        });
        return { action: "conflict", syncedAt: null, cloudStatus: cloud, error: msg };
      }

      // 4. Fast-forward push
      const res = await ledgerRepository.flushSyncQueue();
      if (res.error) {
        const isConflict = /changed since your last sync/i.test(res.error);
        setCloudSyncState({
          phase: isConflict ? "conflict" : "error",
          cloudUpdatedAt: cloud.updatedAt,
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
      setCloudSyncState({
        phase: "synced",
        lastSyncedAt: res.syncedAt,
        cloudUpdatedAt: res.syncedAt,
        lastError: null,
      });
      return { action: "pushed", syncedAt: res.syncedAt, cloudStatus: cloud };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Cloud sync failed.";
      setCloudSyncState({ phase: "error", lastError: msg });
      return { action: "error", syncedAt: null, error: msg };
    }
  })().finally(() => {
    inFlightReconcile = null;
  });

  return inFlightReconcile;
}

/**
 * Explicit conflict override: aligns revision to current cloud timestamp and
 * pushes this device's snapshot cleanly.
 */
export async function forcePushSnapshotToCloud(): Promise<{
  syncedAt: string;
}> {
  const session = getSupabaseSession() ?? (await restoreSupabaseSession());
  if (!session) {
    throw new Error("Sign in to Cloud Sync before pushing changes.");
  }
  const cloud = await inspectCloudSnapshot();
  setStoredCloudRevision(session.user.id, cloud.updatedAt);
  // Recreate adapter so in-memory revision picks up updated stored revision
  ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
  const res = await ledgerRepository.flushSyncQueue();
  if (res.error || !res.syncedAt) {
    throw new Error(res.error || "Failed to push snapshot to cloud.");
  }
  await ledgerRepository.clearSyncedQueueItems();
  return { syncedAt: res.syncedAt };
}

/**
 * Explicit conflict override: discards pending local sync queue markers and
 * pulls the latest cloud snapshot safely (saving a pre-restore undo snapshot).
 */
export async function forcePullSnapshotFromCloud(): Promise<DB | null> {
  const session = getSupabaseSession() ?? (await restoreSupabaseSession());
  if (!session) {
    throw new Error("Sign in to Cloud Sync before pulling changes.");
  }
  savePreRestoreSnapshot();
  const pending = await ledgerRepository.getSyncQueue();
  const activeIds = pending
    .filter(
      (i) =>
        i.status === "pending" ||
        i.status === "failed" ||
        i.status === "syncing",
    )
    .map((i) => i.id);
  if (activeIds.length > 0) {
    await ledgerRepository.database.syncQueue.bulkDelete(activeIds);
  }
  if (!ledgerRepository.getSyncAdapter()) {
    ledgerRepository.setSyncAdapter(createSupabaseRepositoryAdapter());
  }
  return ledgerRepository.pullFromCloud();
}

