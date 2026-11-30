import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";

import { CommandPalette } from "@/components/rv/CommandPalette";
import { AnimatedNumber } from "@/components/rv/FinanceIcons";
import { QuickAddSheet } from "@/components/rv/QuickAddSheet";
import { ReceiptScannerProvider } from "@/components/rv/ReceiptScannerContext";
import { SwipeRow } from "@/components/rv/SwipeRow";
import { FILTERS_KEY, useRememberedFilter, useUIStore } from "@/lib/ui-store";
import {
  SCHEMA_VERSION,
  convertDocument,
  emptyDB,
  getDB,
  migrateAndValidateDB,
  saveDocument,
  setDB,
  type Invoice,
} from "@/lib/store";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

function ensureJsdomDomAPIs() {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}

function seedMinimalDb() {
  const base = emptyDB();
  const seeded = migrateAndValidateDB({
    ...base,
    schemaVersion: SCHEMA_VERSION,
    clients: [
      {
        id: "cli_p2",
        code: "C-101",
        name: "Mekong Atelier",
        type: "Enterprise",
        industry: "Design",
        contact: "Dara",
        email: "dara@mekong.test",
        telegram: "@dara",
        phone: "012345678",
        source: "Referral",
        status: "Active",
        notes: "",
      },
    ],
    projects: [
      {
        id: "prj_p2",
        code: "RVD-201",
        clientId: "cli_p2",
        serviceId: "",
        name: "Mekong Packaging",
        status: "Quoted",
        start: "",
        due: "",
        delivered: "",
        quote: 1500,
        notes: "",
      },
    ],
  });
  setDB(() => seeded);
  return seeded;
}

