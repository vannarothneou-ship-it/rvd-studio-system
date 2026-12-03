import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { computeCentralIntelligence } from "@/lib/ai-central-engine";
import { buildWeeklyReview } from "@/ai/brief-and-suggestions";
import { handleBakongRequest } from "@/lib/bakong-server";
import {
  buildAccountBalances,
  buildProjectProfitability,
  buildThreeMonthCashForecast,
} from "@/lib/finance-engine";
import {
  buildBakongDeeplink,
  buildKHQRPayload,
  khqrMd5,
  md5Hex,
} from "@/lib/khqr";
import { dbToNormalizedBundle, normalizedTablesToDb } from "@/lib/migration";
import { buildMoneyFlowData } from "@/lib/money-flow";
import {
  advanceRecurrenceDate,
  cashReceived,
  deletePayment,
  dueRecurringEntries,
  getDB,
  postRecurringEntry,
  recordPayment,
  restorePayment,
  workspaceBalances,
  type DB,
  type RecurringEntry,
} from "@/lib/store";

function makeCleanFinanceDB(): DB {
  const base = getDB();
  return {
    ...base,
    settings: {
      ...base.settings,
      khrRate: 4000,
      planningReservePct: 0,
      bakongAccountId: "roth_design@aba",
      bakongMerchantName: "RothVan Design",
    },
    clients: [
      {
        id: "cli-p4",
        code: "CL-P4",
        name: "Bayon Roasters",
        type: "SME",
        industry: "F&B",
        contact: "Dara",
        email: "dara@example.test",
        telegram: "",
        phone: "",
        source: "Referral",
        status: "Active",
        notes: "",
      },
    ],
    projects: [
      {
        id: "prj-p4",
        code: "RV-P4",
        clientId: "cli-p4",
        serviceId: "",
        name: "Packaging & Identity",
        status: "In production",
        start: "2026-11-01",
        due: "2026-12-20",
        delivered: "",
        quote: 1200,
      },
    ],
    invoices: [
      {
        id: "inv-p4",
        kind: "Invoice",
        no: "RVIN-261101",
        clientId: "cli-p4",
        projectId: "prj-p4",
        issue: "2026-11-10",
        due: "2026-12-10",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [
          {
            id: "item-p4",
            description: "Brand kit",
            scope: "Identity",
            timeline: "3 weeks",
            qty: 1,
            price: 1200,
          },
        ],
        images: [],
      },
    ],
    payments: [],
    studioIncome: [],
    personalIncome: [],
    expenses: [],
    transfers: [],
    recurringEntries: [],
  };
}

describe("Phase 4 — Auto-created payment ledger & zero double-counting", () => {
  it("auto-creates a linked studioIncome row on recordPayment without double-counting totals", () => {
    let db = makeCleanFinanceDB();

    db = recordPayment(db, {
      id: "pay-p4-1",
      invoiceId: "inv-p4",
      date: "2026-11-28",
      amount: 600,
      currency: "USD",
      exchangeRate: 4000,
      method: "KHQR",
      reference: "Deposit 50%",
    });

    expect(db.payments).toHaveLength(1);
    const linked = (db.studioIncome ?? []).filter(
      (si) => si.linkedPaymentId === "pay-p4-1",
    );
    expect(linked).toHaveLength(1);
    expect(linked[0]?.amount).toBe(600);
    expect(linked[0]?.invoiceId).toBe("inv-p4");

    // Must equal $600 (never $1,200) across all finance engines & views
    expect(cashReceived(db, "2026-11")).toBe(600);
    expect(workspaceBalances(db, "2026-11").studioInAll).toBe(600);

    const accounts = buildAccountBalances(db, "Studio");
    const khqrBal = accounts.find((a) => a.name === "KHQR")?.balanceUSD ?? 0;
    expect(khqrBal).toBe(600);

    const prof = buildProjectProfitability(db);
    expect(prof[0]?.collectedUSD).toBe(600);

    const flow = buildMoneyFlowData(db, "1m", "Studio", "2026-11");
    expect(flow.totalIncome).toBe(600);

    const central = computeCentralIntelligence(db, "2026-11-30");
    expect(central.studioBalanceUSD).toBe(600);

    const review = buildWeeklyReview(db, "2026-11-30");
    expect(review.metrics.collectedUSD).toBe(600);

    // Delete cleans up both payment and linked ledger entry; restore restores both
    const removedPayment = db.payments[0]!;
    db = deletePayment(db, "pay-p4-1");
    expect(db.payments).toHaveLength(0);
    expect(db.studioIncome ?? []).toHaveLength(0);
    expect(cashReceived(db, "2026-11")).toBe(0);

    db = restorePayment(db, removedPayment);
    expect(db.payments).toHaveLength(1);
    expect(
      (db.studioIncome ?? []).filter((s) => s.linkedPaymentId === "pay-p4-1"),
    ).toHaveLength(1);
    expect(cashReceived(db, "2026-11")).toBe(600);
  });
});

