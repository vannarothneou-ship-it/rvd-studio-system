import { describe, expect, it } from "vitest";
import type { Invoice } from "./domain/types";
import { convertDocument, nextInvoiceNo } from "./domain/document-workflow";

const source: Invoice = {
  id: "quote-1",
  no: "RVQT-26120101",
  clientId: "client-1",
  projectId: "project-1",
  issue: "2026-12-01",
  due: "2026-12-15",
  currency: "USD",
  exchangeRate: 4100,
  discount: 0,
  sent: true,
  response: "Accepted",
  followUp: "",
  followUps: [],
  confirmedBy: "",
  confirmedOn: "",
  clientSignature: "",
  showSchedule: true,
  includeTerms: true,
  includeRates: true,
  notes: "",
  items: [
    {
      id: "item-1",
      description: "Brand identity",
      scope: "",
      timeline: "",
      qty: 1,
      price: 300,
    },
  ],
  images: [],
};

describe("commercial document domain", () => {
  it("numbers each document kind independently by issue date", () => {
    expect(nextInvoiceNo("2026-02-07", [])).toBe("RVIN-26020701");
    expect(
      nextInvoiceNo(
        "2026-02-07",
        [{ no: "RVQT-26020701" }, { no: "RVIN-26020701" }],
      ),
    ).toBe("RVIN-26020702");
    expect(nextInvoiceNo("2026-02-07", [], "Delivery note")).toBe(
      "RVDN-26020701",
    );
  });

  it("converts a document while retaining business links and cloning line items", () => {
    const converted = convertDocument(
      source,
      "Invoice",
      [],
      "2026-12-03",
      14,
    );

    expect(converted).toMatchObject({
      kind: "Invoice",
      sourceId: "quote-1",
      clientId: "client-1",
      projectId: "project-1",
      no: "RVIN-26120301",
      issue: "2026-12-03",
      due: "2026-12-17",
      sent: false,
      response: "Pending",
    });
    expect(converted.id).not.toBe(source.id);
    expect(converted.items).toHaveLength(1);
    expect(converted.items[0]?.id).not.toBe(source.items[0]?.id);
    expect(converted.items[0]?.description).toBe("Brand identity");
  });

  it("hides schedule on delivery notes without mutating the source", () => {
    const converted = convertDocument(
      source,
      "Delivery note",
      [],
      "2026-12-03",
    );

    expect(converted.showSchedule).toBe(false);
    expect(source.showSchedule).toBe(true);
  });
});
