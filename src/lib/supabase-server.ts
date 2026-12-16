import { z } from "zod";
import { isAllowedOrigin } from "./api-guard";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 45;
const MAX_REQUEST_BODY_BYTES = 4_000_000;
const MAX_ATTACHMENT_BYTES = 2_500_000;
const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/postscript",
]);
const MAX_RATE_LIMIT_KEYS = 10_000;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();
let rateLimitChecks = 0;

const SAFE_ATTACHMENT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/;

const supabaseActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("signIn"),
    email: z.string().trim().email().max(254),
    password: z.string().min(6).max(256),
  }),
  z.object({
    action: z.literal("signUp"),
    email: z.string().trim().email().max(254),
    password: z.string().min(6).max(256),
  }),
  z.object({ action: z.literal("restoreSession") }),
  z.object({
    action: z.literal("refreshSession"),
    refreshToken: z.string().min(10).max(4096),
  }),
  z.object({
    action: z.literal("signOut"),
  }),
  z.object({
    action: z.literal("pushSnapshot"),
    snapshot: z.record(z.unknown()),
    schemaVersion: z.number().int().positive().max(100).optional(),
    expectedUpdatedAt: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .optional(),
  }),
  z.object({
    action: z.literal("pullSnapshot"),
  }),
  z.object({ action: z.literal("inspectSnapshot") }),
  z.object({
    action: z.literal("uploadAttachment"),
    fileId: z
      .string()
      .trim()
      .regex(SAFE_ATTACHMENT_ID_RE, "Invalid attachment file ID"),
    mimeType: z.string().trim().toLowerCase().min(3).max(120),
    base64Data: z.string().min(4).max(3_500_000),
  }),
  z.object({
    action: z.literal("signAttachmentUrl"),
    fileId: z
      .string()
      .trim()
      .regex(SAFE_ATTACHMENT_ID_RE, "Invalid attachment file ID"),
    expiresInSeconds: z.number().int().min(30).max(3600).optional(),
  }),
]).superRefine((value, context) => {
  if (value.action !== "pushSnapshot") return;
  const embeddedVersion = value.snapshot["schemaVersion"];
  if (embeddedVersion === undefined) return;
  const requestedVersion = value.schemaVersion ?? 5;
  if (
    typeof embeddedVersion !== "number" ||
    !Number.isInteger(embeddedVersion) ||
    embeddedVersion !== requestedVersion
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["snapshot", "schemaVersion"],
      message: "Snapshot schema version must match the sync envelope.",
    });
  }
});

export type SupabaseProxyAction = z.infer<typeof supabaseActionSchema>;

interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  storageBucket: string;
}

function resolveEnvValue(
  key: string,
  envObj?: Record<string, unknown>,
): string {
  const fromEnvObj =
    envObj && typeof envObj[key] === "string" ? String(envObj[key]) : "";
  return (fromEnvObj || process.env[key] || "").trim();
}

function resolveFirstEnvValue(
  keys: readonly string[],
  envObj?: Record<string, unknown>,
): string {
  for (const key of keys) {
    const val = resolveEnvValue(key, envObj);
    if (val) return val;
  }
  return "";
}

function getSupabaseConfig(
  envObj?: Record<string, unknown>,
): SupabaseEnvConfig {
  const rawUrl = resolveFirstEnvValue(
    ["SUPABASE_URL", "VITE_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"],
    envObj,
  ).replace(/\/+$/, "");
  const anonKey = resolveFirstEnvValue(
    [
      "SUPABASE_ANON_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_ANON_KEY",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ],
    envObj,
  );
  const serviceRoleKey = resolveEnvValue("SUPABASE_SERVICE_ROLE_KEY", envObj);
  const storageBucket =
    resolveEnvValue("SUPABASE_STORAGE_BUCKET", envObj) || "rothvan-attachments";
  return {
    url: rawUrl,
    anonKey,
    serviceRoleKey,
    storageBucket,
  };
}

function jsonReply(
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

function checkRateLimit(ip: string): number | null {
  const now = Date.now();
  rateLimitChecks += 1;
  if (rateLimitChecks % 128 === 0) {
    for (const [key, value] of ipBuckets) {
      if (now >= value.resetAt) {
        ipBuckets.delete(key);
      }
    }
  }
  if (!ipBuckets.has(ip) && ipBuckets.size >= MAX_RATE_LIMIT_KEYS) {
    const entriesToRemove =
      ipBuckets.size - Math.floor(MAX_RATE_LIMIT_KEYS * 0.9);
    let removed = 0;
    for (const key of ipBuckets.keys()) {
      ipBuckets.delete(key);
      removed += 1;
      if (removed >= entriesToRemove) break;
    }
  }
  const bucket = ipBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return null;
  }
  if (bucket.count >= RATE_MAX_REQ) {
    return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  }
  bucket.count += 1;
  return null;
}

