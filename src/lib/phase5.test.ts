import { describe, expect, it, vi } from "vitest";
import bundledKhJson from "@/data/kh-holidays.json";
import {
  buildCalendarReschedulePatch,
  isCalendarIdReschedulable,
  resolveRescheduleTargetById,
} from "@/lib/calendar-reschedule";
import { buildIcsFromDB, buildKhHolidaysSubscriptionIcs } from "@/lib/ics";
import { handleCalendarIcsRequest } from "@/lib/ics-endpoint";
import {
  buildSpecialDaysForYears,
  getBundledCambodiaHolidays,
  getCambodiaHolidays,
  parseCustomHolidayImportJson,
} from "@/lib/kh-holidays";
import { buildDailyBriefAlertPayload } from "@/lib/notifications";
import {
  completeCarOdoService,
  getDueCalendarEvents,
  getDueReminders,
  snoozeReminder,
} from "@/lib/reminders";
import {
  getDB,
  type CalendarEventRecord,
  type CalendarReminder,
  type DB,
} from "@/lib/store";
import {
  base64UrlEncode,
  createVapidAuthorizationHeader,
  encryptWebPushPayload,
  handleWebPushRequest,
  isSafePushEndpointUrl,
  resetWebPushRateLimitsForTest,
} from "@/lib/web-push-server";

function makeCleanCalDB(): DB {
  const base = getDB();
  return {
    ...base,
    settings: {
      ...base.settings,
      holidayOverrides: { hiddenIds: [], custom: [] },
    },
    workTasks: [
      {
        id: "wt-p5",
        code: "WRK-501",
        title: "Pchum Ben Promo Banner",
        status: "Design",
        designType: "Social Post",
        artworkCount: 2,
        projectName: "DBG",
        company: "DBG",
        startDate: "2026-11-20",
        dueDate: "2026-11-22",
        completedDate: "",
        conceptOnly: false,
        notes: "",
        media: [],
      },
    ],
    projects: [
      {
        id: "prj-p5",
        code: "PRJ-501",
        clientId: base.clients[0]?.id ?? "cli-1",
        serviceId: base.services[0]?.id ?? "svc-1",
        name: "Brand Identity Refresh",
        status: "In production",
        start: "2026-11-18",
        due: "2026-11-25",
        delivered: "",
        quote: 900,
      },
    ],
    events: [
      {
        id: "ev-p5",
        title: "Client Presentation",
        date: "2026-11-28",
        endDate: "2026-11-29",
        allDay: true,
        scope: "Studio",
        kind: "milestone",
        recurrence: "none",
        notifyDaysBefore: 2,
        notes: "Bring print mockups",
        createdAt: "2026-11-01T00:00:00Z",
      },
    ],
    reminders: [
      {
        id: "rm-p5-odo",
        title: "Prius 2012 Engine Oil",
        date: "2026-11-25",
        category: "car-odo",
        odoKm: 80000,
        currentOdoKm: 80200,
        intervalKm: 5000,
        notifyDaysBefore: 3,
        repeatYearly: false,
        recurrence: "none",
        notes: "0W-20 synthetic",
      },
      {
        id: "rm-p5-bday",
        title: "Mom Birthday",
        date: "2026-12-03",
        category: "birthday",
        notifyDaysBefore: 5,
        repeatYearly: true,
        recurrence: "yearly",
        notes: "",
      },
    ],
    invoices: [
      {
        id: "inv-p5-1",
        kind: "Invoice",
        no: "RVIN-261150",
        clientId: base.clients[0]?.id ?? "cli-1",
        projectId: "prj-p5",
        issue: "2026-11-10",
        due: "2026-11-29",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-p5-1",
            description: "Brand kit",
            scope: "Design",
            timeline: "2 weeks",
            qty: 1,
            price: 500,
          },
        ],
        images: [],
      },
      {
        id: "quo-p5-1",
        kind: "Quotation",
        no: "RVQ-261151",
        clientId: base.clients[0]?.id ?? "cli-1",
        projectId: "",
        issue: "2026-11-20",
        due: "2026-12-05",
        followUp: "2026-11-30",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "it-p5-2",
            description: "Packaging series",
            scope: "Print",
            timeline: "3 weeks",
            qty: 1,
            price: 750,
          },
        ],
        images: [],
      },
    ],
    payments: [],
  };
}

