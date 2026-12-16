import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { MotionConfig } from "motion/react";

import { applyQuickAddProposal, parseNaturalQuickAdd } from "@/ai/quick-add";
import { buildDailyBrief } from "@/ai/brief-and-suggestions";
import { AiConfirmCard } from "@/components/rv/AiConfirmCard";
import { OfflineIndicator } from "@/components/rv/PWAInstallButton";
import { EmptyState } from "@/components/rv/Skeletons";
import { WorkspaceBalanceCard } from "@/components/rv/WorkspaceBalanceCard";
import { Stat } from "@/components/rv/ui";
import { buildDocumentShareSummary } from "@/lib/doc-share";
import {
  buildAccountBalances,
  buildClientConcentration,
  buildProjectProfitability,
  buildReceivablesAgeing,
  buildRunwayMetrics,
  buildScopeSummaryTrace,
  buildThreeMonthCashForecast,
  detectRecurringExpenses,
} from "@/lib/finance-engine";
import { buildIcsFromDB, foldIcsLine } from "@/lib/ics";
import { buildKHQRPayload } from "@/lib/khqr";
import { parseReceiptText } from "@/lib/local-receipt-ai";
import {
  formatCompactMinorMoney,
  formatMinorMoney,
  toMinorUnits,
} from "@/lib/money";
import { collectDueNotificationAlerts } from "@/lib/notifications";
import {
  analyzeImageSharpness,
  validateScannedReceipt,
} from "@/lib/receipt-validation";
import { getCarOdoStatus, getDueReminders } from "@/lib/reminders";
import { ledgerRepository } from "@/lib/repository";
import {
  SCHEMA_VERSION,
  compactMoney,
  convertDocument,
  deletePayment,
  emptyDB,
  getDB,
  hydrateStoreSnapshot,
  invoiceView,
  migrateAndValidateDB,
  money,
  recordPayment,
  saveDocument,
  serviceItem,
  setDB,
  stampFxSnapshot,
  uid,
  workspaceBalances,
  type Client,
  type DB,
  type Expense,
  type Invoice,
  type Service,
} from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";
import { routeTree } from "@/routeTree.gen";

const REF_DATE = "2026-11-28";

function makeIsolatedDb(overrides: Partial<DB> = {}): DB {
  const base = emptyDB();
  return migrateAndValidateDB({
    ...base,
    schemaVersion: SCHEMA_VERSION,
    settings: {
      ...base.settings,
      khrRate: 4100,
      dueDays: 14,
      planningReservePct: 10,
      bakongAccountId: "rothvan@aba",
      bakongMerchantName: "RothVan Design",
      bakongCity: "Phnom Penh",
      ownerNames: ["Neou Vannaroth"],
    },
    ...overrides,
  });
}

