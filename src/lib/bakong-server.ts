import { z } from "zod";
import { buildBakongDeeplink, khqrMd5 } from "@/lib/khqr";

const BAKONG_SANDBOX_BASE = "https://sit-api-bakong.nbc.gov.kh";
const BAKONG_PROD_BASE = "https://api-bakong.nbc.gov.kh";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 30;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

const bakongPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("checkByMd5"),
    md5: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{32}$/i, "Valid 32-character KHQR MD5 hash required"),
  }),
  z.object({
    action: z.literal("generateDeeplink"),
    payload: z.string().trim().min(12, "Valid KHQR payload required"),
    callbackUrl: z.string().trim().optional(),
    appName: z.string().trim().max(40).optional(),
    appIconUrl: z.string().trim().optional(),
  }),
]);

export interface BakongEnvConfig {
  token: string;
  sandbox: boolean;
  baseUrl: string;
  endpointHost: string;
  callbackUrl: string;
}

function readEnv(
  envObj: Record<string, unknown> | undefined,
  key: string,
): string {
  const fromObj = typeof envObj?.[key] === "string" ? envObj[key] : "";
  const fromProc =
    typeof process !== "undefined" ? (process.env[key] ?? "") : "";
  return (fromObj || fromProc).trim();
}

export function resolveBakongConfig(
  envObj?: Record<string, unknown>,
): BakongEnvConfig {
  const token = readEnv(envObj, "BAKONG_API_TOKEN");
  const sandboxRaw = readEnv(envObj, "BAKONG_SANDBOX").toLowerCase();
  const sandbox =
    sandboxRaw === "" || sandboxRaw === "true" || sandboxRaw === "1";
  const baseUrl = sandbox ? BAKONG_SANDBOX_BASE : BAKONG_PROD_BASE;
  const callbackUrl = readEnv(envObj, "BAKONG_CALLBACK_URL");
  return {
    token,
    sandbox,
    baseUrl,
    endpointHost: new URL(baseUrl).host,
    callbackUrl,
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

function isAllowedOriginHeader(
  request: Request,
  envObj?: Record<string, unknown>,
): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const reqHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (reqHost && originHost === reqHost) return true;

  const appUrl = readEnv(envObj, "APP_URL");
  if (appUrl) {
    try {
      if (new URL(appUrl).host.toLowerCase() === originHost) return true;
    } catch {
      // ignore invalid APP_URL
    }
  }

  const extra = readEnv(envObj, "ALLOWED_ORIGIN");
  if (extra) {
    const allowed = extra
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.some((a) => a === origin.toLowerCase() || a === originHost)) {
      return true;
    }
  }
  return false;
}

