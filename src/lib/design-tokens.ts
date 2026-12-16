/**
 * Centralized Design & Motion Tokens for RothVan Ledger Workspace (DESIGN.md v3.2).
 * Calm iOS-inspired system style:
 * - Light canvas (#FFFFFF) default + complete Dark theme (#000000 / #1C1C1E) + System mode
 * - Semantic iOS System Blue (#007AFF / #0A84FF) primary actions and navigation
 * - Semantic Green / Red / Orange / Gray paired with explicit text or icons
 * - 4px spacing scale, 8px control radius, 12px card radius, 16-20px sheet/dialog radius
 * - Restrained motion (100-260ms, transform/opacity only, no spring bounce on routine actions)
 */

export const DESIGN_TOKENS = {
  colors: {
    canvas: "var(--canvas)",
    surface: "var(--surface)",
    surfaceSunken: "var(--surface-sunken)",
    surfaceElevated: "var(--surface-elevated)",
    hairline: "var(--hairline)",
    borderStrong: "var(--border-strong)",
    ink: "var(--ink)",
    textSecondary: "var(--text-secondary)",
    textMuted: "var(--text-muted)",
    textDisabled: "var(--text-disabled)",
    blue: "var(--blue)",
    blueStrong: "var(--blue-strong)",
    blueSoft: "var(--blue-soft)",
    blueTint: "var(--blue-tint)",
    green: "var(--green)",
    greenStrong: "var(--green-strong)",
    greenSoft: "var(--green-soft)",
    greenTint: "var(--green-tint)",
    red: "var(--red)",
    redStrong: "var(--red-strong)",
    redSoft: "var(--red-soft)",
    redTint: "var(--red-tint)",
    orange: "var(--orange)",
    orangeStrong: "var(--orange-strong)",
    orangeTint: "var(--orange-tint)",
    gray: "var(--gray)",
    grayTint: "var(--gray-tint)",
    // Backward-compatible semantic aliases
    brandAccent: "var(--primary)",
    brandAccentHover: "var(--primary-hover)",
    accentRed: "var(--accent-red)",
    accentBlue: "var(--accent-blue)",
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
    spotlightViolet: "var(--blue)",
    spotlightMagenta: "var(--surface-sunken)",
    spotlightOrange: "var(--orange)",
    spotlightCoral: "var(--red)",
  },
  radii: {
    xs: "0.25rem", // 4px — micro indicators
    sm: "0.375rem", // 6px — inline tags / dense cells
    md: "0.5rem", // 8px — standard buttons and inputs
    lg: "0.75rem", // 12px — standard cards and panels
    xl: "1rem", // 16px — dialogs and popovers
    xxl: "1.25rem", // 20px — large bottom sheets
    pill: "9999px",
    full: "9999px",
  },
  blur: {
    subtle: "8px",
    medium: "16px",
    strong: "20px",
  },
  spacing: {
    baseUnitPx: 4,
    touchTargetMinPx: 44,
    mobileInputMinFontPx: 16,
    headerDesktopHeightPx: 56,
    headerMobileHeightPx: 52,
    bottomBarHeightPx: 64,
    sidebarDesktopWidthPx: 248,
    sidebarTabletRailWidthPx: 72,
    pageMaxWidthPx: 1280,
    backToTopThresholdPx: 400,
  },
  typeScale: {
    micro: "0.75rem", // 12px
    caption: "0.8125rem", // 13px
    bodySm: "0.875rem", // 14px
    body: "0.9375rem", // 15px
    bodyLg: "1.0625rem", // 17px
    headline: "1.25rem", // 20px
    subhead: "1.5rem", // 24px
    displayMd: "1.875rem", // 30px
    displayLg: "2.5rem", // 40px
    displayXl: "3.25rem", // 52px
  },
} as const;

export const MOTION_DURATIONS = {
  fastMs: 140,
  normalMs: 180,
  slowMs: 240,
  fastSec: 0.14,
  normalSec: 0.18,
  slowSec: 0.24,
} as const;

export const MOTION_EASE = {
  ios: [0.2, 0, 0, 1] as const,
  springCurve: [0.22, 1, 0.36, 1] as const,
  out: [0, 0, 0.2, 1] as const,
};

/**
 * Restrained easing presets — avoid spring bounce on routine financial interactions.
 */
export const MOTION_SPRINGS = {
  snappy: { duration: MOTION_DURATIONS.fastSec, ease: MOTION_EASE.ios },
  sheet: { duration: MOTION_DURATIONS.slowSec, ease: MOTION_EASE.springCurve },
  gentle: { duration: MOTION_DURATIONS.normalSec, ease: MOTION_EASE.out },
};

/**
 * Motion variants strictly animating `transform` and `opacity` only.
 */
export const MOTION_PRESETS = {
  fadeSlideUp: {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 6 },
    transition: {
      duration: MOTION_DURATIONS.normalSec,
      ease: MOTION_EASE.ios,
    },
  },
  sheetUp: {
    initial: { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 16 },
    transition: {
      duration: MOTION_DURATIONS.slowSec,
      ease: MOTION_EASE.springCurve,
    },
  },
  fadeScale: {
    initial: { opacity: 0, scale: 0.98 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: 0.98 },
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
