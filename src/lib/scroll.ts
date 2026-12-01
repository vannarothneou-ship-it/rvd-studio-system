export function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function getMainScrollTop(container?: HTMLElement | null): number {
  if (container) return container.scrollTop;
  if (typeof window === "undefined") return 0;
  return Math.max(
    window.scrollY || 0,
    document.scrollingElement?.scrollTop || 0,
    document.documentElement?.scrollTop || 0,
  );
}

export function scrollToTop(container?: HTMLElement | null): void {
  if (typeof window === "undefined") return;
  const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
  if (container && typeof container.scrollTo === "function") {
    container.scrollTo({ top: 0, behavior });
    return;
  }
  if (typeof window.scrollTo === "function") {
    window.scrollTo({ top: 0, behavior });
  }
}

/**
 * Adds `html.rv-scrolling` briefly during scroll bursts so iOS Safari can fall
 * back from heavy backdrop-filter blur layers while scrolling for 60fps.
 */
export function installScrollBlurRelief(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  const root = document.documentElement;
  let timer = 0;

  const onScroll = () => {
    if (!root.classList.contains("rv-scrolling")) {
      root.classList.add("rv-scrolling");
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      root.classList.remove("rv-scrolling");
    }, 140);
  };

  window.addEventListener("scroll", onScroll, { passive: true, capture: true });
  return () => {
    window.clearTimeout(timer);
    root.classList.remove("rv-scrolling");
    window.removeEventListener("scroll", onScroll, true);
  };
}

export function startSafeViewTransition(callback: () => void): void {
  if (typeof document === "undefined" || prefersReducedMotion()) {
    callback();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (typeof doc.startViewTransition === "function") {
    try {
      doc.startViewTransition(callback);
      return;
    } catch {
      /* ignore view-transition errors during rapid nav */
    }
  }
  callback();
}