describe("Phase 5 — Bundled & editable Cambodian Holiday JSON", () => {
  it("loads bundled kh-holidays.json and returns official fixed + movable dates", () => {
    expect(bundledKhJson.version).toBe(1);
    expect(bundledKhJson.fixed.length).toBeGreaterThanOrEqual(12);
    const holidays2026 = getBundledCambodiaHolidays(2026);
    expect(holidays2026.some((h) => h.date === "2026-04-14")).toBe(true);
    expect(holidays2026.some((h) => h.date === "2026-11-09")).toBe(true);
    expect(holidays2026.some((h) => h.title.includes("Water Festival"))).toBe(
      true,
    );
  });

  it("supports hiding, editing bundled entries, yearly leap-day recurrence, and JSON import", () => {
    const bundled = getBundledCambodiaHolidays(2026);
    const first = bundled[0]!;

    const overrides = {
      hiddenIds: [bundled[1]!.id],
      custom: [
        {
          id: first.id,
          date: "2026-01-02",
          title: "Observed Holiday",
          khTitle: "ថ្ងៃឈប់សម្រាក",
          kind: "kh-public" as const,
          repeatYearly: false,
        },
        {
          id: "custom-leap",
          date: "2024-02-29",
          title: "Studio Anniversary",
          kind: "popular" as const,
          repeatYearly: true,
        },
      ],
    };

    const merged2026 = getCambodiaHolidays(2026, overrides);
    expect(merged2026.some((d) => d.id === bundled[1]!.id)).toBe(false);
    const editedFirst = merged2026.find((d) => d.id === first.id);
    expect(editedFirst?.date).toBe("2026-01-02");
    expect(editedFirst?.title).toBe("Observed Holiday");
    expect(editedFirst?.isCustom).toBe(true);

    const leap2025 = buildSpecialDaysForYears(
      [2025],
      { khHolidays: false, thngaiSel: false, popular: true },
      overrides,
    );
    expect(
      leap2025.some(
        (d) => d.date === "2025-02-28" && d.title === "Studio Anniversary",
      ),
    ).toBe(true);

    const leap2028 = buildSpecialDaysForYears(
      [2028],
      { khHolidays: false, thngaiSel: false, popular: true },
      overrides,
    );
    expect(
      leap2028.some(
        (d) => d.date === "2028-02-29" && d.title === "Studio Anniversary",
      ),
    ).toBe(true);

    const parsed = parseCustomHolidayImportJson(
      JSON.stringify({
        hiddenIds: ["kh-2026-01-01"],
        custom: [
          {
            date: "2026-08-18",
            title: "Studio Retreat",
            kind: "kh-public",
            repeatYearly: true,
          },
        ],
      }),
    );
    expect(parsed.hiddenIds).toEqual(["kh-2026-01-01"]);
    expect(parsed.custom[0]?.title).toBe("Studio Retreat");
    expect(() => parseCustomHolidayImportJson("{}")).toThrow();
  });
});

