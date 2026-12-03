# RothVan Ledger — Design Notes

## Typography
- Display and page headings: Libre Franklin. Its compact, workmanlike geometry gives the dashboard a distinct editorial voice without relying on the common AI-template font set.
- Body and interface text: IBM Plex Sans for clear, utilitarian reading across dense finance and project information.
- Khmer fallback: Noto Sans Khmer, retained for correct Khmer-language rendering.
- Numeric and code data: JetBrains Mono with tabular numerals where values need column alignment.
- Do not replace these families with Inter, Geist, Space Grotesk, Instrument Serif, or Plus Jakarta Sans.

## Color and theme
- Dark mode is the primary RothVan Ledger workspace theme, chosen to suit long-running dashboard use and dense operational data.
- The dark canvas is neutral charcoal, with restrained blue used for interactive emphasis rather than decorative gradients.
- Dark-surface body and secondary text use the high-contrast foreground token (OKLCH lightness 0.86 or higher) to maintain readable contrast against the near-black canvas.
- A light theme remains available through the existing `.light` theme class; its surfaces, text, controls, and browser color scheme switch together.
- Browser-native controls follow the active theme through `color-scheme`.

## Interface principles
- Preserve the product's information architecture and working dashboard controls.
- Prefer hierarchy, spacing, typography, and actual product data over decorative effects.
- Do not add fabricated testimonials, customer counts, placeholder logo strips, or decorative stat banners.
- Keep status colors semantic and restrained; do not introduce rainbow chip palettes.
