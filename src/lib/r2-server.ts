import { z } from "zod";
import {
  createBoundedRateLimiter,
  getClientIp,
  isAllowedOrigin,
  readEnv,
  readTextWithinLimit,
} from "./api-guard";

const MAX_BODY_BYTES = 16_000;
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const r2RateLimiter = createBoundedRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
});
const DEFAULT_URL_TTL = 300;
const MULTIPART_PART_SIZE = 16 * 1024 * 1024;
const MULTIPART_MIN_FILE_SIZE = 64 * 1024 * 1024;
const MAX_URL_TTL = 900;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif",
  "image/svg+xml", "application/pdf", "application/postscript",
  "application/illustrator", "application/eps", "application/octet-stream",
  "application/vnd.adobe.illustrator", "application/x-photoshop",
  "application/vnd.adobe.photoshop", "image/vnd.adobe.photoshop", "application/zip", "application/x-zip-compressed",
  "application/dxf", "image/vnd.dxf", "application/acad", "application/x-acad", "application/x-dwg", "image/vnd.dwg", "application/dwg", "application/x-dxf",
]);

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("createUpload"),
    assetId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(240),
    contentType: z.string().trim().toLowerCase().min(3).max(160),
    sizeBytes: z.number().int().positive().max(MAX_FILE_BYTES),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  }),
  z.object({
    action: z.literal("initiateMultipart"),
    assetId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(240),
    contentType: z.string().trim().toLowerCase().min(3).max(160),
    sizeBytes: z.number().int().min(MULTIPART_MIN_FILE_SIZE).max(MAX_FILE_BYTES),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("signMultipartPart"),
    assetId: z.string().uuid(),
    objectKey: z.string().min(10).max(700),
    uploadId: z.string().min(1).max(2048),
    partNumber: z.number().int().min(1).max(10000),
  }),
  z.object({
    action: z.literal("completeMultipart"),
    assetId: z.string().uuid(),
    objectKey: z.string().min(10).max(700),
    uploadId: z.string().min(1).max(2048),
    expectedSizeBytes: z.number().int().min(MULTIPART_MIN_FILE_SIZE).max(MAX_FILE_BYTES),
    expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
    expectedSessionId: z.string().uuid(),
    parts: z.array(z.object({ partNumber: z.number().int().min(1).max(10000), etag: z.string().min(1).max(256) })).min(1).max(10000),
  }),
  z.object({
    action: z.literal("verifyMultipartObject"),
    assetId: z.string().uuid(),
    objectKey: z.string().min(10).max(700),
    expectedSizeBytes: z.number().int().min(MULTIPART_MIN_FILE_SIZE).max(MAX_FILE_BYTES),
    expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/i),
    expectedSessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("abortMultipart"),
    assetId: z.string().uuid(),
    objectKey: z.string().min(10).max(700),
    uploadId: z.string().min(1).max(2048),
  }),
  z.object({
    action: z.literal("completeUpload"),
    assetId: z.string().uuid(),
    objectKey: z.string().min(10).max(700),
    expectedSizeBytes: z.number().int().positive().max(MAX_FILE_BYTES),
  }),
  z.object({
    action: z.literal("signRead"),
    objectKey: z.string().min(10).max(700),
    expiresInSeconds: z.number().int().min(30).max(MAX_URL_TTL).optional(),
  }),
  z.object({
    action: z.literal("signDelete"),
    objectKey: z.string().min(10).max(700),
    expiresInSeconds: z.number().int().min(30).max(MAX_URL_TTL).optional(),
  }),
  z.object({ action: z.literal("signHead"), objectKey: z.string().min(10).max(700) }),
  z.object({ action: z.literal("copyObject"), sourceKey: z.string().min(10).max(700), destinationKey: z.string().min(10).max(700) }),
]);

type Env = Record<string, unknown> | undefined;
type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
};

function getR2Config(env?: Env): R2Config | null {
  const accountId = readEnv(env, "R2_ACCOUNT_ID");
  const accessKeyId = readEnv(env, "R2_ACCESS_KEY_ID");
  const secretAccessKey = readEnv(env, "R2_SECRET_ACCESS_KEY");
  const bucket = readEnv(env, "R2_BUCKET_NAME");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  const endpoint = readEnv(env, "R2_S3_ENDPOINT") ||
    `https://${accountId}.r2.cloudflarestorage.com`;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return { accountId, accessKeyId, secretAccessKey, bucket, endpoint: parsed.origin };
  } catch {
    return null;
  }
}

