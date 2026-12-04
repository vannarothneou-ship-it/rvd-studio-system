import { afterEach, describe, expect, it, vi } from "vitest";
import { handlePortfolioMetadataRequest } from "./portfolio-metadata-server";

const userId = "550e8400-e29b-41d4-a716-446655440000";
const assetId = "650e8400-e29b-41d4-a716-446655440000";
const env = {
  SUPABASE_URL: "https://demo.supabase.co",
  SUPABASE_ANON_KEY: "anon-demo-key",
  APP_URL: "https://rvd-studio-system.vercel.app",
  R2_ACCOUNT_ID: "account-demo",
  R2_ACCESS_KEY_ID: "access-demo",
  R2_SECRET_ACCESS_KEY: "secret-demo",
  R2_BUCKET_NAME: "rothvan-portfolio",
};

function request(body: unknown, authorization = "Bearer valid-user-token") {
  return new Request("https://rvd-studio-system.vercel.app/api/portfolio-metadata", {
    method: "POST",
    headers: {
      host: "rvd-studio-system.vercel.app",
      origin: "https://rvd-studio-system.vercel.app",
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("portfolio metadata API", () => {
  afterEach(() => vi.restoreAllMocks());

  it("requires a signed-in Supabase user", async () => {
    const response = await handlePortfolioMetadataRequest(request({ action: "listAssets" }, ""), env);
    expect(response.status).toBe(401);
  });

  it("rejects cross-origin writes", async () => {
    const response = await handlePortfolioMetadataRequest(new Request(
      "https://rvd-studio-system.vercel.app/api/portfolio-metadata",
      { method: "POST", headers: { origin: "https://untrusted.example", "content-type": "application/json" }, body: JSON.stringify({ action: "listAssets" }) },
    ), env);
    expect(response.status).toBe(403);
  });

  it("lists assets through PostgREST with the verified user token and owner filter", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: assetId, original_name: "logo.png" }]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "listAssets", limit: 20 }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: [{ id: assetId }] });
    const [url, options] = spy.mock.calls[1]!;
    expect(String(url)).toContain("user_id=eq.");
    expect(new URL(String(url)).searchParams.get("user_id")).toBe("eq." + userId);
    expect((options?.headers as Record<string, string>)["authorization"]).toBe("Bearer valid-user-token");
  });

  it("applies a bounded offset to paginated asset listing", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "listAssets", limit: 100, offset: 200 }), env);
    expect(response.status).toBe(200);
    const [url] = spy.mock.calls[1]!;
    expect(new URL(String(url)).searchParams.get("limit")).toBe("100");
    expect(new URL(String(url)).searchParams.get("offset")).toBe("200");
    expect(new URL(String(url)).searchParams.get("order")).toBe("uploaded_at.desc,id.desc");
  });

  it("rejects excessive pagination offsets", async () => {
    const response = await handlePortfolioMetadataRequest(request({ action: "listAssets", offset: 100001 }), env);
    expect(response.status).toBe(400);
  });

  it("rejects R2 keys that do not match the authenticated user and asset", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({
      action: "createAsset",
      asset: {
        id: assetId,
        originalName: "logo.png",
        mimeType: "image/png",
        sizeBytes: 1024,
        storageProvider: "r2",
        originalKey: "another-user/assets/" + assetId + "/original/logo.png",
      },
    }), env);
    expect(response.status).toBe(400);
  });

  it("finds a duplicate by SHA-256 within the authenticated user scope", async () => {
    const hash = "a".repeat(64);
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: assetId, user_id: userId, sha256: hash }]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "findAssetBySha256", sha256: hash }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: { id: assetId, sha256: hash } });
    const [url] = spy.mock.calls[1]!;
    expect(new URL(String(url)).searchParams.get("user_id")).toBe("eq." + userId);
    expect(new URL(String(url)).searchParams.get("sha256")).toBe("eq." + hash);
  });

  it("resolves one owned asset by stable ID and signs its database-owned preview key", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        id: assetId, user_id: userId, title: "Brand mark", original_name: "logo.png",
        mime_type: "image/png", size_bytes: 1024, width: 1200, height: 800,
        storage_provider: "r2", original_key: userId + "/assets/" + assetId + "/original/logo.png",
        preview_key: userId + "/assets/" + assetId + "/preview/medium.webp",
        thumbnail_key: userId + "/assets/" + assetId + "/thumbnail/small.webp", processing_status: "ready",
      }]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "getAssetById", id: assetId, variant: "thumbnail" }), env);
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; data: { asset: { id: string }; signedUrl: string; requestedVariant: string } };
    expect(body.data.asset.id).toBe(assetId);
    expect(body.data.requestedVariant).toBe("thumbnail");
    expect(body.data.signedUrl).toContain("X-Amz-Signature=");
    expect(body.data.signedUrl).toContain(encodeURIComponent("thumbnail"));
    const [url] = spy.mock.calls[1]!;
    expect(new URL(String(url)).searchParams.get("user_id")).toBe("eq." + userId);
    expect(String(url)).toContain("id=eq." + assetId);
  });

  it("returns not found for an asset owned by another user", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "getAssetById", id: assetId }), env);
    expect(response.status).toBe(404);
  });

  it("returns not found when the requested cloud object variant is unavailable", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        id: assetId, user_id: userId, title: "Missing", original_name: "missing.png", mime_type: "image/png",
        size_bytes: 1024, width: null, height: null, storage_provider: "r2", original_key: null,
        preview_key: null, thumbnail_key: null, processing_status: "failed",
      }]), { status: 200 }));
    const response = await handlePortfolioMetadataRequest(request({ action: "getAssetById", id: assetId }), env);
    expect(response.status).toBe(404);
  });
  it("creates metadata with a server-assigned owner and private-by-default permissions", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        id: assetId, user_id: userId, visibility: "private", permission_status: "unknown", publication_status: "draft",
      }]), { status: 201 }));
    const response = await handlePortfolioMetadataRequest(request({
      action: "createAsset",
      asset: {
        id: assetId,
        originalName: "logo.png",
        mimeType: "image/png",
        sizeBytes: 1024,
        storageProvider: "r2",
        originalKey: userId + "/assets/" + assetId + "/original/logo.png",
      },
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true, data: [{ user_id: userId, visibility: "private", permission_status: "unknown" }],
    });
    const [, options] = spy.mock.calls[1]!;
    const sent = JSON.parse(String(options?.body));
    expect(sent.user_id).toBe(userId);
    expect(sent.original_key).toContain(userId + "/assets/");
    expect(sent.publication_status).toBe("draft");
  });
});