describe("Phase 4 — Recurring schedules, forecast & backup round-trip", () => {
  it("advances cadence dates, posts entries into ledger, and feeds 3-month forecast", () => {
    expect(advanceRecurrenceDate("2026-11-15", "daily")).toBe("2026-11-16");
    expect(advanceRecurrenceDate("2026-11-15", "weekly")).toBe("2026-11-22");
    expect(advanceRecurrenceDate("2026-11-15", "monthly")).toBe("2026-12-15");
    expect(advanceRecurrenceDate("2026-11-15", "yearly")).toBe("2027-11-15");

    const recIncome: RecurringEntry = {
      id: "rec-retainer",
      scope: "Studio",
      kind: "income",
      title: "Monthly Brand Retainer",
      amount: 500,
      currency: "USD",
      categoryOrSource: "Retainer",
      method: "Bank transfer",
      cadence: "monthly",
      nextDate: "2026-11-25",
      active: true,
      notes: "Active retainer",
    };
    const recExpense: RecurringEntry = {
      id: "rec-adobe",
      scope: "Studio",
      kind: "expense",
      title: "Adobe Creative Cloud",
      amount: 60,
      currency: "USD",
      categoryOrSource: "Software and subscriptions",
      subCategory: "SaaS & Cloud",
      method: "Debit",
      cadence: "monthly",
      nextDate: "2026-11-28",
      active: true,
      notes: "",
    };

    let db: DB = {
      ...makeCleanFinanceDB(),
      recurringEntries: [recIncome, recExpense],
    };

    expect(dueRecurringEntries(db, "2026-11-30")).toHaveLength(2);

    // Forecast incorporates active recurring income & expenses
    const forecast = buildThreeMonthCashForecast(db, "Studio", "2026-11-30");
    expect(forecast.months).toHaveLength(3);
    expect(forecast.totalProjectedInUSD).toBeGreaterThanOrEqual(1500);
    expect(forecast.totalProjectedOutUSD).toBeGreaterThanOrEqual(180);

    // Post recurring expense -> creates expense + advances nextDate past 2026-11-30
    db = postRecurringEntry(db, "rec-adobe", "2026-11-30");
    expect(db.expenses).toHaveLength(1);
    expect(db.expenses[0]?.description).toBe("Adobe Creative Cloud");
    expect(
      db.recurringEntries?.find((r: RecurringEntry) => r.id === "rec-adobe")
        ?.nextDate,
    ).toBe("2026-12-28");

    // Post recurring studio income -> creates studioIncome + advances nextDate
    db = postRecurringEntry(db, "rec-retainer", "2026-11-30");
    expect(db.studioIncome ?? []).toHaveLength(1);
    expect(db.studioIncome?.[0]?.amount).toBe(500);

    // JSON normalized backup + restore round-trip preserves recurringEntries
    const bundle = dbToNormalizedBundle(db);
    const jsonRoundTrip = JSON.parse(JSON.stringify(bundle)) as ReturnType<
      typeof dbToNormalizedBundle
    >;
    const restoredDb = normalizedTablesToDb(jsonRoundTrip);
    expect(restoredDb.recurringEntries).toHaveLength(2);
    expect(
      restoredDb.recurringEntries?.find(
        (r: RecurringEntry) => r.id === "rec-retainer",
      )?.title,
    ).toBe("Monthly Brand Retainer");
  });
});

