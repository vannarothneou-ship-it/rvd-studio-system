# RothVan Studio — Product & UX/UI Design Review

**Review date:** 2026-11-30  
**Branch:** `codex/fix-mutation-and-design-review`  
**Scope:** Source-level review of the current React/TanStack app. This is not a visual sign-off: no live browser session, deployed URL, device screenshots, or user-provided error trace was available during this pass.

## Executive direction

RothVan should feel like a focused creative-studio operating system: editorial, calm, precise, and dependable. The product should communicate the quality of a professional design studio—not the visual language of a generic AI dashboard.

The strongest direction is **Editorial Studio OS**:

- A warm, restrained workspace with clear typographic hierarchy and generous whitespace.
- One primary accent color used for actions and selected states, not every panel.
- Financial data presented with accounting clarity and consistent number alignment.
- Project and client work presented with portfolio-level visual care.
- AI treated as a quiet assistant embedded in workflows, not the visual identity of every screen.
- A responsive information architecture that reduces choices instead of compressing desktop UI onto mobile.

## 1. Source-level “AI slop” audit

“AI slop” here means design patterns that look generated or template-driven, not a judgement about the code author.

### Patterns to reduce

1. **AI-first naming without a clear user benefit**
   - The dashboard uses labels such as “Central AI Intelligence”, “AI Summary”, and “Ask DB”.
   - Local deterministic analytics and Gemini-generated narrative are mixed in one surface. Calling all of this “intelligence” can overstate what the system is doing.
   - Replace with plain task language: “Studio overview”, “Insights”, “Ask your data”, and “Cash-flow scenarios”. Identify generated commentary as AI-assisted and keep source calculations deterministic.

2. **Too many dashboard jobs in one place**
   - The Today route combines balances, quick actions, AI brief, Bento widgets, cash-flow visualizations, calendar, and activity.
   - This makes every module compete for attention. A dashboard should answer: what needs attention, what is next, and what is the one useful action?
   - Move deep analysis to Money; scheduling to Calendar; project execution to Projects; keep Today focused on priorities and a compact snapshot.

3. **Repeated card and “glass” treatment**
   - The global visual system is dark navy, bright blue, translucent/glass surfaces, rounded containers, borders, and shadows.
   - When every section is a card, no section feels important. Glass effects and large radii are not a substitute for hierarchy.
   - Use flat page sections, quiet dividers, and a small number of elevated surfaces only for overlays or genuinely important summaries.

4. **Decorative AI and chart chrome**
   - Sparkle/brain motifs, multiple KPI strips, chart controls, tab groups, and animated transitions can make the product feel busy.
   - Reserve motion for feedback and state change. Remove animation that does not clarify navigation, hierarchy, or completion.
   - A chart must answer a business question; remove a chart if the same decision is clearer as a number, comparison, or short sentence.

5. **Navigation reflects implementation history**
   - The desktop sidebar exposes daily, studio, and system sections while the mobile bar has a different five-item structure.
   - Keep a stable mental model across sizes. Avoid presenting overlapping “Studio Overview”, “Studio Finance”, and “Money” as equally important destinations.
   - Make Money the single financial home with a clear Personal / Studio / All scope. Keep clients, services, and documents grouped under Studio.

6. **Large route components are hard to refine consistently**
   - Existing audit notes identify very large page modules (Today, Finance, Projects, Work, and document editor).
   - Split by user task and reusable domain components—not by arbitrary line count. Establish shared page headers, section headers, filters, tables, empty states, and editor patterns.

## 2. Recommended visual system

These are design targets for implementation, not claims that the current app already meets them.

### Art direction

- **Canvas:** warm neutral / paper-like light theme as the primary presentation; retain a carefully tuned dark theme.
- **Text:** near-black ink for primary text, muted neutral for metadata.
- **Accent:** one confident RothVan blue/cobalt for primary actions and active navigation. Use semantic green, amber, and red only for status.
- **Surfaces:** mostly flat; subtle border and restrained elevation. Avoid blur/glass on ordinary content.
- **Shape:** 8–12px control and panel radii. Reserve larger rounding for large dialogs or mobile sheets.
- **Photography:** use real project imagery and case-study thumbnails where they add meaning. Do not add decorative stock images to data screens.

### Type

- Use one primary UI sans family consistently, with the existing Noto Sans Khmer fallback preserved.
- Use display weight sparingly for page titles and important totals.
- Use tabular numerals for money, dates, percentages, and IDs.
- Establish a small scale: page title 28–32px desktop / 24–28px mobile; section title 16–18px; body 14–16px; metadata 12–13px.
- Do not use tiny all-caps labels as the primary way to establish hierarchy.

### Layout and spacing

- Use an 8px spacing rhythm.
- Give each page one clear title, one short purpose statement where needed, and one dominant primary action.
- Keep content width comfortable (roughly 1120–1200px); align page sections to a consistent grid.
- Use whitespace and alignment before adding borders or background panels.
- Make forms single-column on narrow screens; use two columns only when fields are short and naturally paired.
- Tables should become readable stacked rows/cards on phones—never force a user to pan across a wide desktop table for core tasks.

