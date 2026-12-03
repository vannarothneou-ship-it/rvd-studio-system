import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RothVanLedgerDB } from "./db";
import {
  MIGRATION_FLAG_KEY,
  dbToNormalizedBundle,
  migrateLegacyStorageToDexie,
  readDbSnapshotFromDexie,
} from "./migration";
import { KEY, SCHEMA_VERSION, getDB } from "./store";

describe("Schema v5 migration & 16-store Dexie normalization", () => {
  let testDb: RothVanLedgerDB;

  beforeEach(() => {
    localStorage.clear();
    testDb = new RothVanLedgerDB(`rothvan-mig-test-${Math.random()}`);
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it("validates and normalizes all 16 stores with integer minor-unit transactions", () => {
    const sample = getDB();
    const enriched = {
      ...sample,
      expenses: [
        {
          id: "exp-1",
          date: "2026-11-20",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Onnik",
          amount: 20500,
          currency: "KHR" as const,
          exchangeRate: 4100,
          usdAmount: 5,
          receipt: "",
          account: "Personal" as const,
        },
      ],
      notes: [
        {
          id: "note-1",
          title: "Call supplier",
          body: "Check paper stock",
          scope: "Studio" as const,
          pinned: true,
          createdAt: "2026-11-20T09:00:00.000Z",
          updatedAt: "2026-11-20T09:00:00.000Z",
        },
      ],
      events: [
        {
          id: "evt-1",
          title: "Client review",
          date: "2026-11-22",
          allDay: true,
          scope: "Studio" as const,
          kind: "milestone" as const,
          notes: "",
        },
      ],
      categoryLimits: { "Personal:Food": 250 },
    };

    const bundle = dbToNormalizedBundle(enriched);
    expect(bundle.clients.length).toBeGreaterThan(0);
    expect(bundle.services.length).toBeGreaterThan(0);
    expect(bundle.projects.length).toBeGreaterThan(0);
    expect(bundle.accounts.length).toBeGreaterThanOrEqual(7);
    expect(bundle.categories.length).toBeGreaterThan(0);
    expect(bundle.budgets[0]?.limitMinor).toBe(25000);
    expect(bundle.notes).toHaveLength(1);
    expect(bundle.events).toHaveLength(1);

    const tx = bundle.transactions.find((t) => t.legacyId === "exp-1");
    expect(tx).toBeDefined();
    expect(tx?.amountMinor).toBe(20500);
    expect(tx?.usdMinor).toBe(500);
    expect(tx?.currency).toBe("KHR");
  });

  it("performs a safe one-time migration from legacy localStorage without data loss", async () => {
    const seed = getDB();
    const legacyPayload = {
      schemaVersion: 3,
      clients: [
        {
          ...seed.clients[0]!,
          id: "cli-legacy",
          name: "Legacy Angkor Brand",
        },
      ],
      services: seed.services,
      projects: [],
      invoices: [],
      payments: [],
      expenses: [
        {
          id: "exp-legacy-1",
          date: "2026-11-19",
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Kuy Teav",
          amount: 3.5,
          currency: "USD",
          receipt: "",
          account: "Personal",
        },
      ],
      goals: [],
      settings: {
        ...seed.settings,
        businessName: "RothVan Migrated Studio",
      },
    };

    localStorage.setItem(KEY, JSON.stringify(legacyPayload));
    localStorage.setItem("rv-theme", "light");

    const firstRun = await migrateLegacyStorageToDexie(testDb);
    expect(firstRun.migrated).toBe(true);
    expect(firstRun.source).toBe("localStorage");
    expect(firstRun.db.schemaVersion).toBe(SCHEMA_VERSION);
    expect(firstRun.db.clients[0]?.name).toBe("Legacy Angkor Brand");
    expect(firstRun.db.expenses[0]?.usdAmount).toBe(3.5);
    expect(firstRun.db.activityLog?.some((a) => a.action === "migration")).toBe(
      true,
    );

    const flag = await testDb.meta.get(MIGRATION_FLAG_KEY);
    expect(flag?.value).toBe(true);

    // Mutate localStorage after migration to prove second run is idempotent and reads from Dexie
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...legacyPayload, clients: [] }),
    );
    const secondRun = await migrateLegacyStorageToDexie(testDb);
    expect(secondRun.migrated).toBe(false);
    expect(secondRun.source).toBe("dexie");
    expect(secondRun.db.clients[0]?.name).toBe("Legacy Angkor Brand");

    const snapshot = await readDbSnapshotFromDexie(testDb);
    expect(snapshot.settings.businessName).toBe("RothVan Migrated Studio");
  });

  it("migrates v5 reminders and calendar events to v6 with recurrence and ODO fields intact", async () => {
    const seed = getDB();
    const v5Payload = {
      ...seed,
      schemaVersion: 5,
      events: [
        {
          id: "ev-v5",
          title: "Phase 2 Launch Milestone",
          date: "2026-12-01",
          allDay: true,
          scope: "Studio",
          kind: "milestone",
          notes: "Kickoff",
        },
      ],
      reminders: [
        {
          id: "rm-v5-bday",
          title: "Partner Birthday",
          date: "1995-05-14",
          category: "birthday",
          notifyDaysBefore: 7,
          repeatYearly: true,
          notes: "",
        },
        {
          id: "rm-v5-odo",
          title: "Prius Brake Check",
          date: "2026-12-10",
          category: "car-odo",
          odoKm: 155000,
          notifyDaysBefore: 3,
          repeatYearly: false,
          notes: "",
        },
      ],
    };

    localStorage.setItem(KEY, JSON.stringify(v5Payload));
    const res = await migrateLegacyStorageToDexie(testDb);
    expect(res.db.schemaVersion).toBe(SCHEMA_VERSION);
    expect(res.db.events).toHaveLength(1);
    expect(res.db.events?.[0]?.recurrence).toBe("none");
    expect(
      res.db.reminders?.find((r) => r.id === "rm-v5-bday")?.recurrence,
    ).toBe("yearly");
    expect(res.db.reminders?.find((r) => r.id === "rm-v5-odo")?.odoKm).toBe(
      155000,
    );
  });

  it("migrates v6 payload with transfers and recurring expenses to v7 and round-trips through Dexie", async () => {
    const seed = getDB();
    const v6Payload = {
      ...seed,
      schemaVersion: 6,
      settings: {
        ...seed.settings,
        khrRate: 4000,
      },
      expenses: [
        {
          id: "exp-rec-1",
          date: "2026-11-05",
          projectId: "",
          category: "Software",
          vendor: "Debit",
          description: "Adobe Creative Cloud",
          amount: 54.99,
          currency: "USD" as const,
          receipt: "",
          account: "Studio" as const,
          recurrence: "monthly" as const,
        },
      ],
      transfers: [
        {
          id: "tr-v7-1",
          date: "2026-11-12",
          fromScope: "Studio" as const,
          toScope: "Personal" as const,
          fromAccount: "Bank transfer",
          toAccount: "Debit",
          amount: 400000,
          currency: "KHR" as const,
          note: "Monthly owner draw",
        },
      ],
    };

    localStorage.setItem(KEY, JSON.stringify(v6Payload));
    const res = await migrateLegacyStorageToDexie(testDb);
    expect(res.db.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(8);
    expect(res.db.expenses[0]?.recurrence).toBe("monthly");
    expect(res.db.transfers).toHaveLength(1);
    expect(res.db.transfers?.[0]?.usdAmount).toBe(100);

    const bundle = dbToNormalizedBundle(res.db);
    const txTransfer = bundle.transactions.find((t) => t.txKind === "transfer");
    expect(txTransfer).toBeDefined();
    expect(txTransfer?.scope).toBe("Studio");
    expect(txTransfer?.toScope).toBe("Personal");
    expect(txTransfer?.amountMinor).toBe(400000);
    expect(txTransfer?.usdMinor).toBe(10000);

    const snapshot = await readDbSnapshotFromDexie(testDb);
    expect(snapshot.transfers).toHaveLength(1);
    expect(snapshot.transfers?.[0]?.note).toBe("Monthly owner draw");
    expect(snapshot.expenses[0]?.recurrence).toBe("monthly");
  });

  it("migrates v7 payload to v8 preserving Project.notes and Settings Bakong KHQR fields", async () => {
    const seed = getDB();
    const v7Payload = {
      ...seed,
      schemaVersion: 7,
      projects: [
        {
          ...seed.projects[0]!,
          id: "proj-v8-notes",
          notes:
            "Client prefers warm sandstone palette and bilingual KH/EN packaging.",
        },
      ],
      settings: {
        ...seed.settings,
        bakongAccountId: "rothvan@acleda",
        bakongMerchantName: "RothVan Design",
        bakongCity: "Phnom Penh",
      },
    };

    localStorage.setItem(KEY, JSON.stringify(v7Payload));
    const res = await migrateLegacyStorageToDexie(testDb);
    expect(res.db.schemaVersion).toBe(8);
    expect(
      res.db.projects.find((p) => p.id === "proj-v8-notes")?.notes,
    ).toContain("warm sandstone");
    expect(res.db.settings.bakongAccountId).toBe("rothvan@acleda");
    expect(res.db.settings.bakongCity).toBe("Phnom Penh");

    const snapshot = await readDbSnapshotFromDexie(testDb);
    expect(
      snapshot.projects.find((p) => p.id === "proj-v8-notes")?.notes,
    ).toContain("bilingual");
    expect(snapshot.settings.bakongAccountId).toBe("rothvan@acleda");
  });
});