async function readRequestBodyWithinLimit(
  request: Request,
): Promise<string | null> {
  const contentLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_REQUEST_BODY_BYTES
  ) {
    return null;
  }

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

export function sanitizeAttachmentObjectPath(
  userId: string,
  fileId: string,
): string | null {
  const cleanUser = userId.trim();
  const cleanFile = fileId.trim();
  if (
    !/^[0-9a-fA-F-]{8,64}$/.test(cleanUser) ||
    !SAFE_ATTACHMENT_ID_RE.test(cleanFile) ||
    cleanFile.includes("..") ||
    cleanFile.includes("/") ||
    cleanFile.includes("\\")
  ) {
    return null;
  }
  return `${cleanUser}/${cleanFile}`;
}

const SESSION_COOKIE = "rv_supabase_refresh";
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 60;

function readRefreshCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (rawName === SESSION_COOKIE) {
      const value = rawValue.join("=");
      try { return decodeURIComponent(value) || null; } catch { return null; }
    }
  }
  return null;
}

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = (request.headers.get("x-forwarded-proto") || "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

function buildCookieAttributes(request: Request, maxAge: number): string {
  const https = isHttpsRequest(request);
  const isCrossSiteIframe =
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("sec-fetch-dest") === "iframe";
  if (https && isCrossSiteIframe) {
    return `Path=/api/supabase; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${maxAge}`;
  }
  const secure = https ? "; Secure" : "";
  return `Path=/api/supabase; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function sessionCookie(refreshToken: string, request: Request): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(refreshToken)}; ${buildCookieAttributes(request, SESSION_COOKIE_MAX_AGE)}`;
}

function clearSessionCookie(request: Request): string {
  return `${SESSION_COOKIE}=; ${buildCookieAttributes(request, 0)}`;
}

async function refreshSupabaseSession(
  cfg: SupabaseEnvConfig,
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number; user: { id: string; email: string | null } } | null> {
  const upstream = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: cfg.anonKey, "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
    signal: AbortSignal.timeout(8000),
  });
  const body = (await upstream.json().catch(() => ({}))) as {
    access_token?: string; refresh_token?: string; expires_in?: number;
    user?: { id?: string; email?: string };
  };
  if (!upstream.ok || !body.access_token || !body.user?.id) return null;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? refreshToken,
    expiresIn: body.expires_in ?? 3600,
    user: { id: body.user.id, email: body.user.email ?? null },
  };
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization") || "";
  const match = auth.match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] ?? null;
}

async function verifyAuthenticatedUser(
  cfg: SupabaseEnvConfig,
  accessToken: string,
): Promise<{ id: string; email: string | null } | null> {
  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: cfg.anonKey,
      authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    id?: unknown;
    email?: unknown;
  } | null;
  if (!json || typeof json.id !== "string" || !json.id) return null;
  return {
    id: json.id,
    email: typeof json.email === "string" ? json.email : null,
  };
}

