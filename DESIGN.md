# RothVan Studio — Interface System

## Art direction

**Editorial Studio OS**: a calm, precise workspace for a working creative studio. The interface should feel considered and dependable, not like a generic analytics template.

Use typography, alignment, and whitespace to establish hierarchy. Use panels only when they group related work or protect a focused task. Avoid decorative data, gradient surfaces, excessive blur, and repeated card chrome.

## Typography

- **Display and page headings:** Libre Franklin. Use medium and semibold weights; reserve heavy weights for genuinely important totals.
- **Body and interface text:** IBM Plex Sans for readable operational content.
- **Khmer fallback:** Noto Sans Khmer, preserved in every relevant font stack.
- **Numeric data:** IBM Plex Sans with tabular numerals for amounts, dates, percentages, and identifiers.
- Keep page titles around 28–32px on desktop and 24–28px on mobile; section headings 16–18px; body 14–16px; metadata 12–13px.
- Do not introduce Inter, Geist, Space Grotesk, Instrument Serif, or Plus Jakarta Sans as replacement families.

## Color

- **Dark Obsidian Matte** (`#0D0D0F` canvas, `#151518` panels) is the default workspace theme; **Warm Archival Paper** (`#F6F4EE` canvas, `#FFFFFF` panels) is the light theme.
- Use neutral surfaces, 1px hairline borders, and high-contrast foreground ink.
- **Editorial Signal Red / Vermilion** (`--accent-red`) is the signature accent for active navigation, focus rings, key editorial metrics, and primary chart highlights.
- Primary CTA buttons retain stark monochrome black/white contrast so red stays high-signal and editorial.
- Deep emerald (`--positive`) represents positive cash inflows and paid states; warm amber (`--warning`) represents pending/due attention; red (`--destructive`) represents overdue/outflow risk. Pair color with text or an icon.
- Do not add decorative gradients or rainbow status palettes.

## Spacing and layout

- Use a 4px base spacing unit, with 8px as the default section rhythm.
- Align page titles, filters, content, and actions to one consistent content grid.
- Keep standard content widths near 1120–1200px; use wider layouts only for genuine editing canvases and dense project workspaces.
- Prefer whitespace and quiet dividers before adding another container.
- On narrow screens, stack forms and convert wide tables into readable rows or cards rather than forcing horizontal panning for core tasks.

## Shape and surfaces

- 8px radius for fields and compact controls.
- 14px radius for standard content panels.
- 16px radius for focused overlays and dialogs.
- Reserve pill shapes for segmented controls, tags, and compact status labels.
- Standard content surfaces are flat with a subtle border and minimal elevation.
- Blur is reserved for floating navigation and overlays; it is not a default treatment for content panels.
- Balance summary surfaces may use a restrained solid tint, never a gradient.

## Component hierarchy

- **Page header:** one clear title and one dominant primary action.
- **Buttons:** primary, secondary, and quiet/text hierarchy; avoid competing filled actions.
- **Forms:** persistent labels, helpful validation, 44px minimum touch targets, and 16px mobile input text.
- **Lists and tables:** align labels and numeric columns; make row actions discoverable and keyboard accessible.
- **Empty states:** explain what belongs in the section and offer one relevant next action.
- **Loading states:** use layout-matched skeletons only for meaningful waits.
- **Charts:** show only data that helps answer a business question; include period and currency context.
- **AI:** keep it contextual and clearly distinguish generated suggestions from deterministic ledger facts.

## Responsive behavior

- Preserve the five primary mobile destinations: Today, Calendar, Money, Projects, and More.
- Keep the desktop sidebar grouped into Daily, Studio, and Tools.
- Use the same destination names and scope semantics across breakpoints.
- Keep mobile controls at least 44px tall and form text at least 16px.
- Respect safe-area insets, keyboard focus, and reduced-motion preferences.

## Motion and accessibility

- Use motion to communicate state change, not decoration.
- Keep simple transitions within 150–200ms where practical.
- Respect `prefers-reduced-motion`.
- Maintain visible keyboard focus, semantic headings, accessible control names, and sufficient contrast.
