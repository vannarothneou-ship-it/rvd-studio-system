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
        "[api-guard] OWNER_API_TOKEN is not set: paid/relay endpoints rely on the Origin check only. Set OWNER_API_TOKEN in Vercel to lock them down.",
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
