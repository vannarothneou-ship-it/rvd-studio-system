import { z } from "zod";
import {
  checkOwnerToken,
  createBoundedRateLimiter,
  isAllowedOrigin,
  readEnv,
} from "./api-guard";
import { applySnapshotDelta, snapshotDeltaSchema } from "./sync-delta";

const MAX_BODY_BYTES = 4_000_000;
const PRESIGN_TTL_SECONDS = 120;
const DEFAULT_SYNC_KEY = "rothvan-sync/ledger-snapshot.json";

const rateLimiter = createBoundedRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  maxKeys: 5_000,
});

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("inspect") }),
  z.object({ action: z.literal("pull") }),
  z.object({
    action: z.literal("push"),
    snapshot: z.record(z.unknown()),
    schemaVersion: z.number().int().positive().max(100).default(5),
    expectedUpdatedAt: z.string().nullable().optional(),
    force: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("delta"),
    delta: snapshotDeltaSchema,
    schemaVersion: z.number().int().positive().max(100).default(5),
    expectedUpdatedAt: z.string().nullable().optional(),
  }),
]);

type Env = Record<string, unknown> | undefined;

interface WorkersR2Bucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

interface WorkersKVNamespace {
  get(key: string, type?: "text"): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface R2SyncConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  objectKey: string;
}

type R2SyncBackend =
  | {
      kind: "kv";
      kv: WorkersKVNamespace;
      bucket: string;
      objectKey: string;
    }
  | {
      kind: "binding";
      binding: WorkersR2Bucket;
      bucket: string;
      objectKey: string;
    }
  | {
      kind: "s3";
      cfg: R2SyncConfig;
      bucket: string;
      objectKey: string;
    };

function getWorkersKVBinding(env?: Env): WorkersKVNamespace | null {
  if (!env) return null;
  const candidate = env["STUDIO_SYNC_KV"];
  if (
    candidate &&
    typeof candidate === "object" &&
    typeof (candidate as Partial<WorkersKVNamespace>).get === "function" &&
    typeof (candidate as Partial<WorkersKVNamespace>).put === "function"
  ) {
    return candidate as WorkersKVNamespace;
  }
  return null;
}

function getWorkersR2Binding(env?: Env): WorkersR2Bucket | null {
  if (!env) return null;
  const candidate = env["STUDIO_SYNC_BUCKET"] ?? env["R2_BUCKET"];
  if (
    candidate &&
    typeof candidate === "object" &&
    typeof (candidate as Partial<WorkersR2Bucket>).get === "function" &&
    typeof (candidate as Partial<WorkersR2Bucket>).put === "function"
  ) {
    return candidate as WorkersR2Bucket;
  }
  return null;
}

function getR2SyncBackend(env?: Env): R2SyncBackend | null {
  const objectKey =
    readEnv(env, "R2_SYNC_OBJECT_KEY").replace(/^\/+/, "") || DEFAULT_SYNC_KEY;
  const kv = getWorkersKVBinding(env);
  if (kv) {
    return {
      kind: "kv",
      kv,
      bucket: "Cloudflare KV (STUDIO_SYNC_KV)",
      objectKey,
    };
  }
  const binding = getWorkersR2Binding(env);
  if (binding) {
    return {
      kind: "binding",
      binding,
      bucket: readEnv(env, "R2_BUCKET_NAME") || "rothvan-studio",
      objectKey,
    };
  }
  const cfg = getR2SyncConfig(env);
  if (!cfg) return null;
  return {
    kind: "s3",
    cfg,
    bucket: cfg.bucket,
    objectKey: cfg.objectKey,
  };
}

interface StoredCloudEnvelope {
  schemaVersion: number;
  updatedAt: string;
  snapshot: Record<string, unknown>;
}

function getR2SyncConfig(env?: Env): R2SyncConfig | null {
  const accountId = readEnv(env, "R2_ACCOUNT_ID");
  const accessKeyId = readEnv(env, "R2_ACCESS_KEY_ID");
  const secretAccessKey = readEnv(env, "R2_SECRET_ACCESS_KEY");
  const bucket = readEnv(env, "R2_BUCKET_NAME");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  const endpoint =
    readEnv(env, "R2_S3_ENDPOINT") ||
    `https://${accountId}.r2.cloudflarestorage.com`;
  const objectKey =
    readEnv(env, "R2_SYNC_OBJECT_KEY").replace(/^\/+/, "") || DEFAULT_SYNC_KEY;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }
    return {
      accountId,
      accessKeyId,
      secretAccessKey,
      bucket,
      endpoint: parsed.origin,
      objectKey,
    };
  } catch {
    return null;
  }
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

