import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getDB, setDB, useDB } from "./store";

describe("useDB stable selectors", () => {
  it("skips rerenders for unrelated changes and updates when the selected reference changes", () => {
    const original = getDB();
    let renderCount = 0;

    const { result, unmount } = renderHook(() => {
      renderCount += 1;
      return useDB((db) => db.settings);
    });

    const initialSettings = result.current;

    try {
      act(() => {
        setDB((db) => ({
          ...db,
          notes: [...(db.notes ?? [])],
        }));
      });

      // A stable selected reference means unrelated collection changes
      // should not force this subscriber to rerender.
      expect(result.current).toBe(initialSettings);
      expect(renderCount).toBe(1);

      act(() => {
        setDB((db) => ({
          ...db,
          settings: {
            ...db.settings,
            businessName: `${db.settings.businessName} selector test`,
          },
        }));
      });

      expect(result.current).not.toBe(initialSettings);
      expect(result.current.businessName).toContain("selector test");
      expect(renderCount).toBe(2);
    } finally {
      unmount();
      act(() => {
        setDB(() => original);
      });
    }
  });
});
