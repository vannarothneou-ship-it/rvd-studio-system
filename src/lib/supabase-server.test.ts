import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleSupabaseRequest,
  resetSupabaseRateLimitsForTest,
  sanitizeAttachmentObjectPath,
} from "./supabase-server";

describe("supabase-server proxy", () => {
  afterEach(() => {
    resetSupabaseRateLimitsForTest();
    vi.restoreAllMocks();
  });

  it("returns unconfigured status cleanly on GET without exposing secrets", async () => {
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "GET",
      }),
      {},
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      configured: boolean;
      storageBucket: string;
    };
    expect(body.ok).toBe(true);
    expect(body.configured).toBe(false);
    expect(body.storageBucket).toBe("rothvan-attachments");
    const rawText = JSON.stringify(body);
    expect(rawText).not.toContain("SUPABASE_ANON_KEY");
    expect(rawText).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("rejects mismatched CORS origin requests with 403", async () => {
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          host: "rvd-studio-system.vercel.app",
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pullSnapshot" }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
        APP_URL: "https://rvd-studio-system.vercel.app",
      },
    );
    expect(res.status).toBe(403);
  });

  it("rejects oversized request bodies before parsing JSON", async () => {
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          "content-type": "application/json",
          "content-length": "4000001",
        },
        body: JSON.stringify({ action: "pullSnapshot" }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
      },
    );

    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      error: "Request body is too large.",
    });
  });

  it("requires a Bearer token for pushSnapshot / pullSnapshot", async () => {
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "pullSnapshot" }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
      },
    );
    expect(res.status).toBe(401);
  });

  it("inspects cloud snapshot metadata and record counts without returning ledger contents", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "550e8400-e29b-41d4-a716-446655440000",
        email: "owner@example.com",
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        schema_version: 8,
        updated_at: "2026-12-08T04:00:00Z",
        snapshot: {
          clients: [{ id: "c1" }, { id: "c2" }],
          expenses: [{ id: "e1" }],
          projects: [],
          invoices: [],
          payments: [],
          mediaBlobs: { "blob-1": "private-content" },
        },
      }]), { status: 200, headers: { "content-type": "application/json" } }));

    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          authorization: "Bearer user-jwt-token-xyz",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "inspectSnapshot" }),
      }),
      { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_ANON_KEY: "anon-demo-key" },
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      exists: true,
      schemaVersion: 8,
      updatedAt: "2026-12-08T04:00:00Z",
      counts: { clients: 2, expenses: 1, projects: 0, mediaBlobs: 1 },
    });
    expect(JSON.stringify(body)).not.toContain("private-content");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("select=snapshot,schema_version,updated_at");
  });

  it("restores a session from an HttpOnly refresh cookie and rotates the cookie", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        access_token: "fresh-access-token",
        refresh_token: "rotated-refresh-token",
        expires_in: 3600,
        user: { id: "550e8400-e29b-41d4-a716-446655440000", email: "owner@example.com" },
      }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          cookie: "rv_supabase_refresh=old-refresh-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "restoreSession" }),
      }),
      { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_ANON_KEY: "anon-demo-key" },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      session: { accessToken: "fresh-access-token", user: { id: "550e8400-e29b-41d4-a716-446655440000" } },
    });
    const cookie = res.headers.get("set-cookie") || "";
    expect(cookie).toContain("rv_supabase_refresh=rotated-refresh-token");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
  });

  it("sanitizes storage object paths and rejects traversal attempts", () => {
    const valid = sanitizeAttachmentObjectPath(
      "550e8400-e29b-41d4-a716-446655440000",
      "receipt-001.jpg",
    );
    expect(valid).toBe("550e8400-e29b-41d4-a716-446655440000/receipt-001.jpg");

    expect(
      sanitizeAttachmentObjectPath(
        "550e8400-e29b-41d4-a716-446655440000",
        "../secret.json",
      ),
    ).toBeNull();
    expect(
      sanitizeAttachmentObjectPath(
        "550e8400-e29b-41d4-a716-446655440000",
        "folder/file.png",
      ),
    ).toBeNull();
    expect(sanitizeAttachmentObjectPath("bad-user", "ok.png")).toBeNull();
  });

  it("verifies authenticated user via Supabase Auth and enforces RLS Bearer forwarding on pushSnapshot", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "550e8400-e29b-41d4-a716-446655440000",
            email: "roth@rothvan.studio",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ updated_at: "2026-11-28T10:00:00Z" }]), {
          status: 201,
          headers: { "content-type": "application/json" },
        }),
      );

    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          authorization: "Bearer user-jwt-token-xyz",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "pushSnapshot",
          schemaVersion: 5,
          snapshot: { clients: [], expenses: [] },
          expectedUpdatedAt: null,
        }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
      },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; userId: string };
    expect(body.ok).toBe(true);
    expect(body.userId).toBe("550e8400-e29b-41d4-a716-446655440000");

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondCallInit = fetchSpy.mock.calls[1]?.[1];
    expect(secondCallInit?.method).toBe("POST");
    expect(
      (secondCallInit?.headers as Record<string, string>)?.["authorization"],
    ).toBe("Bearer user-jwt-token-xyz");
    expect(
      (secondCallInit?.headers as Record<string, string>)?.["prefer"],
    ).toBe("resolution=ignore-duplicates,return=representation");
  });

  it("rejects mismatched embedded snapshot schema versions before contacting Supabase", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          authorization: "Bearer user-jwt-token-xyz",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "pushSnapshot",
          schemaVersion: 5,
          snapshot: { schemaVersion: 4, clients: [], expenses: [] },
        }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
      },
    );

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      error: "Invalid cloud sync request payload",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a snapshot update when the cloud revision has changed", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "550e8400-e29b-41d4-a716-446655440000" }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response("[]", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          host: "rvd-studio-system.vercel.app",
          authorization: "Bearer user-jwt-token-xyz",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "pushSnapshot",
          expectedUpdatedAt: "2026-11-28T10:00:00+00:00",
          snapshot: { clients: [], expenses: [] },
        }),
      }),
      {
        SUPABASE_URL: "https://demo.supabase.co",
        SUPABASE_ANON_KEY: "anon-demo-key",
      },
    );

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      ok: false,
      conflict: true,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [url, init] = fetchSpy.mock.calls[1] ?? [];
    expect(String(url)).toContain("updated_at=eq.");
    expect(init?.method).toBe("PATCH");
    expect((init?.headers as Record<string, string>)?.["prefer"]).toBe(
      "return=representation",
    );
  });

  it("rejects unsupported attachment MIME types before contacting storage", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "550e8400-e29b-41d4-a716-446655440000" }), { status: 200 }),
    );
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", host: "rvd-studio-system.vercel.app", authorization: "Bearer user-jwt-token-xyz", "content-type": "application/json" },
        body: JSON.stringify({ action: "uploadAttachment", fileId: "file-001", mimeType: "application/x-msdownload", base64Data: "TVqQ" }),
      }),
      { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_ANON_KEY: "anon-demo-key" },
    );
    expect(res.status).toBe(415);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed base64 and mismatched file signatures", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "550e8400-e29b-41d4-a716-446655440000" }), { status: 200 }),
    );
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", host: "rvd-studio-system.vercel.app", authorization: "Bearer user-jwt-token-xyz", "content-type": "application/json" },
        body: JSON.stringify({ action: "uploadAttachment", fileId: "file-001", mimeType: "image/png", base64Data: "SGVsbG8=" }),
      }),
      { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_ANON_KEY: "anon-demo-key" },
    );
    expect(res.status).toBe(415);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized attachment data before contacting storage", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "550e8400-e29b-41d4-a716-446655440000" }), { status: 200 }),
    );
    const oversized = Buffer.alloc(2_500_001).toString("base64");
    const res = await handleSupabaseRequest(
      new Request("https://rvd-studio-system.vercel.app/api/supabase", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", host: "rvd-studio-system.vercel.app", authorization: "Bearer user-jwt-token-xyz", "content-type": "application/json" },
        body: JSON.stringify({ action: "uploadAttachment", fileId: "file-001", mimeType: "image/png", base64Data: oversized }),
      }),
      { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_ANON_KEY: "anon-demo-key" },
    );
    expect(res.status).toBe(413);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

});
