import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BottomSheet } from "@/components/rv/ui";

function BottomSheetHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open details
      </button>
      <BottomSheet
        open={open}
        title="Details"
        onClose={() => setOpen(false)}
      >
        <button type="button">First action</button>
      </BottomSheet>
    </>
  );
}

describe("BottomSheet accessibility", () => {
  it(
    "moves focus into the sheet, traps it, and restores the opener",
    async () => {
    render(<BottomSheetHarness />);

    const opener = screen.getByRole("button", { name: "Open details" });
    fireEvent.click(opener);

    expect(
      await screen.findByRole("dialog", { name: "Details" }),
    ).toBeInTheDocument();

    const close = await screen.findByRole("button", { name: "Close" });
    const action = screen.getByRole("button", { name: "First action" });

    await waitFor(() => expect(close).toHaveFocus());
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(action).toHaveFocus();

    fireEvent.click(close);
      await waitFor(() => expect(opener).toHaveFocus());
    },
  );
});
