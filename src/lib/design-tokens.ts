/**
 * Centralized Design & Motion Tokens for RothVan Studio Ledger.
 * Editorial Red & Black Studio OS: matte obsidian dark default + warm archival paper light mode,
 * signal red editorial accent, stark monochrome primary actions, deep emerald positive states,
 * and crisp 1px architectural borders.
 * Shape and spacing use a compact 4px base with an 8px section rhythm.
 * Motion rule: animate `transform` and `opacity` only (150–260ms), respecting reduced motion.
 */

export const DESIGN_TOKENS = {
  colors: {
    brandAccent: "var(--primary)",
    brandAccentHover: "var(--primary-hover)",
    accentRed: "var(--accent-red)",
    accentBlue: "var(--accent-red)",
    background: "var(--background)",
    foreground: "var(--foreground)",
    card: "var(--card)",
    surface2: "var(--surface-2)",
    muted: "var(--muted)",
    mutedForeground: "var(--muted-foreground)",
    border: "var(--border)",
    hairlineSoft: "var(--hairline-soft)",
    positive: "var(--positive)",
    warning: "var(--warning)",
    destructive: "var(--destructive)",
    glass: "var(--glass)",
    glassStrong: "var(--glass-strong)",
    glassBorder: "var(--glass-border)",
    spotlightViolet: "#d92d20",
    spotlightMagenta: "#18181b",
    spotlightOrange: "#e0442b",
    spotlightCoral: "#ef4444",
  },
  radii: {
    xs: "0.25rem", // 4px — small indicators
    sm: "0.375rem", // 6px — compact controls
    md: "0.5rem", // 8px — fields and nested controls
    lg: "0.75rem", // 12px — standard panels
    xl: "1rem", // 16px — focused overlays
    xxl: "1.25rem", // 20px — large sheets only
    pill: "100px", // segmented controls and compact status
    full: "9999px",
  },
  blur: {
    subtle: "8px",
    medium: "16px",
    strong: "24px",
  },
  spacing: {
    baseUnitPx: 4, // 4px base; use 8px as the default section rhythm
    touchTargetMinPx: 44,
    mobileInputMinFontPx: 16,
    headerDesktopHeightPx: 56,
    headerMobileHeightPx: 48,
    bottomBarHeightPx: 64,
    sidebarDesktopWidthPx: 240,
    pageMaxWidthPx: 1200,
    backToTopThresholdPx: 400,
  },
  typeScale: {
    micro: "0.75rem", // 12px
    caption: "0.8125rem", // 13px
    bodySm: "0.875rem", // 14px
    body: "0.9375rem", // 15px
    bodyLg: "1.125rem", // 18px
    headline: "1.375rem", // 22px
    subhead: "1.5rem", // 24px
    displayMd: "2rem", // 32px
    displayLg: "3.875rem", // 62px
    displayXl: "5.3125rem", // 85px
  },
} as const;

export const MOTION_DURATIONS = {
  fastMs: 150,
  normalMs: 200,
  slowMs: 260,
  fastSec: 0.15,
  normalSec: 0.2,
  slowSec: 0.26,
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