function json(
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

function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "upload";
  const clean = base.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 160);
  return clean || "upload";
}

function encodePath(path: string): string {
  return path.split("/").map((part) => encodeURIComponent(part).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )).join("/");
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function hmac(key: ArrayBuffer | Uint8Array, value: string): Promise<ArrayBuffer> {
  const source = key instanceof Uint8Array ? key : new Uint8Array(key);
  const raw = new Uint8Array(source.byteLength);
  raw.set(source);
  const cryptoKey = await crypto.subtle.importKey("raw", raw.buffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(value));
}

async function signingKey(secret: string, date: string): Promise<ArrayBuffer> {
  const dateKey = await hmac(new TextEncoder().encode(`AWS4${secret}`), date);
  const regionKey = await hmac(dateKey, "auto");
  const serviceKey = await hmac(regionKey, "s3");
  return hmac(serviceKey, "aws4_request");
}

function canonicalQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => [encodeQuery(key), encodeQuery(value)] as const)
    .sort(([aKey, aValue], [bKey, bValue]) =>
      aKey < bKey ? -1 : aKey > bKey ? 1 : aValue < bValue ? -1 : aValue > bValue ? 1 : 0,
    )
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

async function presign(
  cfg: R2Config,
  method: "PUT" | "GET" | "HEAD" | "DELETE" | "POST",
  key: string,
  ttlSeconds: number,
  contentType?: string,
  extraHeaders: Record<string, string> = {},
  extraQuery: Record<string, string> = {},
): Promise<string> {
  const url = new URL(`/${encodeURIComponent(cfg.bucket)}/${encodePath(key)}`, cfg.endpoint);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const canonicalHeaders: Record<string, string> = {
    host: url.host,
    ...(contentType ? { "content-type": contentType.trim() } : {}),
    ...Object.fromEntries(Object.entries(extraHeaders).map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, " ")])),
  };
  const signedHeaders = Object.keys(canonicalHeaders).sort().join(";");
  const headers = Object.keys(canonicalHeaders).sort().map((name) => `${name}:${canonicalHeaders[name]}\n`).join("");
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(ttlSeconds),
    "X-Amz-SignedHeaders": signedHeaders,
    ...extraQuery,
  };
  const canonical = [
    method,
    url.pathname,
    canonicalQuery(params),
    headers,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonical)].join("\n");
  const keyBytes = await signingKey(cfg.secretAccessKey, date);
  params["X-Amz-Signature"] = hex(await hmac(keyBytes, stringToSign));
  url.search = canonicalQuery(params);
  return url.toString();
}

async function verifyUser(
  request: Request,
  env: Env,
): Promise<{ id: string; email: string | null } | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  const url = readEnv(env, "SUPABASE_URL").replace(/\/+$/, "");
  const anon = readEnv(env, "SUPABASE_ANON_KEY");
  if (!token || !url || !anon) return null;
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null) as { id?: unknown; email?: unknown } | null;
  if (typeof user?.id !== "string" || !UUID_RE.test(user.id)) return null;
  return { id: user.id, email: typeof user.email === "string" ? user.email : null };
}

