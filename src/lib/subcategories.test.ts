import { describe, expect, it } from "vitest";
import {
  inferSubCategory,
  resolveExpenseSubCategory,
  summarizeSubCategories,
} from "./subcategories";

describe("expense subcategory domain", () => {
  it("infers a subcategory without depending on the store facade", () => {
    expect(inferSubCategory("Food", "Iced latte")).toBe("Coffee & Drinks");
    expect(inferSubCategory("Software and subscriptions", "Adobe Illustrator")).toBe(
      "Design Tools (Adobe / Figma)",
    );
  });

  it("preserves an explicitly stored subcategory", () => {
    expect(
      resolveExpenseSubCategory({
        category: "Food",
        subCategory: "Client Dinner",
        description: "Restaurant",
        vendor: "Example",
      }),
    ).toBe("Client Dinner");
  });

  it("summarizes expenses using stored USD snapshots and native totals", () => {
    const summary = summarizeSubCategories(
      [
        {
          category: "Food",
          subCategory: "Coffee & Drinks",
          description: "Coffee",
          vendor: "Cafe",
          amount: 5,
          currency: "USD",
        },
        {
          category: "Food",
          subCategory: "Coffee & Drinks",
          description: "Tea",
          vendor: "Cafe",
          amount: 20_500,
          currency: "KHR",
          exchangeRate: 4_100,
          usdAmount: 5,
        },
      ],
      4_200,
    );

    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({
      subCategory: "Coffee & Drinks",
      totalUSD: 10,
      count: 2,
      sharePct: 100,
      nativeTotals: [
        { currency: "USD", amount: 5 },
        { currency: "KHR", amount: 20_500 },
      ],
    });
  });

  it("returns an empty summary for an empty expense list", () => {
    expect(summarizeSubCategories([], 4_100)).toEqual([]);
  });
});
