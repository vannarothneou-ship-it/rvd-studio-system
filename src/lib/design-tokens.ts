/**
 * Centralized Design & Motion Tokens for RothVan Studio Ledger.
 * Visual identity: frosted-glass iOS aesthetic, single blue accent, generous radii.
 * Motion rule: animate `transform` and `opacity` only (150–300ms), respecting reduced motion.
 */

export const DESIGN_TOKENS = {
  colors: {
    brandAccent: "var(--primary)",
    brandAccentHover: "var(--primary-hover)",
    background: "var(--background)",
    foreground: "var(--foreground)",
    card: "var(--card)",
    muted: "var(--muted)",
    mutedForeground: "var(--muted-foreground)",
    border: "var(--border)",
    positive: "var(--positive)",
    warning: "var(--warning)",
    destructive: "var(--destructive)",
    glass: "var(--glass)",
    glassStrong: "var(--glass-strong)",
    glassBorder: "var(--glass-border)",
  },
  radii: {
    xs: "0.375rem", // 6px
    sm: "0.5rem", // 8px
    md: "0.625rem", // 10px
    lg: "0.75rem", // 12px
    xl: "1rem", // 16px
    "2xl": "1.25rem", // 20px
    "3xl": "1.5rem", // 24px
    pill: "9999px",
  },
  blur: {
    subtle: "8px",
    medium: "16px",
    strong: "24px",
  },
  spacing: {
    touchTargetMinPx: 44,
    mobileInputMinFontPx: 16,
    headerMobileHeightPx: 48,
    bottomBarHeightPx: 64,
    sidebarDesktopWidthPx: 240,
    pageMaxWidthPx: 1200,
    backToTopThresholdPx: 400,
  },
  typeScale: {
    micro: "0.6875rem", // 11px
    xs: "0.75rem", // 12px
    sm: "0.875rem", // 14px
    base: "1rem", // 16px
    lg: "1.125rem", // 18px
    xl: "1.25rem", // 20px
    "2xl": "1.5rem", // 24px
    "3xl": "1.875rem", // 30px
  },
} as const;

export const MOTION_DURATIONS = {
  fastMs: 150,
  normalMs: 220,
  slowMs: 280,
  fastSec: 0.15,
  normalSec: 0.22,
  slowSec: 0.28,
} as const;

export const MOTION_EASE = {
  ios: [0.16, 1, 0.3, 1] as const,
  springCurve: [0.32, 0.72, 0, 1] as const,
  out: [0, 0, 0.2, 1] as const,
};

export const MOTION_SPRINGS = {
  snappy: { type: "spring" as const, stiffness: 500, damping: 36, mass: 0.8 },
  sheet: { type: "spring" as const, stiffness: 380, damping: 34, mass: 0.9 },
  gentle: { type: "spring" as const, stiffness: 300, damping: 28 },
};

/**
 * Motion variants strictly animating `transform` and `opacity` only.
 */
export const MOTION_PRESETS = {
  fadeSlideUp: {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 10 },
    transition: {
      duration: MOTION_DURATIONS.normalSec,
      ease: MOTION_EASE.ios,
    },
  },
  sheetUp: {
    initial: { opacity: 0, y: 28 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 24 },
    transition: {
      duration: MOTION_DURATIONS.slowSec,
      ease: MOTION_EASE.springCurve,
    },
  },
  fadeScale: {
    initial: { opacity: 0, scale: 0.96 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.96 },
    transition: {
      duration: MOTION_DURATIONS.fastSec,
      ease: MOTION_EASE.ios,
    },
  },
  backdrop: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: MOTION_DURATIONS.fastSec },
  },
} as const;