describe("Phase 2 — Fewer clicks, cmdk palette, remembered filters & privacy", () => {
  beforeEach(() => {
    ensureJsdomDomAPIs();
    mockNavigate.mockReset();
    localStorage.clear();
    useUIStore.setState({
      scope: "All",
      privacyHidden: false,
      theme: "dark",
      quickAddOpen: false,
      quickAddTab: "expense",
      paletteOpen: false,
      hydrated: false,
      filters: {},
    });
    seedMinimalDb();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("remembers filter selections across unmount/remount and rejects invalid persisted values", () => {
    const allowed = ["All", "Studio", "Personal"] as const;

    function FilterHarness() {
      const [val, setVal] = useRememberedFilter("test.scope", "All", allowed);
      return (
        <div>
          <span data-testid="filter-val">{val}</span>
          <button type="button" onClick={() => setVal("Studio")}>
            Select Studio
          </button>
        </div>
      );
    }

    const first = render(<FilterHarness />);
    expect(screen.getByTestId("filter-val").textContent).toBe("All");

    fireEvent.click(screen.getByRole("button", { name: "Select Studio" }));
    expect(screen.getByTestId("filter-val").textContent).toBe("Studio");

    const stored = JSON.parse(
      localStorage.getItem(FILTERS_KEY) || "{}",
    ) as Record<string, string>;
    expect(stored["test.scope"]).toBe("Studio");
    first.unmount();

    // Re-mount restores remembered value from store/localStorage
    const second = render(<FilterHarness />);
    expect(screen.getByTestId("filter-val").textContent).toBe("Studio");
    second.unmount();

    // Corrupt localStorage with disallowed value; store falls back to default
    localStorage.setItem(
      FILTERS_KEY,
      JSON.stringify({ "test.scope": "InvalidChoice" }),
    );
    useUIStore.setState({ hydrated: false, filters: {} });
    useUIStore.getState().hydrateFromStorage();

    render(<FilterHarness />);
    expect(screen.getByTestId("filter-val").textContent).toBe("All");
  });

  it("masks monetary values with Privacy Eye while keeping non-monetary counters visible", () => {
    render(
      <div>
        <span data-testid="money-val">
          <AnimatedNumber value={1250} format={(n) => `$${Math.round(n)}`} />
        </span>
        <span data-testid="count-val">
          <AnimatedNumber
            value={7}
            isMonetary={false}
            format={(n) => `${Math.round(n)}`}
          />
        </span>
      </div>,
    );

    expect(screen.getByTestId("money-val").textContent).toBe("$1250");
    expect(screen.getByTestId("count-val").textContent).toBe("7");

    act(() => {
      useUIStore.getState().togglePrivacyHidden();
    });

    expect(screen.getByTestId("money-val").textContent).toBe("••••");
    expect(screen.getByTestId("count-val").textContent).toBe("7");
  });

  it("exposes Edit, Duplicate, and Delete actions on SwipeRow and triggers each handler", () => {
    vi.useFakeTimers();
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();

    render(
      <MotionConfig reducedMotion="user">
        <SwipeRow onEdit={onEdit} onDuplicate={onDuplicate} onDelete={onDelete}>
          <div>Coffee · $4.50</div>
        </SwipeRow>
      </MotionConfig>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("runs cmdk CommandPalette actions (privacy toggle, scope switch) and commits NL expense in <= 3 interactions", async () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const onOpenChange = vi.fn();

    render(
      <QueryClientProvider client={qc}>
        <ReceiptScannerProvider>
          <CommandPalette open={true} onOpenChange={onOpenChange} />
        </ReceiptScannerProvider>
      </QueryClientProvider>,
    );

    // 1. Toggle Privacy Eye from command palette
    fireEvent.click(screen.getByText(/Hide balances \(Privacy Eye on\)/i));
    expect(useUIStore.getState().privacyHidden).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // 2. Switch global scope from command palette
    onOpenChange.mockClear();
    fireEvent.click(screen.getByText(/Scope: All → Switch/i));
    expect(useUIStore.getState().scope).toBe("Personal");

    // 3. Natural language quick-add: type command -> Confirm & Save (2 steps inside palette)
    onOpenChange.mockClear();
    const input = screen.getByPlaceholderText(/Type command/i);
    fireEvent.change(input, { target: { value: "lunch $6.50" } });

    act(() => {
      vi.advanceTimersByTime(200);
    });

    const confirmBtn = screen.getByRole("button", { name: /Confirm & Save/i });
    fireEvent.click(confirmBtn);

    const db = getDB();
    expect(
      db.expenses.some((e) => e.amount === 6.5 && /lunch/i.test(e.description)),
    ).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    vi.useRealTimers();
  });

  it("adds an expense via QuickAddSheet in <= 3 taps and persists to the database", () => {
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

    // Tap/input 1: enter amount
    const amtInput = screen.getByLabelText("Amount");
    fireEvent.change(amtInput, { target: { value: "18.75" } });

    // Tap 2: submit expense form
    const saveBtn = screen.getByRole("button", { name: /Save .*Expense/i });
    fireEvent.click(saveBtn);

    const db = getDB();
    expect(db.expenses.some((e) => Math.abs(e.amount - 18.75) < 0.001)).toBe(
      true,
    );
    expect(useUIStore.getState().quickAddOpen).toBe(false);
  });

  it("supports 1-tap document conversion chain from Quotation -> Agreement -> Invoice -> Delivery note", () => {
    let db = seedMinimalDb();
    const quote: Invoice = {
      id: "doc_p2_q",
      no: "QT-2026-200",
      kind: "Quotation",
      clientId: "cli_p2",
      projectId: "prj_p2",
      issue: "2026-11-10",
      due: "2026-11-24",
      currency: "USD",
      exchangeRate: 4100,
      discount: 5,
      sent: true,
      showSchedule: true,
      includeTerms: true,
      includeRates: false,
      notes: "1-tap chain test",
      items: [
        {
          id: "it_q",
          description: "Packaging Design",
          scope: "3 SKUs",
          timeline: "2 weeks",
          qty: 1,
          price: 1500,
        },
      ],
      images: [],
    };

    db = saveDocument(db, quote);
    const agreement = convertDocument(
      quote,
      "Agreement",
      db.invoices,
      "2026-11-12",
    );
    expect(agreement.kind).toBe("Agreement");
    expect(agreement.sourceId).toBe(quote.id);
    db = saveDocument(db, agreement);

    const invoice = convertDocument(
      agreement,
      "Invoice",
      db.invoices,
      "2026-11-14",
    );
    expect(invoice.kind).toBe("Invoice");
    expect(invoice.sourceId).toBe(agreement.id);
    expect(invoice.discount).toBe(5);
    db = saveDocument(db, invoice);

    const delivery = convertDocument(
      invoice,
      "Delivery note",
      db.invoices,
      "2026-11-20",
    );
    expect(delivery.kind).toBe("Delivery note");
    expect(delivery.sourceId).toBe(invoice.id);
    expect(delivery.items[0]?.price).toBe(1500);
  });
});
