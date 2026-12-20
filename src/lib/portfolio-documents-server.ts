import { z } from "zod";
import {
  createBoundedRateLimiter,
  getClientIp,
  isAllowedOrigin,
  readEnv,
} from "./api-guard";

const MAX_BODY_BYTES = 1_000_000;
const documentsRateLimiter = createBoundedRateLimiter({
  windowMs: 60_000,
  maxRequests: 90,
});
const uuid = z.string().uuid();
const relationshipRole = z.enum(["cover", "hero", "content", "gallery", "detail", "deliverable"]);
const deckAssets = z.array(z.object({
  assetId: uuid.optional(),
  caseStudyId: uuid.optional(),
  role: relationshipRole.default("content"),
  slideConfig: z.record(z.string(), z.unknown()).default({}),
}).strict().refine((value) => Boolean(value.assetId) !== Boolean(value.caseStudyId))).max(500);
const caseStudyAssets = z.array(z.object({
  assetId: uuid,
  role: z.enum(["cover", "hero", "gallery", "detail", "deliverable"]).default("gallery"),
  caption: z.string().max(1000).default(""),
}).strict()).max(500);
const documentData = z.record(z.string(), z.unknown());

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("listDecks"), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).max(100000).default(0) }),
  z.object({ action: z.literal("getDeck"), id: uuid }),
  z.object({
    action: z.literal("saveDeck"),
    id: uuid.nullable().optional(),
    title: z.string().trim().min(1).max(180),
    description: z.string().max(5000).default(""),
    projectId: z.string().max(160).nullable().default(null),
    clientId: z.string().max(160).nullable().default(null),
    documentVersion: z.number().int().min(1).max(1000).default(1),
    documentData,
    assets: deckAssets.default([]),
  }),
  z.object({ action: z.literal("listCaseStudies"), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).max(100000).default(0) }),
  z.object({ action: z.literal("getCaseStudy"), id: uuid }),
  z.object({ action: z.literal("findCaseStudyByItemKey"), itemKey: z.string().trim().min(1).max(200) }),
  z.object({
    action: z.literal("saveCaseStudy"),
    id: uuid.nullable().optional(),
    slug: z.string().trim().min(1).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().trim().min(1).max(180),
    description: z.string().max(5000).default(""),
    projectId: z.string().max(160).nullable().default(null),
    clientId: z.string().max(160).nullable().default(null),
    summary: z.string().max(5000).default(""),
    objective: z.string().max(5000).default(""),
    challenge: z.string().max(5000).default(""),
    visualDirection: z.string().max(5000).default(""),
    solution: z.string().max(5000).default(""),
    deliverables: z.array(z.string().max(240)).max(50).default([]),
    clientImpact: z.string().max(5000).default(""),
    industry: z.string().max(120).default(""),
    projectYear: z.number().int().min(1900).max(2200).nullable().default(null),
    featuredAssetId: uuid.nullable().default(null),
    permissionStatus: z.enum(["unknown", "approved", "restricted"]).default("unknown"),
    publicationStatus: z.enum(["draft", "published", "archived"]).default("draft"),
    documentVersion: z.number().int().min(1).max(1000).default(1),
    documentData,
    assets: caseStudyAssets.default([]),
  }),
]);