function decodeBase64Bytes(raw: string): Uint8Array | null {
  const cleaned = raw.replace(/^data:[^;]+;base64,/, "").trim();
  if (!cleaned || cleaned.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(cleaned)) {
    return null;
  }
  try {
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(cleaned, "base64"));
    }
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function hasExpectedFileSignature(bytes: Uint8Array, mimeType: string): boolean {
  const startsWith = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  if (mimeType === "image/jpeg") return startsWith(0xff, 0xd8, 0xff);
  if (mimeType === "image/png") return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (mimeType === "image/webp") {
    return bytes.length >= 12 && startsWith(0x52, 0x49, 0x46, 0x46) &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  if (mimeType === "application/pdf") return startsWith(0x25, 0x50, 0x44, 0x46, 0x2d);
  if (mimeType === "application/postscript") return startsWith(0x25, 0x21, 0x50, 0x53);
  return false;
}

export async function handleSupabaseRequest(
  request: Request,
  env?: unknown,
): Promise<Response> {
  const envObj =
    env && typeof env === "object"
      ? (env as Record<string, unknown>)
      : undefined;

  if (!isAllowedOrigin(request, envObj)) {
    return jsonReply({ ok: false, error: "Forbidden origin" }, 403);
  }

  const cfg = getSupabaseConfig(envObj);
  const configured = Boolean(cfg.url && cfg.anonKey);

  if (request.method === "GET") {
    return jsonReply({
      ok: true,
      configured,
      hasUrl: Boolean(cfg.url),
      hasAnonKey: Boolean(cfg.anonKey),
      storageBucket: cfg.storageBucket,
      hasServiceRole: Boolean(cfg.serviceRoleKey),
    });
  }

  if (request.method !== "POST") {
    return jsonReply({ ok: false, error: "Method not allowed" }, 405, {
      Allow: "GET, POST",
    });
  }

  const clientIp =
    (
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for") ||
      "local"
    )
      .split(",")[0]
      ?.trim() || "local";

  const retryAfter = checkRateLimit(clientIp);
  if (retryAfter !== null) {
    return jsonReply(
      { ok: false, error: "Too many sync requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }

  if (!configured) {
    return jsonReply(
      {
        ok: false,
        configured: false,
        error: "Cloud sync backend is not configured on this server.",
      },
      503,
    );
  }

  const rawText = await readRequestBodyWithinLimit(request).catch(() => null);
  if (rawText === null) {
    return jsonReply({ ok: false, error: "Request body is too large." }, 413);
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    return jsonReply({ ok: false, error: "Invalid JSON payload" }, 400);
  }

  const parsed = supabaseActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonReply(
      { ok: false, error: "Invalid cloud sync request payload" },
      400,
    );
  }

  const reqData = parsed.data;

  try {
    if (reqData.action === "signIn") {
      const upstream = await fetch(
        `${cfg.url}/auth/v1/token?grant_type=password`,
        {
          method: "POST",
          headers: {
            apikey: cfg.anonKey,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            email: reqData.email,
            password: reqData.password,
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const body = (await upstream.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string; email?: string };
        error_description?: string;
        msg?: string;
      };
      if (!upstream.ok || !body.access_token || !body.user?.id) {
        return jsonReply(
          {
            ok: false,
            error:
              body.error_description ||
              body.msg ||
              "Invalid email or password.",
          },
          401,
        );
      }
      return jsonReply(
        {
          ok: true,
          session: {
            accessToken: body.access_token,
            expiresIn: body.expires_in ?? 3600,
            user: { id: body.user.id, email: body.user.email ?? reqData.email },
          },
        },
        200,
        body.refresh_token
          ? { "set-cookie": sessionCookie(body.refresh_token, request) }
          : undefined,
      );
    }

    if (reqData.action === "signUp") {
      const upstream = await fetch(`${cfg.url}/auth/v1/signup`, {
        method: "POST",
        headers: {
          apikey: cfg.anonKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: reqData.email,
          password: reqData.password,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await upstream.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string; email?: string };
        id?: string;
        email?: string;
        msg?: string;
      };
      if (!upstream.ok) {
        return jsonReply(
          { ok: false, error: body.msg || "Could not create account." },
          400,
        );
      }
      return jsonReply({
        ok: true,
        needsEmailConfirmation: !body.access_token,
        session:
          body.access_token && body.user?.id
            ? {
                accessToken: body.access_token,
                expiresIn: body.expires_in ?? 3600,
                user: {
                  id: body.user.id,
                  email: body.user.email ?? reqData.email,
                },
              }
            : null,
      }, 200, body.refresh_token ? { "set-cookie": sessionCookie(body.refresh_token, request) } : undefined);
    }

    if (reqData.action === "restoreSession") {
      const refreshToken = readRefreshCookie(request);
      if (!refreshToken) {
        return jsonReply({ ok: true, session: null }, 200, { "set-cookie": clearSessionCookie(request) });
      }
      const session = await refreshSupabaseSession(cfg, refreshToken);
      if (!session) {
        return jsonReply({ ok: true, session: null }, 200, { "set-cookie": clearSessionCookie(request) });
      }
      return jsonReply({ ok: true, session: { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user } }, 200, { "set-cookie": sessionCookie(session.refreshToken, request) });
    }

    if (reqData.action === "refreshSession") {
      const upstream = await fetch(
        `${cfg.url}/auth/v1/token?grant_type=refresh_token`,
        {
          method: "POST",
          headers: {
            apikey: cfg.anonKey,
            "content-type": "application/json",
          },
          body: JSON.stringify({ refresh_token: reqData.refreshToken }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const body = (await upstream.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: { id?: string; email?: string };
      };
      if (!upstream.ok || !body.access_token || !body.user?.id) {
        return jsonReply(
          { ok: false, error: "Session expired. Please sign in again." },
          401,
        );
      }
      return jsonReply({
        ok: true,
        session: {
          accessToken: body.access_token,
          refreshToken: body.refresh_token ?? reqData.refreshToken,
          expiresIn: body.expires_in ?? 3600,
          user: {
            id: body.user.id,
            email: body.user.email ?? null,
          },
        },
      });
    }

    if (reqData.action === "signOut") {
      const token = extractBearerToken(request);
      if (token) {
        await fetch(`${cfg.url}/auth/v1/logout`, { method: "POST", headers: { apikey: cfg.anonKey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      }
      const refreshToken = readRefreshCookie(request);
      if (refreshToken) {
        await fetch(`${cfg.url}/auth/v1/logout`, { method: "POST", headers: { apikey: cfg.anonKey, "content-type": "application/json" }, body: JSON.stringify({ refresh_token: refreshToken }), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      }
      return jsonReply({ ok: true }, 200, { "set-cookie": clearSessionCookie(request) });
    }

    const token = extractBearerToken(request);
    if (!token) {
      return jsonReply(
        { ok: false, error: "Authentication token required." },
        401,
      );
    }

    const user = await verifyAuthenticatedUser(cfg, token);
    if (!user) {
      return jsonReply(
        { ok: false, error: "Invalid or expired user session." },
        401,
      );
    }

    if (reqData.action === "pushSnapshot") {
      const hasBaseline = Boolean(reqData.expectedUpdatedAt);
      const nextTimestamp = Math.max(
        Date.now(),
        reqData.expectedUpdatedAt
          ? Date.parse(reqData.expectedUpdatedAt) + 1
          : 0,
      );
      const nowIso = new Date(nextTimestamp).toISOString();
      const url = hasBaseline
        ? `${cfg.url}/rest/v1/rv_ledger_snapshots?user_id=eq.${encodeURIComponent(
            user.id,
          )}&updated_at=eq.${encodeURIComponent(reqData.expectedUpdatedAt!)}`
        : `${cfg.url}/rest/v1/rv_ledger_snapshots`;
      const upstream = await fetch(url, {
        method: hasBaseline ? "PATCH" : "POST",
        headers: {
          apikey: cfg.anonKey,
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          prefer: hasBaseline
            ? "return=representation"
            : "resolution=ignore-duplicates,return=representation",
        },
        body: JSON.stringify({
          ...(hasBaseline ? {} : { user_id: user.id }),
          schema_version: reqData.schemaVersion ?? 5,
          snapshot: reqData.snapshot,
          updated_at: nowIso,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        return jsonReply(
          { ok: false, error: "Failed to persist ledger snapshot to cloud." },
          upstream.status >= 400 && upstream.status < 500
            ? upstream.status
            : 502,
        );
      }

      const rows = (await upstream.json().catch(() => [])) as Array<{
        updated_at?: string;
      }>;
      const savedAt = rows[0]?.updated_at;
      if (!savedAt) {
        return jsonReply(
          {
            ok: false,
            conflict: true,
            error:
              "Cloud snapshot changed since your last sync. Pull the latest cloud snapshot before pushing again.",
          },
          409,
        );
      }

      return jsonReply({
        ok: true,
        syncedAt: savedAt,
        userId: user.id,
      });
    }

    if (reqData.action === "pullSnapshot") {
      const url = `${cfg.url}/rest/v1/rv_ledger_snapshots?user_id=eq.${encodeURIComponent(
        user.id,
      )}&select=snapshot,schema_version,updated_at&limit=1`;
      const upstream = await fetch(url, {
        method: "GET",
        headers: {
          apikey: cfg.anonKey,
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        return jsonReply(
          { ok: false, error: "Failed to fetch cloud snapshot." },
          upstream.status >= 400 && upstream.status < 500
            ? upstream.status
            : 502,
        );
      }

      const rows = (await upstream.json().catch(() => [])) as Array<{
        snapshot?: unknown;
        schema_version?: number;
        updated_at?: string;
      }>;
      const first = rows[0];
      return jsonReply({
        ok: true,
        snapshot: first?.snapshot ?? null,
        schemaVersion: first?.schema_version ?? null,
        updatedAt: first?.updated_at ?? null,
      });
    }

    if (reqData.action === "inspectSnapshot") {
      const url = `${cfg.url}/rest/v1/rv_ledger_snapshots?user_id=eq.${encodeURIComponent(
        user.id,
      )}&select=snapshot,schema_version,updated_at&limit=1`;
      const upstream = await fetch(url, {
        method: "GET",
        headers: {
          apikey: cfg.anonKey,
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        return jsonReply(
          { ok: false, error: "Failed to inspect cloud snapshot." },
          upstream.status >= 400 && upstream.status < 500
            ? upstream.status
            : 502,
        );
      }

      const rows = (await upstream.json().catch(() => [])) as Array<{
        snapshot?: unknown;
        schema_version?: number;
        updated_at?: string;
      }>;
      const first = rows[0];
      const snapshot =
        first?.snapshot && typeof first.snapshot === "object" && !Array.isArray(first.snapshot)
          ? (first.snapshot as Record<string, unknown>)
          : null;
      const arrayKeys = [
        "clients", "services", "projects", "invoices", "payments",
        "expenses", "personalIncome", "studioIncome", "transfers",
        "workTasks", "reminders", "goals", "recurringEntries", "notes",
        "events", "activityLog",
      ];
      const mapKeys = ["caseStudies", "categoryLimits", "mediaBlobs"];
      const counts: Record<string, number> = {};
      for (const key of arrayKeys) {
        counts[key] = Array.isArray(snapshot?.[key]) ? (snapshot[key] as unknown[]).length : 0;
      }
      for (const key of mapKeys) {
        const value = snapshot?.[key];
        counts[key] =
          value && typeof value === "object" && !Array.isArray(value)
            ? Object.keys(value).length
            : 0;
      }
      return jsonReply({
        ok: true,
        exists: Boolean(first),
        schemaVersion: first?.schema_version ?? null,
        updatedAt: first?.updated_at ?? null,
        counts: first ? counts : null,
      });
    }

    if (reqData.action === "uploadAttachment") {
      const safePath = sanitizeAttachmentObjectPath(user.id, reqData.fileId);
      if (!safePath) {
        return jsonReply({ ok: false, error: "Invalid attachment path." }, 400);
      }
      if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(reqData.mimeType)) {
        return jsonReply({ ok: false, error: "Unsupported attachment file type." }, 415);
      }
      const dataUrlMime = reqData.base64Data.match(/^data:([^;,]+);base64,/i)?.[1]?.toLowerCase();
      if (dataUrlMime && dataUrlMime !== reqData.mimeType) {
        return jsonReply({ ok: false, error: "Attachment MIME type does not match its data URL." }, 400);
      }
      const bytes = decodeBase64Bytes(reqData.base64Data);
      if (!bytes || bytes.byteLength === 0) {
        return jsonReply({ ok: false, error: "Attachment data is not valid base64." }, 400);
      }
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
        return jsonReply({ ok: false, error: "Attachment exceeds the 2.5 MB upload limit." }, 413);
      }
      if (!hasExpectedFileSignature(bytes, reqData.mimeType)) {
        return jsonReply({ ok: false, error: "Attachment content does not match its declared file type." }, 415);
      }
      const bodyBuffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const upstream = await fetch(
        `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.storageBucket)}/${safePath}`,
        {
          method: "POST",
          headers: {
            apikey: cfg.anonKey,
            authorization: `Bearer ${token}`,
            "content-type": reqData.mimeType,
            "x-upsert": "true",
          },
          body: bodyBuffer,
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!upstream.ok) {
        return jsonReply(
          { ok: false, error: "Attachment upload failed." },
          upstream.status >= 400 && upstream.status < 500
            ? upstream.status
            : 502,
        );
      }
      return jsonReply({
        ok: true,
        bucket: cfg.storageBucket,
        storagePath: safePath,
      });
    }

    // signAttachmentUrl
    const safePath = sanitizeAttachmentObjectPath(user.id, reqData.fileId);
    if (!safePath) {
      return jsonReply({ ok: false, error: "Invalid attachment path." }, 400);
    }
    const expiresIn = reqData.expiresInSeconds ?? 300;
    const upstream = await fetch(
      `${cfg.url}/storage/v1/object/sign/${encodeURIComponent(cfg.storageBucket)}/${safePath}`,
      {
        method: "POST",
        headers: {
          apikey: cfg.anonKey,
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ expiresIn }),
        signal: AbortSignal.timeout(8000),
      },
    );
    const body = (await upstream.json().catch(() => ({}))) as {
      signedURL?: string;
      signedUrl?: string;
    };
    const signedRelative = body.signedURL || body.signedUrl;
    if (!upstream.ok || !signedRelative) {
      return jsonReply(
        { ok: false, error: "Could not sign attachment URL." },
        upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
      );
    }
    const absoluteUrl = signedRelative.startsWith("http")
      ? signedRelative
      : `${cfg.url}/storage/v1${signedRelative.startsWith("/") ? "" : "/"}${signedRelative}`;
    return jsonReply({ ok: true, signedUrl: absoluteUrl, expiresIn });
  } catch {
    return jsonReply(
      { ok: false, error: "Could not reach cloud sync service." },
      502,
    );
  }
}

export function resetSupabaseRateLimitsForTest() {
  ipBuckets.clear();
  rateLimitChecks = 0;
}
