import { describe, expect, it } from "vitest";
import { isLinkedPaymentStudioIncome } from "./domain/ledger-relations";

describe("linked payment ledger relationship", () => {
  it("recognizes an explicit linkedPaymentId", () => {
    expect(
      isLinkedPaymentStudioIncome(
        { id: "studio-income-1", linkedPaymentId: "payment-1" },
        new Set(["payment-1"]),
      ),
    ).toBe(true);
  });

  it("recognizes legacy auto-created payment income IDs", () => {
    expect(
      isLinkedPaymentStudioIncome(
        { id: "sinc-pay-payment-legacy", linkedPaymentId: undefined },
        new Set(["payment-legacy"]),
      ),
    ).toBe(true);
  });

  it("does not suppress an unrelated studio income record", () => {
    expect(
      isLinkedPaymentStudioIncome(
        { id: "studio-income-1", linkedPaymentId: "missing-payment" },
        new Set(["payment-1"]),
      ),
    ).toBe(false);
  });
});
