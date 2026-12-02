import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { InvoiceDoc } from "./InvoiceDoc";
import {
  CanvasAddLine,
  CanvasDndProvider,
  CanvasItemRows,
} from "./InvoiceCanvasEditor";
import { splitDeposit } from "@/lib/money";
import { getDB, isInvoice, resetDB, type Invoice } from "@/lib/store";

function baseInvoice(): Invoice {
  resetDB();
  const found = getDB().invoices.find((i) => isInvoice(i));
  if (!found) throw new Error("seed has no invoice");
  return {
    ...found,
    currency: "USD",
    discount: 0,
    paymentStatusOverride: "Auto",
    items: [
      {
        id: "it-1",
        description: "Logo design",
        scope: "Primary mark\nColour palette",
        timeline: "3 Days",
        qty: 2,
        price: 50,
      },
    ],
  };
}

function Harness({ initial }: { initial: Invoice }) {
  const [inv, setInv] = useState(initial);
  const db = getDB();
  return (
    <CanvasDndProvider items={inv.items} scale={1} onReorder={() => {}}>
      <InvoiceDoc
        inv={inv}
        db={db}
        slots={{
          items: (
            <CanvasItemRows
              items={inv.items}
              currency={inv.currency}
              delivery={false}
              onChange={(id, patch) =>
                setInv((d) => ({
                  ...d,
                  items: d.items.map((x) =>
                    x.id === id ? { ...x, ...patch } : x,
                  ),
                }))
              }
              onRemove={(id) =>
                setInv((d) => ({
                  ...d,
                  items: d.items.filter((x) => x.id !== id),
                }))
              }
            />
          ),
          afterItems: (
            <CanvasAddLine
              services={db.services}
              onPickService={() => {}}
              onAddBlank={() =>
                setInv((d) => ({
                  ...d,
                  items: [
                    ...d.items,
                    {
                      id: "it-2",
                      description: "",
                      scope: "",
                      timeline: "",
                      qty: 1,
                      price: 0,
                    },
                  ],
                }))
              }
            />
          ),
        }}
      />
    </CanvasDndProvider>
  );
}

describe("invoice canvas inline editing", () => {
  it("edits qty/price on the paper and the line + totals follow", () => {
    render(<Harness initial={baseInvoice()} />);
    expect(screen.getAllByText("$100.00").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Item 1 price"), {
      target: { value: "75.5" },
    });
    // 2 x 75.50 = 151.00 on the line and in the grand total
    expect(screen.getAllByText("$151.00").length).toBeGreaterThanOrEqual(2);
  });

  it("lets the user clear a number box without it snapping or crashing", () => {
    render(<Harness initial={baseInvoice()} />);
    const qty = screen.getByLabelText("Item 1 quantity") as HTMLInputElement;
    fireEvent.focus(qty);
    fireEvent.change(qty, { target: { value: "" } });
    expect(qty.value).toBe("");
    expect(screen.getAllByText("$0.00").length).toBeGreaterThan(0);
    fireEvent.change(qty, { target: { value: "3" } });
    expect(qty.value).toBe("3");
    expect(screen.getAllByText("$150.00").length).toBeGreaterThanOrEqual(2);
  });

  it("adds and removes lines directly on the canvas", () => {
    render(<Harness initial={baseInvoice()} />);
    fireEvent.click(screen.getByText("Custom line"));
    expect(screen.getByLabelText("Item 2 description")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Remove item 2"));
    expect(screen.queryByLabelText("Item 2 description")).toBeNull();
  });

  it("print / PDF output stays read-only (no inputs without slots)", () => {
    const inv = baseInvoice();
    render(<InvoiceDoc inv={inv} db={getDB()} />);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });
});

describe("splitDeposit", () => {
  it("always adds back up to the total", () => {
    for (const [total, cur] of [
      [99.99, "USD"],
      [0.01, "USD"],
      [12345, "KHR"],
      [20.62, "USD"],
    ] as const) {
      const s = splitDeposit(total, cur);
      expect(Math.round((s.deposit + s.balance) * 100)).toBe(
        Math.round(total * (cur === "KHR" ? 100 : 100)),
      );
    }
    expect(splitDeposit(99.99, "USD")).toEqual({ deposit: 50, balance: 49.99 });
    expect(splitDeposit(12345, "KHR")).toEqual({
      deposit: 6173,
      balance: 6172,
    });
  });
});
