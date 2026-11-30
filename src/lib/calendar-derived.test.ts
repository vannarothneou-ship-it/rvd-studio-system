import { describe, expect, it } from "vitest";
import { buildDerivedCalendarItems } from "./calendar-derived";
import { emptyDB } from "./store";

describe("buildDerivedCalendarItems", () => {
  it("derives unified calendar items from tasks, milestones, invoice due dates, reminders, events, and Cambodia holidays", () => {
    const db = emptyDB();
    db.clients.push({
      id: "c1",
      code: "CL-001",
      name: "Somerset Phnom Penh",
      type: "Enterprise",
      industry: "Hospitality",
      contact: "Dara",
      email: "",
      telegram: "",
      phone: "",
      source: "Referral",
      status: "Active",
      notes: "",
    });
    db.projects.push({
      id: "p1",
      code: "PRJ-001",
      clientId: "c1",
      serviceId: "s1",
      name: "Wayfinding Signage",
      status: "In production",
      start: "2026-11-05",
      due: "2026-11-20",
      delivered: "",
      quote: 1200,
    });
    db.workTasks = [
      {
        id: "wt1",
        code: "WRK-001",
        title: "Deliver Khmer typography lockup",
        status: "Design",
        designType: "Branding & Identity",
        artworkCount: 2,
        projectName: "DBG",
        company: "DBG",
        startDate: "2026-11-10",
        dueDate: "2026-11-15",
        completedDate: "",
        notes: "",
        media: [],
      },
    ];
    db.invoices.push({
      id: "inv1",
      no: "INV-2026-01",
      kind: "Invoice",
      clientId: "c1",
      projectId: "p1",
      issue: "2026-11-01",
      due: "2026-11-25",
      currency: "USD",
      discount: 0,
      sent: true,
      showSchedule: false,
      includeTerms: true,
      includeRates: false,
      notes: "",
      items: [
        {
          id: "it1",
          description: "Design fee",
          scope: "",
          timeline: "",
          qty: 1,
          price: 800,
        },
      ],
      images: [],
    });
    db.reminders = [
      {
        id: "rm1",
        title: "Prius oil change",
        date: "2026-11-18",
        category: "car-odo",
        odoKm: 135000,
        currentOdoKm: 134750,
        notifyDaysBefore: 7,
        notes: "Synthetic 0W-20",
      },
    ];
    db.events = [
      {
        id: "ev1",
        title: "Client sign-off walk",
        date: "2026-11-22",
        allDay: true,
        scope: "Studio",
        kind: "milestone",
        notes: "",
      },
    ];

    const items = buildDerivedCalendarItems(db, {
      years: [2026],
      todayIso: "2026-11-28",
      holidays: { khHolidays: true, thngaiSel: false, popular: false },
    });

    expect(items.some((i) => i.source === "task" && i.sourceId === "wt1")).toBe(
      true,
    );
    expect(
      items.some(
        (i) => i.source === "milestone" && i.sourceId === "p1" && i.overdue,
      ),
    ).toBe(true);
    const invItem = items.find(
      (i) => i.source === "invoice-due" && i.sourceId === "inv1",
    );
    expect(invItem).toBeDefined();
    expect(invItem?.overdue).toBe(true);
    expect(invItem?.amountLabel).toBe("$800.00");

    const odoItem = items.find(
      (i) => i.source === "reminder" && i.sourceId === "rm1",
    );
    expect(odoItem?.title).toContain("135,000 km");
    expect(odoItem?.subtitle).toContain("250 km left");

    expect(
      items.some((i) => i.source === "milestone" && i.sourceId === "ev1"),
    ).toBe(true);
    expect(
      items.some((i) => i.source === "holiday" && i.date === "2026-11-09"),
    ).toBe(true);
  });
});