function encodePath(path: string): string {
  return path
    .split("/")
    .map((part) =>
      encodeURIComponent(part).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join("/");
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function sha256(value: string): Promise<string> {
  return hex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
}

async function hmac(
  key: ArrayBuffer | Uint8Array,
  value: string,
): Promise<ArrayBuffer> {
  const source = key instanceof Uint8Array ? key : new Uint8Array(key);
  const raw = new Uint8Array(source.byteLength);
  raw.set(source);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    raw.buffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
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
    .map(([k, v]) => [encodeQuery(k), encodeQuery(v)] as const)
    .sort(([aK, aV], [bK, bV]) =>
      aK < bK ? -1 : aK > bK ? 1 : aV < bV ? -1 : aV > bV ? 1 : 0,
    )
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

async function presignR2Url(
  cfg: R2SyncConfig,
  method: "GET" | "PUT",
  contentType?: string,
): Promise<string> {
  const url = new URL(
    `/${encodeURIComponent(cfg.bucket)}/${encodePath(cfg.objectKey)}`,
    cfg.endpoint,
  );
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const canonicalHeaders: Record<string, string> = {
    host: url.host,
    ...(contentType ? { "content-type": contentType } : {}),
  };
  const signedHeaders = Object.keys(canonicalHeaders).sort().join(";");
  const headersStr = Object.keys(canonicalHeaders)
    .sort()
    .map((k) => `${k}:${canonicalHeaders[k]}\n`)
    .join("");
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(PRESIGN_TTL_SECONDS),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonical = [
    method,
    url.pathname,
    canonicalQuery(params),
    headersStr,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256(canonical),
  ].join("\n");
  const keyBytes = await signingKey(cfg.secretAccessKey, date);
  params["X-Amz-Signature"] = hex(await hmac(keyBytes, stringToSign));
  url.search = canonicalQuery(params);
  return url.toString();
}

function summarizeSnapshotCounts(
  snapshot: Record<string, unknown>,
): Record<string, number> {
  const arrayKeys = [
    "clients",
    "projects",
    "invoices",
    "payments",
    "expenses",
    "workTasks",
    "reminders",
    "notes",
  ];
  const counts: Record<string, number> = {};
  for (const key of arrayKeys) {
    const val = snapshot[key];
    if (Array.isArray(val)) counts[key] = val.length;
  }
  return counts;
}

function parseEnvelopePayload(
  parsed: Partial<StoredCloudEnvelope> | null,
): StoredCloudEnvelope | null {
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !parsed.snapshot ||
    typeof parsed.snapshot !== "object"
  ) {
    return null;
  }
  return {
    schemaVersion:
      typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 5,
    updatedAt:
      typeof parsed.updatedAt === "string" && parsed.updatedAt.trim()
        ? parsed.updatedAt
        : "1970-01-01T00:00:00.000Z",
    snapshot: parsed.snapshot,
  };
}

async function readEnvelopeFromR2(
  backend: R2SyncBackend,
): Promise<StoredCloudEnvelope | null> {
  if (backend.kind === "kv") {
    const raw = await backend.kv.get(backend.objectKey, "text");
    if (!raw) return null;
    try {
      return parseEnvelopePayload(
        JSON.parse(raw) as Partial<StoredCloudEnvelope> | null,
      );
    } catch {
      return null;
    }
  }
  if (backend.kind === "binding") {
    const obj = await backend.binding.get(backend.objectKey);
    if (!obj) return null;
    const raw = await obj.text();
    try {
      return parseEnvelopePayload(
        JSON.parse(raw) as Partial<StoredCloudEnvelope> | null,
      );
    } catch {
      return null;
    }
  }
  const url = await presignR2Url(backend.cfg, "GET");
  const res = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`R2 read failed (HTTP ${res.status})`);
  }
  const parsed = (await res.json()) as Partial<StoredCloudEnvelope> | null;
  return parseEnvelopePayload(parsed);
}

async function writeEnvelopeToR2(
  backend: R2SyncBackend,
  envelope: StoredCloudEnvelope,
): Promise<void> {
  const contentType = "application/json";
  const serialized = JSON.stringify(envelope);
  if (backend.kind === "kv") {
    await backend.kv.put(backend.objectKey, serialized);
    return;
  }
  if (backend.kind === "binding") {
    await backend.binding.put(backend.objectKey, serialized, {
      httpMetadata: { contentType },
    });
    return;
  }
  const url = await presignR2Url(backend.cfg, "PUT", contentType);
  const res = await fetch(url, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: serialized,
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`R2 write failed (HTTP ${res.status})`);
  }
}