function isOwnedKey(userId: string, key: string): boolean {
  if (!(key.startsWith(`${userId}/assets/`) || key.startsWith(`${userId}/decks/`))) return false;
  if (key.length > 700 || key.includes("\\") || Array.from(key).some((char) => { const code = char.charCodeAt(0); return code < 32 || code === 127; })) return false;
  return key.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

function isAssetOriginalKey(userId: string, assetId: string, key: string): boolean {
  return isOwnedKey(userId, key) && key.startsWith(`${userId}/assets/${assetId}/original/`);
}

export async function handleR2Request(request: Request, env?: unknown): Promise<Response> {
  const envObj = env && typeof env === "object" ? env as Env : undefined;
  if (!isAllowedOrigin(request, envObj)) return json({ ok: false, error: "Forbidden origin" }, 403);

  const cfg = getR2Config(envObj);
  if (request.method === "GET") {
    const supabaseConfigured = Boolean(
      readEnv(envObj, "SUPABASE_URL") && readEnv(envObj, "SUPABASE_ANON_KEY"),
    );
    return json({
      ok: true,
      configured: Boolean(cfg),
      supabaseConfigured,
      ready: Boolean(cfg) && supabaseConfigured,
      provider: "cloudflare-r2",
      maxSingleUploadBytes: MAX_FILE_BYTES,
      multipart: { enabled: true, thresholdBytes: MULTIPART_MIN_FILE_SIZE, partSizeBytes: MULTIPART_PART_SIZE, maxFileBytes: MAX_FILE_BYTES },
      signedUrlTtlSeconds: Math.min(
        Number(readEnv(envObj, "R2_SIGNED_URL_TTL_SECONDS")) || DEFAULT_URL_TTL,
        MAX_URL_TTL,
      ),
    });
  }
  if (request.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405, { Allow: "GET, POST" });
  const retryAfter = r2RateLimiter.check(getClientIp(request));
  if (retryAfter !== null) {
    return json(
      { ok: false, error: "Too many storage requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }
  if (!cfg) return json({ ok: false, configured: false, error: "Cloudflare R2 is not configured on this server." }, 503);

  const rawText = await readTextWithinLimit(request, MAX_BODY_BYTES).catch(() => null);
  if (rawText === null) return json({ ok: false, error: "Request body is too large." }, 413);
  let body: unknown = null;
  try {
    body = JSON.parse(rawText);
  } catch {
    body = null;
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return json({ ok: false, error: "Invalid R2 request." }, 400);

  const user = await verifyUser(request, envObj);
  if (!user) return json({ ok: false, error: "Valid Supabase sign-in required." }, 401);

  try {
    const data = parsed.data;
    if (data.action === "initiateMultipart") {
      if (!ALLOWED_TYPES.has(data.contentType)) return json({ ok: false, error: "Unsupported portfolio file type." }, 415);
      const key = `${user.id}/assets/${data.assetId}/original/${safeFileName(data.fileName)}`;
      const metadataHeaders = {
        "x-amz-meta-rv-fingerprint": data.fingerprint,
        "x-amz-meta-rv-asset-id": data.assetId,
        "x-amz-meta-rv-upload-session": data.sessionId,
      };
      const initiateUrl = await presign(cfg, "POST", key, 120, data.contentType, metadataHeaders, { uploads: "" });
      const initiated = await fetch(initiateUrl, {
        method: "POST",
        headers: { "content-type": data.contentType, ...metadataHeaders },
        signal: AbortSignal.timeout(15000),
      });
      const xml = await initiated.text().catch(() => "");
      const uploadId = xml.match(/<UploadId>([\s\S]*?)<\/UploadId>/i)?.[1];
      if (!initiated.ok || !uploadId) return json({ ok: false, error: "R2 could not initiate multipart upload.", providerStatus: initiated.status }, 502);
      return json({ ok: true, objectKey: key, uploadId, partSizeBytes: MULTIPART_PART_SIZE, expectedSizeBytes: data.sizeBytes });
    }

    if (data.action === "signMultipartPart") {
      if (!isAssetOriginalKey(user.id, data.assetId, data.objectKey)) return json({ ok: false, error: "Multipart key does not match the asset." }, 400);
      const url = await presign(cfg, "PUT", data.objectKey, 300, undefined, {}, { partNumber: String(data.partNumber), uploadId: data.uploadId });
      return json({ ok: true, url, method: "PUT", partNumber: data.partNumber, expiresInSeconds: 300 });
    }

    if (data.action === "completeMultipart") {
      if (!isAssetOriginalKey(user.id, data.assetId, data.objectKey)) return json({ ok: false, error: "Multipart key does not match the asset." }, 400);
      if (data.parts.length !== Math.ceil(data.expectedSizeBytes / MULTIPART_PART_SIZE)) return json({ ok: false, error: "Multipart part count does not match the expected file size." }, 400);
      const ordered = [...data.parts].sort((a, b) => a.partNumber - b.partNumber);
      if (ordered.some((part, index) => part.partNumber !== index + 1 || !/^[\w+/=.-]+$/.test(part.etag.replace(/^"|"$/g, "")))) {
        return json({ ok: false, error: "Multipart parts must be contiguous and have valid ETags." }, 400);
      }
      const partXml = ordered.map((part) => { const etag = part.etag.replace(/^"|"$/g, ""); return `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>"${etag}"</ETag></Part>`; }).join("");
      const completeXml = `<?xml version="1.0" encoding="UTF-8"?><CompleteMultipartUpload>${partXml}</CompleteMultipartUpload>`;
      const completeUrl = await presign(cfg, "POST", data.objectKey, 120, undefined, {}, { uploadId: data.uploadId });
      const completed = await fetch(completeUrl, { method: "POST", headers: { "content-type": "application/xml" }, body: completeXml, signal: AbortSignal.timeout(30000) });
      const completeBody = await completed.text().catch(() => "");
      if (!completed.ok || /<Error[\s>]/i.test(completeBody)) return json({ ok: false, error: "R2 could not complete the multipart upload.", providerStatus: completed.status }, 502);
      const headUrl = await presign(cfg, "HEAD", data.objectKey, 60);
      const head = await fetch(headUrl, { method: "HEAD", signal: AbortSignal.timeout(10000) });
      if (!head.ok) return json({ ok: false, error: "Completed multipart object could not be verified.", providerStatus: head.status }, 502);
      const actualSize = Number(head.headers.get("content-length") || 0);
      if (actualSize !== data.expectedSizeBytes) return json({ ok: false, error: "Multipart object size does not match the upload intent.", actualSizeBytes: actualSize }, 409);
      if (head.headers.get("x-amz-meta-rv-fingerprint") !== data.expectedFingerprint
        || head.headers.get("x-amz-meta-rv-asset-id") !== data.assetId
        || head.headers.get("x-amz-meta-rv-upload-session") !== data.expectedSessionId) {
        return json({ ok: false, error: "Completed multipart object metadata does not match this upload session." }, 409);
      }
      return json({ ok: true, verified: true, objectKey: data.objectKey, sizeBytes: actualSize, etag: head.headers.get("etag")?.replace(/^"|"$/g, "") ?? null, contentType: head.headers.get("content-type") });
    }

    if (data.action === "verifyMultipartObject") {
      if (!isAssetOriginalKey(user.id, data.assetId, data.objectKey)) return json({ ok: false, error: "Multipart key does not match the asset." }, 400);
      const headUrl = await presign(cfg, "HEAD", data.objectKey, 60);
      const head = await fetch(headUrl, { method: "HEAD", signal: AbortSignal.timeout(10000) });
      if (!head.ok) return json({ ok: false, error: "Previously completed multipart object was not found.", providerStatus: head.status }, head.status === 404 ? 404 : 502);
      const actualSize = Number(head.headers.get("content-length") || 0);
      if (actualSize !== data.expectedSizeBytes
        || head.headers.get("x-amz-meta-rv-fingerprint") !== data.expectedFingerprint
        || head.headers.get("x-amz-meta-rv-asset-id") !== data.assetId
        || head.headers.get("x-amz-meta-rv-upload-session") !== data.expectedSessionId) {
        return json({ ok: false, error: "Existing object does not match this multipart upload session." }, 409);
      }
      return json({
        ok: true,
        verified: true,
        objectKey: data.objectKey,
        sizeBytes: actualSize,
        etag: head.headers.get("etag")?.replace(/^"|"$/g, "") ?? null,
        contentType: head.headers.get("content-type"),
      });
    }

    if (data.action === "abortMultipart") {
      if (!isAssetOriginalKey(user.id, data.assetId, data.objectKey)) return json({ ok: false, error: "Multipart key does not match the asset." }, 400);
      const abortUrl = await presign(cfg, "DELETE", data.objectKey, 120, undefined, {}, { uploadId: data.uploadId });
      const aborted = await fetch(abortUrl, { method: "DELETE", signal: AbortSignal.timeout(15000) });
      if (!aborted.ok) return json({ ok: false, error: "R2 could not abort the multipart upload.", providerStatus: aborted.status }, 502);
      return json({ ok: true, aborted: true });
    }

    if (data.action === "createUpload") {
      if (!ALLOWED_TYPES.has(data.contentType)) return json({ ok: false, error: "Unsupported portfolio file type." }, 415);
      const key = `${user.id}/assets/${data.assetId}/original/${safeFileName(data.fileName)}`;
      const ttl = Math.min(Number(readEnv(envObj, "R2_SIGNED_URL_TTL_SECONDS")) || DEFAULT_URL_TTL, MAX_URL_TTL);
      const uploadUrl = await presign(cfg, "PUT", key, ttl, data.contentType);
      return json({
        ok: true,
        provider: "cloudflare-r2",
        objectKey: key,
        uploadUrl,
        method: "PUT",
        requiredHeaders: { "Content-Type": data.contentType },
        expiresInSeconds: ttl,
        expectedSizeBytes: data.sizeBytes,
        sha256: data.sha256 ?? null,
      });
    }

    if ("objectKey" in data && !isOwnedKey(user.id, data.objectKey)) return json({ ok: false, error: "Object key is invalid or outside the authenticated user storage namespace." }, 403);

    if (data.action === "completeUpload") {
      if (!isAssetOriginalKey(user.id, data.assetId, data.objectKey)) {
        return json({ ok: false, error: "Upload key does not match the asset." }, 400);
      }
      const headUrl = await presign(cfg, "HEAD", data.objectKey, 60);
      const head = await fetch(headUrl, { method: "HEAD", signal: AbortSignal.timeout(10000) });
      if (!head.ok) return json({ ok: false, error: "Uploaded object could not be verified.", providerStatus: head.status }, 409);
      const actualSize = Number(head.headers.get("content-length") || 0);
      if (actualSize !== data.expectedSizeBytes) return json({ ok: false, error: "Uploaded file size does not match the upload intent.", actualSizeBytes: actualSize }, 409);
      return json({
        ok: true,
        verified: true,
        objectKey: data.objectKey,
        sizeBytes: actualSize,
        etag: head.headers.get("etag")?.replace(/^"|"$/g, "") ?? null,
        contentType: head.headers.get("content-type"),
      });
    }

    if (data.action === "copyObject") {
      if (!isOwnedKey(user.id, data.sourceKey) || !isOwnedKey(user.id, data.destinationKey)) {
        return json({ ok: false, error: "Both objects must belong to the authenticated user storage namespace." }, 403);
      }
      if (data.sourceKey === data.destinationKey) return json({ ok: false, error: "Source and destination must be different objects." }, 400);
      const copySource = "/" + cfg.bucket + "/" + encodePath(data.sourceKey);
      const copyUrl = await presign(cfg, "PUT", data.destinationKey, 60, undefined, { "x-amz-copy-source": copySource });
      const copied = await fetch(copyUrl, { method: "PUT", headers: { "x-amz-copy-source": copySource }, signal: AbortSignal.timeout(20000) });
      const copyResponse = await copied.text().catch(() => "");
      if (!copied.ok || /<Error[\s>]/i.test(copyResponse)) {
        return json({ ok: false, error: "R2 could not copy the source object.", providerStatus: copied.status }, 502);
      }
      const headUrl = await presign(cfg, "HEAD", data.destinationKey, 60);
      const head = await fetch(headUrl, { method: "HEAD", signal: AbortSignal.timeout(10000) });
      if (!head.ok) return json({ ok: false, error: "Copied object could not be verified.", providerStatus: head.status }, 502);
      return json({ ok: true, key: data.destinationKey, sizeBytes: Number(head.headers.get("content-length") || 0), etag: head.headers.get("etag")?.replace(/^"|"$/g, "") ?? null, contentType: head.headers.get("content-type") });
    }

    if (data.action === "signHead") {
      const url = await presign(cfg, "HEAD", data.objectKey, 60);
      return json({ ok: true, url, method: "HEAD" });
    }

    if (data.action === "signRead" || data.action === "signDelete") {
      const ttl = Math.min(data.expiresInSeconds ?? DEFAULT_URL_TTL, MAX_URL_TTL);
      const method = data.action === "signRead" ? "GET" : "DELETE";
      const url = await presign(cfg, method, data.objectKey, ttl);
      return json({ ok: true, url, method, expiresInSeconds: ttl, objectKey: data.objectKey });
    }
  } catch (error) {
    console.error("[r2] request failed", error);
    return json({ ok: false, error: "R2 operation failed. Check server configuration and provider availability." }, 502);
  }
  return json({ ok: false, error: "Unsupported R2 operation." }, 400);
}

/** Create a short-lived read URL for a key resolved from an authenticated database record. */
export async function createR2SignedReadUrl(env: unknown, objectKey: string, expiresInSeconds = DEFAULT_URL_TTL): Promise<string | null> {
  const envObj = env && typeof env === "object" ? env as Env : undefined;
  const cfg = getR2Config(envObj);
  if (!cfg || !objectKey || objectKey.length > 700) return null;
  const ttl = Math.max(30, Math.min(Math.floor(expiresInSeconds), MAX_URL_TTL));
  return presign(cfg, "GET", objectKey, ttl);
}
export function getR2ConfigurationStatus(env?: unknown): { configured: boolean; provider: "cloudflare-r2" } {
  const envObj = env && typeof env === "object" ? env as Env : undefined;
  return { configured: Boolean(getR2Config(envObj)), provider: "cloudflare-r2" };
}

export function resetR2RateLimitsForTest() {
  r2RateLimiter.reset();
}
