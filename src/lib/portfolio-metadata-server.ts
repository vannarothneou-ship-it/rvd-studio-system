import { z } from "zod";
import {
  createBoundedRateLimiter,
  getClientIp,
  isAllowedOrigin,
  readEnv,
} from "./api-guard";
import { createR2SignedReadUrl } from "./r2-server";

const MAX_BODY_BYTES = 100_000;
const metadataRateLimiter = createBoundedRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
});
const uuid = z.string().uuid();
const assetCreateSchema = z.object({
  id: uuid,
  projectId: z.string().max(160).nullable().optional(),
  clientId: z.string().max(160).nullable().optional(),
  originalName: z.string().trim().min(1).max(512),
  title: z.string().max(240).optional(),
  description: z.string().max(5000).optional(),
  designNotes: z.string().max(5000).optional(),
  mimeType: z.string().trim().min(3).max(160),
  extension: z.string().max(24).optional(),
  sizeBytes: z.number().int().positive().max(262144000),
  width: z.number().int().positive().max(100000).nullable().optional(),
  height: z.number().int().positive().max(100000).nullable().optional(),
  pageCount: z.number().int().positive().max(10000).nullable().optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).nullable().optional(),
  storageProvider: z.enum(["r2", "indexeddb", "supabase", "external"]).default("r2"),
  originalKey: z.string().min(10).max(700).nullable().optional(),
  originalEtag: z.string().max(200).nullable().optional(),
  visibility: z.enum(["private", "portfolio", "client-specific"]).default("private"),
  permissionStatus: z.enum(["unknown", "approved", "restricted"]).default("unknown"),
  publicationStatus: z.enum(["draft", "published", "archived"]).default("draft"),
  featured: z.boolean().default(false),
  industry: z.string().max(120).optional(),
  projectYear: z.number().int().min(1900).max(2200).nullable().optional(),
});
const assetUpdateSchema = z.object({
  title: z.string().max(240).optional(),
  description: z.string().max(5000).optional(),
  designNotes: z.string().max(5000).optional(),
  visibility: z.enum(["private", "portfolio", "client-specific"]).optional(),
  permissionStatus: z.enum(["unknown", "approved", "restricted"]).optional(),
  publicationStatus: z.enum(["draft", "published", "archived"]).optional(),
  featured: z.boolean().optional(),
  industry: z.string().max(120).optional(),
  projectYear: z.number().int().min(1900).max(2200).nullable().optional(),
  projectId: z.string().max(160).nullable().optional(),
  clientId: z.string().max(160).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one asset field is required.");

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("listAssets"), projectId: z.string().max(160).optional(), clientId: z.string().max(160).optional(), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).max(100000).default(0) }),
  z.object({ action: z.literal("createAsset"), asset: assetCreateSchema }),
  z.object({ action: z.literal("getAssetById"), id: uuid, variant: z.enum(["original", "preview", "thumbnail"]).default("preview") }),
  z.object({ action: z.literal("findAssetBySha256"), sha256: z.string().regex(/^[a-f0-9]{64}$/i) }),
  z.object({ action: z.literal("updateAsset"), id: uuid, patch: assetUpdateSchema }),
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

function envValue(env: Record<string, unknown> | undefined, key: string): string {
  return readEnv(env, key);
}

function toDatabaseAsset(input: z.infer<typeof assetCreateSchema>, userId: string) {
  return {
    ...(input.id ? { id: input.id } : {}),
    user_id: userId,
    project_id: input.projectId ?? null,
    client_id: input.clientId ?? null,
    original_name: input.originalName,
    title: input.title ?? "",
    description: input.description ?? "",
    design_notes: input.designNotes ?? "",
    mime_type: input.mimeType,
    extension: input.extension ?? "",
    size_bytes: input.sizeBytes,
    width: input.width ?? null,
    height: input.height ?? null,
    page_count: input.pageCount ?? null,
    sha256: input.sha256 ?? null,
    storage_provider: input.storageProvider,
    original_key: input.originalKey ?? null,
    original_etag: input.originalEtag ?? null,
    visibility: input.visibility,
    permission_status: input.permissionStatus,
    publication_status: input.publicationStatus,
    featured: input.featured,
    industry: input.industry ?? "",
    project_year: input.projectYear ?? null,
    processing_status: "ready",
  };
}

