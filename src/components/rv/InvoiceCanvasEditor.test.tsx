import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { InvoiceDoc } from "./InvoiceDoc";
import {
  CanvasAddLine,
  CanvasDate,
  CanvasDndProvider,
  CanvasImages,
  CanvasItemRows,
  CanvasPaymentTermsEditor,
  CanvasRatesEditor,
  CanvasTermsEditor,
} from "./InvoiceCanvasEditor";
import { splitDeposit } from "@/lib/money";
import { knockoutEdgeBackground } from "@/lib/image-bg";
import { documentImageSchema } from "@/lib/schemas";
import {
  docTexts,
  getDB,
  hasDocTextOverrides,
  isInvoice,
  resetDB,
  type DocTexts,
  type Invoice,
} from "@/lib/store";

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

describe("per-document wording (bottom text)", () => {
  it("falls back to studio defaults and prefers a document override", () => {
    const db = getDB();
    const base = docTexts({}, db.settings);
    expect(base.paymentTerms).toEqual(db.settings.paymentTerms);
    const over = docTexts(
      { texts: { paymentTerms: ["Net 7 days"], thankYou: "" } },
      db.settings,
    );
    expect(over.paymentTerms).toEqual(["Net 7 days"]);
    // an intentionally empty thank-you is kept, not replaced by the default
    expect(over.thankYou).toBe("");
    expect(over.designTerms).toEqual(db.settings.designTerms);
    expect(hasDocTextOverrides({})).toBe(false);
    expect(hasDocTextOverrides({ texts: { thankYou: "" } })).toBe(true);
  });

  it("print output uses the override but never changes studio settings", () => {
    const inv = {
      ...baseInvoice(),
      includeRates: true,
      texts: { paymentTerms: ["Pay within 3 days"] },
    };
    const before = JSON.stringify(getDB().settings.paymentTerms);
    render(<InvoiceDoc inv={inv} db={getDB()} />);
    expect(screen.getByText("Pay within 3 days")).toBeInTheDocument();
    expect(JSON.stringify(getDB().settings.paymentTerms)).toBe(before);
  });

  it("edits terms, rates, payment terms and dates directly on the paper", () => {
    function Bottom() {
      const [inv, setInv] = useState<Invoice>({
        ...baseInvoice(),
        includeTerms: true,
        includeRates: true,
      });
      const t = docTexts(inv, getDB().settings);
      const set = (patch: DocTexts) =>
        setInv((d) => ({ ...d, texts: { ...(d.texts ?? {}), ...patch } }));
      return (
        <>
          <InvoiceDoc
            inv={inv}
            db={getDB()}
            slots={{
              designTerms: (
                <CanvasTermsEditor
                  value={t.designTerms}
                  onChange={(designTerms) => set({ designTerms })}
                />
              ),
              extraRates: (
                <CanvasRatesEditor
                  value={t.extraRates}
                  onChange={(extraRates) => set({ extraRates })}
                />
              ),
              paymentTerms: (
                <CanvasPaymentTermsEditor
                  value={t.paymentTerms}
                  onChange={(paymentTerms) => set({ paymentTerms })}
                />
              ),
              dueDate: (
                <CanvasDate
                  label="Due date"
                  value={inv.due}
                  onChange={(due) => setInv((d) => ({ ...d, due }))}
                />
              ),
            }}
          />
          <output data-testid="state">{JSON.stringify(inv.texts ?? {})}</output>
          <output data-testid="due">{inv.due}</output>
        </>
      );
    }
    render(<Bottom />);
    const state = () => screen.getByTestId("state").textContent ?? "";
    expect(state()).toBe("{}");

    fireEvent.change(screen.getByLabelText("Payment term 1"), {
      target: { value: "Pay in full on receipt" },
    });
    expect(state()).toContain("Pay in full on receipt");

    fireEvent.click(screen.getAllByText("Add rate")[0]!);
    fireEvent.change(screen.getByLabelText(/Rate 5 name/), {
      target: { value: "Source files" },
    });
    expect(state()).toContain("Source files");

    fireEvent.click(screen.getByLabelText("Remove term 1"));
    const terms = JSON.parse(state()).designTerms as unknown[];
    expect(terms.length).toBe(getDB().settings.designTerms.length - 1);

    fireEvent.change(screen.getByLabelText("Due date"), {
      target: { value: "2027-01-15" },
    });
    expect(screen.getByTestId("due").textContent).toBe("2027-01-15");
  });
});

