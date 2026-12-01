import { z } from "zod";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 20;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

export const webPushSubscriptionSchema = z.object({
  endpoint: z.string().trim().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().trim().min(20).max(256),
    auth: z.string().trim().min(10).max(128),
  }),
});

export const webPushRequestSchema = z.object({
  action: z.enum(["send", "daily-brief", "test"]).default("send"),
  subscription: webPushSubscriptionSchema,
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(600),
  url: z
    .string()
    .trim()
    .max(200)
    .regex(/^\/[a-zA-Z0-9/_?=&%-]*$/, "URL must be a safe app-relative path")
    .optional(),
  tag: z.string().trim().max(80).optional(),
  urgency: z.enum(["very-low", "low", "normal", "high"]).optional(),
});

export type WebPushSubscriptionPayload = z.infer<
  typeof webPushSubscriptionSchema
>;
export type WebPushRequestPayload = z.infer<typeof webPushRequestSchema>;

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

  const extraRaw =
    (typeof envObj?.["ALLOWED_ORIGIN"] === "string"
      ? envObj["ALLOWED_ORIGIN"]
      : undefined) ||
    (typeof envObj?.["APP_URL"] === "string" ? envObj["APP_URL"] : undefined) ||
    process.env["ALLOWED_ORIGIN"] ||
    process.env["APP_URL"] ||
    "";
  if (extraRaw) {
    const allowed = extraRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (
      allowed.some((a) => {
        if (a === origin.toLowerCase() || a === originHost) return true;
        try {
          return new URL(a).host.toLowerCase() === originHost;
        } catch {
          return false;
        }
      })
    ) {
      return true;
    }
  }
  return false;
}

function resolveEnvValue(
  key: string,
  envObj?: Record<string, unknown>,
): string {
  const fromEnvObj =
    envObj && typeof envObj[key] === "string" ? String(envObj[key]) : "";
  return (fromEnvObj || process.env[key] || "").trim();
}

export function isSafePushEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host === "::1" ||
      host === "[::1]" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return Boolean(host);
  } catch {
    return false;
  }
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + "=".repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

async function hmacSha256(
  keyBytes: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, toArrayBuffer(data));
  return new Uint8Array(sig);
}

export async function createVapidAuthorizationHeader(params: {
  endpointUrl: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  subject: string;
  expirationSeconds?: number;
}): Promise<string> {
  const pubBytes = base64UrlDecode(params.vapidPublicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("Invalid VAPID public key format");
  }
  const privBytes = base64UrlDecode(params.vapidPrivateKey);
  if (privBytes.length !== 32) {
    throw new Error("Invalid VAPID private key format");
  }

  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));
  const d = base64UrlEncode(privBytes);

  const signingKey = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x, y, d },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const audience = new URL(params.endpointUrl).origin;
  const exp =
    Math.floor(Date.now() / 1000) +
    Math.min(24 * 3600, Math.max(60, params.expirationSeconds ?? 12 * 3600));

  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(
    enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payloadB64 = base64UrlEncode(
    enc.encode(
      JSON.stringify({
        aud: audience,
        exp,
        sub: params.subject,
      }),
    ),
  );
  const unsigned = `${headerB64}.${payloadB64}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    enc.encode(unsigned),
  );
  const jwt = `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;
  return `vapid t=${jwt}, k=${params.vapidPublicKey}`;
}