function toDatabasePatch(input: z.infer<typeof assetUpdateSchema>) {
  const map: Record<string, string> = {
    title: "title", description: "description", designNotes: "design_notes",
    visibility: "visibility", permissionStatus: "permission_status",
    publicationStatus: "publication_status", featured: "featured",
    industry: "industry", projectYear: "project_year",
    projectId: "project_id", clientId: "client_id",
  };
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [map[key], value]));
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
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function handlePortfolioMetadataRequest(request: Request, env?: unknown): Promise<Response> {
  const envObj = env && typeof env === "object" ? env as Record<string, unknown> : undefined;
  if (!isAllowedOrigin(request, envObj)) return reply({ ok: false, error: "Forbidden origin." }, 403);
  if (request.method !== "POST") return reply({ ok: false, error: "Method not allowed." }, 405, { Allow: "POST" });
  const retryAfter = metadataRateLimiter.check(getClientIp(request));
  if (retryAfter !== null) {
    return reply(
      { ok: false, error: "Too many metadata requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return reply({ ok: false, error: "Request body is too large." }, 413);
  const supabaseUrl = envValue(envObj, "SUPABASE_URL").replace(/\/+$/, "");
  const anonKey = envValue(envObj, "SUPABASE_ANON_KEY");
  const token = request.headers.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if (!supabaseUrl || !anonKey) return reply({ ok: false, error: "Supabase is not configured." }, 503);
  if (!token) return reply({ ok: false, error: "Sign in required." }, 401);

  let raw: unknown;
  try {
    const text = await readLimitedText(request);
    if (text === null) return reply({ ok: false, error: "Request body is too large." }, 413);
    raw = JSON.parse(text);
  } catch {
    return reply({ ok: false, error: "Invalid JSON request." }, 400);
  }
  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) return reply({ ok: false, error: "Invalid portfolio metadata request." }, 400);

  try {
    const auth = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, authorization: "Bearer " + token },
      signal: AbortSignal.timeout(8000),
    });
    if (!auth.ok) return reply({ ok: false, error: "Invalid or expired sign-in session." }, 401);
    const user = await auth.json() as { id?: unknown };
    if (typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) return reply({ ok: false, error: "Invalid authenticated user." }, 401);

    const headers = {
      apikey: anonKey,
      authorization: "Bearer " + token,
      "content-type": "application/json",
      accept: "application/json",
      prefer: "return=representation",
    };
    if (parsed.data.action === "findAssetBySha256") {
      const params = new URLSearchParams({
        select: "*",
        user_id: "eq." + user.id,
        sha256: "eq." + parsed.data.sha256.toLowerCase(),
        storage_provider: "eq.r2",
        order: "uploaded_at.desc,id.desc",
        limit: "1",
      });
      const lookup = await fetch(supabaseUrl + "/rest/v1/rv_portfolio_assets?" + params.toString(), {
        method: "GET",
        headers: { apikey: anonKey, authorization: "Bearer " + token, accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (!lookup.ok) return reply({ ok: false, error: "Could not search for a matching cloud asset." }, 502);
      const rows = await lookup.json().catch(() => null);
      return reply({ ok: true, data: Array.isArray(rows) ? rows[0] ?? null : null });
    }
    if (parsed.data.action === "getAssetById") {
      const params = new URLSearchParams({
        select: "id,user_id,title,original_name,mime_type,size_bytes,width,height,storage_provider,original_key,preview_key,thumbnail_key,processing_status",
        id: "eq." + parsed.data.id,
        user_id: "eq." + user.id,
        limit: "1",
      });
      const lookup = await fetch(supabaseUrl + "/rest/v1/rv_portfolio_assets?" + params.toString(), {
        method: "GET",
        headers: { apikey: anonKey, authorization: "Bearer " + token, accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (!lookup.ok) return reply({ ok: false, error: "Could not retrieve the portfolio asset." }, 502);
      const rows = await lookup.json().catch(() => null) as Array<{
        id: string; user_id: string; title: string; original_name: string; mime_type: string;
        size_bytes: number; width: number | null; height: number | null; storage_provider: string;
        original_key: string | null; preview_key: string | null; thumbnail_key: string | null;
        processing_status: string;
      }> | null;
      const asset = Array.isArray(rows) ? rows[0] : undefined;
      if (!asset || asset.user_id !== user.id) return reply({ ok: false, error: "Portfolio asset was not found." }, 404);
      if (asset.storage_provider !== "r2") return reply({ ok: false, error: "This asset is not stored in Cloudflare R2." }, 409);
      const candidates = parsed.data.variant === "original"
        ? [asset.original_key]
        : parsed.data.variant === "thumbnail"
          ? [asset.thumbnail_key, asset.preview_key, asset.original_key]
          : [asset.preview_key, asset.thumbnail_key, asset.original_key];
      const objectKey = candidates.find((key): key is string => typeof key === "string" && key.length > 0);
      if (!objectKey || !objectKey.startsWith(user.id + "/assets/" + asset.id + "/") ||
          objectKey.split("/").some((part) => part === "." || part === ".." || !part)) {
        return reply({ ok: false, error: "The requested asset variant is unavailable." }, 404);
      }
      const signedUrl = await createR2SignedReadUrl(envObj, objectKey, 300);
      if (!signedUrl) return reply({ ok: false, error: "Cloudflare R2 is not configured on this server." }, 503);
      return reply({ ok: true, data: {
        asset: { id: asset.id, title: asset.title, original_name: asset.original_name, mime_type: asset.mime_type,
          size_bytes: asset.size_bytes, width: asset.width, height: asset.height, processing_status: asset.processing_status },
        signedUrl, requestedVariant: parsed.data.variant,
      } });
    }

    let url = supabaseUrl + "/rest/v1/rv_portfolio_assets";
    let method = "GET";
    let body: string | undefined;
    if (parsed.data.action === "listAssets") {
      const params = new URLSearchParams({ select: "*", user_id: "eq." + user.id, order: "uploaded_at.desc,id.desc", limit: String(parsed.data.limit), offset: String(parsed.data.offset) });
      if (parsed.data.projectId) params.set("project_id", "eq." + parsed.data.projectId);
      if (parsed.data.clientId) params.set("client_id", "eq." + parsed.data.clientId);
      url += "?" + params.toString();
    } else if (parsed.data.action === "createAsset") {
      const asset = parsed.data.asset;
      if (asset.storageProvider === "r2") {
        const prefix = user.id + "/assets/" + asset.id + "/original/";
        const filename = asset.originalKey?.startsWith(prefix) ? asset.originalKey.slice(prefix.length) : "";
        if (!filename || filename.includes("/") || !/^[a-zA-Z0-9._-]{1,160}$/.test(filename) || filename === "." || filename === "..") {
          return reply({ ok: false, error: "R2 original key must be a safe filename under the authenticated user and asset path." }, 400);
        }
      }
      method = "POST";
      url += "?on_conflict=id";
      headers.prefer = "resolution=merge-duplicates,return=representation";
      body = JSON.stringify(toDatabaseAsset(parsed.data.asset, user.id));
    } else {
      method = "PATCH";
      const params = new URLSearchParams({ id: "eq." + parsed.data.id, user_id: "eq." + user.id, select: "*" });
      url += "?" + params.toString();
      body = JSON.stringify(toDatabasePatch(parsed.data.patch));
    }
    const upstream = await fetch(url, {
      method,
      headers,
      ...(body ? { body } : {}),
      signal: AbortSignal.timeout(12000),
    });
    const responseBody = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const status = upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502;
      return reply({ ok: false, error: status === 409 ? "An asset with this checksum already exists." : "Could not save portfolio metadata.", providerStatus: upstream.status }, status);
    }
    if (parsed.data.action === "updateAsset" && Array.isArray(responseBody) && responseBody.length === 0) {
      return reply({ ok: false, error: "Portfolio asset was not found." }, 404);
    }
    return reply({ ok: true, data: responseBody ?? [] });
  } catch (error) {
    console.error("[portfolio-metadata] request failed", error);
    return reply({ ok: false, error: "Portfolio metadata service is temporarily unavailable." }, 502);
  }
}

export function resetPortfolioMetadataRateLimitsForTest() {
  metadataRateLimiter.reset();
}
