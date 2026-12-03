import { useEffect } from "react";

/**
 * Give a portalled dialog initial focus, trap keyboard focus inside it, and
 * return focus to the element that opened it when the dialog closes.
 *
 * Portal content mounts after the first effect pass (to remain SSR-safe), so
 * wait briefly for the panel ref instead of silently skipping focus setup.
 */
export function useDialogFocus(
  ref: { readonly current: HTMLElement | null },
  open: boolean,
) {
  useEffect(() => {
    if (!open) return;

    let cleanup: (() => void) | undefined;
    let attempts = 0;
    let frame = 0;
    const schedule = (callback: FrameRequestCallback) =>
      window.requestAnimationFrame
        ? window.requestAnimationFrame(callback)
        : window.setTimeout(() => callback(0), 0);
    const cancel = (handle: number) => {
      if (window.cancelAnimationFrame) window.cancelAnimationFrame(handle);
      else window.clearTimeout(handle);
    };

    const attach = () => {
      const panel = ref.current;
      if (!panel) {
        if (attempts++ < 12) frame = schedule(attach);
        return;
      }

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
          (element) => {
            const style = window.getComputedStyle(element);
            return (
              !element.closest("[hidden], [inert], [aria-hidden='true']") &&
              style.display !== "none" &&
              style.visibility !== "hidden" &&
              element.getClientRects().length > 0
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
    };

    frame = schedule(attach);
    return () => {
      cancel(frame);
      cleanup?.();
    };
  }, [open, ref]);
}
