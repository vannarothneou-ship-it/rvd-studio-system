import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSupabaseRepositoryAdapter,
  getCloudSyncState,
  getStoredCloudRevision,
  reconcileWithCloud,
  setStoredCloudRevision,
  setSupabaseSession,
  signInSupabase,
  type SupabaseSession,
} from "./supabase-adapter";
import { ledgerRepository } from "./repository";
import { getDB, type DB } from "./store";

const DEMO_USER_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeSession(accessToken = "token-1"): SupabaseSession {
  return {
    accessToken,
    refreshToken: "",
    expiresIn: 3600,
    user: { id: DEMO_USER_ID, email: "vannaroth.neou@gmail.com" },
  };
}

describe("supabase-adapter cross-device sync", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setSupabaseSession(null);
    ledgerRepository.setSyncAdapter(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setSupabaseSession(null);
    ledgerRepository.setSyncAdapter(null);
  });

  it("sends credentials: same-origin on signInSupabase so HttpOnly refresh cookies persist on mobile", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          session: {
            accessToken: "fresh-jwt",
            expiresIn: 3600,
            user: { id: DEMO_USER_ID, email: "vannaroth.neou@gmail.com" },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const res = await signInSupabase("vannaroth.neou@gmail.com", "secret123");
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0]!;
    expect(init?.credentials).toBe("same-origin");
  });

  it("persists cloud revision across adapter restarts and avoids false 409 conflicts", async () => {
    const db = getDB();
    setSupabaseSession(makeSession("jwt-1"));

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            syncedAt: "2026-12-15T10:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            syncedAt: "2026-12-15T10:05:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    // First session pushes initial snapshot
    const adapter1 = createSupabaseRepositoryAdapter();
    await adapter1.pushSnapshot(db);
    expect(getStoredCloudRevision(DEMO_USER_ID)).toBe("2026-12-15T10:00:00Z");

    // Simulate reload / iPhone app restart with fresh adapter instance
    const adapter2 = createSupabaseRepositoryAdapter();
    await adapter2.pushSnapshot(db);

    const secondBody = JSON.parse(
      String(fetchSpy.mock.calls[1]?.[1]?.body ?? "{}"),
    ) as { expectedUpdatedAt?: string | null };
    expect(secondBody.expectedUpdatedAt).toBe("2026-12-15T10:00:00Z");
    expect(getStoredCloudRevision(DEMO_USER_ID)).toBe("2026-12-15T10:05:00Z");
  });

  it("automatically refreshes an expired JWT on 401 and retries pullSnapshot once", async () => {
    const remoteDb = getDB();
    setSupabaseSession(makeSession("expired-jwt"));

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      // 1st pull fails with 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, error: "Expired JWT" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      )
      // restoreSession succeeds via HttpOnly refresh cookie
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            session: {
              accessToken: "refreshed-jwt",
              expiresIn: 3600,
              user: { id: DEMO_USER_ID, email: "vannaroth.neou@gmail.com" },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      // retried pull succeeds with refreshed JWT
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            snapshot: remoteDb,
            updatedAt: "2026-12-15T11:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const adapter = createSupabaseRepositoryAdapter();
    const pulled = await adapter.pullSnapshot();
    expect(pulled).not.toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const retryHeaders = fetchSpy.mock.calls[2]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(retryHeaders["authorization"]).toBe("Bearer refreshed-jwt");
    expect(getStoredCloudRevision(DEMO_USER_ID)).toBe("2026-12-15T11:00:00Z");
  });

  it("reconcileWithCloud auto-pulls newer remote snapshot when local queue is clean", async () => {
    const baseDb = getDB();
    const remoteDb: DB = {
      ...baseDb,
      settings: { ...baseDb.settings, ownerName: "Synced From Desktop" },
    };
    setSupabaseSession(makeSession("valid-jwt"));
    setStoredCloudRevision(DEMO_USER_ID, "2026-12-15T09:00:00Z");

    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(0);
    const pullSpy = vi
      .spyOn(ledgerRepository, "pullFromCloud")
      .mockResolvedValue(remoteDb);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          exists: true,
          schemaVersion: 8,
          updatedAt: "2026-12-15T12:00:00Z",
          counts: { clients: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const onPulled = vi.fn();
    const result = await reconcileWithCloud({ onPulled });
    expect(result.action).toBe("pulled");
    expect(pullSpy).toHaveBeenCalledTimes(1);
    expect(onPulled).toHaveBeenCalledWith(remoteDb);
    expect(getStoredCloudRevision(DEMO_USER_ID)).toBe("2026-12-15T12:00:00Z");
    expect(getCloudSyncState().phase).toBe("synced");
  });

  it("reconcileWithCloud flags conflict safely when both devices changed independently", async () => {
    setSupabaseSession(makeSession("valid-jwt"));
    setStoredCloudRevision(DEMO_USER_ID, "2026-12-15T09:00:00Z");

    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(2);
    const flushSpy = vi.spyOn(ledgerRepository, "flushSyncQueue");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          exists: true,
          schemaVersion: 8,
          updatedAt: "2026-12-15T12:30:00Z",
          counts: { clients: 3 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await reconcileWithCloud();
    expect(result.action).toBe("conflict");
    expect(flushSpy).not.toHaveBeenCalled();
    expect(getCloudSyncState().phase).toBe("conflict");
  });
});
