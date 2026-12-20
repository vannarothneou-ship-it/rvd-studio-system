import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleR2SyncRequest,
  resetR2SyncRateLimitsForTest,
} from "./r2-sync-server";

const APP = "https://studio.rothvan.design";
const BASE_ENV = {
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "key123",
  R2_SECRET_ACCESS_KEY: "secret123",
  R2_BUCKET_NAME: "rothvan-bucket",
  OWNER_API_TOKEN: "super-secret-passcode",
};

afterEach(() => {
  vi.unstubAllGlobals();
  resetR2SyncRateLimitsForTest();
});

describe("handleR2SyncRequest", () => {
  it("reports configuration status on GET", async () => {
    const res = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, { method: "GET" }),
      BASE_ENV,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      configured: boolean;
      hasOwnerToken: boolean;
      bucket: string;
    };
    expect(data.ok).toBe(true);
    expect(data.configured).toBe(true);
    expect(data.hasOwnerToken).toBe(true);
    expect(data.bucket).toBe("rothvan-bucket");
  });

  it("rejects unauthorized POST requests with 401", async () => {
    const res = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: {
          origin: APP,
          "content-type": "application/json",
          authorization: "Bearer wrong-passcode",
        },
        body: JSON.stringify({ action: "inspect" }),
      }),
      BASE_ENV,
    );
    expect(res.status).toBe(401);
  });

  it("refuses sync with 503 if OWNER_API_TOKEN is not configured", async () => {
    const { OWNER_API_TOKEN: _omit, ...envNoToken } = BASE_ENV;
    const res = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: { origin: APP, "content-type": "application/json" },
        body: JSON.stringify({ action: "inspect" }),
      }),
      envNoToken,
    );
    expect(res.status).toBe(503);
  });

  it("supports push, inspect, pull, and 409 conflict protection", async () => {
    let storedBody: string | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          storedBody = String(init.body ?? "");
          return new Response("", { status: 200 });
        }
        if (!storedBody) {
          return new Response("Not Found", { status: 404 });
        }
        return new Response(storedBody, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    const authHeaders = {
      origin: APP,
      "content-type": "application/json",
      authorization: `Bearer ${BASE_ENV.OWNER_API_TOKEN}`,
    };

    // 1. Push initial snapshot
    const pushRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "push",
          schemaVersion: 5,
          expectedUpdatedAt: null,
          snapshot: { clients: [{ id: "c1" }], projects: [] },
        }),
      }),
      BASE_ENV,
    );
    expect(pushRes.status).toBe(200);
    const pushed = (await pushRes.json()) as { ok: boolean; updatedAt: string };
    expect(pushed.ok).toBe(true);

    // 2. Inspect returns counts
    const inspectRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "inspect" }),
      }),
      BASE_ENV,
    );
    const inspected = (await inspectRes.json()) as {
      exists: boolean;
      counts: { clients: number };
    };
    expect(inspected.exists).toBe(true);
    expect(inspected.counts.clients).toBe(1);

    // 3. Stale expectedUpdatedAt returns 409 conflict
    const conflictRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "push",
          schemaVersion: 5,
          expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
          snapshot: { clients: [] },
        }),
      }),
      BASE_ENV,
    );
    expect(conflictRes.status).toBe(409);

    // 4. Pull returns full snapshot
    const pullRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "pull" }),
      }),
      BASE_ENV,
    );
    const pulled = (await pullRes.json()) as {
      exists: boolean;
      snapshot: { clients: { id: string }[] };
    };
    expect(pulled.exists).toBe(true);
    expect(pulled.snapshot.clients).toHaveLength(1);
  });

  it("supports native Cloudflare Workers R2 binding (STUDIO_SYNC_BUCKET) with zero S3 keys", async () => {
    const store = new Map<string, string>();
    const envWithBinding = {
      OWNER_API_TOKEN: "binding-secret",
      STUDIO_SYNC_BUCKET: {
        async get(key: string) {
          const val = store.get(key);
          return val === undefined ? null : { text: async () => val };
        },
        async put(key: string, value: string) {
          store.set(key, value);
        },
      },
    };

    const statusRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, { method: "GET" }),
      envWithBinding,
    );
    const status = (await statusRes.json()) as {
      configured: boolean;
      hasOwnerToken: boolean;
    };
    expect(status.configured).toBe(true);
    expect(status.hasOwnerToken).toBe(true);

    const authHeaders = {
      origin: APP,
      "content-type": "application/json",
      authorization: "Bearer binding-secret",
    };

    const pushRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "push",
          schemaVersion: 5,
          expectedUpdatedAt: null,
          snapshot: { clients: [{ id: "c1" }, { id: "c2" }] },
        }),
      }),
      envWithBinding,
    );
    expect(pushRes.status).toBe(200);

    const pullRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "pull" }),
      }),
      envWithBinding,
    );
    const pulled = (await pullRes.json()) as {
      exists: boolean;
      snapshot: { clients: { id: string }[] };
    };
    expect(pulled.exists).toBe(true);
    expect(pulled.snapshot.clients).toHaveLength(2);
  });

  it("supports native Cloudflare Workers KV binding (STUDIO_SYNC_KV)", async () => {
    const store = new Map<string, string>();
    const envWithKv = {
      OWNER_API_TOKEN: "kv-secret",
      STUDIO_SYNC_KV: {
        async get(key: string) {
          return store.get(key) ?? null;
        },
        async put(key: string, value: string) {
          store.set(key, value);
        },
      },
    };

    const authHeaders = {
      origin: APP,
      "content-type": "application/json",
      authorization: "Bearer kv-secret",
    };

    const pushRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "push",
          schemaVersion: 5,
          expectedUpdatedAt: null,
          snapshot: { clients: [{ id: "kv1" }] },
        }),
      }),
      envWithKv,
    );
    expect(pushRes.status).toBe(200);

    const pullRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "pull" }),
      }),
      envWithKv,
    );
    const pulled = (await pullRes.json()) as {
      exists: boolean;
      snapshot: { clients: { id: string }[] };
    };
    expect(pulled.exists).toBe(true);
    expect(pulled.snapshot.clients[0]?.id).toBe("kv1");
  });

  it("reports backendKind 'kv' and uses deterministic updatedAt when missing in stored envelope", async () => {
    const store = new Map<string, string>([
      [
        "rothvan-sync/ledger-snapshot.json",
        JSON.stringify({ schemaVersion: 5, snapshot: { clients: [] } }),
      ],
    ]);
    const envWithKv = {
      OWNER_API_TOKEN: "kv-secret",
      STUDIO_SYNC_KV: {
        async get(key: string) {
          return store.get(key) ?? null;
        },
        async put(key: string, value: string) {
          store.set(key, value);
        },
      },
    };

    const statusRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, { method: "GET" }),
      envWithKv,
    );
    const status = (await statusRes.json()) as {
      backendKind: string | null;
    };
    expect(status.backendKind).toBe("kv");

    const authHeaders = {
      origin: APP,
      "content-type": "application/json",
      authorization: "Bearer kv-secret",
    };

    const r1 = (await (
      await handleR2SyncRequest(
        new Request(`${APP}/api/cloud-sync`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ action: "inspect" }),
        }),
        envWithKv,
      )
    ).json()) as { updatedAt: string };
    const r2 = (await (
      await handleR2SyncRequest(
        new Request(`${APP}/api/cloud-sync`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ action: "inspect" }),
        }),
        envWithKv,
      )
    ).json()) as { updatedAt: string };

    expect(r1.updatedAt).toBe("1970-01-01T00:00:00.000Z");
    expect(r2.updatedAt).toBe(r1.updatedAt);
  });

  it("supports incremental delta updates, 404 needsFullPush on empty cloud, and 409 conflicts", async () => {
    const store = new Map<string, string>();
    const envWithKv = {
      OWNER_API_TOKEN: "kv-secret",
      STUDIO_SYNC_KV: {
        async get(key: string) {
          return store.get(key) ?? null;
        },
        async put(key: string, value: string) {
          store.set(key, value);
        },
      },
    };
    const authHeaders = {
      origin: APP,
      "content-type": "application/json",
      authorization: "Bearer kv-secret",
    };

    // 1. Delta on empty store returns 404 with needsFullPush: true
    const emptyDeltaRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "delta",
          schemaVersion: 5,
          expectedUpdatedAt: "2026-12-19T00:00:00.000Z",
          delta: {
            entries: {
              clients: { kind: "records", upserts: [{ id: "c1" }], deletes: [] },
            },
            changedKeys: ["clients"],
          },
        }),
      }),
      envWithKv,
    );
    expect(emptyDeltaRes.status).toBe(404);
    const emptyDeltaData = (await emptyDeltaRes.json()) as {
      needsFullPush: boolean;
    };
    expect(emptyDeltaData.needsFullPush).toBe(true);

    // 2. Seed initial full snapshot
    const pushRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "push",
          schemaVersion: 5,
          expectedUpdatedAt: null,
          snapshot: {
            clients: [
              { id: "c1", name: "Alpha" },
              { id: "c2", name: "Beta" },
            ],
            projects: [{ id: "p1", name: "Brand" }],
          },
        }),
      }),
      envWithKv,
    );
    const pushed = (await pushRes.json()) as { updatedAt: string; mode: string };
    expect(pushRes.status).toBe(200);
    expect(pushed.mode).toBe("full");

    // 3. Stale delta returns 409 conflict
    const staleDeltaRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "delta",
          schemaVersion: 5,
          expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
          delta: {
            entries: {
              clients: { kind: "records", upserts: [], deletes: ["c1"] },
            },
            changedKeys: ["clients"],
          },
        }),
      }),
      envWithKv,
    );
    expect(staleDeltaRes.status).toBe(409);

    // 4. Valid delta merges upsert + delete while keeping untouched collections
    const deltaRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "delta",
          schemaVersion: 5,
          expectedUpdatedAt: pushed.updatedAt,
          delta: {
            entries: {
              clients: {
                kind: "records",
                upserts: [{ id: "c1", name: "Alpha Edited" }, { id: "c3", name: "Gamma" }],
                deletes: ["c2"],
              },
            },
            changedKeys: ["clients"],
          },
        }),
      }),
      envWithKv,
    );
    expect(deltaRes.status).toBe(200);
    const deltaJson = (await deltaRes.json()) as {
      ok: boolean;
      mode: string;
      changedKeys: string[];
      counts: { clients: number; projects: number };
    };
    expect(deltaJson.ok).toBe(true);
    expect(deltaJson.mode).toBe("delta");
    expect(deltaJson.changedKeys).toEqual(["clients"]);
    expect(deltaJson.counts).toEqual({ clients: 2, projects: 1 });

    // 5. Pull confirms merged snapshot
    const pullRes = await handleR2SyncRequest(
      new Request(`${APP}/api/cloud-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "pull" }),
      }),
      envWithKv,
    );
    const pulled = (await pullRes.json()) as {
      snapshot: {
        clients: Array<{ id: string; name: string }>;
        projects: Array<{ id: string; name: string }>;
      };
    };
    expect(pulled.snapshot.clients).toEqual([
      { id: "c1", name: "Alpha Edited" },
      { id: "c3", name: "Gamma" },
    ]);
    expect(pulled.snapshot.projects).toEqual([{ id: "p1", name: "Brand" }]);
  });
});
