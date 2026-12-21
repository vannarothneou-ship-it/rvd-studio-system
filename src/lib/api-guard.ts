/**
 * Shared request guards for every `/api/*` handler.
 *
 * Two independent layers:
 *
 * 1. `isAllowedOrigin` — browser-side CSRF / cross-site abuse protection.
 *    An Origin header is NOT authentication (any non-browser client can omit or
 *    forge it), so it only blocks other websites from driving the owner's API.
 *
 * 2. `checkOwnerToken` — the real gate for endpoints that spend money or relay
 *    messages (Gemini, Telegram, Web Push). Enabled by setting `OWNER_API_TOKEN`
 *    (legacy alias: `SCAN_API_TOKEN`). The browser sends it as
 *    `Authorization: Bearer <token>` (see `src/lib/api-auth.ts`).
 */

type EnvObject = Record<string, unknown> | undefined;

export function readEnv(envObj: EnvObject, name: string): string {
  const fromEnvObj = envObj?.[name];
  if (typeof fromEnvObj === "string" && fromEnvObj.trim()) {
    return fromEnvObj.trim();
  }
  return (process.env[name] ?? "").trim();
}

function hostOf(value: string): string {
  try {
    const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    return new URL(normalized).host.toLowerCase();
  } catch {
    return "";
  }
}

function isLocalHost(host: string): boolean {
  const name = host.split(":")[0] ?? "";
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

function isProduction(envObj: EnvObject): boolean {
  return (
    readEnv(envObj, "VERCEL_ENV") === "production" ||
    readEnv(envObj, "NODE_ENV") === "production"
  );
}

/**
 * Strict same-site check.
 *
 * - Origin present: must match the request host, `APP_URL`,
 *   `VERCEL_PROJECT_PRODUCTION_URL` or an entry of `ALLOWED_ORIGIN`
 *   (comma separated). No wildcard hosts (a `*.vercel.app` wildcard would let
 *   any stranger's Vercel project call this API).
 * - Origin missing: allowed only for GET/HEAD. A state-changing request without
 *   Origin must carry `Sec-Fetch-Site: same-origin` (sent by every modern
 *   browser, absent from curl/scripts).
 */
export function isAllowedOrigin(request: Request, envObj?: EnvObject): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    const method = request.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return true;
    }
    const fetchSite = request.headers.get("sec-fetch-site");
    return fetchSite === "same-origin" || fetchSite === "none";
  }

  const originHost = hostOf(origin);
  if (!originHost) return false;

  const reqHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (reqHost && originHost === reqHost) return true;

  try {
    if (originHost === new URL(request.url).host.toLowerCase()) return true;
  } catch {
    /* relative or malformed request.url: fall through to configured origins */
  }

  if (isLocalHost(originHost) && !isProduction(envObj)) return true;

  const configured = [
    readEnv(envObj, "APP_URL"),
    readEnv(envObj, "VERCEL_PROJECT_PRODUCTION_URL"),
    ...readEnv(envObj, "ALLOWED_ORIGIN").split(","),
  ]
    .map((entry) => entry.trim())
    .filter(Boolean);

  return configured.some((entry) => hostOf(entry) === originHost);
}

/** Constant-time string comparison (avoids leaking the token via timing). */
export function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const left = enc.encode(a);
  const right = enc.encode(b);
  let diff = left.length ^ right.length;
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export type OwnerTokenResult = "ok" | "unconfigured" | "denied";

let warnedUnconfigured = false;

/**
 * - "unconfigured": no OWNER_API_TOKEN set (legacy open mode, origin check only).
 * - "ok": token configured and the request carries a matching token.
 * - "denied": token configured but missing/wrong.
 */
export function checkOwnerToken(
  request: Request,
  envObj?: EnvObject,
): OwnerTokenResult {
  const expected =
    readEnv(envObj, "OWNER_API_TOKEN") || readEnv(envObj, "SCAN_API_TOKEN");
  if (!expected) {
    if (!warnedUnconfigured && isProduction(envObj)) {
      warnedUnconfigured = true;
      console.warn(
        "[api-guard] OWNER_API_TOKEN is not set: paid/relay endpoints rely on the Origin check only. Set OWNER_API_TOKEN in Cloudflare Workers secrets or host env to lock them down.",
      );
    }
    return "unconfigured";
  }
  const provided = (
    request.headers.get("x-owner-token") ||
    request.headers.get("x-scan-token") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    ""
  ).trim();
  return provided && timingSafeEqualString(provided, expected)
    ? "ok"
    : "denied";
}

export function resetApiGuardWarningsForTest() {
  warnedUnconfigured = false;
}

export interface BoundedRateLimiter {
  check: (key: string, now?: number) => number | null;
  reset: () => void;
  size: () => number;
}

/**
 * Bounded per-key sliding-window rate limiter safe for long-lived serverless/edge
 * instances: prunes expired entries periodically and evicts oldest keys when
 * `maxKeys` is exceeded so attacker-generated IPs cannot grow memory unboundedly.
 */
export function createBoundedRateLimiter({
  windowMs,
  maxRequests,
  maxKeys = 5_000,
}: {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
}): BoundedRateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let checks = 0;

  return {
    check(key: string, now = Date.now()): number | null {
      checks += 1;
      if (checks % 128 === 0) {
        for (const [k, v] of buckets) {
          if (now >= v.resetAt) buckets.delete(k);
        }
      }
      const existing = buckets.get(key);
      if (!existing || now >= existing.resetAt) {
        if (!existing && buckets.size >= maxKeys) {
          for (const [k, v] of buckets) {
            if (now >= v.resetAt) buckets.delete(k);
          }
          if (buckets.size >= maxKeys) {
            const toEvict = Math.max(1, Math.floor(maxKeys * 0.1));
            let removed = 0;
            for (const k of buckets.keys()) {
              buckets.delete(k);
              removed += 1;
              if (removed >= toEvict) break;
            }
          }
        }
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return null;
      }
      if (existing.count >= maxRequests) {
        return Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      }
      existing.count += 1;
      return null;
    },
    reset() {
      buckets.clear();
      checks = 0;
    },
    size() {
      return buckets.size;
    },
  };
}

export function getClientIp(request: Request): string {
  const raw =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for") ||
    request.headers.get("x-real-ip") ||
    "local";
  return raw.split(",")[0]?.trim() || "local";
}

/**
 * Reads a request body as UTF-8 text while enforcing an actual byte ceiling
 * regardless of whether `Content-Length` is missing, chunked, or spoofed.
 * Returns `null` when the payload exceeds `maxBytes`.
 */
export async function readTextWithinLimit(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return null;
  }

  const reader = request.body?.getReader();
  if (!reader) {
    const text = await request.text();
    return new TextEncoder().encode(text).byteLength > maxBytes ? null : text;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