function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for") || "";
  return (
    xff.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local"
  );
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export async function handleBakongRequest(
  request: Request,
  env?: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const envObj =
    env && typeof env === "object"
      ? (env as Record<string, unknown>)
      : undefined;

  if (!isAllowedOriginHeader(request, envObj)) {
    return jsonReply({ error: "Origin not allowed." }, 403);
  }

  const config = resolveBakongConfig(envObj);

  if (request.method === "GET") {
    return jsonReply({
      configured: Boolean(config.token),
      mode: config.sandbox ? "sandbox" : "production",
      endpointHost: config.endpointHost,
      hasCallbackUrl: Boolean(sanitizeHttpUrl(config.callbackUrl)),
    });
  }

  if (request.method !== "POST") {
    return jsonReply({ error: "Method not allowed." }, 405, {
      allow: "GET, POST",
    });
  }

  const retryAfter = checkRateLimit(getClientIp(request));
  if (retryAfter !== null) {
    return jsonReply(
      { error: "Too many Bakong verification checks. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonReply({ error: "Invalid JSON request body." }, 400);
  }

  const parsed = bakongPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonReply(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid Bakong request payload.",
      },
      400,
    );
  }

  const body = parsed.data;
  const mode = config.sandbox ? "sandbox" : "production";

  if (body.action === "generateDeeplink") {
    const callbackUrl =
      sanitizeHttpUrl(body.callbackUrl) || sanitizeHttpUrl(config.callbackUrl);
    const appIconUrl = sanitizeHttpUrl(body.appIconUrl);
    const appName = body.appName?.trim() || "RothVan Studio Ledger";
    const md5 = khqrMd5(body.payload);

    if (config.token) {
      try {
        const res = await fetchImpl(
          `${config.baseUrl}/v1/generate_deeplink_by_qr`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${config.token}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              qr: body.payload,
              sourceInfo: {
                appName,
                ...(appIconUrl ? { appIconUrl } : {}),
                ...(callbackUrl ? { appDeepLinkCallback: callbackUrl } : {}),
              },
            }),
            signal: AbortSignal.timeout(10_000),
          },
        );
        const data = (await res.json()) as {
          responseCode?: number;
          responseMessage?: string;
          data?: { shortLink?: string };
        };
        if (res.ok && data?.responseCode === 0 && data.data?.shortLink) {
          return jsonReply({
            ok: true,
            mode,
            source: "bakong-api",
            shortLink: data.data.shortLink,
            md5,
          });
        }
      } catch {
        // Fall back to canonical Bakong web QR link when upstream deeplink API is unavailable
      }
    }

    const shortLink = buildBakongDeeplink({
      payload: body.payload,
      callbackUrl,
      appName,
      appIconUrl,
    });
    return jsonReply({
      ok: true,
      mode,
      source: "fallback-url",
      shortLink,
      md5,
    });
  }

  // action === "checkByMd5"
  if (!config.token) {
    return jsonReply(
      {
        error:
          "Bakong Open API is not configured yet. Add BAKONG_API_TOKEN (and keep BAKONG_SANDBOX=true for sandbox testing) in server secrets.",
        configured: false,
        mode,
        endpointHost: config.endpointHost,
      },
      503,
    );
  }

  try {
    const upstream = await fetchImpl(
      `${config.baseUrl}/v1/check_transaction_by_md5`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ md5: body.md5.toLowerCase() }),
        signal: AbortSignal.timeout(12_000),
      },
    );

    const payload = (await upstream.json().catch(() => ({}))) as {
      responseCode?: number;
      responseMessage?: string;
      errorCode?: number | null;
      data?: {
        hash?: string;
        fromAccountId?: string;
        toAccountId?: string;
        currency?: string;
        amount?: number;
        description?: string;
        createdDateMs?: number;
        acknowledgedDateMs?: number;
      } | null;
    };

    if (!upstream.ok) {
      return jsonReply(
        {
          error:
            payload.responseMessage ||
            `Bakong ${mode} API returned HTTP ${upstream.status}.`,
          configured: true,
          mode,
          endpointHost: config.endpointHost,
        },
        upstream.status >= 500 ? 502 : upstream.status,
      );
    }

    const paid = payload.responseCode === 0 && Boolean(payload.data);
    return jsonReply({
      ok: true,
      configured: true,
      mode,
      endpointHost: config.endpointHost,
      md5: body.md5.toLowerCase(),
      paid,
      responseCode: payload.responseCode ?? null,
      responseMessage:
        payload.responseMessage ||
        (paid ? "Payment verified" : "Transaction not yet received"),
      transaction:
        paid && payload.data
          ? {
              hash: payload.data.hash ?? "",
              fromAccountId: payload.data.fromAccountId ?? "",
              toAccountId: payload.data.toAccountId ?? "",
              currency: payload.data.currency === "KHR" ? "KHR" : "USD",
              amount: Number(payload.data.amount ?? 0),
              description: payload.data.description ?? "",
              acknowledgedDateMs:
                payload.data.acknowledgedDateMs ??
                payload.data.createdDateMs ??
                0,
            }
          : null,
    });
  } catch (err) {
    return jsonReply(
      {
        error:
          err instanceof Error
            ? `Bakong verification failed: ${err.message}`
            : "Bakong verification request failed.",
        configured: true,
        mode,
        endpointHost: config.endpointHost,
      },
      502,
    );
  }
}