function reply(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

async function readLimitedText(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

function containsTransientMediaReference(value: unknown): boolean {
  if (typeof value === "string") {
    return /X-Amz-(?:Signature|Credential)=/i.test(value) || /^(?:data:|blob:)/i.test(value);
  }
  if (Array.isArray(value)) return value.some(containsTransientMediaReference);
  if (value && typeof value === "object") return Object.values(value).some(containsTransientMediaReference);
  return false;
}

export async function handlePortfolioDocumentsRequest(request: Request, env?: unknown): Promise<Response> {
  const envObj = env && typeof env === "object" ? env as Record<string, unknown> : undefined;
  if (!isAllowedOrigin(request, envObj)) return reply({ ok: false, error: "Forbidden origin." }, 403);
  if (request.method !== "POST") return reply({ ok: false, error: "Method not allowed." }, 405, { Allow: "POST" });
  const retryAfter = documentsRateLimiter.check(getClientIp(request));
  if (retryAfter !== null) {
    return reply(
      { ok: false, error: "Too many document requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return reply({ ok: false, error: "Document request is too large." }, 413);

  const supabaseUrl = readEnv(envObj, "SUPABASE_URL").replace(/\/+$/, "");
  const anonKey = readEnv(envObj, "SUPABASE_ANON_KEY");
  const token = request.headers.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!supabaseUrl || !anonKey) return reply({ ok: false, error: "Supabase is not configured." }, 503);
  if (!token) return reply({ ok: false, error: "Sign in required." }, 401);

  let raw: unknown;
  try {
    const text = await readLimitedText(request);
    if (text === null) return reply({ ok: false, error: "Document request is too large." }, 413);
    raw = JSON.parse(text);
  } catch {
    return reply({ ok: false, error: "Invalid JSON request." }, 400);
  }
  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) return reply({ ok: false, error: "Invalid portfolio document request." }, 400);
  if ("documentData" in parsed.data && containsTransientMediaReference(parsed.data.documentData)) {
    return reply({ ok: false, error: "Document data contains a temporary URL or embedded media. Persist cloudAssetId references instead." }, 400);
  }

  try {
    const auth = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, authorization: "Bearer " + token },
      signal: AbortSignal.timeout(8000),
    });
    if (!auth.ok) return reply({ ok: false, error: "Invalid or expired sign-in session." }, 401);
    const user = await auth.json() as { id?: unknown };
    if (typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) {
      return reply({ ok: false, error: "Invalid authenticated user." }, 401);
    }

    const headers = { apikey: anonKey, authorization: "Bearer " + token, accept: "application/json", "content-type": "application/json" };
    const call = async (url: string, method = "GET", body?: unknown) => {
      const response = await fetch(url, {
        method,
        headers: { ...headers, ...(method === "POST" ? { prefer: "return=representation" } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json().catch(() => null);
      return { response, data };
    };

    const data = parsed.data;
    if (data.action === "listDecks" || data.action === "listCaseStudies") {
      const table = data.action === "listDecks" ? "rv_portfolio_decks" : "rv_portfolio_case_studies";
      const select = data.action === "listDecks"
        ? "id,title,description,project_id,client_id,document_version,status,created_at,updated_at"
        : "id,title,description,project_id,client_id,document_version,publication_status,created_at,updated_at";
      const params = new URLSearchParams({
        select,
        user_id: "eq." + user.id,
        order: "updated_at.desc,id.desc",
        limit: String(data.limit),
        offset: String(data.offset),
      });
      const result = await call(supabaseUrl + "/rest/v1/" + table + "?" + params.toString());
      if (!result.response.ok) return reply({ ok: false, error: "Could not list portfolio documents." }, 502);
      return reply({ ok: true, data: result.data ?? [] });
    }

    if (data.action === "getDeck" || data.action === "getCaseStudy") {
      const table = data.action === "getDeck" ? "rv_portfolio_decks" : "rv_portfolio_case_studies";
      const params = new URLSearchParams({ select: "*", id: "eq." + data.id, user_id: "eq." + user.id, limit: "1" });
      const result = await call(supabaseUrl + "/rest/v1/" + table + "?" + params.toString());
      if (!result.response.ok) return reply({ ok: false, error: "Could not retrieve portfolio document." }, 502);
      const rows = Array.isArray(result.data) ? result.data : [];
      if (!rows[0]) return reply({ ok: false, error: "Portfolio document was not found." }, 404);
      if (data.action === "getCaseStudy") {
        const relationshipParams = new URLSearchParams({
          select: "asset_id,role,caption,sort_order",
          user_id: "eq." + user.id,
          case_study_id: "eq." + data.id,
          order: "sort_order.asc",
        });
        const relationships = await call(supabaseUrl + "/rest/v1/rv_portfolio_case_study_assets?" + relationshipParams.toString());
        if (!relationships.response.ok || !Array.isArray(relationships.data)) {
          return reply({ ok: false, error: "Could not verify case-study media relationships." }, 502);
        }
        return reply({ ok: true, data: { ...rows[0], assets: relationships.data } });
      }
      return reply({ ok: true, data: rows[0] });
    }

    if (data.action === "findCaseStudyByItemKey") {
      const params = new URLSearchParams({
        select: "*",
        user_id: "eq." + user.id,
        "document_data->>itemKey": "eq." + data.itemKey,
        order: "updated_at.desc,id.desc",
        limit: "1",
      });
      const result = await call(supabaseUrl + "/rest/v1/rv_portfolio_case_studies?" + params.toString());
      if (!result.response.ok) return reply({ ok: false, error: "Could not find the cloud case study." }, 502);
      const rows = Array.isArray(result.data) ? result.data : [];
      return reply({ ok: true, data: rows[0] ?? null });
    }

    if (data.action === "saveDeck") {
      const result = await call(supabaseUrl + "/rest/v1/rpc/rv_portfolio_save_deck", "POST", {
        p_id: data.id ?? null, p_title: data.title, p_description: data.description,
        p_project_id: data.projectId, p_client_id: data.clientId,
        p_document_version: data.documentVersion, p_document_data: data.documentData, p_assets: data.assets,
      });
      if (!result.response.ok) return reply({ ok: false, error: result.response.status === 404 ? "Deck was not found." : "Could not save the deck.", providerStatus: result.response.status }, result.response.status === 404 ? 404 : 400);
      return reply({ ok: true, data: result.data });
    }

    if (data.action === "saveCaseStudy") {
      const result = await call(supabaseUrl + "/rest/v1/rpc/rv_portfolio_save_case_study", "POST", {
        p_id: data.id ?? null, p_slug: data.slug, p_title: data.title, p_description: data.description,
        p_project_id: data.projectId, p_client_id: data.clientId, p_summary: data.summary,
        p_objective: data.objective, p_challenge: data.challenge, p_visual_direction: data.visualDirection,
        p_solution: data.solution, p_deliverables: data.deliverables, p_client_impact: data.clientImpact,
        p_industry: data.industry, p_project_year: data.projectYear, p_featured_asset_id: data.featuredAssetId,
        p_permission_status: data.permissionStatus, p_publication_status: data.publicationStatus,
        p_document_version: data.documentVersion, p_document_data: data.documentData, p_assets: data.assets,
      });
      if (!result.response.ok) return reply({ ok: false, error: result.response.status === 404 ? "Case study was not found." : "Could not save the case study.", providerStatus: result.response.status }, result.response.status === 404 ? 404 : 400);
      return reply({ ok: true, data: result.data });
    }

    return reply({ ok: false, error: "Unsupported portfolio document action." }, 400);
  } catch (error) {
    console.error("[portfolio-documents] request failed", error);
    return reply({ ok: false, error: "Portfolio document service is temporarily unavailable." }, 502);
  }
}

export function resetPortfolioDocumentsRateLimitsForTest() {
  documentsRateLimiter.reset();
}