describe("Phase 5 — Overdue reminders, snooze & Car ODO service workflow", () => {
  it("surfaces N-days-before AND overdue reminders plus km-overdue ODO alerts", () => {
    const db = makeCleanCalDB();
    const due = getDueReminders(db.reminders ?? [], "2026-11-30");

    const odoAlert = due.find((d) => d.reminder.id === "rm-p5-odo");
    expect(odoAlert).toBeDefined();
    expect(odoAlert?.daysUntil).toBe(-5);

    const bdayAlert = due.find((d) => d.reminder.id === "rm-p5-bday");
    expect(bdayAlert).toBeDefined();
    expect(bdayAlert?.daysUntil).toBe(3);

    // Even 60 days past target date, ODO due by km still triggers
    const staleOdo: CalendarReminder = {
      ...db.reminders![0]!,
      date: "2026-08-01",
    };
    expect(getDueReminders([staleOdo], "2026-11-30")).toHaveLength(1);
  });

  it("snoozes one-time and recurring reminders and advances Car ODO service", () => {
    const db = makeCleanCalDB();
    const odo = db.reminders![0]!;
    const snoozedOneTime = snoozeReminder(odo, 2, "2026-11-30");
    expect(snoozedOneTime.date).toBe("2026-12-02");
    expect(snoozedOneTime.dismissedForDate).toBe("");

    const bday = db.reminders![1]!;
    const snoozedRecurring = snoozeReminder(bday, 1, "2026-11-30");
    expect(snoozedRecurring.dismissedForDate).toBe("2026-12-03");
    expect(getDueReminders([snoozedRecurring], "2026-11-30")).toHaveLength(0);

    const serviced = completeCarOdoService(odo, 80250, "2026-11-30");
    expect(serviced.currentOdoKm).toBe(80250);
    expect(serviced.odoKm).toBe(85250);
    expect(serviced.date).toBe("2027-05-29");
  });

  it("surfaces overdue calendar events within lookback window", () => {
    const ev: CalendarEventRecord = {
      id: "ev-late",
      title: "Client Sign-off",
      date: "2026-11-27",
      allDay: true,
      scope: "Studio",
      kind: "deadline",
      recurrence: "none",
      notifyDaysBefore: 1,
      notes: "",
    };
    const hits = getDueCalendarEvents([ev], "2026-11-30");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.daysUntil).toBe(-3);
  });
});

describe("Phase 5 — Drag & mobile reschedule engine with Undo", () => {
  it("reschedules and reverts all 6 calendar item types (work, studio, event, reminder, invoice, follow-up)", () => {
    const db = makeCleanCalDB();

    const ids = [
      "wt:wt-p5",
      "prj:prj-p5",
      "ev:ev-p5:2026-11-28",
      "rm:rm-p5-odo:2026-11-25",
      "inv:inv-p5-1",
      "inv:quo-p5-1",
    ];
    for (const id of ids) {
      expect(isCalendarIdReschedulable(id)).toBe(true);
      const target = resolveRescheduleTargetById(db, id);
      expect(target).not.toBeNull();
      const patch = buildCalendarReschedulePatch(db, target!, "2026-12-12");
      expect(patch?.changed).toBe(true);
      const nextDb = patch!.apply(db);
      const revertedDb = patch!.revert(nextDb);

      if (id.startsWith("wt:")) {
        expect(nextDb.workTasks?.find((w) => w.id === "wt-p5")?.startDate).toBe(
          "2026-12-12",
        );
        expect(nextDb.workTasks?.find((w) => w.id === "wt-p5")?.dueDate).toBe(
          "2026-12-14",
        );
        expect(
          revertedDb.workTasks?.find((w) => w.id === "wt-p5")?.startDate,
        ).toBe("2026-11-20");
      } else if (id.startsWith("prj:")) {
        expect(nextDb.projects.find((p) => p.id === "prj-p5")?.start).toBe(
          "2026-12-12",
        );
        expect(nextDb.projects.find((p) => p.id === "prj-p5")?.due).toBe(
          "2026-12-19",
        );
        expect(revertedDb.projects.find((p) => p.id === "prj-p5")?.due).toBe(
          "2026-11-25",
        );
      } else if (id.startsWith("ev:")) {
        expect(nextDb.events?.find((e) => e.id === "ev-p5")?.date).toBe(
          "2026-12-12",
        );
        expect(nextDb.events?.find((e) => e.id === "ev-p5")?.endDate).toBe(
          "2026-12-13",
        );
        expect(revertedDb.events?.find((e) => e.id === "ev-p5")?.date).toBe(
          "2026-11-28",
        );
      } else if (id.startsWith("rm:")) {
        expect(nextDb.reminders?.find((r) => r.id === "rm-p5-odo")?.date).toBe(
          "2026-12-12",
        );
        expect(
          revertedDb.reminders?.find((r) => r.id === "rm-p5-odo")?.date,
        ).toBe("2026-11-25");
      } else if (id === "inv:inv-p5-1") {
        expect(nextDb.invoices.find((i) => i.id === "inv-p5-1")?.due).toBe(
          "2026-12-12",
        );
        expect(revertedDb.invoices.find((i) => i.id === "inv-p5-1")?.due).toBe(
          "2026-11-29",
        );
      } else if (id === "inv:quo-p5-1") {
        expect(nextDb.invoices.find((i) => i.id === "quo-p5-1")?.followUp).toBe(
          "2026-12-12",
        );
        expect(
          revertedDb.invoices.find((i) => i.id === "quo-p5-1")?.followUp,
        ).toBe("2026-11-30");
      }
    }
  });
});

