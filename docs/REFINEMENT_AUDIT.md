# RVD Studio System — Design Refinement Audit

**Review date:** 2026-12-03  
**Branch:** `codex/rvd-editorial-refinement`  
**Review type:** Repository-wide source audit and design-token refinement  
**Visual sign-off:** Pending live browser and device verification

## Executive assessment

The repository contains a real operating system for a creative studio, not a simple dashboard mockup. The application has 14 user-facing route files plus a shared root layout, local-first persistence, financial workflows, client and project management, documents, scheduling, portfolio tools, AI-assisted workflows, and receipt scanning.

The correct direction is **Editorial Studio OS**: calm, typographic, restrained, and operationally clear. Preserve the existing product identity and business logic. Improve the design language at its foundations before attempting large page-level rearrangements.

This pass reviewed the full route inventory and source-level design patterns. It did not have a working browser session against the deployed application, so it is not a pixel-level or interaction sign-off.

## 1. Scope inspected

### Route inventory

| Route           | Primary domain              |
| --------------- | --------------------------- |
| `/`             | Today / dashboard           |
| `/calendar`     | Unified calendar            |
| `/personal`     | Personal money              |
| `/finance`      | Studio and combined finance |
| `/projects`     | Project tracking            |
| `/studio`       | Studio overview             |
| `/clients`      | Client management           |
| `/services`     | Services and rates          |
| `/invoices`     | Document archive            |
| `/invoices/$id` | Document editor             |
| `/print/$id`    | Print view                  |
| `/work`         | Work tasks and portfolio    |
| `/more`         | Supporting tools and notes  |
| `/settings`     | Settings and backup         |

Also inspected the shared root route, global shell/navigation, global styles, shared UI primitives, design tokens, README, existing audit, design review, and QA/progress documentation.

### Source-level scale indicators

- 14 route files inspected.
- 92 uses of the shared `<Glass>` component across route files.
- Four route modules exceed 3,000 lines: Personal, Finance, Projects, and the document editor.
- The Today route is over 2,300 lines; Work is over 2,500 lines.
- The route inventory confirms separate Today, Personal Money, Studio Finance, and Studio Overview destinations with overlapping financial summaries documented in the existing audit.

These counts are not defects by themselves. They indicate where future task-based component extraction and duplicate-content review will have the highest leverage.

## 2. Identified AI-template patterns and UX risks

### P1 — Repeated container treatment

The shared Glass primitive is used broadly. Its original styling combined a large default radius with a noticeable shadow, making unrelated content sections look equally elevated. When every section receives the same panel treatment, the page loses editorial hierarchy.

### P1 — Decorative spotlight treatment

The stylesheet included violet, magenta, and orange spotlight surfaces, including radial and linear gradients. These effects compete with financial information and make the interface feel closer to a template showcase than a focused operations workspace.

### P1 — Dense, overlapping destinations

The Today, Personal, Finance, and Studio routes have overlapping financial summaries and chart modules. The existing navigation is grouped on desktop and intentionally compressed on mobile, but the user-facing distinction between Money, Studio Finance, and Studio Overview still deserves a task-based information-architecture pass.

### P2 — Oversized route modules

Several routes combine many workflows in one file. This increases the cost of consistent visual refinement and makes regression review harder. Future extraction should follow user tasks and domain boundaries, not arbitrary line-count targets.

### P2 — High interaction density

Projects, invoice editing, Work, and Settings contain many controls and form fields. These screens need targeted review for keyboard focus, label association, touch target sizing, mobile stacking, validation, and error feedback. Static source inspection cannot prove that these interactions work at runtime.

### P2 — Existing design documentation drift

The repository contains multiple design and audit documents with different levels of specificity. The design system is now consolidated in `DESIGN.md`; the existing functional audit and QA history remain separate references.

## 3. Prioritized improvement plan

| Priority | Work                                                                             | Reason                                                    |
| -------- | -------------------------------------------------------------------------------- | --------------------------------------------------------- |
| P0       | Preserve data model, route behavior, and business logic                          | Visual refinement must not compromise the ledger          |
| P1       | Standardize radius, spacing, surface, and shadow tokens                          | Creates a coherent baseline across all routes             |
| P1       | Remove gradient-led content surfaces                                             | Makes real data and typography the focal point            |
| P2       | Continue simplifying Today around priorities, next event, and a compact snapshot | Reduces competing dashboard modules                       |
| P2       | Consolidate duplicated Money / Studio financial summaries                        | Gives each destination a clear job                        |
| P2       | Normalize page headers, section headers, filters, and form feedback              | Reduces inconsistent interaction patterns                 |
| P3       | Extract oversized routes along task boundaries                                   | Improves maintainability without changing data structures |
| P3       | Complete route-by-route accessibility and responsive QA                          | Requires real browser and device interaction              |
| P3       | Verify loading, empty, error, and offline states                                 | Confirms real workflow resilience                         |

## 4. Design-system refinement implemented in this branch

### Surface and shape

