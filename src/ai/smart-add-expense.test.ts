import { describe, expect, it } from "vitest";
import { getDB } from "@/lib/store";
import { applyQuickAddProposal, parseNaturalQuickAdd } from "./quick-add";

describe("Smart Add expense shorthand", () => {
  it("turns 'coffee 1.65' into a reviewable USD expense and supports Undo", () => {
    const db = getDB();
    const proposal = parseNaturalQuickAdd("coffee 1.65", db, "2026-12-08");

    expect(proposal).not.toBeNull();
    expect(proposal?.kind).toBe("expense");
    if (proposal?.kind !== "expense") return;

    expect(proposal.source).toBe("local");
    expect(proposal.data.amount).toBe(1.65);
    expect(proposal.data.currency).toBe("USD");
    expect(proposal.data.category).toBe("Food");
    expect(proposal.data.subCategory).toBe("Coffee & Drinks");
    expect(proposal.data.date).toBe("2026-12-08");

    const applied = applyQuickAddProposal(db, proposal, "2026-12-08");
    expect(applied.nextDb.expenses).toHaveLength(db.expenses.length + 1);
    expect(applied.nextDb.expenses[0]?.amount).toBe(1.65);
    expect(applied.nextDb.expenses[0]?.description.toLowerCase()).toContain("coffee");

    const undone = applied.undo(applied.nextDb);
    expect(undone.expenses).toHaveLength(db.expenses.length);
  });
});