describe("Phase 5 — ICS feed & Holiday Overrides export", () => {
  it("exports valid RFC 5545 ICS including custom holiday overrides & VALARM", () => {
    const db = makeCleanCalDB();
    db.settings.holidayOverrides = {
      hiddenIds: [],
      custom: [
        {
          id: "kh-custom-studio-off",
          date: "2026-12-24",
          title: "RothVan Studio Winter Break",
          khTitle: "ថ្ងៃឈប់សម្រាកស្ទូឌីយោ",
          kind: "kh-public",
          repeatYearly: false,
        },
      ],
    };

    const fullIcs = buildIcsFromDB(db, { years: [2026] });
    expect(fullIcs).toContain("BEGIN:VCALENDAR");
    expect(fullIcs).toContain("BEGIN:VALARM");
    expect(fullIcs).toContain("RothVan Studio Winter Break");
    expect(fullIcs).toContain("RVIN-261150");
    // Ensure UTF-8 line folding <= 75 bytes per line
    const encoder = new TextEncoder();
    for (const rawLine of fullIcs.split("\r\n")) {
      expect(encoder.encode(rawLine).length).toBeLessThanOrEqual(75);
    }

    const subIcs = buildKhHolidaysSubscriptionIcs({
      years: [2026],
      holidayOverrides: db.settings.holidayOverrides,
    });
    expect(subIcs).toContain("RothVan Studio Winter Break");
    expect(subIcs).toContain("X-PUBLISHED-TTL:P1D");
  });

  it("handles /api/calendar.ics ?year= and rejects non-GET/HEAD with 405", async () => {
    const okRes = handleCalendarIcsRequest(
      new Request("https://rothvan.test/api/calendar.ics?year=2027&kh=1&sel=0"),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toContain("text/calendar");
    const body = await okRes.text();
    expect(body).toContain("20270414");
    expect(body).not.toContain("ថ្ងៃសីល");

    const badRes = handleCalendarIcsRequest(
      new Request("https://rothvan.test/api/calendar.ics", { method: "POST" }),
    );
    expect(badRes.status).toBe(405);
    expect(badRes.headers.get("allow")).toBe("GET, HEAD");
  });
});

describe("Phase 5 — Daily Brief notification payload & Web Push RFC 8291 / VAPID endpoint", () => {
  it("formats Daily Brief alert payload with priority & due alerts", () => {
    const db = makeCleanCalDB();
    const payload = buildDailyBriefAlertPayload(db, "2026-11-30");
    expect(payload.title).toContain("RothVan Daily Brief");
    expect(payload.severity).toBe("urgent");
    expect(payload.pushBody.length).toBeGreaterThan(10);
    expect(payload.items.some((i) => i.label.includes("Prius"))).toBe(true);
  });

  it("validates origins, SSRF endpoints, and performs RFC 8291 AES-128-GCM + VAPID ES256 signing", async () => {
    resetWebPushRateLimitsForTest();

    expect(
      isSafePushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc"),
    ).toBe(true);
    expect(
      isSafePushEndpointUrl("http://fcm.googleapis.com/fcm/send/abc"),
    ).toBe(false);
    expect(isSafePushEndpointUrl("https://localhost/push")).toBe(false);
    expect(isSafePushEndpointUrl("https://192.168.1.5/push")).toBe(false);

    // GET unconfigured
    const getUnconf = await handleWebPushRequest(
      new Request("https://rothvan.test/api/web-push", { method: "GET" }),
      {},
    );
    expect(getUnconf.status).toBe(200);
    expect(await getUnconf.json()).toEqual({
      ok: true,
      configured: false,
      vapidPublicKey: null,
    });

    // Cross-origin rejected
    const crossOrigin = await handleWebPushRequest(
      new Request("https://rothvan.test/api/web-push", {
        method: "POST",
        headers: {
          host: "rothvan.test",
          origin: "https://evil.example",
        },
        body: "{}",
      }),
      {},
    );
    expect(crossOrigin.status).toBe(403);

    // Real P-256 key generation for both VAPID and User Agent subscription
    const vapidPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const vapidPubRaw = new Uint8Array(
      await crypto.subtle.exportKey("raw", vapidPair.publicKey),
    );
    const vapidPrivJwk = await crypto.subtle.exportKey(
      "jwk",
      vapidPair.privateKey,
    );
    const vapidPublicKey = base64UrlEncode(vapidPubRaw);
    const vapidPrivateKey = vapidPrivJwk.d!;

    const uaPair = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const uaPubRaw = new Uint8Array(
      await crypto.subtle.exportKey("raw", uaPair.publicKey),
    );
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint-1",
      keys: {
        p256dh: base64UrlEncode(uaPubRaw),
        auth: base64UrlEncode(authSecret),
      },
    };

    const encrypted = await encryptWebPushPayload(
      subscription,
      JSON.stringify({ title: "Daily Brief", body: "Test push" }),
    );
    // aes128gcm header = 16 salt + 4 rs + 1 idlen(65) + 65 pubkey = 86 bytes + ciphertext
    expect(encrypted[20]).toBe(65);
    expect(encrypted.byteLength).toBeGreaterThan(86 + 16);

    const authHeader = await createVapidAuthorizationHeader({
      endpointUrl: subscription.endpoint,
      vapidPublicKey,
      vapidPrivateKey,
      subject: "mailto:roth@rothvan.test",
    });
    expect(authHeader.startsWith("vapid t=")).toBe(true);
    expect(authHeader).toContain(`, k=${vapidPublicKey}`);

    // Missing VAPID -> 503 sanitized without exposing any keys
    const unconfPost = await handleWebPushRequest(
      new Request("https://rothvan.test/api/web-push", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "daily-brief",
          subscription,
          title: "Daily Brief",
          body: "All clear",
        }),
      }),
      {},
    );
    expect(unconfPost.status).toBe(503);

    // Configured + mocked 201 fetch delivery
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 410 }));

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidPublicKey,
        VAPID_PRIVATE_KEY: vapidPrivateKey,
        VAPID_SUBJECT: "mailto:roth@rothvan.test",
      };

      const sentRes = await handleWebPushRequest(
        new Request("https://rothvan.test/api/web-push", {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            action: "daily-brief",
            subscription,
            title: "Daily Brief",
            body: "2 overdue items",
            url: "/calendar",
          }),
        }),
        env,
      );
      expect(sentRes.status).toBe(200);
      expect(await sentRes.json()).toEqual({ ok: true, sent: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const expiredRes = await handleWebPushRequest(
        new Request("https://rothvan.test/api/web-push", {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            action: "daily-brief",
            subscription,
            title: "Daily Brief",
            body: "2 overdue items",
          }),
        }),
        env,
      );
      expect(expiredRes.status).toBe(410);
      expect(await expiredRes.json()).toMatchObject({
        ok: false,
        expired: true,
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