### Component rules

- **Buttons:** one primary, one secondary, and text/quiet actions. Avoid multiple competing filled buttons in one region.
- **Inputs:** visible labels, clear validation, helpful examples, 44px minimum touch targets, and 16px mobile text to avoid iOS focus zoom.
- **Dialogs/drawers:** use for focused create/edit tasks; preserve context and provide explicit Save/Cancel actions.
- **Status:** pair color with text/icon; never rely on color alone.
- **Empty states:** explain what belongs here and offer one relevant next action. Avoid generic “No data” filler.
- **Loading:** use layout-matched skeletons only for meaningful waits; avoid shimmer on every small component.
- **Motion:** 120–200ms for simple transitions, reduced-motion support, no perpetual movement or entrance animation on every card.
- **Accessibility:** visible focus, keyboard operation, semantic headings, accessible names, sufficient contrast, and reduced-motion support.

## 3. Information architecture

| Destination | Primary question                                     | Content                                                                           |
| ----------- | ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| Today       | What needs my attention now?                         | Priority tasks, next events, overdue items, compact money snapshot, quick add     |
| Calendar    | What is happening and when?                          | Unified personal, studio, and work schedule                                       |
| Money       | What came in, what went out, and what is due?        | Personal / Studio / All scope, accounts, transactions, invoices, budgets, reports |
| Projects    | What is the status of my design work?                | Active projects, milestones, deliverables, project files, client context          |
| Studio      | Who do I work with and what do I sell?               | Clients, services, quotations, agreements, invoices, delivery notes               |
| Work        | What do I need to track for external/full-time work? | Work tasks and portfolio/case studies, clearly separated from studio client work  |
| More        | Where are the supporting tools?                      | Notes, reminders, settings, backup, integrations                                  |

Avoid duplicating the same financial KPI or calendar widget on several pages. A shared data component may appear in more than one context only when its purpose and density are adapted to that context.

## 4. AI product behavior and language

- Put AI entry points where the user is working: “Summarize this project”, “Draft a client update”, “Explain this spending change”.
- Keep a single global AI entry point for cross-app questions; do not make every page look AI-powered.
- Clearly distinguish **calculated facts**, **user-entered data**, and **AI-generated suggestions**.
- Show the period, currency, and source behind every financial insight. Never let generated prose invent or silently recalculate amounts.
- Prefer “Suggested next step” over generic “AI insight”.
- Every proposed write must show the exact target and change before applying it. Low-risk drafts may be created automatically only within the previously agreed allowlist; money movement, sending, issuing, deletion, and security changes still require explicit confirmation.
- Include “Why am I seeing this?” or a concise evidence/source link for consequential suggestions.
- Make uncertainty visible. If the data is incomplete, say so rather than generating confident filler.

## 5. Implementation order

### P0 — Correctness before polish

- Fix and test the ledger mutation issue documented in this branch: the updater was applied once in `onMutate` and again in `mutationFn`, which can duplicate non-idempotent changes.
- Confirm persistence, rollback behavior, and concurrent mutation behavior.
- Collect the actual user-visible error message, route, browser/device, and reproduction steps before claiming other runtime errors are resolved.

### P1 — Design foundations

- Create shared tokens for canvas, text, borders, accent, status, spacing, radii, type, and elevation.
- Normalize shared primitives: page header, section header, button hierarchy, field, filter, table/list row, drawer, empty state, and status.
- Keep light/dark themes and Khmer fallback consistent.

### P2 — Rebuild Today

- Lead with one “Needs attention” list and next event.
- Keep a compact money snapshot with a direct link to Money.
- Reduce or remove duplicated charts and Bento widgets from the first viewport.
- Keep quick-add actions to the few most common tasks; place secondary actions in the command palette.

### P3 — Unify domain workflows

- Money: one route, scope switch, consistent ledger and reports.
- Projects: strong list/board views with mobile cards and clear project detail.
- Studio: client → project → service → quote → agreement → invoice → payment → delivery.
- Calendar: one source of schedule truth across contexts.

### P4 — AI integration

- Use plain language, contextual actions, evidence, and a visible approval boundary.
- Keep deterministic finance calculations outside the language model.
- Test ambiguous inputs, missing data, duplicate requests, and failed writes.

### P5 — Quality gate

- Run lint, TypeScript, unit tests, production build, and route smoke tests.
- Test 320px, 390px, tablet, and desktop layouts; keyboard-only navigation; reduced motion; light/dark; English/Khmer.
- Verify real workflows with persisted data and a fresh reload.
- Do not call the release production-ready until CI and deployed-device checks pass.

## 6. Current verification limits

- This review inspected repository source files through GitHub.
- A local clone was unavailable in this environment, so I did not run `bun install`, lint, typecheck, tests, or the production build.
- The GitHub Actions lookup did not return a workflow run for the inspected commit; therefore no passing CI result is asserted.
- No deployed browser session or screenshot was available. Visual comments above are source-level design findings, not pixel-level visual QA.
- The exact error to reproduce is still needed if the reported issue is a browser, deployment, API, or Supabase configuration error.