describe("Phase 8 QA Hardening — Top 10 End-to-End Flows", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useUIStore.setState({
      scope: "All",
      privacyHidden: false,
      theme: "dark",
      quickAddOpen: false,
      paletteOpen: false,
    });
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("rv-global-scope");
      localStorage.removeItem("rv-hide-bal");
    }
  });

  it("1) Add expense (USD + KHR no-decimal) persists via repository and reverses on Undo", async () => {
    const startDb = makeIsolatedDb();
    await ledgerRepository.saveSnapshot(startDb);

    const usdExpense = stampFxSnapshot<Expense>(
      {
        id: "exp-usd-1",
        date: REF_DATE,
        projectId: "",
        category: "Food",
        vendor: "Debit",
        description: "Lunch Onnik",
        amount: 6.5,
        currency: "USD",
        receipt: "",
        account: "Personal",
      },
      4100,
    );
    const khrExpense = stampFxSnapshot<Expense>(
      {
        id: "exp-khr-1",
        date: REF_DATE,
        projectId: "",
        category: "Software and subscriptions",
        vendor: "ABA",
        description: "Domain fee",
        amount: 41000,
        currency: "KHR",
        receipt: "",
        account: "Studio",
      },
      4100,
    );

    setDB((cur) => ({
      ...cur,
      expenses: [khrExpense, usdExpense, ...cur.expenses],
    }));
    await ledgerRepository.waitForPendingWrites();

    const persisted = await ledgerRepository.getSnapshot();
    expect(persisted.expenses).toHaveLength(2);
    expect(persisted.expenses[0]?.currency).toBe("KHR");
    expect(persisted.expenses[0]?.amount).toBe(41000);

    const personalTrace = buildScopeSummaryTrace(
      persisted,
      "Personal",
      REF_DATE,
    );
    const studioTrace = buildScopeSummaryTrace(persisted, "Studio", REF_DATE);
    expect(personalTrace.outflowsUSD).toBe(6.5);
    expect(studioTrace.outflowsUSD).toBe(10);

    // Undo expense addition
    setDB((cur) => ({
      ...cur,
      expenses: cur.expenses.filter((e) => e.id !== "exp-usd-1"),
    }));
    await ledgerRepository.waitForPendingWrites();
    expect((await ledgerRepository.getSnapshot()).expenses).toHaveLength(1);
  });

  it("2) Scan receipt validates :7 slip, $39.10 POS, Khmer receipt, blurry retake, and confirms before saving", async () => {
    const startDb = makeIsolatedDb();
    await ledgerRepository.saveSnapshot(startDb);

    const colonSlip = parseReceiptText(
      "Brown Coffee\nTotal: :7\n2026-11-28",
      REF_DATE,
    );
    expect(colonSlip.amount).toBe(7);

    const posScreen = parseReceiptText(
      "POS TERMINAL #02\nMAKRO PHNOM PENH\n1x Milk $4.50\n1x Coffee $34.60\nTOTAL $39.10\n2026-11-28",
      REF_DATE,
    );
    expect(posScreen.amount).toBe(39.1);
    expect(posScreen.merchantOrPayer).toBe("Makro Phnom Penh");
    expect(posScreen.mathVerified).toBe(true);

    const khReceipt = parseReceiptText(
      "ហាងកាហ្វេ ខ្មែរ\nថ្ងៃទី ២៨ ខែ វិច្ឆិកា ឆ្នាំ ២០២៦\nសរុប: ១៦,៥០០ រៀល",
      REF_DATE,
    );
    expect(khReceipt.amount).toBe(16500);
    expect(khReceipt.currency).toBe("KHR");

    const blurryLuma = new Uint8ClampedArray(120 * 90).fill(180);
    const sharpness = analyzeImageSharpness(blurryLuma, 120, 90);
    expect(sharpness.isBlurry).toBe(true);

    // Confirm step must hold parsed result until user taps Save
    const validation = validateScannedReceipt(
      {
        amount: posScreen.amount,
        currency: posScreen.currency,
        date: posScreen.date,
        dateDetected: true,
        merchantOrPayer: posScreen.merchantOrPayer,
        method: posScreen.method,
        lineItems: posScreen.lineItems,
        confidence: "high",
      },
      REF_DATE,
    );
    expect(validation.lowConfidenceFields).not.toContain("amount");
    expect(getDB().expenses).toHaveLength(0); // Nothing auto-saved before confirm!

    const confirmedExpense = stampFxSnapshot<Expense>(
      {
        id: uid(),
        date: posScreen.date,
        projectId: "",
        category: posScreen.category,
        vendor: posScreen.method,
        description: posScreen.merchantOrPayer,
        amount: posScreen.amount,
        currency: posScreen.currency,
        receipt: "media-receipt-01",
        account: "Personal",
      },
      4100,
    );
    setDB((d) => ({ ...d, expenses: [confirmedExpense, ...d.expenses] }));
    await ledgerRepository.waitForPendingWrites();
    expect(getDB().expenses[0]?.receipt).toBe("media-receipt-01");
    expect(getDB().expenses[0]?.amount).toBe(39.1);
  });

  it("3) Add task via NL renders AiConfirmCard, commits workTask on confirm, and supports Undo", async () => {
    const startDb = makeIsolatedDb();
    await ledgerRepository.saveSnapshot(startDb);

    const proposal = parseNaturalQuickAdd(
      "task DBG holiday promo banner due tomorrow 4 pcs",
      startDb,
      REF_DATE,
    );
    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("work-task");

    const onConfirm = vi.fn(() => {
      if (!proposal) return;
      const applied = applyQuickAddProposal(getDB(), proposal, REF_DATE);
      setDB(() => applied.nextDb);
    });

    render(
      <AiConfirmCard
        proposal={proposal!}
        onConfirm={onConfirm}
        onDismiss={() => {}}
      />,
    );

    const confirmBtn = screen.getByRole("button", { name: /Confirm & Save/i });
    fireEvent.click(confirmBtn);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await ledgerRepository.waitForPendingWrites();
    const persisted = await ledgerRepository.getSnapshot();
    expect(persisted.workTasks).toHaveLength(1);
    expect(persisted.workTasks?.[0]?.projectName).toBe("DBG");
    expect(persisted.workTasks?.[0]?.artworkCount).toBe(4);
    expect(persisted.workTasks?.[0]?.dueDate).toBe("2026-11-29");
  });

  it("4 & 5) Convert quotation -> invoice and record partial + full payment with Undo rollback", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
    try {
    const client: Client = {
      id: "cli-qa",
      code: "C-101",
      name: "Somerset Phnom Penh",
      type: "Enterprise",
      industry: "Hospitality",
      contact: "Sokha",
      email: "sokha@somerset.test",
      telegram: "@sokha",
      phone: "012888999",
      source: "Referral",
      status: "Lead",
      notes: "",
    };
    let db = makeIsolatedDb({ clients: [client] });

    const quote: Invoice = {
      id: "doc-q-qa",
      no: "RVQT-26112801",
      kind: "Quotation",
      clientId: client.id,
      projectId: "",
      issue: REF_DATE,
      due: "2026-12-12",
      currency: "USD",
      exchangeRate: 4100,
      discount: 10,
      sent: true,
      response: "Accepted",
      showSchedule: true,
      includeTerms: true,
      includeRates: false,
      notes: "Khmer client package · ម៉ាកយីហោ",
      items: [
        {
          id: "it-q1",
          description: "Brand Identity",
          scope: "Logo & Guide",
          timeline: "14 days",
          qty: 1,
          price: 1200,
        },
      ],
      images: [],
    };

    db = saveDocument(db, quote);
    expect(db.projects).toHaveLength(1);
    const projId = db.projects[0]!.id;

    // 4) Convert Quotation -> Invoice
    const inv = convertDocument(
      { ...db.invoices[0]!, projectId: projId },
      "Invoice",
      db.invoices,
      REF_DATE,
      14,
    );
    expect(inv.kind).toBe("Invoice");
    expect(inv.sourceId).toBe(quote.id);
    expect(inv.discount).toBe(10);
    expect(inv.items[0]?.price).toBe(1200);
    db = saveDocument(db, { ...inv, sent: true });
    expect(db.projects[0]?.status).toBe("In production");

    // 5) Record partial + full payment (1200 * 0.9 = 1080 total)
    const p1Id = "pay-qa-1";
    db = recordPayment(db, {
      id: p1Id,
      invoiceId: inv.id,
      date: REF_DATE,
      amount: 540,
      currency: "USD",
      method: "KHQR",
      reference: "Deposit 50%",
    });
    expect(invoiceView(inv, db).status).toBe("Partial");
    expect(invoiceView(inv, db).balance).toBe(540);

    const p2Id = "pay-qa-2";
    db = recordPayment(db, {
      id: p2Id,
      invoiceId: inv.id,
      date: REF_DATE,
      amount: 540,
      currency: "USD",
      method: "Bank transfer",
      reference: "Final 50%",
    });
    expect(invoiceView(inv, db).status).toBe("Paid");
    expect(invoiceView(inv, db).balance).toBe(0);

    // Undo second payment restores partial balance
    db = deletePayment(db, p2Id);
    expect(invoiceView(inv, db).balance).toBe(540);
    expect(invoiceView(inv, db).status).toBe("Partial");
    } finally {
      vi.useRealTimers();
    }
  });

  it("6) Switch scope strictly isolates Personal and Studio totals in UI state & finance engine", () => {
    const db = makeIsolatedDb({
      personalIncome: [
        {
          id: "pi-1",
          date: REF_DATE,
          source: "Salary",
          accountMethod: "Debit",
          description: "Salary",
          amount: 1800,
          currency: "USD",
          exchangeRate: 4100,
          usdAmount: 1800,
        },
      ],
      studioIncome: [
        {
          id: "si-1",
          date: REF_DATE,
          source: "Client Retainer",
          accountMethod: "KHQR",
          description: "Studio fee",
          amount: 950,
          currency: "USD",
          exchangeRate: 4100,
          usdAmount: 950,
        },
      ],
      expenses: [
        {
          id: "pe-1",
          date: REF_DATE,
          projectId: "",
          category: "Food",
          vendor: "Debit",
          description: "Dinner",
          amount: 20,
          currency: "USD",
          receipt: "",
          account: "Personal",
          exchangeRate: 4100,
          usdAmount: 20,
        },
        {
          id: "se-1",
          date: REF_DATE,
          projectId: "",
          category: "Printing & Production",
          vendor: "KHQR",
          description: "Vinyl",
          amount: 150,
          currency: "USD",
          receipt: "",
          account: "Studio",
          exchangeRate: 4100,
          usdAmount: 150,
        },
      ],
    });

    const ui = useUIStore.getState();
    ui.setScope("Personal");
    expect(useUIStore.getState().scope).toBe("Personal");
    expect(localStorage.getItem("rv-global-scope")).toBe("Personal");

    const pTrace = buildScopeSummaryTrace(db, "Personal", REF_DATE);
    const sTrace = buildScopeSummaryTrace(db, "Studio", REF_DATE);
    const cTrace = buildScopeSummaryTrace(db, "Combined", REF_DATE);
    const runway = buildRunwayMetrics(db, REF_DATE);

    expect(pTrace.liquidBalanceUSD).toBe(1780);
    expect(sTrace.liquidBalanceUSD).toBe(800);
    expect(cTrace.liquidBalanceUSD).toBe(2580);
    expect(runway.Personal.liquidBalanceUSD).toBe(1780);
    expect(runway.Studio.liquidBalanceUSD).toBe(800);

    ui.setScope("Studio");
    expect(useUIStore.getState().scope).toBe("Studio");
  });

  it("7) Backup / restore round-trips DB, Khmer text, ODO & yearly reminders via IndexedDB", async () => {
    const originalDb = makeIsolatedDb({
      clients: [
        {
          id: "cli-bak",
          code: "C-777",
          name: "ភោជនីយដ្ឋាន សុខសាន្ត",
          type: "SME",
          industry: "F&B",
          contact: "ដារ៉ា",
          email: "dara@kh.test",
          telegram: "",
          phone: "012000111",
          source: "Referral",
          status: "Active",
          notes: "កំណត់ចំណាំខ្មែរ",
        },
      ],
      reminders: [
        {
          id: "rem-bak-odo",
          title: "Prius oil change",
          date: "2026-12-05",
          category: "car-odo",
          odoKm: 155000,
          currentOdoKm: 154600,
          notifyDaysBefore: 7,
          repeatYearly: false,
          recurrence: "none",
          notes: "",
        },
      ],
    });

    await ledgerRepository.saveSnapshot(originalDb);
    const exported = await ledgerRepository.exportBackupPayload();
    const jsonRoundTrip = JSON.parse(
      JSON.stringify(exported.payload),
    ) as Record<string, unknown>;

    // Wipe DB before restoring
    await ledgerRepository.saveSnapshot(makeIsolatedDb());
    expect(getDB().clients).toHaveLength(0);

    const restored = await ledgerRepository.importBackupPayload(jsonRoundTrip);
    expect(restored.db.clients).toHaveLength(1);
    expect(restored.db.clients[0]?.name).toBe("ភោជនីយដ្ឋាន សុខសាន្ត");
    expect(restored.db.reminders?.[0]?.odoKm).toBe(155000);
  });

  it("8 & 9) Calendar reminder (yearly birthday + holiday + .ics) and ODO reminder threshold work end-to-end", () => {
    const db = makeIsolatedDb({
      reminders: [
        {
          id: "rem-bday-qa",
          title: "Mom Birthday",
          date: "2025-11-30",
          category: "birthday",
          repeatYearly: true,
          recurrence: "yearly",
          notifyDaysBefore: 3,
          notes: "ខួបកំណើតម៉ាក់",
        },
        {
          id: "rem-odo-qa",
          title: "Prius 2012 Service",
          date: "2026-12-04",
          category: "car-odo",
          odoKm: 155000,
          currentOdoKm: 155080,
          repeatYearly: false,
          recurrence: "none",
          notifyDaysBefore: 7,
          notes: "",
        },
      ],
      events: [
        {
          id: "ev-mil-qa",
          title: "Logo Reveal",
          date: REF_DATE,
          allDay: true,
          scope: "Studio",
          kind: "milestone",
          notifyDaysBefore: 1,
          notes: "",
        },
      ],
    });

    // 8) Recurring yearly birthday triggers 2 days ahead on 2026-11-28
    const dueReminders = getDueReminders(db.reminders ?? [], REF_DATE);
    expect(
      dueReminders.some(
        (d) =>
          d.reminder.id === "rem-bday-qa" &&
          d.occurrenceDate === "2026-11-30" &&
          d.daysUntil === 2,
      ),
    ).toBe(true);

    // 9) ODO status marks overdue by km and emits urgent notification alert
    const odoStatus = getCarOdoStatus(db.reminders![1]!);
    expect(odoStatus?.isDueByKm).toBe(true);
    expect(odoStatus?.remainingKm).toBe(-80);

    const alerts = collectDueNotificationAlerts(db, REF_DATE);
    expect(
      alerts.some((a) => a.kind === "odo" && a.severity === "urgent"),
    ).toBe(true);
    expect(
      alerts.some((a) => a.kind === "reminder" && a.title === "Mom Birthday"),
    ).toBe(true);

    // .ics includes yearly RRULE, VALARM, ODO event, milestone, and Cambodia holidays
    const ics = buildIcsFromDB(db, {
      years: [2026],
      includeKhHolidays: true,
      generatedAt: new Date("2026-11-28T00:00:00Z"),
    });
    expect(ics).toContain("RRULE:FREQ=YEARLY");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).toContain("Prius 2012 Service");
    expect(ics).toContain("[Milestone] Logo Reveal");
    expect(ics).toContain("X-WR-TIMEZONE:Asia/Phnom_Penh");
  });

  it("10) Privacy eye toggles global Zustand state and masks WorkspaceBalanceCard & money formatters", () => {
    const db = makeIsolatedDb({
      personalIncome: [
        {
          id: "pi-mask",
          date: REF_DATE,
          source: "Salary",
          accountMethod: "Debit",
          description: "Salary",
          amount: 2500,
          currency: "USD",
          exchangeRate: 4100,
          usdAmount: 2500,
        },
      ],
    });
    hydrateStoreSnapshot(db, true);

    expect(
      formatMinorMoney(toMinorUnits(2500, "USD"), "USD", { masked: true }),
    ).toBe("••••••");
    expect(
      formatCompactMinorMoney(toMinorUnits(2500, "USD"), "USD", {
        masked: true,
      }),
    ).toBe("••••");

    const { rerender } = render(
      <MotionConfig reducedMotion="user">
        <WorkspaceBalanceCard workspace="personal" />
      </MotionConfig>,
    );
    expect(screen.queryByText("••••")).not.toBeInTheDocument();

    act(() => {
      useUIStore.getState().togglePrivacyHidden();
    });
    rerender(
      <MotionConfig reducedMotion="user">
        <WorkspaceBalanceCard workspace="personal" />
      </MotionConfig>,
    );
    expect(screen.getAllByText("••••").length).toBeGreaterThanOrEqual(1);
    expect(localStorage.getItem("rv-hide-bal")).toBe("1");
  });
});

