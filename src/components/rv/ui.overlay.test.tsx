import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LazyMotion, domMax } from "motion/react";
import { BottomSheet, Modal } from "./ui";

describe("Overlay scroll locking and keyboard handling", () => {
  afterEach(() => {
    document.body.style.overflow = "";
  });

  it("does not lock body scroll when BottomSheet and Modal are closed", () => {
    render(
      <LazyMotion features={domMax}>
        <BottomSheet open={false} onClose={vi.fn()} title="Closed Sheet">
          <p>Hidden sheet content</p>
        </BottomSheet>
        <Modal open={false} onClose={vi.fn()} title="Closed Modal">
          <p>Hidden modal content</p>
        </Modal>
      </LazyMotion>,
    );

    expect(document.body.style.overflow).toBe("");
  });

  it("locks scroll while open and preserves lock across nested overlays until all close", () => {
    const onCloseSheet = vi.fn();
    const onCloseModal = vi.fn();

    const { rerender } = render(
      <LazyMotion features={domMax}>
        <BottomSheet open={true} onClose={onCloseSheet} title="Primary Sheet">
          <p>Sheet content</p>
        </BottomSheet>
        <Modal open={false} onClose={onCloseModal} title="Confirm Dialog">
          <p>Modal content</p>
        </Modal>
      </LazyMotion>,
    );

    expect(document.body.style.overflow).toBe("hidden");

    // Open a second overlay on top
    rerender(
      <LazyMotion features={domMax}>
        <BottomSheet open={true} onClose={onCloseSheet} title="Primary Sheet">
          <p>Sheet content</p>
        </BottomSheet>
        <Modal open={true} onClose={onCloseModal} title="Confirm Dialog">
          <p>Modal content</p>
        </Modal>
      </LazyMotion>,
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Close only the nested modal: body must stay locked because sheet is still open
    rerender(
      <LazyMotion features={domMax}>
        <BottomSheet open={true} onClose={onCloseSheet} title="Primary Sheet">
          <p>Sheet content</p>
        </BottomSheet>
        <Modal open={false} onClose={onCloseModal} title="Confirm Dialog">
          <p>Modal content</p>
        </Modal>
      </LazyMotion>,
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Close the remaining sheet: body scroll must unlock cleanly
    rerender(
      <LazyMotion features={domMax}>
        <BottomSheet open={false} onClose={onCloseSheet} title="Primary Sheet">
          <p>Sheet content</p>
        </BottomSheet>
        <Modal open={false} onClose={onCloseModal} title="Confirm Dialog">
          <p>Modal content</p>
        </Modal>
      </LazyMotion>,
    );
    expect(document.body.style.overflow).toBe("");
  });

  it("closes Modal when Escape is pressed", () => {
    const onClose = vi.fn();
    render(
      <LazyMotion features={domMax}>
        <Modal open={true} onClose={onClose} title="Delete Record">
          <button type="button">Cancel</button>
        </Modal>
      </LazyMotion>,
    );

    expect(screen.getByRole("dialog", { name: "Delete Record" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