describe("reference photos (CanvasImages + InvoiceDoc)", () => {
  const sampleImages = [
    {
      id: "img-1",
      src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      caption: "Signage front view",
    },
    {
      id: "img-2",
      src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      caption: "Wayfinding detail",
      size: "sm" as const,
      ratio: "1:1" as const,
      fit: "cover" as const,
    },
  ];

  it("renders uncropped Auto ratio cleanly without grey frame and respects locked 1:1 square crops", () => {
    const inv: Invoice = {
      ...baseInvoice(),
      images: sampleImages,
    };
    const { container } = render(<InvoiceDoc inv={inv} db={getDB()} />);
    const firstImg = screen.getByAltText("Signage front view");
    const secondImg = screen.getByAltText("Wayfinding detail");
    expect(firstImg.className).toContain("object-contain");
    expect(firstImg.className).toContain("max-h-[42mm]");
    expect(firstImg.closest("figure")?.className).toContain("col-span-6");
    expect(firstImg.closest("div")?.className).toContain("bg-transparent");
    expect(firstImg.closest("div")?.className).not.toContain("bg-[#f7f7f5]");
    expect(secondImg.className).toContain("object-cover");
    expect(secondImg.closest("div")?.className).toContain("aspect-square");
    expect(secondImg.closest("figure")?.className).toContain("col-span-4");
    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(container.querySelectorAll("input")).toHaveLength(0);
  });

  it("places item-linked reference photos inside the item's row above the divider while leaving other items clean", () => {
    const inv: Invoice = {
      ...baseInvoice(),
      items: [
        {
          id: "it-1",
          description: "Directional Signage",
          scope: "Pylon layout",
          timeline: "3 Days",
          qty: 1,
          price: 120,
        },
        {
          id: "it-2",
          description: "Copywriting",
          scope: "Headline text",
          timeline: "1 Day",
          qty: 1,
          price: 40,
        },
      ],
      images: [
        {
          id: "img-item-1",
          src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          caption: "Sign mockup",
          itemId: "it-1",
        },
      ],
    };
    render(<InvoiceDoc inv={inv} db={getDB()} />);
    const photo = screen.getByAltText("Sign mockup");
    const rows = screen.getAllByRole("row");
    // Header row = 0, Item 1 row = 1, Item 2 row = 2
    expect(rows[1]).toContainElement(photo);
    expect(rows[2]).not.toContainElement(photo);
  });

  it("supports inline S/M/L/XL sizing, Auto/1:1/16:9 ratio, Fit/Fill toggling, reordering, caption editing, and removal", () => {
    function PhotoHarness() {
      const [inv, setInv] = useState<Invoice>({
        ...baseInvoice(),
        images: sampleImages,
      });
      return (
        <InvoiceDoc
          inv={inv}
          db={getDB()}
          slots={{
            images: (
              <CanvasImages
                images={inv.images}
                onUpdate={(id, patch) =>
                  setInv((d) => ({
                    ...d,
                    images: d.images.map((x) =>
                      x.id === id ? { ...x, ...patch } : x,
                    ),
                  }))
                }
                onMove={(index, delta) =>
                  setInv((d) => {
                    const next = [...d.images];
                    const target = index + delta;
                    if (!next[index] || !next[target]) return d;
                    const tmp = next[index]!;
                    next[index] = next[target]!;
                    next[target] = tmp;
                    return { ...d, images: next };
                  })
                }
                onRemove={(id) =>
                  setInv((d) => ({
                    ...d,
                    images: d.images.filter((x) => x.id !== id),
                  }))
                }
                onAddFiles={() => {}}
                onReplaceImage={() => {}}
              />
            ),
          }}
        />
      );
    }

    render(<PhotoHarness />);

    const img1 = screen.getByAltText("Signage front view");
    expect(img1.className).toContain("object-contain");
    fireEvent.click(screen.getByLabelText("Toggle photo 1 fit or fill"));
    expect(screen.getByAltText("Signage front view").className).toContain(
      "object-cover",
    );
    expect(
      screen.getByAltText("Signage front view").closest("div")?.className,
    ).toContain("aspect-square");

    fireEvent.click(screen.getByLabelText("Set photo 1 ratio Auto"));
    expect(screen.getByAltText("Signage front view").className).toContain(
      "object-contain",
    );

    fireEvent.click(screen.getByLabelText("Set photo 1 size XL"));
    expect(
      screen.getByAltText("Signage front view").closest("figure")?.className,
    ).toContain("col-span-12");
    expect(screen.getByAltText("Signage front view").className).toContain(
      "max-h-[96mm]",
    );

    fireEvent.change(screen.getByLabelText("Photo 1 caption"), {
      target: { value: "Entrance pylon v2" },
    });
    expect(screen.getByAltText("Entrance pylon v2")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Move photo 1 right"));
    expect(screen.getByLabelText("Photo 2 caption")).toHaveValue(
      "Entrance pylon v2",
    );

    fireEvent.click(screen.getByLabelText("Remove photo 1"));
    expect(screen.queryByAltText("Wayfinding detail")).toBeNull();
    expect(screen.getByAltText("Entrance pylon v2")).toBeInTheDocument();
  });

  it("removes uniform grey perimeter background while preserving enclosed interior logo pixels", () => {
    // 5x5 RGBA image: grey (#e5e5e5) outer background, black border ring at x/y in [1..3],
    // and light-grey interior pixel at center (2,2) enclosed inside the ring.
    const w = 5;
    const h = 5;
    const pixels = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        const isRing =
          x >= 1 && x <= 3 && y >= 1 && y <= 3 && !(x === 2 && y === 2);
        if (isRing) {
          pixels[off] = 20;
          pixels[off + 1] = 20;
          pixels[off + 2] = 20;
          pixels[off + 3] = 255;
        } else {
          // Matching light grey (#e5e5e5) outside AND enclosed at center (2,2)
          pixels[off] = 229;
          pixels[off + 1] = 229;
          pixels[off + 2] = 229;
          pixels[off + 3] = 255;
        }
      }
    }

    const changed = knockoutEdgeBackground(pixels, w, h, 28);
    expect(changed).toBe(true);
    // Corner pixel (0,0) knocked out cleanly
    expect(pixels[3]).toBe(0);
    // Dark ring pixel (1,1) intact
    expect(pixels[(1 * w + 1) * 4 + 3]).toBe(255);
    // Enclosed interior light pixel (2,2) preserved because it is isolated from edges
    expect(pixels[(2 * w + 2) * 4 + 3]).toBe(255);
  });

  it("validates optional size, fit, ratio, itemId, and bgRemoved fields in documentImageSchema", () => {
    const legacy = documentImageSchema.safeParse({
      id: "i1",
      src: "data:image/png;base64,abc",
      caption: "",
    });
    expect(legacy.success).toBe(true);

    const sized = documentImageSchema.safeParse({
      id: "i2",
      src: "data:image/png;base64,abc",
      caption: "Mockup",
      size: "full",
      fit: "contain",
      ratio: "1:1",
      itemId: "it-1",
      bgRemoved: true,
    });
    expect(sized.success).toBe(true);

    const invalid = documentImageSchema.safeParse({
      id: "i3",
      src: "data:image/png;base64,abc",
      caption: "",
      size: "giant",
    });
    expect(invalid.success).toBe(false);
  });
});