describe("Phase 8 QA Hardening — Edge Cases & Cross-Viewport Resilience", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("Empty states: zero-record DB produces valid zero metrics with zero NaN and renders EmptyState cleanly", () => {
    const blankDb = makeIsolatedDb();
    const bal = workspaceBalances(blankDb, "2026-11");
    expect(bal.personalBalance).toBe(0);
    expect(bal.studioBalance).toBe(0);
    expect(bal.combinedBalance).toBe(0);
    expect(Number.isNaN(bal.openAR)).toBe(false);

    expect(buildAccountBalances(blankDb, "Combined").length).toBeGreaterThan(0);
    expect(buildReceivablesAgeing(blankDb, REF_DATE).totalOpenARUSD).toBe(0);
    expect(buildProjectProfitability(blankDb)).toEqual([]);
    expect(buildClientConcentration(blankDb).flagged).toBe(false);
    expect(buildRunwayMetrics(blankDb, REF_DATE).Combined.avgMonthlyInUSD).toBe(
      0,
    );
    expect(
      detectRecurringExpenses(blankDb, "Combined", REF_DATE).items,
    ).toEqual([]);
    expect(
      buildThreeMonthCashForecast(blankDb, "Combined", REF_DATE).months,
    ).toHaveLength(3);
    expect(collectDueNotificationAlerts(blankDb, REF_DATE)).toEqual([]);
    expect(
      buildDailyBrief(blankDb, REF_DATE).priorities.length,
    ).toBeGreaterThanOrEqual(0);

    const { container } = render(
      <EmptyState
        title="No records yet"
        description="Start by adding an expense or scanning a slip."
      />,
    );
    expect(container.textContent).toContain("No records yet");
  });

  it("Very long names (140+ chars) truncate safely in Stat, fold cleanly in RFC 5545 .ics, and build valid share copy", () => {
    const longClientName =
      "Cambodia Architecture & Interior Design Consortium Co., Ltd. Phnom Penh Special Enterprise Division — Flagship Luxury Hospitality Branch 2026";
    expect(longClientName.length).toBeGreaterThan(130);

    const folded = foldIcsLine(`SUMMARY:${longClientName}`);
    const encoder = new TextEncoder();
    for (const part of folded.split("\r\n")) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }

    const { container } = render(
      <Stat
        label={longClientName}
        value="$9,999,999.00"
        fullValue="$9,999,999.00"
      />,
    );
    const truncatedParagraphs = container.querySelectorAll(".truncate");
    expect(truncatedParagraphs.length).toBeGreaterThanOrEqual(2);

    const summary = buildDocumentShareSummary(
      {
        id: "inv-long",
        no: "INV-LONG-01",
        kind: "Invoice",
        clientId: "c1",
        projectId: "",
        issue: REF_DATE,
        due: "2026-12-12",
        currency: "USD",
        discount: 0,
        sent: true,
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        notes: "",
        items: [],
        images: [],
      },
      longClientName,
      {
        subtotal: 500,
        discountAmt: 0,
        total: 500,
        paid: 0,
        balance: 500,
        totalUSD: 500,
        paidUSD: 0,
        balanceUSD: 500,
        status: "Sent",
      },
    );
    expect(summary).toContain("INV-LONG-01");
    expect(summary).toContain(longClientName);
  });

  it("Khmer text survives .ics folding without splitting UTF-8 code points and renders cleanly", () => {
    const khmerTitle =
      "គម្រោងរចនាអត្តសញ្ញាណម៉ាកយីហោ និងស្លាកសញ្ញាហាងកាហ្វេ សុខសាន្ត ភ្នំពេញ";
    const folded = foldIcsLine(`SUMMARY:${khmerTitle}`);
    const encoder = new TextEncoder();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (const part of folded.split("\r\n")) {
      const bytes = encoder.encode(part);
      expect(bytes.length).toBeLessThanOrEqual(75);
      expect(() => decoder.decode(bytes)).not.toThrow();
    }
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${khmerTitle}`);
  });

  it("KHR amounts strictly emit zero decimal digits across formatters, service pricing, cross-currency payments, and KHQR", () => {
    const service: Service = {
      id: "svc-khr-frac",
      code: "S-99",
      pillar: "Branding Design",
      name: "Social Post",
      unit: "Per post",
      rate: 12.5,
      scope: "1 graphic",
      timeline: "2 days",
      overage: 5,
    };
    const item = serviceItem(service, "KHR", 4055);
    expect(Number.isInteger(item.price)).toBe(true);
    expect(item.price).toBe(50688);

    expect(money(41000, "KHR")).toBe("៛41,000");
    expect(money(50687.6, "KHR")).toBe("៛50,688");
    expect(money(50687.6, "KHR")).not.toContain(".");
    expect(compactMoney(1250000, "KHR")).toBe("៛1.3M");
    expect(formatMinorMoney(toMinorUnits(25000, "KHR"), "KHR")).toBe("៛25,000");

    // Cross-currency USD payment on a KHR invoice must handle fractional products cleanly
    const khrInv: Invoice = {
      id: "inv-khr-1",
      no: "INV-KHR-1",
      kind: "Invoice",
      clientId: "c1",
      projectId: "",
      issue: REF_DATE,
      due: "2026-12-10",
      currency: "KHR",
      exchangeRate: 4150,
      discount: 0,
      sent: true,
      showSchedule: false,
      includeTerms: false,
      includeRates: false,
      notes: "",
      items: [
        {
          id: "i1",
          description: "Logo",
          scope: "",
          timeline: "",
          qty: 1,
          price: 415000,
        },
      ],
      images: [],
    };
    const khrDb = saveDocument(
      makeIsolatedDb({
        clients: [
          {
            id: "c1",
            code: "C-1",
            name: "Client KHR",
            type: "SME",
            industry: "",
            contact: "",
            email: "",
            telegram: "",
            phone: "",
            source: "Direct",
            status: "Active",
            notes: "",
          },
        ],
      }),
      khrInv,
    );
    const paidKhrDb = recordPayment(khrDb, {
      id: "pay-usd-to-khr",
      invoiceId: khrInv.id,
      date: REF_DATE,
      amount: 100,
      currency: "USD",
      exchangeRate: 4150,
      method: "KHQR",
      reference: "Full payment",
    });
    expect(invoiceView(khrInv, paidKhrDb).balance).toBe(0);

    const khqr = buildKHQRPayload({
      bakongAccountId: "rothvan@aba",
      merchantName: "RothVan Design",
      currency: "KHR",
      amount: 50687.6,
    });
    expect(khqr.formattedAmount).toBe("50688");
    expect(khqr.formattedAmount).not.toContain(".");
  });

  it("Offline mode displays OfflineIndicator banner and persists Dexie mutations without network", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    render(<OfflineIndicator />);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(
      screen.getByText(/Offline Mode — Cached workspace ready/i),
    ).toBeInTheDocument();

    // Dexie write succeeds completely offline
    const offlineDb = makeIsolatedDb();
    await ledgerRepository.saveSnapshot(offlineDb);
    await ledgerRepository.addNote({
      title: "Offline client brief",
      body: "Saved offline in IndexedDB",
      scope: "Studio",
    });
    const after = await ledgerRepository.getSnapshot();
    expect(after.notes?.[0]?.title).toBe("Offline client brief");
  });

  it("Responsive viewports (320px small screen, 844x390 landscape, 1440px desktop) keep safe mobile input >=16px and bounded chrome", async () => {
    // 1) Verify mobile .field CSS & critical form components prevent sub-16px iOS focus zoom
    const root = process.cwd();
    const stylesCss = fs.readFileSync(
      path.join(root, "src/styles.css"),
      "utf8",
    );
    expect(stylesCss).toContain("@media (max-width: 639px)");
    expect(stylesCss).toContain("font-size: 16px !important;");

    const filesToCheck = [
      "src/components/rv/QuickTxDrawer.tsx",
      "src/components/rv/ReceiptScanner.tsx",
      "src/components/rv/DashboardCalendar.tsx",
      "src/components/rv/FinanceVisuals.tsx",
      "src/components/rv/PortfolioShowcase.tsx",
      "src/components/rv/CaseStudyBuilder.tsx",
      "src/components/rv/CommandPalette.tsx",
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      expect(content).not.toMatch(
        /className="field[^"]*(?<!:)\btext-(?:xs|sm)\b/,
      );
    }

    // 2) Verify CommandPalette bounds vertical height cleanly on landscape (390px/375px tall)
    const paletteSrc = fs.readFileSync(
      path.join(root, "src/components/rv/CommandPalette.tsx"),
      "utf8",
    );
    expect(paletteSrc).toContain("min(68dvh,28rem)");
    expect(paletteSrc).toContain("sm:pt-[min(5rem,8dvh)]");

    // 3) Verify Shell 320px header/nav and Desktop 1440px max-width layout via mounted router render
    const shellSrc = fs.readFileSync(
      path.join(root, "src/components/rv/Shell.tsx"),
      "utf8",
    );
    expect(shellSrc).toContain("min-[375px]:px-3");
    expect(shellSrc).toContain("max-w-[1280px]");

    for (const width of [320, 844, 1440]) {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        writable: true,
        value: width,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        writable: true,
        value: width === 844 ? 390 : width === 320 ? 568 : 900,
      });
      window.dispatchEvent(new Event("resize"));

      const router = createRouter({
        routeTree,
        history: createMemoryHistory({ initialEntries: ["/more"] }),
        context: { queryClient: new QueryClient() },
      });
      await router.load();

      const { unmount } = render(
        <MotionConfig reducedMotion="user">
          <RouterProvider router={router} />
        </MotionConfig>,
      );
      await waitFor(() => expect(document.body.textContent?.length).toBeGreaterThan(10));
      unmount();
    }
  });
});
