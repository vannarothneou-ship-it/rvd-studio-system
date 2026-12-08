import type { RepositorySyncAdapter } from "@/lib/repository";
import type { DB } from "@/lib/store";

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
  storageBucket: string;
  hasServiceRole: boolean;
}

/**
 * Memory-only session store: JWT tokens never touch localStorage or sessionStorage.
 */
let activeSession: SupabaseSession | null = null;
const sessionListeners = new Set<(session: SupabaseSession | null) => void>();

function notifySession() {
  sessionListeners.forEach((listener) => listener(activeSession));
}

export function getSupabaseSession(): SupabaseSession | null {
  return activeSession;
}

export function setSupabaseSession(session: SupabaseSession | null) {
  activeSession = session;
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
    const res = await fetch("/api/supabase", { method: "GET" });
    const data = (await res.json()) as Partial<SupabaseServerStatus>;
    return {
      configured: Boolean(data.configured),
      storageBucket: data.storageBucket || "rothvan-attachments",
      hasServiceRole: Boolean(data.hasServiceRole),
    };
  } catch {
    return {
      configured: false,
      storageBucket: "rothvan-attachments",
      hasServiceRole: false,
    };
  }
}

export async function restoreSupabaseSession(): Promise<SupabaseSession | null> {
  try {
    const res = await fetch("/api/supabase", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ action: "restoreSession" }),
    });
    const data = (await res.json()) as { ok?: boolean; session?: Omit<SupabaseSession, "refreshToken"> | null };
    if (!res.ok || !data.ok || !data.session?.accessToken || !data.session.user?.id) {
      setSupabaseSession(null);
      return null;
    }
    const session: SupabaseSession = { ...data.session, refreshToken: "" };
    setSupabaseSession(session);
    return session;
  } catch {
    return null;
  }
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
      body: JSON.stringify({ action: "signIn", email, password }),
    });
    const data = (await res.json()) as {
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
      body: JSON.stringify({ action: "signUp", email, password }),
    });
    const data = (await res.json()) as {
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

export function createSupabaseRepositoryAdapter(
  getSession: () => SupabaseSession | null = getSupabaseSession,
): RepositorySyncAdapter {
  let lastSeenUpdatedAt: string | null = null;
  return {
    id: "supabase",
    async pushSnapshot(snapshot: DB): Promise<{ syncedAt: string }> {
      const session = getSession();
      if (!session?.accessToken) {
        throw new Error("Sign in to Cloud Sync before pushing changes.");
      }
      const res = await fetch("/api/supabase", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify({
          action: "pushSnapshot",
          schemaVersion: snapshot.schemaVersion ?? 5,
          snapshot,
          expectedUpdatedAt: lastSeenUpdatedAt,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        syncedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.syncedAt) {
        if (res.status === 409) lastSeenUpdatedAt = null;
        throw new Error(data.error || "Failed to push snapshot to Supabase.");
      }
      lastSeenUpdatedAt = data.syncedAt;
      return { syncedAt: data.syncedAt };
    },
    async pullSnapshot(): Promise<DB | null> {
      const session = getSession();
      if (!session?.accessToken) {
        throw new Error("Sign in to Cloud Sync before pulling changes.");
      }
      const res = await fetch("/api/supabase", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify({ action: "pullSnapshot" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        snapshot?: DB | null;
        updatedAt?: string | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to pull snapshot from Supabase.");
      }
      lastSeenUpdatedAt = data.updatedAt ?? null;
      return data.snapshot ?? null;
    },
  };
}

export async function inspectCloudSnapshot(): Promise<CloudSnapshotStatus> {
  const session = getSupabaseSession();
  if (!session?.accessToken) {
    throw new Error("Sign in to Cloud Sync before inspecting the cloud snapshot.");
  }
  const res = await fetch("/api/supabase", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${session.accessToken}`,
    },
    body: JSON.stringify({ action: "inspectSnapshot" }),
  });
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
