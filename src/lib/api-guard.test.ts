import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkOwnerToken,
  createBoundedRateLimiter,
  isAllowedOrigin,
  resetApiGuardWarningsForTest,
  timingSafeEqualString,
} from "./api-guard";
import {
  handleTelegramNotifyRequest,
  resetTelegramRateLimitsForTest,
} from "./telegram-notify";

const APP = "https://rvd-studio-system.vercel.app";

function req(
  method: string,
  headers: Record<string, string> = {},
  url = `${APP}/api/ai`,
) {
  return new Request(url, { method, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiGuardWarningsForTest();
  resetTelegramRateLimitsForTest();
});

describe("isAllowedOrigin", () => {
  it("accepts a same-host browser origin", () => {
    expect(isAllowedOrigin(req("POST", { origin: APP }))).toBe(true);
  });

  it("rejects any other *.vercel.app project (no wildcard hosts)", () => {
    expect(
      isAllowedOrigin(req("POST", { origin: "https://attacker.vercel.app" })),
    ).toBe(false);
  });

  it("accepts APP_URL and ALLOWED_ORIGIN entries for other hosts", () => {
    const other = req("POST", { origin: "https://studio.rothvan.design" });
    expect(isAllowedOrigin(other, {})).toBe(false);
    expect(
      isAllowedOrigin(other, { APP_URL: "https://studio.rothvan.design" }),
    ).toBe(true);
    expect(
      isAllowedOrigin(other, {
        ALLOWED_ORIGIN: "https://x.test, studio.rothvan.design",
      }),
    ).toBe(true);
  });

  it("blocks state-changing requests that carry no Origin", () => {
    expect(isAllowedOrigin(req("POST"))).toBe(false);
    expect(
      isAllowedOrigin(req("POST", { "sec-fetch-site": "cross-site" })),
    ).toBe(false);
  });

  it("allows POST without Origin only when the browser says same-origin", () => {
    expect(
      isAllowedOrigin(req("POST", { "sec-fetch-site": "same-origin" })),
    ).toBe(true);
  });

  it("allows read-only requests without Origin (calendar clients, health checks)", () => {
    expect(isAllowedOrigin(req("GET"))).toBe(true);
    expect(isAllowedOrigin(req("HEAD"))).toBe(true);
  });

  it("allows localhost in development but not in production", () => {
    const local = req("POST", { origin: "http://localhost:3000" });
    expect(isAllowedOrigin(local, { NODE_ENV: "development" })).toBe(true);
    expect(isAllowedOrigin(local, { NODE_ENV: "production" })).toBe(false);
    expect(isAllowedOrigin(local, { VERCEL_ENV: "production" })).toBe(false);
  });

  it("rejects malformed Origin values", () => {
    expect(isAllowedOrigin(req("POST", { origin: "not a url" }))).toBe(false);
  });
});

describe("checkOwnerToken", () => {
  it("is open (legacy mode) when no token is configured", () => {
    expect(checkOwnerToken(req("POST"), {})).toBe("unconfigured");
  });

  it("accepts Bearer, x-owner-token and legacy x-scan-token", () => {
    const env = { OWNER_API_TOKEN: "s3cret-token" };
    expect(
      checkOwnerToken(
        req("POST", { authorization: "Bearer s3cret-token" }),
        env,
      ),
    ).toBe("ok");
    expect(
      checkOwnerToken(req("POST", { "x-owner-token": "s3cret-token" }), env),
    ).toBe("ok");
    expect(
      checkOwnerToken(req("POST", { "x-scan-token": "s3cret-token" }), env),
    ).toBe("ok");
  });

  it("honours the legacy SCAN_API_TOKEN name", () => {
    expect(checkOwnerToken(req("POST", {}), { SCAN_API_TOKEN: "legacy" })).toBe(
      "denied",
    );
    expect(
      checkOwnerToken(req("POST", { authorization: "Bearer legacy" }), {
        SCAN_API_TOKEN: "legacy",
      }),
    ).toBe("ok");
  });

  it("denies missing and wrong tokens", () => {
    const env = { OWNER_API_TOKEN: "s3cret-token" };
    expect(checkOwnerToken(req("POST"), env)).toBe("denied");
    expect(
      checkOwnerToken(req("POST", { authorization: "Bearer nope" }), env),
    ).toBe("denied");
  });

  it("compares strings without short-circuiting on length", () => {
    expect(timingSafeEqualString("abc", "abc")).toBe(true);
    expect(timingSafeEqualString("abc", "abd")).toBe(false);
    expect(timingSafeEqualString("abc", "abcd")).toBe(false);
    expect(timingSafeEqualString("", "")).toBe(true);
  });
});

describe("handleTelegramNotifyRequest hardening", () => {
  const body = JSON.stringify({
    title: "Reminder",
    message: "Invoice due",
    chatId: "999999999",
  });
  const headers = {
    origin: APP,
    "content-type": "application/json",
  };

  it("rejects unauthenticated relay requests when OWNER_API_TOKEN is set", async () => {
    const res = await handleTelegramNotifyRequest(
      new Request(`${APP}/api/telegram-notify`, {
        method: "POST",
        headers,
        body,
      }),
      { TELEGRAM_BOT_TOKEN: "123:abc", OWNER_API_TOKEN: "owner-secret" },
    );
    expect(res.status).toBe(401);
  });

  it("never lets the request body redirect messages away from a pinned TELEGRAM_CHAT_ID", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await handleTelegramNotifyRequest(
      new Request(`${APP}/api/telegram-notify`, {
        method: "POST",
        headers,
        body,
      }),
      { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_CHAT_ID: "111111111" },
    );

    expect(res.status).toBe(200);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(String(call[1].body)) as { chat_id: string };
    expect(sent.chat_id).toBe("111111111");
  });
});

describe("createBoundedRateLimiter", () => {
  it("enforces maxRequests within the window and resets after expiry", () => {
    const limiter = createBoundedRateLimiter({
      windowMs: 10_000,
      maxRequests: 2,
      maxKeys: 10,
    });
    expect(limiter.check("1.2.3.4", 1000)).toBeNull();
    expect(limiter.check("1.2.3.4", 2000)).toBeNull();
    expect(limiter.check("1.2.3.4", 3000)).toBeGreaterThan(0);
    expect(limiter.check("1.2.3.4", 12_000)).toBeNull();
  });

  it("caps stored keys under IP floods so memory stays bounded", () => {
    const limiter = createBoundedRateLimiter({
      windowMs: 60_000,
      maxRequests: 5,
      maxKeys: 10,
    });
    for (let i = 0; i < 30; i += 1) {
      limiter.check(`10.0.0.${i}`, 1000);
    }
    expect(limiter.size()).toBeLessThanOrEqual(10);
  });
});
