import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import { computeVirtualWindow } from "@/components/rv/VirtualList";
import { collectDueNotificationAlerts } from "@/lib/notifications";
import {
  formatTelegramMessageHtml,
  handleTelegramNotifyRequest,
  resetTelegramRateLimitsForTest,
} from "@/lib/telegram-notify";
import { getDB, type DB } from "@/lib/store";

describe("Phase 7 — performance virtual windowing, PWA & notifications", () => {
  afterEach(() => {
    resetTelegramRateLimitsForTest();
    vi.restoreAllMocks();
  });

  it("computeVirtualWindow calculates accurate bounds, overscan and zero-length safety", () => {
    expect(
      computeVirtualWindow({
        itemCount: 0,
        itemHeight: 68,
        scrollTop: 120,
        viewportHeight: 500,
      }),
    ).toEqual({
      startIndex: 0,
      endIndex: -1,
      offsetTop: 0,
      totalHeight: 0,
    });

    const mid = computeVirtualWindow({
      itemCount: 120,
      itemHeight: 60,
      scrollTop: 1200, // item 20
      viewportHeight: 480, // 8 visible rows (20..27)
      overscan: 3,
    });
    expect(mid.startIndex).toBe(17);
    expect(mid.endIndex).toBe(30);
    expect(mid.offsetTop).toBe(17 * 60);
    expect(mid.totalHeight).toBe(120 * 60);

    const end = computeVirtualWindow({
      itemCount: 30,
      itemHeight: 50,
      scrollTop: 1400,
      viewportHeight: 400,
      overscan: 4,
    });
    expect(end.endIndex).toBe(29);
    expect(end.startIndex).toBeGreaterThanOrEqual(0);
  });

  it("handleTelegramNotifyRequest enforces origin, server env config, HTML escaping, and zero secret leaks", async () => {
    const badOriginReq = new Request(
      "https://app.example.com/api/telegram-notify",
      {
        method: "POST",
        headers: {
          origin: "https://evil.example.net",
          host: "app.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Hi", message: "Test" }),
      },
    );
    const badOriginRes = await handleTelegramNotifyRequest(badOriginReq, {
      TELEGRAM_BOT_TOKEN: "123456:SECRET_TOKEN",
    });
    expect(badOriginRes.status).toBe(403);

    const missingTokenReq = new Request(
      "https://app.example.com/api/telegram-notify",
      {
        method: "POST",
        headers: {
          origin: "https://app.example.com",
          host: "app.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Test", message: "Hello" }),
      },
    );
    const missingTokenRes = await handleTelegramNotifyRequest(
      missingTokenReq,
      {},
    );
    expect(missingTokenRes.status).toBe(503);

    const badChatIdReq = new Request(
      "https://app.example.com/api/telegram-notify",
      {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          title: "Test",
          message: "Hello",
          chatId: "bad",
        }),
      },
    );
    const badChatIdRes = await handleTelegramNotifyRequest(badChatIdReq, {
      TELEGRAM_BOT_TOKEN: "123456:SECRET_TOKEN",
    });
    expect(badChatIdRes.status).toBe(400);

    const secretToken = "987654321:ULTRA_SECRET_BOT_KEY";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const okReq = new Request("https://app.example.com/api/telegram-notify", {
      method: "POST",
      headers: {
        origin: "https://app.example.com",
        host: "app.example.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: "Invoice <INV-01> & Due",
        message: "Total > $500",
        chatId: "123456789",
        severity: "urgent",
      }),
    });
    const okRes = await handleTelegramNotifyRequest(okReq, {
      TELEGRAM_BOT_TOKEN: secretToken,
    });
    expect(okRes.status).toBe(200);
    const jsonText = await okRes.text();
    expect(jsonText).not.toContain(secretToken);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const html = formatTelegramMessageHtml({
      title: "A & B <test>",
      message: "Value > 0",
      severity: "warning",
    });
    expect(html).toContain("A &amp; B &lt;test&gt;");
    expect(html).toContain("Value &gt; 0");
  });

  it("collectDueNotificationAlerts gathers reminders, car ODO alerts, events, and overdue sent invoices", () => {
    const base = getDB();
    const refDate = "2026-11-27";
    const seeded: DB = {
      ...base,
      clients: [
        {
          id: "c-p7",
          code: "RVD-99",
          name: "Somerset Phnom Penh",
          type: "Corporate",
          industry: "Hospitality",
          contact: "Sokha",
          email: "",
          telegram: "",
          phone: "",
          source: "Direct",
          status: "Active",
          notes: "",
        },
      ],
      invoices: [
        {
          id: "inv-p7",
          no: "INV-P7-01",
          kind: "Invoice",
          clientId: "c-p7",
          projectId: "",
          issue: "2026-11-01",
          due: "2026-11-20",
          currency: "USD",
          discount: 0,
          sent: true,
          showSchedule: false,
          includeTerms: false,
          includeRates: false,
          notes: "",
          images: [],
          items: [
            {
              id: "it1",
              description: "Design",
              scope: "Brand identity",
              timeline: "1 week",
              qty: 1,
              price: 800,
            },
          ],
        },
      ],
      payments: [],
      reminders: [
        {
          id: "rem-bday",
          title: "Mom Birthday",
          date: "2026-11-27",
          category: "birthday",
          notifyDaysBefore: 3,
          repeatYearly: true,
          notes: "",
        },
        {
          id: "rem-odo",
          title: "Prius Oil Change",
          date: "2026-11-28",
          category: "car-odo",
          odoKm: 155000,
          currentOdoKm: 155120,
          notifyDaysBefore: 7,
          repeatYearly: false,
          notes: "",
        },
      ],
      events: [
        {
          id: "evt-1",
          title: "Client Review Call",
          date: "2026-11-27",
          allDay: false,
          kind: "event",
          recurrence: "none",
          notifyDaysBefore: 1,
          scope: "Studio",
          notes: "",
        },
      ],
    };

    const alerts = collectDueNotificationAlerts(seeded, refDate);
    expect(
      alerts.some((a) => a.kind === "reminder" && a.title === "Mom Birthday"),
    ).toBe(true);
    expect(
      alerts.some(
        (a) =>
          a.kind === "odo" &&
          a.severity === "urgent" &&
          a.title === "Prius Oil Change",
      ),
    ).toBe(true);
    expect(
      alerts.some(
        (a) => a.kind === "event" && a.title === "Client Review Call",
      ),
    ).toBe(true);
    expect(
      alerts.some(
        (a) =>
          a.kind === "invoice" &&
          a.severity === "urgent" &&
          a.title.includes("INV-P7-01"),
      ),
    ).toBe(true);
  });

  it("PWA manifest & service worker support installability, update prompt, tessdata cache & push handlers", () => {
    const root = process.cwd();
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, "public", "manifest.json"), "utf8"),
    ) as {
      display: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };

    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512")).toBe(true);
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);

    const swSource = fs.readFileSync(
      path.join(root, "public", "sw.js"),
      "utf8",
    );
    expect(swSource).toContain("SKIP_WAITING");
    expect(swSource).toContain("/tessdata/");
    expect(swSource).toContain('addEventListener("push"');
    expect(swSource).toContain('addEventListener("notificationclick"');
  });
});
