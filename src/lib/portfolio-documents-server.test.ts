import { afterEach, describe, expect, it, vi } from "vitest";
import { handlePortfolioDocumentsRequest } from "./portfolio-documents-server";

const userId = "550e8400-e29b-41d4-a716-446655440000";
const deckId = "650e8400-e29b-41d4-a716-446655440000";
const env = {
  SUPABASE_URL: "https://demo.supabase.co",
  SUPABASE_ANON_KEY: "anon-demo-key",
  APP_URL: "https://rvd-studio-system.vercel.app",
};

function request(body: unknown, authorization = "Bearer valid-user-token") {
  return new Request("https://rvd-studio-system.vercel.app/api/portfolio-documents", {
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

describe("portfolio documents API", () => {
  afterEach(() => vi.restoreAllMocks());

  it("requires an authenticated Supabase session", async () => {
    const response = await handlePortfolioDocumentsRequest(request({ action: "listDecks" }, ""), env);
    expect(response.status).toBe(401);
  });

  it("rejects signed URLs and embedded media in durable document data", async () => {
    const response = await handlePortfolioDocumentsRequest(request({
      action: "saveDeck",
      title: "Brand presentation",
      documentData: { pages: [{ image: "https://bucket.example/file?X-Amz-Signature=secret" }] },
      assets: [],
    }), env);
    expect(response.status).toBe(400);
  });

  it("saves a deck through the owner-authenticated database RPC and returns its generated UUID", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(deckId), { status: 200 }));
    const response = await handlePortfolioDocumentsRequest(request({
      action: "saveDeck",
      title: "Brand presentation",
      description: "Client-ready deck",
      projectId: "legacy-project-key",
      clientId: "legacy-client-key",
      documentVersion: 1,
      documentData: { pages: [], imageReferences: [{ cloudAssetId: deckId }] },
      assets: [{ assetId: deckId, role: "cover", slideConfig: { caption: "Cover" } }],
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: deckId });
    expect(String(spy.mock.calls[1]?.[0])).toContain("/rpc/rv_portfolio_save_deck");
    const options = spy.mock.calls[1]?.[1];
    expect((options?.headers as Record<string, string>)["authorization"]).toBe("Bearer valid-user-token");
    const sent = JSON.parse(String(options?.body));
    expect(sent.p_id).toBeNull();
    expect(sent.p_project_id).toBe("legacy-project-key");
    expect(sent.p_assets).toHaveLength(1);
  });

  it("returns 404 when a deck UUID is not owned by the authenticated user", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const response = await handlePortfolioDocumentsRequest(request({ action: "getDeck", id: deckId }), env);
    expect(response.status).toBe(404);
  });

  it("fetches case-study asset relationships under the authenticated owner scope", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        id: deckId,
        user_id: userId,
        document_version: 1,
        document_data: { itemKey: "studio:project-1" },
      }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        asset_id: "750e8400-e29b-41d4-a716-446655440000",
        role: "cover",
        caption: "Hero",
        sort_order: 0,
      }]), { status: 200 }));
    const response = await handlePortfolioDocumentsRequest(request({
      action: "getCaseStudy",
      id: deckId,
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      data: { id: deckId, assets: [{ asset_id: "750e8400-e29b-41d4-a716-446655440000", sort_order: 0 }] },
    });
    const relationshipUrl = new URL(String(spy.mock.calls[2]?.[0]));
    expect(relationshipUrl.pathname).toContain("/rv_portfolio_case_study_assets");
    expect(relationshipUrl.searchParams.get("user_id")).toBe("eq." + userId);
    expect(relationshipUrl.searchParams.get("case_study_id")).toBe("eq." + deckId);
  });

  it("finds a case study by its stable local item key within the authenticated owner scope", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        id: deckId,
        user_id: userId,
        document_data: { itemKey: "studio:project-1" },
      }]), { status: 200 }));
    const response = await handlePortfolioDocumentsRequest(request({
      action: "findCaseStudyByItemKey",
      itemKey: "studio:project-1",
    }), env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, data: { id: deckId } });
    const url = new URL(String(spy.mock.calls[1]?.[0]));
    expect(url.pathname).toContain("/rv_portfolio_case_studies");
    expect(url.searchParams.get("user_id")).toBe("eq." + userId);
    expect(url.searchParams.get("document_data->>itemKey")).toBe("eq.studio:project-1");
  });

  it("lists case studies without selecting deck-only columns", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: userId }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const response = await handlePortfolioDocumentsRequest(request({ action: "listCaseStudies" }), env);
    expect(response.status).toBe(200);
    const url = new URL(String(spy.mock.calls[1]?.[0]));
    expect(url.searchParams.get("select")?.split(",")).not.toContain("status");
    expect(url.searchParams.get("select")).toContain("publication_status");
  });
});