- Reduced the global base radius from 20px to 14px.
- Reduced the shared glass shadow to a subtle 1px elevation.
- Kept the Glass surface border and neutral background, so existing content grouping and layout remain intact.
- Replaced gradient spotlight fills with restrained solid surfaces.
- Kept blur reserved for floating or overlay contexts rather than adding it to ordinary content panels.

### Design tokens

- Standardized the radius scale around 4px, 8px, 12px, 16px, and 20px.
- Set the token spacing base to 4px, with an 8px preferred section rhythm.
- Updated token documentation to describe the Editorial Studio OS direction.

### Today dashboard hierarchy

- Replaced the personal-balance gradient hero with a neutral Studio Overview panel.
- Promoted four operational signals: active projects, open receivables, completed work, and upcoming items over the next three days.
- Kept the existing privacy toggle and quick actions for receipt scanning, expense, income, and invoice creation.
- Left Personal Money detail in its dedicated workspace card to reduce repeated balance emphasis.

### Design documentation

- Replaced the short design note with a practical interface-system specification covering typography, color, spacing, shape, components, responsive behavior, motion, and accessibility.
- Added this source-level audit and implementation record.

### Finance dashboard language and scan hierarchy

- Renamed the headline metric from “net profit” to “net cash flow” because it represents client cash received less studio expenses, not accrual-based profit.
- Standardized the supporting labels to “Cash received” and “Expenses” so the trend chart and annual summary describe the same cash-flow concepts.
- Kept the receivables link, date scopes, financial-separation summary, ledger filters, and existing calculations intact.
- This is a terminology and presentation clarification; it does not alter financial formulas or accounting records.

### Invoice detail and payment clarity

- Clarified the payment summary vocabulary: “Received” and “Balance due” make the two amounts easier to distinguish.
- Added an accessible progressbar name and value metadata to the existing payment-progress indicator.
- Added a compact payment-history heading and count when payments are present.
- Updated the invoice inspector's headline to say “Balance due” when an amount remains, and “Invoice total” when settled.
- Preserved payment calculations, payment recording/editing, milestone presets, invoice totals, and document actions.

### Projects board hierarchy

- Changed the kanban columns from elevated glass panels to quiet neutral surfaces, keeping the existing stage-color accents in the column labels.
- Gave project cards a restrained left-edge health cue (healthy, at risk, delayed) so the health state is easier to scan without adding more badges.
- Made the due-date language explicit: overdue projects now say “Overdue” before the date, while upcoming work says “Due”.
- Preserved drag-and-drop, inline editing, stage advancement, quote/invoice actions, filters, board customization, and the other view modes.

## 5. Before / after

| Area                     | Before                                                                          | After                                                                     |
| ------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Default panel radius     | 20px base radius                                                                | 14px base radius                                                          |
| Shared surface elevation | Inset highlight + broad shadow                                                  | Subtle 1px shadow                                                         |
| Balance spotlights       | Personal balance dominated the top of Today                                     | Studio operations lead; Personal Money remains in its own workspace       |
| Project board            | Glass-heavy columns and less distinct card deadlines                            | Neutral columns, health edge cues, explicit overdue labels                |
| Finance headline         | Net cash flow labeled as profit; inconsistent cash-in/out wording               | Accurate net cash-flow label and consistent received/expense terms        |
| Invoice payment summary  | Paid/balance labels and progress indicator lacked explicit accessible semantics | Received/balance-due labels, named progressbar, and payment-history count |
| Radius guidance          | Several oversized radii                                                         | Compact 4–20px scale                                                      |
| Spacing guidance         | 5px token base                                                                  | 4px base / 8px section rhythm                                             |
| Design documentation     | Short notes plus separate recommendations                                       | Consolidated implementation-ready system                                  |

## 6. Functionality and technical safeguards

This branch changes shared visual tokens, design documentation, and the Today dashboard's presentation hierarchy. It does not intentionally change:

- Routes or route definitions
- Database schemas or migrations
- Dexie / IndexedDB persistence
- Supabase synchronization
- Finance calculations or currency handling
- AI tools, document generation, or receipt scanning
- Existing business workflows

No dependencies were added.

## 7. Remaining issues and verification limits

The following are **not signed off** in this pass:

- Live visual inspection of all routes at desktop, tablet, and mobile sizes
- Clicking every navigation item and interactive control
- Full keyboard-only and screen-reader walkthrough
- Browser console and network-error review
- Loading, empty, offline, and failure-state verification in a running app
- Physical iOS Safari and Android browser checks
- TypeScript, lint, test, and production-build execution on this branch

The deployed URL could not be opened in the available browser inspection environment, and a local runtime was not available. Existing QA documents contain historical test results and pending physical-device checks; those are not treated as proof that this branch has passed CI.

## 8. Quality assessment

**Status: Foundation refinement implemented; full product sign-off pending.**

The refinement now reduces decorative noise at the system level, gives Today a clearer studio-first entry point, improves project-board scanning, clarifies Finance cash-flow terminology, and improves invoice payment scanning without replacing the application or changing its business logic. The next meaningful pass should review duplicated financial surfaces, then complete real browser QA and task-based extraction of the largest route modules.
