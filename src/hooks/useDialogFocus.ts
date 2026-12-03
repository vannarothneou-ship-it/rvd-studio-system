import { useEffect } from "react";

/**
 * Give a portalled dialog initial focus, trap keyboard focus inside it, and
 * return focus to the element that opened it when the dialog closes.
 */
export function useDialogFocus(
  ref: { readonly current: HTMLElement | null },
  open: boolean,
) {
  useEffect(() => {
    if (!open) return;
    let cleanup: (() => void) | undefined;
    const schedule = window.requestAnimationFrame
      ? window.requestAnimationFrame.bind(window)
      : (callback: FrameRequestCallback) =>
          window.setTimeout(() => callback(0), 0);
    const cancel = window.cancelAnimationFrame
      ? window.cancelAnimationFrame.bind(window)
      : window.clearTimeout.bind(window);
    const frame = schedule(() => {
      const panel = ref.current;
      if (!panel) return;

      const previous =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const selector = [
        "button:not([disabled])",
        "a[href]",
        "input:not([disabled])",
        "select:not([disabled])",
        "textarea:not([disabled])",
        "[tabindex]:not([tabindex='-1'])",
      ].join(",");
      const focusables = () =>
        Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(
          (el) => {
            const style = window.getComputedStyle(el);
            return (
              !el.hasAttribute("hidden") &&
              el.getAttribute("aria-hidden") !== "true" &&
              style.display !== "none" &&
              style.visibility !== "hidden"
            );
          },
        );

      (focusables()[0] ?? panel).focus();

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Tab") return;
        const items = focusables();
        if (items.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !panel.contains(document.activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !panel.contains(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      };

      panel.addEventListener("keydown", onKeyDown);
      cleanup = () => {
        panel.removeEventListener("keydown", onKeyDown);
        if (previous?.isConnected) previous.focus();
      };
    });
    return () => {
      cancel(frame);
      cleanup?.();
    };
  }, [open, ref]);
}
