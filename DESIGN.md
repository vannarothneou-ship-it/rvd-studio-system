# RothVan Ledger Workspace — Design System (v3.2)

This repository adopts the **Ledger Workspace Design System v3.2** specification adapted to RothVan Studio's personal & studio financial ledger, project pipeline, invoicing, and portfolio workflows.

## Visual Foundation

- **Visual direction:** Calm iOS-inspired system style — clean surfaces, precise 4px spacing scale, subtle 1px hairlines, restrained elevation, and predictable interactions.
- **Themes:** Full support for **Light** (default white canvas `#FFFFFF`, sunken `#F2F2F7`, hairline `#E5E5EA`), **Dark** (`#000000` canvas, `#1C1C1E` surface, `#121214` sunken, `#2C2C2E` elevated, `#38383A` hairline), and **System** (`prefers-color-scheme`).
- **Semantic colors:**
  - **Blue** (`#007AFF` light / `#0A84FF` dark): Primary actions, active navigation, links, focus indicators.
  - **Green** (`#248A3D` text / `#34C759` light, `#30D158` dark): Income, paid, completed, positive movement.
  - **Red** (`#D70015` text / `#FF3B30` light, `#FF453A` dark): Expenses/negative movement where appropriate, overdue, errors, destructive actions.
  - **Orange** (`#C93400` text / `#FF9500` light, `#FF9F0A` dark): Pending, warning, needs attention.
  - **Gray** (`#8E8E93`): Neutral, draft, disabled, cancelled.
  - Semantic color is never the sole carrier of meaning; pair with explicit text, signs, or icons.

## Typography & Khmer Support

- **Application UI:** `"Inter", "Kantumruy Pro", -apple-system, BlinkMacSystemFont, Arial, sans-serif`
- **Numeric / Technical Data:** Tabular numerals (`font-variant-numeric: tabular-nums`) on all balances, tables, and totals; `"JetBrains Mono"` where fixed-width scanning helps.
- **Printable / Official Documents (Invoices, Quotations, Agreements, A4 Print):** `"Arimo", Arial, "Kantumruy Pro", Helvetica, sans-serif`
- **Khmer Rules:** `1.65–1.8` line-height for Khmer body text, `1.45–1.6` for compact labels, zero forced uppercase, italics, or artificial letter spacing on Khmer text.

## Shape, Layout & Responsive Breakpoints

- **Radii:** `8px` (`rounded-lg`) controls & inputs, `12px` (`rounded-xl`) cards & panels, `16–20px` sheets & dialogs.
- **Cards:** Solid semantic surface, `1px` hairline border, no default shadow. Frosted glass is reserved strictly for floating overlays and navigation chrome with opaque fallback for reduced transparency.
- **Breakpoints:**
  - Phone (`< 640px`): Compact top bar, 5-tab bottom nav (`Today`, `Calendar`, `Money`, `Projects`, `More`), `>= 44px` touch targets, `16px` mobile inputs.
  - Tablet (`640px – 1024px`): Compact navigation rail with slide-out drawer for full labels so main workspace content stays spacious.
  - Desktop (`>= 1024px`): Persistent `248px` sidebar (`Workspace`, `Studio`, `Tools`), sticky top bar, `max-w-[1280px]` container.

## Motion, Charts & Print Isolation

- **Motion:** Restrained easing (`100–240ms`), compositor-only (`transform`, `opacity`), no spring bounce on routine financial actions, full `prefers-reduced-motion` support.
- **Charts:** Consistent series order (`blue`, `red`, `green`, `gray`, `orange`), clear labels, tabular values, and accessible data table summaries.
- **Print & PDF:** Isolated light theme (`#FFFFFF` / `#000000`), `A4` size, `15mm` margins, `Arimo` + `Kantumruy Pro` font stack regardless of active app theme.
