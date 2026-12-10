import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BillingFlowFunnel } from "@/components/rv/BillingFlowFunnel";
import { getDB, type DB } from "@/lib/store";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <a className={className}>{children}</a>,
}));

function makeTestDb(): DB {
  const base = getDB();
  return {
    ...base,
    invoices: [
      {
        id: "q1",
        no: "QT-001",
        kind: "Quotation",
        clientId: "c1",
        projectId: "p1",
        issue: "2026-11-01",
        due: "2026-11-15",
        currency: "USD",
        discount: 0,
        sent: true,
        response: "Accepted",
        items: [
          {
            id: "li1",
            description: "Brand identity",
            scope: "Identity",
            timeline: "2 weeks",
            qty: 1,
            price: 2000,
          },
        ],
        notes: "",
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        images: [],
      },
      {
        id: "inv1",
        no: "INV-001",
        kind: "Invoice",
        clientId: "c1",
        projectId: "p1",
        issue: "2026-11-05",
        due: "2026-11-20",
        currency: "USD",
        discount: 0,
        sent: true,
        items: [
          {
            id: "li2",
            description: "Brand identity",
            scope: "Identity",
            timeline: "2 weeks",
            qty: 1,
            price: 2000,
          },
        ],
        notes: "",
        showSchedule: false,
        includeTerms: false,
        includeRates: false,
        images: [],
      },
    ],
    payments: [
      {
        id: "pay1",
        invoiceId: "inv1",
        date: "2026-11-10",
        amount: 1000,
        currency: "USD",
        method: "Bank Transfer",
        reference: "DEP-50",
      },
    ],
  };
}

describe("BillingFlowFunnel", () => {
  it("computes proposal-to-cash stages and conversion percentage accurately", () => {
    render(<BillingFlowFunnel db={makeTestDb()} />);

    expect(screen.getByText("Billing flow")).toBeInTheDocument();
    expect(screen.getByText("50% to cash")).toBeInTheDocument();
    expect(screen.getByText("Proposed")).toBeInTheDocument();
    expect(screen.getByText("Won")).toBeInTheDocument();
    expect(screen.getByText("Invoiced")).toBeInTheDocument();
    expect(screen.getByText("Collected")).toBeInTheDocument();
  });

  it("renders empty guidance when no commercial documents exist", () => {
    const emptyDb = makeTestDb();
    emptyDb.invoices = [];
    emptyDb.payments = [];

    render(<BillingFlowFunnel db={emptyDb} />);
    expect(
      screen.getByText(/Create your first quotation or invoice/i),
    ).toBeInTheDocument();
  });
});