describe("Phase 4 — Bakong KHQR MD5, deeplink & /api/bakong sandbox verification", () => {
  it("computes standard RFC 1321 MD5 vectors and builds safe Bakong deeplinks", () => {
    expect(md5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5Hex("message digest")).toBe("f96b697d7cb7938d525a2f31aaf161d0");

    const built = buildKHQRPayload({
      bakongAccountId: "roth_design@aba",
      merchantName: "RothVan Design",
      currency: "USD",
      amount: 120,
      billNumber: "RVIN-261101",
    });
    expect(built.md5).toMatch(/^[a-f0-9]{32}$/);
    expect(khqrMd5(built.payload)).toBe(built.md5);

    const link = buildBakongDeeplink({
      payload: built.payload,
      callbackUrl: "https://rvd-studio-system.vercel.app/invoices/inv-1",
      appName: "RothVan",
    });
    expect(link).toContain("https://bakong.nbc.gov.kh/en/qr");
    expect(link).toContain("appName=RothVan");
    expect(link).toContain("callback=https");
  });

  it("handles /api/bakong GET status, unconfigured 503 guard, and sandbox MD5 confirmation", async () => {
    const statusRes = await handleBakongRequest(
      new Request("https://app.test/api/bakong", { method: "GET" }),
      { BAKONG_SANDBOX: "true" },
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      configured: boolean;
      mode: string;
      endpointHost: string;
    };
    expect(statusJson.configured).toBe(false);
    expect(statusJson.mode).toBe("sandbox");
    expect(statusJson.endpointHost).toBe("sit-api-bakong.nbc.gov.kh");

    const built = buildKHQRPayload({
      bakongAccountId: "roth_design@aba",
      merchantName: "RothVan Design",
      currency: "USD",
      amount: 120,
    });

    const unconfiguredCheck = await handleBakongRequest(
      new Request("https://app.test/api/bakong", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "checkByMd5", md5: built.md5 }),
      }),
      { BAKONG_SANDBOX: "true", BAKONG_API_TOKEN: "" },
    );
    expect(unconfiguredCheck.status).toBe(503);

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(
        "https://sit-api-bakong.nbc.gov.kh/v1/check_transaction_by_md5",
      );
      return new Response(
        JSON.stringify({
          responseCode: 0,
          responseMessage: "Success",
          data: {
            hash: "abc123456789hash",
            fromAccountId: "client@aba",
            toAccountId: "roth_design@aba",
            currency: "USD",
            amount: 120,
            description: "Invoice RVIN-261101",
            acknowledgedDateMs: 1764460800000,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const verifiedRes = await handleBakongRequest(
      new Request("https://app.test/api/bakong", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "checkByMd5", md5: built.md5 }),
      }),
      { BAKONG_SANDBOX: "true", BAKONG_API_TOKEN: "sandbox-token-test" },
      mockFetch as unknown as typeof fetch,
    );
    expect(verifiedRes.status).toBe(200);
    const verifiedJson = (await verifiedRes.json()) as {
      paid: boolean;
      mode: string;
      transaction: { amount: number; currency: string; hash: string } | null;
    };
    expect(verifiedJson.paid).toBe(true);
    expect(verifiedJson.mode).toBe("sandbox");
    expect(verifiedJson.transaction?.amount).toBe(120);
    expect(verifiedJson.transaction?.hash).toBe("abc123456789hash");

    // Cross-origin requests rejected cleanly
    const badOriginRes = await handleBakongRequest(
      new Request("https://app.test/api/bakong", {
        method: "GET",
        headers: { host: "app.test", origin: "https://evil.example" },
      }),
      {},
    );
    expect(badOriginRes.status).toBe(403);
  });
});

describe("Runtime entry & UX cleanup regressions", () => {
  it("provides explicit src/client.tsx hydration entry and removes CaseStudyBuilder border-l-4", () => {
    expect(existsSync(resolve(process.cwd(), "src/client.tsx"))).toBe(true);
    const caseStudy = readFileSync(
      resolve(process.cwd(), "src/components/rv/CaseStudyBuilder.tsx"),
      "utf8",
    );
    expect(caseStudy).not.toContain("border-l-4");
  });
});
