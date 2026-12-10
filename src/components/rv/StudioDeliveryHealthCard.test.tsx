import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StudioDeliveryHealthCard } from "@/components/rv/StudioDeliveryHealthCard";
import { getDB, today } from "@/lib/store";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <a className={className}>{children}</a>,
}));

describe("StudioDeliveryHealthCard", () => {
  it("renders studio delivery cadence heatmap and SLA metrics", () => {
    const db = getDB();
    const todayIso = today();
    db.payments = [
      {
        id: "pay-cadence-1",
        invoiceId: db.invoices[0]?.id ?? "inv-1",
        date: todayIso,
        amount: 500,
        currency: "USD",
        method: "Bank Transfer",
        reference: "TEST",
      },
    ];

    render(<StudioDeliveryHealthCard db={db} />);

    expect(screen.getByText("Delivery & output health")).toBeInTheDocument();
    expect(screen.getByText("On-time delivery")).toBeInTheDocument();
    expect(screen.getByText("In production")).toBeInTheDocument();
    expect(screen.getByText("Open & overdue invoices")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Studio output heatmap/i })).toBeInTheDocument();
  });
});