export async function encryptWebPushPayload(
  subscription: WebPushSubscriptionPayload,
  plaintextJson: string,
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(subscription.keys.p256dh);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Invalid subscription p256dh public key");
  }
  const authSecret = base64UrlDecode(subscription.keys.auth);
  if (authSecret.length !== 16) {
    throw new Error("Invalid subscription auth secret");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(uaPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const asPublicRaw = new Uint8Array(
    await crypto.subtle.exportKey("raw", asKeyPair.publicKey),
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPublicKey },
      asKeyPair.privateKey,
      256,
    ),
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();

  // RFC 8291 key schedule
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(
    enc.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicRaw,
  );
  const ikm = await hmacSha256(
    prkKey,
    concatBytes(keyInfo, new Uint8Array([1])),
  );

  const prk = await hmacSha256(salt, ikm);
  const cekInfo = enc.encode("Content-Encoding: aes128gcm\0\x01");
  const nonceInfo = enc.encode("Content-Encoding: nonce\0\x01");
  const cek = (await hmacSha256(prk, cekInfo)).slice(0, 16);
  const nonce = (await hmacSha256(prk, nonceInfo)).slice(0, 12);

  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    { name: "AES-GCM", length: 128 },
    false,
    ["encrypt"],
  );

  const paddedPlaintext = concatBytes(
    enc.encode(plaintextJson),
    new Uint8Array([0x02]),
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
      aesKey,
      toArrayBuffer(paddedPlaintext),
    ),
  );

  // aes128gcm content-coding header: salt (16) || rs (4) || idlen (1) || keyid (65)
  const header = new Uint8Array(16 + 4 + 1 + asPublicRaw.length);
  header.set(salt, 0);
  const view = new DataView(header.buffer);
  view.setUint32(16, 4096, false);
  header[20] = asPublicRaw.length;
  header.set(asPublicRaw, 21);

  return concatBytes(header, ciphertext);
}

export async function handleWebPushRequest(
  request: Request,
  env?: unknown,
): Promise<Response> {
  const envObj =
    env && typeof env === "object"
      ? (env as Record<string, unknown>)
      : undefined;

  if (!isAllowedOriginHeader(request, envObj)) {
    return jsonReply({ ok: false, error: "Forbidden origin" }, 403);
  }

  const vapidPublicKey = resolveEnvValue("VAPID_PUBLIC_KEY", envObj);
  const vapidPrivateKey = resolveEnvValue("VAPID_PRIVATE_KEY", envObj);
  const vapidSubject =
    resolveEnvValue("VAPID_SUBJECT", envObj) ||
    "mailto:rothvandesign@gmail.com";
  const configured = Boolean(vapidPublicKey && vapidPrivateKey);

  if (request.method === "GET") {
    return jsonReply({
      ok: true,
      configured,
      vapidPublicKey: configured ? vapidPublicKey : null,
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
      { ok: false, error: "Too many push requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }

  if (!configured) {
    return jsonReply(
      {
        ok: false,
        configured: false,
        error: "Web Push service is not configured on the server.",
      },
      503,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonReply({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const parsed = webPushRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonReply({ ok: false, error: "Invalid Web Push payload" }, 400);
  }

  const { subscription, title, body, url, tag, urgency } = parsed.data;
  if (!isSafePushEndpointUrl(subscription.endpoint)) {
    return jsonReply({ ok: false, error: "Invalid push endpoint URL" }, 400);
  }

  try {
    const encryptedBody = await encryptWebPushPayload(
      subscription,
      JSON.stringify({
        title,
        body,
        url: url || "/calendar",
        tag: tag || "rothvan-ledger-brief",
      }),
    );

    const authHeader = await createVapidAuthorizationHeader({
      endpointUrl: subscription.endpoint,
      vapidPublicKey,
      vapidPrivateKey,
      subject: vapidSubject,
    });

    const upstream = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: urgency || "normal",
      },
      body: toArrayBuffer(encryptedBody),
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok && upstream.status !== 201 && upstream.status !== 202) {
      return jsonReply(
        {
          ok: false,
          expired: upstream.status === 404 || upstream.status === 410,
          error: "Push service rejected the notification delivery.",
        },
        upstream.status === 404 || upstream.status === 410 ? 410 : 502,
      );
    }

    return jsonReply({ ok: true, sent: true });
  } catch {
    return jsonReply(
      { ok: false, error: "Failed to encrypt or deliver Web Push message." },
      502,
    );
  }
}

export function resetWebPushRateLimitsForTest() {
  ipBuckets.clear();
}
