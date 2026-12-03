import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";

import { parseQuickAddWithGemini } from "@/ai/client";
import { CategoryInspectorDrawer } from "@/components/rv/FinanceVisuals";
import { QuickAddSheet } from "@/components/rv/QuickAddSheet";
import { ReceiptScannerProvider } from "@/components/rv/ReceiptScannerContext";
import {
  askCentralDB,
  computeCentralIntelligence,
  parseQuickCommand,
} from "@/lib/ai-central-engine";
import {
  SCHEMA_VERSION,
  emptyDB,
  getDB,
  inferSubCategory,
  migrateAndValidateDB,
  resolveExpenseSubCategory,
  setDB,
  summarizeSubCategories,
  today,
  type Expense,
} from "@/lib/store";
import { useUIStore } from "@/lib/ui-store";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    useNavigate: () => vi.fn(),
  };
});

function ensureDom() {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
}

function seedSubCatDb(extraExpenses: Expense[] = []) {
  const base = emptyDB();
  const seeded = migrateAndValidateDB({
    ...base,
    schemaVersion: SCHEMA_VERSION,
    expenses: extraExpenses,
  });
  setDB(() => seeded);
  return seeded;
}

describe("Sub-categories, AI sub-grouping & inline AiConfirmCard editing", () => {
  beforeEach(() => {
    ensureDom();
    localStorage.clear();
    useUIStore.setState({
      scope: "All",
      privacyHidden: false,
      theme: "dark",
      quickAddOpen: false,
      quickAddTab: "expense",
      paletteOpen: false,
    });
    seedSubCatDb();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("auto-groups Food, Transportation, Prius, and Khmer items into sub-categories without breaking existing Prius routing", () => {
    const db = seedSubCatDb();

    const coffee = parseQuickCommand("coffee 1.5", db, "2026-11-30");
    expect(coffee?.kind).toBe("expense");
    if (coffee?.kind === "expense") {
      expect(coffee.data.category).toBe("Food");
      expect(coffee.data.subCategory).toBe("Coffee & Drinks");
    }

    const gasoline = parseQuickCommand("gasoline 12", db, "2026-11-30");
    expect(gasoline?.kind).toBe("expense");
    if (gasoline?.kind === "expense") {
      expect(gasoline.data.category).toBe("Transportation");
      expect(gasoline.data.subCategory).toBe("Gasoline");
    }

    const ptt = parseQuickCommand("20000r ptt fuel", db, "2026-11-30");
    expect(ptt?.kind).toBe("expense");
    if (ptt?.kind === "expense") {
      expect(ptt.data.category).toBe("Prius 2012");
      expect(ptt.data.subCategory).toBe("Fuel");
    }

    const lunch = parseQuickCommand("lunch $6.50", db, "2026-11-30");
    expect(lunch?.kind).toBe("expense");
    if (lunch?.kind === "expense") {
      expect(lunch.data.category).toBe("Food");
      expect(lunch.data.subCategory).toBe("Lunch");
    }

    expect(inferSubCategory("Food", "កាហ្វេ Brown")).toBe("Coffee & Drinks");
    expect(inferSubCategory("Transportation", "សាំង")).toBe("Gasoline");
  });

  it("extracts and falls back subCategory when parsing via Gemini /api/ai", async () => {
    const db = seedSubCatDb();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          parsed: {
            proposalKind: "expense",
            account: "Personal",
            amount: 2.5,
            currency: "USD",
            category: "Food",
            subCategory: "Coffee & Drinks",
            vendor: "Debit",
            description: "Iced Latte",
            date: "2026-11-30",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const proposal = await parseQuickAddWithGemini(
      "iced latte 2.5",
      db,
      "2026-11-30",
    );
    expect(proposal.kind).toBe("expense");
    if (proposal.kind === "expense") {
      expect(proposal.data.category).toBe("Food");
      expect(proposal.data.subCategory).toBe("Coffee & Drinks");
    }
  });

  it("lets the user edit Method (Debit -> Credit), Sub-category, and Amount directly inside QuickAdd confirm card before saving", () => {
    const qc = new QueryClient();
    useUIStore.setState({ quickAddOpen: true, quickAddTab: "expense" });

    render(
      <QueryClientProvider client={qc}>
        <MotionConfig reducedMotion="user">
          <ReceiptScannerProvider>
            <QuickAddSheet />
          </ReceiptScannerProvider>
        </MotionConfig>
      </QueryClientProvider>,
    );

    const nlInput = screen.getByPlaceholderText(/Quick add:/i);
    fireEvent.change(nlInput, { target: { value: "coffee 1.5" } });

    const confirmCard = screen.getByRole("region", {
      name: /Confirm Personal Expense/i,
    });
    expect(confirmCard).toBeTruthy();

    // Switch Method from Debit to Credit directly on the card
    const methodGroup = within(confirmCard).getByRole("group", {
      name: "Method",
    });
    fireEvent.click(
      within(methodGroup).getByRole("button", { name: "Credit" }),
    );

    // Change Sub-category directly on the card
    const subSelect = within(confirmCard).getByLabelText("Sub-category");
    fireEvent.change(subSelect, { target: { value: "Breakfast" } });

    // Edit Amount directly on the card
    const cardAmountInput = within(confirmCard).getByLabelText("Amount");
    fireEvent.change(cardAmountInput, { target: { value: "3.25" } });

    fireEvent.click(
      within(confirmCard).getByRole("button", { name: /Confirm & Save/i }),
    );

    const saved = getDB().expenses[0];
    expect(saved).toBeDefined();
    expect(saved?.vendor).toBe("Credit");
    expect(saved?.subCategory).toBe("Breakfast");
    expect(saved?.amount).toBe(3.25);
    expect(saved?.category).toBe("Food");
  });

  it("lets the user toggle Expense <-> Income directly on AiConfirmCard before saving", () => {
    const qc = new QueryClient();
    useUIStore.setState({ quickAddOpen: true, quickAddTab: "expense" });

    render(
      <QueryClientProvider client={qc}>
        <MotionConfig reducedMotion="user">
          <ReceiptScannerProvider>
            <QuickAddSheet />
          </ReceiptScannerProvider>
        </MotionConfig>
      </QueryClientProvider>,
    );

    const nlInput = screen.getByPlaceholderText(/Quick add:/i);
    fireEvent.change(nlInput, { target: { value: "coffee 1.5" } });

    const confirmCard = screen.getByRole("region", {
      name: /Confirm Personal Expense/i,
    });

    // Switch Transaction type from Expense -> Income directly on the confirm card
    const typeGroup = within(confirmCard).getByRole("group", {
      name: "Transaction type",
    });
    fireEvent.click(within(typeGroup).getByRole("button", { name: "Income" }));

    const incomeCard = screen.getByRole("region", {
      name: /Confirm Personal Income/i,
    });
    expect(within(incomeCard).getByLabelText("Source")).toBeTruthy();

    // Flip Income -> Expense restores Food / Coffee & Drinks cleanly
    const incomeTypeGroup = within(incomeCard).getByRole("group", {
      name: "Transaction type",
    });
    fireEvent.click(
      within(incomeTypeGroup).getByRole("button", { name: "Expense" }),
    );
    const restoredExpenseCard = screen.getByRole("region", {
      name: /Confirm Personal Expense/i,
    });
    expect(
      (
        within(restoredExpenseCard).getByLabelText(
          "Category",
        ) as HTMLSelectElement
      ).value,
    ).toBe("Food");

    // Flip back to Income, choose Freelance, and save as Personal income
    fireEvent.click(
      within(
        within(restoredExpenseCard).getByRole("group", {
          name: "Transaction type",
        }),
      ).getByRole("button", { name: "Income" }),
    );
    const finalIncomeCard = screen.getByRole("region", {
      name: /Confirm Personal Income/i,
    });
    fireEvent.change(within(finalIncomeCard).getByLabelText("Source"), {
      target: { value: "Freelance" },
    });
    fireEvent.click(
      within(finalIncomeCard).getByRole("button", { name: /Confirm & Save/i }),
    );

    const dbAfter = getDB();
    expect(dbAfter.personalIncome[0]?.source).toBe("Freelance");
    expect(dbAfter.personalIncome[0]?.amount).toBe(1.5);
    expect(dbAfter.expenses.length).toBe(0);
  });

  it("traces and filters legacy + tagged expenses by sub-category inside CategoryInspectorDrawer and askCentralDB", () => {
    const month = today().slice(0, 7);
    const d1 = `${month}-05`;
    const d2 = `${month}-08`;
    const d3 = `${month}-12`;

    const expenses: Expense[] = [
      {
        id: "e1",
        date: d1,
        projectId: "",
        category: "Food",
        // Legacy expense without subCategory stored
        vendor: "Debit",
        description: "Brown Coffee",
        amount: 4.5,
        currency: "USD",
        receipt: "",
        account: "Personal",
      },
      {
        id: "e2",
        date: d2,
        projectId: "",
        category: "Food",
        subCategory: "Coffee & Drinks",
        vendor: "Credit",
        description: "Onnik Espresso",
        amount: 3.5,
        currency: "USD",
        receipt: "",
        account: "Personal",
      },
      {
        id: "e3",
        date: d3,
        projectId: "",
        category: "Food",
        subCategory: "Lunch",
        vendor: "Debit",
        description: "Khmer Lunch Set",
        amount: 12,
        currency: "USD",
        receipt: "",
        account: "Personal",
      },
    ];

    const db = seedSubCatDb(expenses);
    expect(resolveExpenseSubCategory(expenses[0]!)).toBe("Coffee & Drinks");

    const summary = summarizeSubCategories(expenses, 4100);
    expect(summary[0]?.subCategory).toBe("Lunch");
    expect(summary[0]?.totalUSD).toBe(12);
    expect(summary[1]?.subCategory).toBe("Coffee & Drinks");
    expect(summary[1]?.totalUSD).toBe(8);
    expect(summary[1]?.count).toBe(2);

    // AI Q&A exposes sub-category breakdown under Food and coffee query
    const snap = computeCentralIntelligence(db, `${month}-15`);
    const foodAns = askCentralDB(db, snap, "How much did I spend on Food?");
    expect(foodAns.answer).toContain("Lunch ($12.00)");
    expect(foodAns.answer).toContain("Coffee & Drinks ($8.00)");

    const coffeeAns = askCentralDB(db, snap, "How much on coffee?");
    expect(coffeeAns.answer).toContain("Coffee & Drinks");
    expect(coffeeAns.answer).toContain("$8.00");

    // CategoryInspectorDrawer displays Sub-category breakdown and filters items when clicked
    render(
      <CategoryInspectorDrawer
        db={db}
        account="Personal"
        category="Food"
        month={month}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText(/Sub-category breakdown/i)).toBeTruthy();
    expect(screen.getByText(/What I paid for \(3\)/i)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Coffee & Drinks.*2x/i }),
    );
    expect(screen.getByText(/Coffee & Drinks \(2\)/i)).toBeTruthy();
    expect(screen.getByText("Brown Coffee")).toBeTruthy();
    expect(screen.getByText("Onnik Espresso")).toBeTruthy();
    expect(screen.queryByText("Khmer Lunch Set")).toBeNull();
  });
});
