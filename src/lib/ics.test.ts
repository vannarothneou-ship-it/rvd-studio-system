import { describe, expect, it } from "vitest";
import {
  buildIcsFromDB,
  buildKhHolidaysSubscriptionIcs,
  escapeIcsText,
  foldIcsLine,
  getCalendarSubscriptionUrls,
} from "./ics";
import { handleCalendarIcsRequest } from "./ics-endpoint";
import { getDB, type DB } from "./store";

function makePhase2CalendarDb(): DB {
  const base = getDB();
  const clientId = base.clients[0]?.id ?? "cli-1";
  const projectId = base.projects[0]?.id ?? "prj-1";

  return {
    ...base,
    workTasks: [
      {
        id: "wt-cal-1",
        code: "WRK-901",
        projectName: "DBG",
        company: "DBG",
        title: "Social Banner Pack (ស្លាកយីហោ)",
        designType: "Social Media",
        artworkCount: 4,
        status: "Design",
        startDate: "2026-11-26",
        dueDate: "2026-11-28",
        completedDate: "",
        notes: "Send final PNG + AI files",
        media: [],
      },
    ],
    projects: [
      {
        id: projectId,
        code: "RV-101",
        name: "Brand Identity Refresh",
        clientId,
        serviceId: base.services[0]?.id ?? "srv-1",
        status: "In production",
        start: "2026-11-20",
        due: "2026-12-05",
        delivered: "",
        quote: 650,
      },
    ],
    events: [
      {
        id: "ev-cal-1",
        title: "Client Review Milestone",
        date: "2026-11-27",
        allDay: true,
        scope: "Studio",
        kind: "milestone",
        projectId,
        recurrence: "monthly",
        notifyDaysBefore: 2,
        notes: "Present packaging mockups",
      },
    ],
    invoices: [
      {
        id: "inv-cal-1",
        no: "INV-2026-099",
        kind: "Invoice",
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        clientId,
        projectId,
        issue: "2026-11-10",
        due: "2026-11-30",
        currency: "USD",
        discount: 0,
        notes: "",
        items: [
          {
            id: "li-1",
            description: "Design fee",
            scope: "",
            timeline: "",
            qty: 1,
            price: 650,
          },
        ],
        images: [],
      },
    ],
    payments: [],
    reminders: [
      {
        id: "rm-bday",
        title: "Mom Birthday",
        date: "1975-12-10",
        category: "birthday",
        notifyDaysBefore: 5,
        repeatYearly: true,
        recurrence: "yearly",
        notes: "Order cake",
      },
      {
        id: "rm-odo",
        title: "Prius 2012 Oil & Filter",
        date: "2026-12-02",
        category: "car-odo",
        odoKm: 150000,
        currentOdoKm: 149750,
        intervalKm: 5000,
        notifyDaysBefore: 3,
        repeatYearly: false,
        recurrence: "none",
        notes: "0W-20 Toyota genuine",
      },
    ],
  };
}

describe("ics calendar export & Apple Calendar subscription", () => {
  it("escapes RFC 5545 punctuation and folds UTF-8 lines safely at 75 octets", () => {
    expect(escapeIcsText("A;B,C\\D\nLine2")).toBe("A\\;B\\,C\\\\D\\nLine2");

    const khmerLong =
      "SUMMARY:ពិធីបុណ្យអុំទូក បណ្តែតប្រទីប និងសំពះព្រះខែ អកអំបុក · RothVan Design Studio Phnom Penh";
    const folded = foldIcsLine(khmerLong);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    const encoder = new TextEncoder();
    for (const part of parts) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }
    // Continuation lines start with a single space and reconstruct exact UTF-8 string
    const unfolded =
      parts[0] +
      parts
        .slice(1)
        .map((p) => p.slice(1))
        .join("");
    expect(unfolded).toBe(khmerLong);
  });

  it("emits valid VEVENT, RRULE, and VALARM across tasks, projects, milestones, invoices, birthdays, car ODO, and KH holidays", () => {
    const db = makePhase2CalendarDb();
    const ics = buildIcsFromDB(db, {
      years: [2026],
      generatedAt: new Date("2026-11-26T00:00:00Z"),
    });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-TIMEZONE:Asia/Phnom_Penh");

    const unfolded = ics.replace(/\r\n /g, "");
    // Work task
    expect(unfolded).toContain("UID:wt-wt-cal-1@rothvandesign.app");
    expect(unfolded).toContain("[DBG] Social Banner Pack");
    // Studio project
    expect(unfolded).toContain("UID:prj-");
    expect(unfolded).toContain("[Studio] Brand Identity Refresh");
    // Milestone with monthly RRULE + 2-day VALARM
    expect(unfolded).toContain("UID:ev-ev-cal-1@rothvandesign.app");
    expect(unfolded).toContain("[Milestone] Client Review Milestone");
    expect(unfolded).toContain("RRULE:FREQ=MONTHLY");
    expect(unfolded).toContain("TRIGGER;RELATED=START:-P2D");
    // Due invoice
    expect(unfolded).toContain("UID:inv-inv-cal-1@rothvandesign.app");
    expect(unfolded).toContain("Invoice Due: INV-2026-099");
    expect(unfolded).toContain("$650.00");
    // Birthday with yearly RRULE + 5-day VALARM
    expect(unfolded).toContain("UID:rm-rm-bday@rothvandesign.app");
    expect(unfolded).toContain("Birthday: Mom Birthday");
    expect(unfolded).toContain("RRULE:FREQ=YEARLY");
    expect(unfolded).toContain("TRIGGER;RELATED=START:-P5D");
    // Car ODO reminder with km status (RFC 5545 escapes commas as \,)
    expect(unfolded).toContain("UID:rm-rm-odo@rothvandesign.app");
    expect(unfolded).toContain(
      "Car Service: Prius 2012 Oil & Filter (150\\,000 km)",
    );
    expect(unfolded).toContain("250 km left to 150\\,000 km");
    // Cambodia holiday
    expect(unfolded).toContain("Cambodia Holiday");
  });

  it("builds subscription feed and handles /api/calendar.ics GET, HEAD, and 405", async () => {
    const subIcs = buildKhHolidaysSubscriptionIcs({ years: [2026] });
    expect(subIcs).toContain("REFRESH-INTERVAL;VALUE=DURATION:P1D");
    expect(subIcs).toContain("BEGIN:VEVENT");

    const urls = getCalendarSubscriptionUrls("https://studio.example.com");
    expect(urls.httpsUrl).toBe("https://studio.example.com/api/calendar.ics");
    expect(urls.webcalUrl).toBe("webcal://studio.example.com/api/calendar.ics");

    const getRes = handleCalendarIcsRequest(
      new Request("https://studio.example.com/api/calendar.ics?kh=1&sel=1"),
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toContain("text/calendar");
    const body = await getRes.text();
    expect(body).toContain("BEGIN:VCALENDAR");

    const headRes = handleCalendarIcsRequest(
      new Request("https://studio.example.com/api/calendar.ics", {
        method: "HEAD",
      }),
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe("");

    const postRes = handleCalendarIcsRequest(
      new Request("https://studio.example.com/api/calendar.ics", {
        method: "POST",
      }),
    );
    expect(postRes.status).toBe(405);
  });
});
