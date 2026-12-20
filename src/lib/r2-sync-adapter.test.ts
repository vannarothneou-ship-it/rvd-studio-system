import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setOwnerToken } from "@/lib/api-auth";
import { ledgerRepository } from "@/lib/repository";
import { emptyDB, type DB } from "@/lib/store";
import {
  __resetR2SyncStateForTest,
  getR2SyncState,
  isR2SyncEnabled,
  pushSnapshotToR2,
  reconcileWithR2,
  setR2SyncEnabled,
  subscribeR2SyncEnabled,
} from "./r2-sync-adapter";

function makeSnapshot(clientName: string): DB {
  const db = emptyDB();
  db.clients = [
    {
      id: "c-1",
      code: "CL-001",
      name: clientName,
      type: "Brand",
      industry: "Design",
      contact: clientName,
      email: "",
      telegram: "",
      phone: "",
      source: "Referral",
      status: "Active",
      notes: "",
    },
  ];
  return db;
}

describe("reconcileWithR2 (Cloudflare automated sync)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetR2SyncStateForTest();
    vi.restoreAllMocks();
    vi.spyOn(ledgerRepository, "clearSyncedQueueItems").mockResolvedValue(0);
    vi.spyOn(ledgerRepository, "pullFromCloud").mockResolvedValue(null);
    vi.spyOn(ledgerRepository, "flushSyncQueue").mockResolvedValue({
      flushed: 1,
      failed: 0,
      syncedAt: "2026-12-19T10:00:00.000Z",
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setR2SyncEnabled(false);
    window.localStorage.clear();
    __resetR2SyncStateForTest();
  });

  it("notifies subscribers when Cloudflare auto-sync is toggled", () => {
    const listener = vi.fn();
    const unsub = subscribeR2SyncEnabled(listener);
    setR2SyncEnabled(true);
    expect(isR2SyncEnabled()).toBe(true);
    expect(listener).toHaveBeenCalledWith(true);
    setR2SyncEnabled(false);
    expect(listener).toHaveBeenCalledWith(false);
    unsub();
  });

  it("returns unauthenticated when enabled without a Studio Sync Passcode", async () => {
    setR2SyncEnabled(true);
    const res = await reconcileWithR2();
    expect(res.action).toBe("unauthenticated");
    expect(getR2SyncState().phase).toBe("error");
  });

  it("auto-initializes an empty Cloudflare store with expectedUpdatedAt: null", async () => {
    setOwnerToken("studio-pass");
    setR2SyncEnabled(true);
    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(0);

    const calls: Array<{ action: string; expectedUpdatedAt?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          action: string;
          expectedUpdatedAt?: unknown;
        };
        calls.push(body);
        if (body.action === "inspect") {
          return new Response(
            JSON.stringify({
              ok: true,
              exists: false,
              schemaVersion: null,
              updatedAt: null,
              counts: null,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            syncedAt: "2026-12-19T08:00:00.000Z",
            updatedAt: "2026-12-19T08:00:00.000Z",
          }),
          { status: 200 },
        );
      }),
    );

    const res = await reconcileWithR2();
    expect(res.action).toBe("pushed");
    expect(
      calls.some((c) => c.action === "push" && c.expectedUpdatedAt === null),
    ).toBe(true);
    expect(getR2SyncState().phase).toBe("synced");
    expect(window.localStorage.getItem("rv-r2-sync-rev-v1")).toBe(
      "2026-12-19T08:00:00.000Z",
    );
  });

  it("auto-pulls on a fresh device when pendingCount is 0 and cloud has newer data", async () => {
    setOwnerToken("studio-pass");
    setR2SyncEnabled(true);
    const pulledDb = makeSnapshot("Cloud Client");
    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(0);
    vi.spyOn(ledgerRepository, "pullFromCloud").mockResolvedValue(pulledDb);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              exists: true,
              schemaVersion: 5,
              updatedAt: "2026-12-19T09:00:00.000Z",
              counts: { clients: 1 },
            }),
            { status: 200 },
          ),
      ),
    );

    const onPulled = vi.fn();
    const res = await reconcileWithR2({ onPulled });
    expect(res.action).toBe("pulled");
    expect(onPulled).toHaveBeenCalledWith(pulledDb);
    expect(window.localStorage.getItem("rv-r2-sync-rev-v1")).toBe(
      "2026-12-19T09:00:00.000Z",
    );
  });

  it("auto-pushes when pendingCount > 0 and cloud revision still matches local rev", async () => {
    setOwnerToken("studio-pass");
    window.localStorage.setItem(
      "rv-r2-sync-rev-v1",
      "2026-12-19T09:00:00.000Z",
    );
    __resetR2SyncStateForTest();
    setR2SyncEnabled(true);
    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(2);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              exists: true,
              schemaVersion: 5,
              updatedAt: "2026-12-19T09:00:00.000Z",
              counts: { clients: 1 },
            }),
            { status: 200 },
          ),
      ),
    );

    const res = await reconcileWithR2();
    expect(res.action).toBe("pushed");
    expect(ledgerRepository.flushSyncQueue).toHaveBeenCalledTimes(1);
    expect(ledgerRepository.clearSyncedQueueItems).toHaveBeenCalledTimes(1);
  });

  it("flags a safe non-destructive conflict when both local and cloud changed", async () => {
    setOwnerToken("studio-pass");
    window.localStorage.setItem(
      "rv-r2-sync-rev-v1",
      "2026-12-19T08:00:00.000Z",
    );
    __resetR2SyncStateForTest();
    setR2SyncEnabled(true);
    vi.spyOn(ledgerRepository, "getPendingSyncCount").mockResolvedValue(1);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              exists: true,
              schemaVersion: 5,
              updatedAt: "2026-12-19T09:30:00.000Z",
              counts: { clients: 2 },
            }),
            { status: 200 },
          ),
      ),
    );

    const res = await reconcileWithR2();
    expect(res.action).toBe("conflict");
    expect(getR2SyncState().phase).toBe("conflict");
    expect(ledgerRepository.flushSyncQueue).not.toHaveBeenCalled();
    expect(ledgerRepository.pullFromCloud).not.toHaveBeenCalled();
  });

  it("sends delta payloads after baseline push, skips no-ops, and falls back to full push on 404", async () => {
    setOwnerToken("studio-pass");
    const actions: string[] = [];
    let forceDelta404 = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          action: string;
        };
        actions.push(body.action);
        if (body.action === "delta" && forceDelta404) {
          return new Response(
            JSON.stringify({ ok: false, needsFullPush: true }),
            { status: 404 },
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            mode: body.action === "delta" ? "delta" : "full",
            syncedAt: `2026-12-19T10:0${actions.length}:00.000Z`,
            updatedAt: `2026-12-19T10:0${actions.length}:00.000Z`,
          }),
          { status: 200 },
        );
      }),
    );

    const base = makeSnapshot("Initial Client");
    // 1. First push has no baseline -> full push
    const first = await pushSnapshotToR2(base, { expectedUpdatedAt: null });
    expect(first.mode).toBe("full");
    expect(actions).toEqual(["push"]);

    // 2. Identical push -> zero network upload no-op
    const noop = await pushSnapshotToR2(base);
    expect(noop.mode).toBe("delta");
    expect(noop.bytes).toBe(0);
    expect(actions).toEqual(["push"]);

    // 3. Single field edit -> compact delta push
    const updated = makeSnapshot("Renamed Client");
    const delta = await pushSnapshotToR2(updated);
    expect(delta.mode).toBe("delta");
    expect((delta.bytes ?? 0) > 0).toBe(true);
    expect(actions).toEqual(["push", "delta"]);

    // 4. Server 404 needsFullPush -> automatically falls back to full push
    forceDelta404 = true;
    const updatedAgain = makeSnapshot("Third Client Name");
    const fallback = await pushSnapshotToR2(updatedAgain);
    expect(fallback.mode).toBe("full");
    expect(actions).toEqual(["push", "delta", "delta", "push"]);
  });
});
