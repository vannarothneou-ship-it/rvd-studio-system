import { z } from "zod";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 15;
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

export const telegramNotifyRequestSchema = z.object({
  title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(2000),
  chatId: z
    .string()
    .trim()
    .regex(/^(-?\d{5,20}|@[a-zA-Z0-9_]{5,32})$/)
    .optional(),
  severity: z.enum(["info", "warning", "urgent"]).optional(),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(160),
        detail: z.string().trim().max(160).optional(),
      }),
    )
    .max(12)
    .optional(),
});

export type TelegramNotifyRequest = z.infer<typeof telegramNotifyRequestSchema>;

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

export function escapeTelegramHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function formatTelegramMessageHtml(
  payload: TelegramNotifyRequest,
): string {
  const badge =
    payload.severity === "urgent"
      ? "🚨"
      : payload.severity === "warning"
        ? "⏰"
        : "📌";
  const parts = [
    `${badge} <b>${escapeTelegramHtml(payload.title)}</b>`,
    escapeTelegramHtml(payload.message),
  ];
  if (payload.items && payload.items.length > 0) {
    const lines = payload.items.map((item) => {
      const lbl = escapeTelegramHtml(item.label);
      const det = item.detail
        ? ` — <i>${escapeTelegramHtml(item.detail)}</i>`
        : "";
      return `• ${lbl}${det}`;
    });
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n").slice(0, 3900);
}

export async function handleTelegramNotifyRequest(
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

  if (request.method === "GET") {
    const botToken = resolveEnvValue("TELEGRAM_BOT_TOKEN", envObj);
    const defaultChatId = resolveEnvValue("TELEGRAM_CHAT_ID", envObj);
    return jsonReply({
      ok: true,
      configured: Boolean(botToken),
      hasDefaultChatId: Boolean(defaultChatId),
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
      { ok: false, error: "Too many reminder requests. Try again shortly." },
      429,
      { "retry-after": String(retryAfter) },
    );
  }

  const botToken = resolveEnvValue("TELEGRAM_BOT_TOKEN", envObj);
  if (!botToken) {
    return jsonReply(
      {
        ok: false,
        configured: false,
        error:
          "Telegram bot is not configured on the server (set TELEGRAM_BOT_TOKEN).",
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

  const parsed = telegramNotifyRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonReply({ ok: false, error: "Invalid notification payload" }, 400);
  }

  const chatId =
    parsed.data.chatId || resolveEnvValue("TELEGRAM_CHAT_ID", envObj);
  if (!chatId) {
    return jsonReply(
      {
        ok: false,
        error:
          "Enter a Telegram Chat ID in Settings or set TELEGRAM_CHAT_ID on the server.",
      },
      400,
    );
  }

  const text = formatTelegramMessageHtml(parsed.data);

  try {
    const upstream = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );

    const upstreamJson = (await upstream.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };

    if (!upstream.ok || !upstreamJson.ok) {
      return jsonReply(
        {
          ok: false,
          error:
            "Telegram rejected the message. Check Chat ID and bot permissions.",
        },
        upstream.status >= 400 && upstream.status < 500 ? 400 : 502,
      );
    }

    return jsonReply({ ok: true, sent: true });
  } catch {
    return jsonReply(
      { ok: false, error: "Failed to reach Telegram API." },
      502,
    );
  }
}

export function resetTelegramRateLimitsForTest() {
  ipBuckets.clear();
}