export async function handleR2SyncRequest(
  request: Request,
  env?: unknown,
): Promise<Response> {
  const envObj =
    env && typeof env === "object" ? (env as Record<string, unknown>) : undefined;

  if (!isAllowedOrigin(request, envObj)) {
    return jsonReply({ ok: false, error: "Forbidden origin" }, 403);
  }

  const backend = getR2SyncBackend(envObj);
  const hasOwnerToken = Boolean(
    readEnv(envObj, "OWNER_API_TOKEN") || readEnv(envObj, "SCAN_API_TOKEN"),
  );

  if (request.method === "GET") {
    return jsonReply({
      ok: true,
      configured: Boolean(backend),
      hasOwnerToken,
      backendKind: backend?.kind ?? null,
      bucket: backend?.bucket ?? "",
      objectKey: backend?.objectKey ?? DEFAULT_SYNC_KEY,
    });
  }

  if (request.method !== "POST") {
    return jsonReply({ ok: false, error: "Method not allowed" }, 405);
  }

  const clientIp = (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0] ||
    "local"
  ).trim();
  const retryAfter = rateLimiter.check(clientIp);
  if (retryAfter !== null) {
    return jsonReply(
      { ok: false, error: "Too many sync requests. Please retry shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }

  if (!backend) {
    return jsonReply(
      {
        ok: false,
        error:
          "Cloudflare sync is not configured on this server. Bind STUDIO_SYNC_KV or STUDIO_SYNC_BUCKET, or set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.",
      },
      503,
    );
  }

  // Require OWNER_API_TOKEN for R2 ledger sync so financial data is always authenticated
  const tokenCheck = checkOwnerToken(request, envObj);
  if (tokenCheck === "unconfigured") {
    return jsonReply(
      {
        ok: false,
        error:
          "Set OWNER_API_TOKEN in your server environment to protect Cloudflare R2 Cloud Sync.",
      },
      503,
    );
  }
  if (tokenCheck === "denied") {
    return jsonReply(
      {
        ok: false,
        error: "Invalid or missing Studio Sync Passcode (OWNER_API_TOKEN).",
      },
      401,
    );
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonReply(
      { ok: false, error: "Snapshot payload exceeds 4 MB limit." },
      413,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return jsonReply({ ok: false, error: "Invalid JSON body." }, 400);
  }

  const validated = requestSchema.safeParse(parsedJson);
  if (!validated.success) {
    return jsonReply(
      {
        ok: false,
        error:
          validated.error.issues[0]?.message ?? "Invalid cloud sync payload.",
      },
      400,
    );
  }

  const payload = validated.data;

  try {
    if (payload.action === "inspect") {
      const existing = await readEnvelopeFromR2(backend);
      if (!existing) {
        return jsonReply({
          ok: true,
          exists: false,
          schemaVersion: null,
          updatedAt: null,
          counts: null,
        });
      }
      return jsonReply({
        ok: true,
        exists: true,
        schemaVersion: existing.schemaVersion,
        updatedAt: existing.updatedAt,
        counts: summarizeSnapshotCounts(existing.snapshot),
      });
    }

    if (payload.action === "pull") {
      const existing = await readEnvelopeFromR2(backend);
      if (!existing) {
        return jsonReply({
          ok: true,
          exists: false,
          snapshot: null,
          schemaVersion: null,
          updatedAt: null,
        });
      }
      return jsonReply({
        ok: true,
        exists: true,
        snapshot: existing.snapshot,
        schemaVersion: existing.schemaVersion,
        updatedAt: existing.updatedAt,
      });
    }

    if (payload.action === "delta") {
      const current = await readEnvelopeFromR2(backend);
      if (!current) {
        return jsonReply(
          {
            ok: false,
            needsFullPush: true,
            error: "No cloud snapshot exists yet; push full snapshot first.",
          },
          404,
        );
      }
      if (
        payload.expectedUpdatedAt !== undefined &&
        current.updatedAt !== payload.expectedUpdatedAt
      ) {
        return jsonReply(
          {
            ok: false,
            conflict: true,
            cloudUpdatedAt: current.updatedAt,
            error:
              "Another device pushed a newer snapshot to Cloudflare. Pull first or force push.",
          },
          409,
        );
      }

      const merged = applySnapshotDelta(current.snapshot, payload.delta);
      const updatedAt = new Date().toISOString();
      const envelope: StoredCloudEnvelope = {
        schemaVersion: payload.schemaVersion,
        updatedAt,
        snapshot: merged,
      };
      await writeEnvelopeToR2(backend, envelope);

      return jsonReply({
        ok: true,
        mode: "delta",
        syncedAt: updatedAt,
        updatedAt,
        changedKeys: payload.delta.changedKeys,
        counts: summarizeSnapshotCounts(merged),
      });
    }

    // action === "push"
    if (!payload.force && payload.expectedUpdatedAt !== undefined) {
      const current = await readEnvelopeFromR2(backend);
      if (current && current.updatedAt !== payload.expectedUpdatedAt) {
        return jsonReply(
          {
            ok: false,
            conflict: true,
            cloudUpdatedAt: current.updatedAt,
            error:
              "Another device pushed a newer snapshot to Cloudflare R2. Pull first or force push.",
          },
          409,
        );
      }
    }

    const updatedAt = new Date().toISOString();
    const envelope: StoredCloudEnvelope = {
      schemaVersion: payload.schemaVersion,
      updatedAt,
      snapshot: payload.snapshot,
    };
    await writeEnvelopeToR2(backend, envelope);

    return jsonReply({
      ok: true,
      mode: "full",
      syncedAt: updatedAt,
      updatedAt,
      counts: summarizeSnapshotCounts(payload.snapshot),
    });
  } catch (err) {
    return jsonReply(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Cloudflare R2 sync request failed.",
      },
      502,
    );
  }
}

export function resetR2SyncRateLimitsForTest() {
  rateLimiter.reset();
}
