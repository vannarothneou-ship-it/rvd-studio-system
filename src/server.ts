import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { handleAiRequest } from "./ai/server";
import { handleBakongRequest } from "./lib/bakong-server";
import { handleCalendarIcsRequest } from "./lib/ics-endpoint";
import { handleScanReceiptRequest } from "./lib/receipt-scanner";
import { handleSupabaseRequest } from "./lib/supabase-server";
import { handleR2Request } from "./lib/r2-server";
import { handleR2SyncRequest } from "./lib/r2-sync-server";
import { handlePortfolioMetadataRequest } from "./lib/portfolio-metadata-server";
import { handlePortfolioDocumentsRequest } from "./lib/portfolio-documents-server";
import { handleTelegramNotifyRequest } from "./lib/telegram-notify";
import { handleWebPushRequest } from "./lib/web-push-server";

type ServerEntry = {
  fetch: (
    request: Request,
    env: unknown,
    ctx: unknown,
  ) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(
    consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`),
  );
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as {
      unhandled?: unknown;
      message?: unknown;
    };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const runtimeEnv =
        env && typeof env === "object"
          ? env
          : ((
              request as {
                runtime?: { cloudflare?: { env?: unknown } };
              }
            ).runtime?.cloudflare?.env ??
            (globalThis as { __env__?: unknown }).__env__);
      const url = new URL(request.url);
      if (url.pathname === "/api/ai") {
        return await handleAiRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/scan-receipt") {
        return await handleScanReceiptRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/calendar.ics") {
        return handleCalendarIcsRequest(request);
      }
      if (url.pathname === "/api/telegram-notify") {
        return await handleTelegramNotifyRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/web-push") {
        return await handleWebPushRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/portfolio-storage") {
        return await handleR2Request(request, runtimeEnv);
      }
      if (url.pathname === "/api/cloud-sync") {
        return await handleR2SyncRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/portfolio-metadata") {
        return await handlePortfolioMetadataRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/portfolio-documents") {
        return await handlePortfolioDocumentsRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/supabase") {
        return await handleSupabaseRequest(request, runtimeEnv);
      }
      if (url.pathname === "/api/bakong") {
        return await handleBakongRequest(request, runtimeEnv);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, runtimeEnv, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
