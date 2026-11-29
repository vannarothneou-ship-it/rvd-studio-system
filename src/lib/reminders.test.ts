import { describe, expect, it } from "vitest";
import {
  daysUntilIso,
  expandOccurrencesInRange,
  formatOdoKm,
  getCarOdoStatus,
  getDueCalendarEvents,
  getDueReminders,
  getEventsForYear,
  getRemindersForYear,
  nextOccurrenceDate,
  nextOccurrenceForPattern,
} from "./reminders";
import type { CalendarEventRecord, CalendarReminder } from "./store";

describe("calendar reminders, recurrence, events & ODO alerts", () => {
  const birthday: CalendarReminder = {
    id: "r1",
    title: "Kid Birthday",
    date: "2020-11-22",
    category: "birthday",
    notifyDaysBefore: 5,
    repeatYearly: true,
    notes: "Cake & gift",
  };

  const carService: CalendarReminder = {
    id: "r2",
    title: "Prius 2012 Oil Change",
    date: "2026-11-20",
    category: "car-odo",
    odoKm: 142500,
    notifyDaysBefore: 3,
    repeatYearly: false,
    notes: "0W-20 synthetic",
  };

  it("computes next occurrence for yearly recurring birthdays and leap days", () => {
    expect(nextOccurrenceDate(birthday, "2026-11-19")).toBe("2026-11-22");
    expect(nextOccurrenceDate(birthday, "2026-11-25")).toBe("2027-11-22");

    const leapBday: CalendarReminder = {
      ...birthday,
      date: "2024-02-29",
    };
    expect(nextOccurrenceDate(leapBday, "2026-02-01")).toBe("2026-02-28");
  });

  it("expands daily, weekly, monthly (with month-end clamping), and yearly recurrences", () => {
    expect(
      expandOccurrencesInRange(
        "2026-11-01",
        "daily",
        "2026-11-03",
        "2026-11-05",
      ),
    ).toEqual(["2026-11-03", "2026-11-04", "2026-11-05"]);

    expect(
      expandOccurrencesInRange(
        "2026-11-02",
        "weekly",
        "2026-11-01",
        "2026-11-20",
      ),
    ).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);

    expect(
      expandOccurrencesInRange(
        "2026-01-31",
        "monthly",
        "2026-01-01",
        "2026-04-30",
      ),
    ).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);

    expect(
      nextOccurrenceForPattern("2026-01-31", "monthly", "2026-02-10"),
    ).toBe("2026-02-28");
    expect(nextOccurrenceForPattern("2026-11-02", "weekly", "2026-11-10")).toBe(
      "2026-11-16",
    );
  });

  it("triggers prior-day alerts within notifyDaysBefore and skips dismissed occurrences", () => {
    const due = getDueReminders([birthday, carService], "2026-11-19");
    expect(due).toHaveLength(2);
    expect(due[0]!.reminder.id).toBe("r2");
    expect(due[0]!.daysUntil).toBe(1);
    expect(due[1]!.reminder.id).toBe("r1");
    expect(due[1]!.daysUntil).toBe(3);

    const dismissed: CalendarReminder = {
      ...carService,
      dismissedForDate: "2026-11-20",
    };
    const afterDismiss = getDueReminders([birthday, dismissed], "2026-11-19");
    expect(afterDismiss).toHaveLength(1);
    expect(afterDismiss[0]!.reminder.id).toBe("r1");
  });

  it("evaluates car ODO maintenance status and triggers alerts when km threshold is approaching or exceeded", () => {
    const approaching: CalendarReminder = {
      ...carService,
      date: "2026-12-28",
      currentOdoKm: 142150,
    };
    const st = getCarOdoStatus(approaching);
    expect(st?.remainingKm).toBe(350);
    expect(st?.isApproachingByKm).toBe(true);
    expect(st?.isDueByKm).toBe(false);

    // Date is 39 days away (> notifyDaysBefore), but km is <= 500 so getDueReminders triggers it
    const dueKm = getDueReminders([approaching], "2026-11-19");
    expect(dueKm).toHaveLength(1);
    expect(dueKm[0]!.reminder.id).toBe("r2");

    const overdueKm = getCarOdoStatus({
      ...carService,
      currentOdoKm: 142700,
    });
    expect(overdueKm?.isDueByKm).toBe(true);
    expect(overdueKm?.label).toContain("200 km over");
  });

  it("expands and alerts recurring calendar events & milestones", () => {
    const evt: CalendarEventRecord = {
      id: "ev-1",
      title: "Monthly Client Retainer Sync",
      date: "2026-01-15",
      endDate: "2026-01-16",
      allDay: true,
      scope: "Studio",
      kind: "milestone",
      recurrence: "monthly",
      notifyDaysBefore: 2,
      notes: "",
    };

    const y2026 = getEventsForYear([evt], 2026);
    expect(y2026).toHaveLength(12);
    expect(y2026[10]!.date).toBe("2026-11-15");
    expect(y2026[10]!.endDate).toBe("2026-11-16");

    const due = getDueCalendarEvents([evt], "2026-11-14");
    expect(due).toHaveLength(1);
    expect(due[0]!.occurrenceDate).toBe("2026-11-15");
    expect(due[0]!.daysUntil).toBe(1);
  });

  it("projects yearly reminders across years and formats ODO readings", () => {
    expect(daysUntilIso("2026-11-22", "2026-11-19")).toBe(3);
    expect(formatOdoKm(142500)).toBe("142,500 km");
    const y2027 = getRemindersForYear([birthday, carService], 2027);
    expect(y2027).toHaveLength(1);
    expect(y2027[0]!.date).toBe("2027-11-22");
  });
});
