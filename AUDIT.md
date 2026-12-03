# Audit Report — RothVan Studio Ledger

**Initial Phase 0 Audit:** 2026-11-26  
**Phase 8 Resolution Update:** 2026-11-28  
**Scope:** Full functional, mobile (`320px` / `390×844` / landscape), persistence, bundle, security, and repository hygiene audit of `rvd-studio-system`.

> **Phase 8 Resolution Status (Phases 1–8 Completed):**
>
> - **Persistence & Duplication (Resolved):** Primary state migrated from fragmented `localStorage` keys to normalized Dexie IndexedDB (`src/lib/db.ts`), Zod schemas (`src/lib/schemas.ts`), `ledgerRepository` (`src/lib/repository.ts`), TanStack Query cache sync, and Zustand UI state (`src/lib/ui-store.ts` for scope, privacy eye, theme, palette/sheet). Integer minor-unit helpers (`src/lib/money.ts`) and rounded KHR enforcement eliminated fractional KHR drift.
> - **Navigation & Screen Consolidation (Resolved):** Top navigation unified into `Today` (`/`), `Calendar` (`/calendar`), `Money` (`/finance` behind global Personal/Studio/Combined scope), `Projects` (`/projects`), and `More` (`/more`). Holiday toggles & calendar rules unified (`src/lib/reminders.ts`, `src/lib/kh-holidays.ts`).
> - **Mobile Viewports & iOS Focus-Zoom (Resolved):** Audited and upgraded sub-16px mobile form fields to `text-base sm:text-*` across `QuickTxDrawer`, `ReceiptScanner`, `DashboardCalendar`, `FinanceVisuals`, `PortfolioShowcase`, `CaseStudyBuilder`, and `CommandPalette`; fixed `320px` header/bottom-nav tightness in `Shell.tsx`; bounded `CommandPalette` for `390px`-tall landscape viewports; added width cap on `OfflineIndicator`.
> - **Charts, Scanner, AI & Bundle Weight (Resolved):** Heavy chart rendering standardized on lazy-loaded D3 charts with touch-safe toggles; Scanner v2 added preprocessing + Gemini JSON + offline `tesseract.js` (`eng`+`khm`) + delimiter/math validation + mandatory confirm review; AI layer (`src/ai/`, `/api/ai`) & PWA/Telegram alerts added cleanly.
> - **Automated vs Physical Device Verification:** All TypeScript, ESLint, production build, Vitest unit/E2E tests (`src/test/qa-hardening.e2e.test.tsx`), and jsdom `320px`/`844×390`/`1440px` checks pass locally. **Physical iPhone 13 Safari testing** (on-device touch scroll feel, actual Home Screen PWA offline launch, `.ics` import in Apple Calendar, iOS Web Push, and mobile Lighthouse >= 90 scoring against the deployed URL) remains a manual device-checklist sign-off item.

---

## 1. Screen & Function Audit Table (Phase 0 Baseline + Phase 1–8 Outcomes)

Click counts were originally measured from Home (`/`) during Phase 0. Verdicts: **KEEP**, **MERGE**, **FIX**, **CUT**. Post-Phase 8 status reflects implemented fixes across Phases 1–8.

| Screen / Function                                                                                            | Works?  | Bugs Found                                                                                                                                                                                                                                                                                                                                                                                                                                      | Clicks to Complete                   | Mobile OK (`390×844`)?                                  | Verdict            | Reason                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Home / Dashboard** (`src/routes/index.tsx`)                                                                | Yes     | Overcrowded multipurpose screen (1,875 lines): mixes balances, quick actions, central AI brief, Bento widgets, Money Flow chart, unified calendar, recent activity, and ad-hoc drawers. `grid-cols-4` quick-action row gets cramped at 390px.                                                                                                                                                                                                   | 1–2 (quick actions)                  | Partial                                                 | **FIX**            | Needs cleanup into the streamlined daily "Today" habit screen; separate financial setup/chart clutter into dedicated views.                      |
| **Studio Overview** (`src/routes/studio.tsx`)                                                                | Yes     | Heavy overlap with `/finance` and `/` widgets (`BudgetShelf`, `BentoGrid`, revenue/profit metrics, tab creator).                                                                                                                                                                                                                                                                                                                                | 2 (tap Studio)                       | Partial                                                 | **MERGE / FIX**    | Overlaps heavily with `/finance` and `/projects`; consolidate studio KPIs and drop redundant Bento tab chrome.                                   |
| **Personal Money** (`src/routes/personal.tsx`)                                                               | Yes     | Clean quick-log flow with SwipeRow & 6s Undo, but duplicates `BreakdownPieCard`, `BudgetShelf`, `MoneyFlowSankeyCard`, and expense filter logic also found in `/finance` and `/studio`.                                                                                                                                                                                                                                                         | 2–3 (tap Money → Add)                | Partial                                                 | **MERGE / FIX**    | Should anchor the unified Money experience with a Personal / Studio scope switch alongside `/finance`.                                           |
| **Studio Finance** (`src/routes/finance.tsx`)                                                                | Yes     | 2,235 lines duplicating Personal Money charts (`BreakdownPieCard`, `BudgetShelf`), studio income/expense lists, and custom filters.                                                                                                                                                                                                                                                                                                             | 3 (Studio → Finance)                 | Partial                                                 | **MERGE**          | Merge with `/personal` behind the global Personal / Studio toggle so financial workflows live in one place.                                      |
| **Projects** (`src/routes/projects.tsx`)                                                                     | Yes     | 2,366 lines. Contains a custom Kanban board (fixed 275px columns, horizontal scroll) AND its own `<LazyFullCalendar />`, plus a `min-w-[820px]` table view that forces horizontal scrolling on 390px.                                                                                                                                                                                                                                           | 2–3                                  | No (horizontal scroll table & tiny board touch targets) | **FIX**            | Replace wide tables with mobile cards, keep board/list clean, and move calendar scheduling into the unified Calendar view.                       |
| **Clients** (`src/routes/clients.tsx`)                                                                       | Yes     | Functional CRUD with image avatar resize, dependency blocking on delete, and 6s Undo. `EditModal` form fields default to responsive 2-col grids cleanly.                                                                                                                                                                                                                                                                                        | 3                                    | Yes (minor `<44px` buttons)                             | **KEEP**           | Solid CRM list/drawer; move under "More" in the upcoming simplified nav.                                                                         |
| **Services** (`src/routes/services.tsx`)                                                                     | Yes     | 1,059 lines. Pillar filter row scrolls horizontally cleanly; service editor drawer includes inputs with `text-xs` (`12px`), triggering iOS Safari zoom.                                                                                                                                                                                                                                                                                         | 3                                    | Partial (`text-xs` inputs zoom iOS)                     | **FIX**            | Fix input font sizes (`>=16px` on mobile) and keep under "More → Services".                                                                      |
| **Documents List** (`src/routes/invoices.tsx`)                                                               | Yes     | Works well for filtering Quotations / Agreements / Invoices / Delivery Notes. Some filter chips are `<44px`.                                                                                                                                                                                                                                                                                                                                    | 3                                    | Mostly OK                                               | **KEEP**           | Clean archive; keep under Studio / More and retain conversion flow.                                                                              |
| **Document Editor** (`src/routes/invoices.$id.tsx`)                                                          | Yes     | 1,941 lines. Quotation → Agreement → Invoice → Delivery Note conversion works cleanly; line-item editor works; bottom "Switch function" bar has small `<36px` chips; `A4 Preview` relies on dynamic `scale` wrapper which can leave excess vertical whitespace on resize.                                                                                                                                                                       | 3–4                                  | Partial                                                 | **FIX**            | Tighten mobile line-item cards, enforce `>=44px` action targets, and reduce form-to-preview scroll jump.                                         |
| **Print View** (`src/routes/print.$id.tsx`)                                                                  | Yes     | Renders A4 `.paper` (`210mm` wide) directly and triggers `window.print()` after 700ms. Fixed `210mm` overflows 390px viewport horizontally when previewed on phone before printing.                                                                                                                                                                                                                                                             | 4                                    | Partial (preview overflows 390px)                       | **KEEP / FIX**     | Intentional A4 layout for PDF/print; add mobile horizontal fit scaling for on-screen inspection on iPhone.                                       |
| **Work & Portfolio** (`src/routes/work.tsx`)                                                                 | Yes     | 2,272 lines combining daily design-work tasks (`DBG/Connexion/OCIC/SDBPP`), its own calendar (`WorkTasksCalendar`), portfolio showcase (`PortfolioShowcase.tsx` with `min-w-[680px]` table), and `CaseStudyBuilder`. Has multiple `text-xs` inputs/selects.                                                                                                                                                                                     | 2–3                                  | Partial (table overflow + `text-xs` inputs)             | **FIX**            | Keep full-time Work task tracking; fix mobile table/inputs and unify calendar onto one Calendar view.                                            |
| **Settings & Backups** (`src/routes/settings.tsx`)                                                           | Yes     | Export/import JSON + pre-restore rollback works, IndexedDB media health monitor works, custom terms/rates editable. Signature/logo upload works.                                                                                                                                                                                                                                                                                                | 2                                    | Mostly OK                                               | **KEEP**           | Essential local backup/safety hub; move into "More → Settings".                                                                                  |
| **Receipt Scanner** (`ReceiptScanner.tsx` + `ReceiptScannerContext.tsx`)                                     | Yes     | Lazy-loaded via `ReceiptScannerContext`. Tries `/api/scan-receipt` (Gemini) then falls back to `local-receipt-ai.ts` (Tesseract). **Fixed in Phase 0:** Tesseract previously called `createWorker(langs)` with default CDN path instead of root `.traineddata`. Inside review panel, `<select className="field text-xs">` triggers iOS Safari zoom; category chips are `36px` tall.                                                             | 3 (Scan tab → Upload/Snap → Confirm) | Partial (`text-xs` `<select>` zooms iOS)                | **FIX**            | Phase 0 moved models to `/public/tessdata/` lazy-loaded only on open. Phase 1+ needs `>=16px` selects/inputs and streamlined one-tap confirm UX. |
| **Quick Transaction Drawers** (`QuickTxDrawer.tsx`)                                                          | Yes     | Fast amount hero input, `Debit`/`Credit` toggle, 3-col category grid, 1-tap presets. Date `<input>` and studio income `<input className="text-sm">` are `<16px` (`14px`) on `sm:` / mobile, risking iOS zoom (`text-sm` overrides `.field`).                                                                                                                                                                                                    | 3                                    | Partial (`text-sm` date/ref inputs)                     | **FIX**            | Enforce `16px` minimum input font size on mobile (`text-base sm:text-sm`).                                                                       |
| **Money Flow Card + D3 Chart** (`MoneyFlowSankey.tsx` + `D3MoneyFlowChart.tsx`)                              | Partial | **Broken/cramped on 390px:** In River mode, `width: 356` with `bucketX = 86` truncates labels and crowds ribbons when buckets are tall. In Pie mode (`D3MoneyFlowChart`), container computes `h = Math.round(w * 0.82)` (~261px at 390px), placing outer `%` labels at `outerR + 22` which sits within ~12px of top/bottom SVG edges and clips on small phones; first tap previews, second tap navigates, with tiny `<=32px` icon legend chips. | 1 (view) / 2 (drill)                 | **No** (clips/crowds on 390px)                          | **FIX**            | Fix SVG padding/viewBox margins so outer Pie labels never clip at 390px, enlarge legend touch targets, and replace hardcoded mobile widths.      |
| **Recharts Pie / Bar Cards** (`Charts.tsx`)                                                                  | Partial | Loaded **eagerly** across Home/Personal/Finance/Studio (`BarChart` chunk alone is **735 KB**!). `BreakdownPieCard` hardcodes `ResponsiveContainer width={192} height={192}` alongside Recharts hover `<Tooltip>` which sticks awkwardly on iOS touch. `"By Category"` / `"By Card"` pills are `min-h-[30px]` (`<44px`).                                                                                                                         | 1                                    | **No** (sticky touch tooltip + `<44px` toggles)         | **MERGE / FIX**    | Lazy-load or standardize on lightweight D3 visuals so `/` doesn't download 735 KB of Recharts on initial load; make tooltips touch-dismissible.  |
| **Unified Dashboard Calendar** (`DashboardCalendar.tsx`)                                                     | Yes     | **Massive 3,060-line monolith** mixing reminders, invoice dues, project milestones, work tasks, cashflow markers, KH holidays, custom mobile grid, AND FullCalendar desktop view. Independently reads/writes `rv-cal-holidays-v1` in `localStorage`. Contains `<input className="field text-xs">` triggering iOS zoom.                                                                                                                          | 2–3                                  | Partial (dense cells + `text-xs` inputs)                | **FIX / SPLIT**    | Split data selectors from UI, unify with `WorkTasksCalendar`, and remove duplicate `localStorage` holiday toggle state.                          |
| **Work Tasks Calendar** (`WorkTasksCalendar.tsx`)                                                            | Yes     | Duplicates mobile 42-cell grid helper, KH holiday loader, and `rv-cal-holidays-v1` persistence from `DashboardCalendar.tsx`. Desktop uses `LazyFullCalendar`.                                                                                                                                                                                                                                                                                   | 2                                    | Partial                                                 | **MERGE**          | Merge into one shared Calendar component supporting scope filters (`All / Studio / Work / Personal`).                                            |
| **Command Palette** (`CommandPalette.tsx`)                                                                   | Yes     | Instant search + natural-language quick-add (`parseQuickCommand`) + central QA (`askCentralDB`). Input uses `text-sm` (`14px`) which zooms iOS Safari on focus! Quick example chips are `34px`.                                                                                                                                                                                                                                                 | 1–2 (`⌘K` or header Search)          | Partial (`text-sm` input zooms iOS)                     | **FIX**            | Bump search input to `text-base sm:text-sm` (`16px` mobile) and add natural-language date/reminder parsing cleanly.                              |
| **Central AI Brief** (`CentralAiBrief.tsx`)                                                                  | Yes     | Deterministic computed insights + prompt Q&A box (`text-sm` input). Works cleanly without leaking secrets.                                                                                                                                                                                                                                                                                                                                      | 1                                    | Partial (`text-sm` input)                               | **KEEP / FIX**     | Keep deterministic math engine; fix input size to `>=16px` on mobile.                                                                            |
| **SwipeRow & Shell Tab Swipe** (`SwipeRow.tsx`, `Shell.tsx`)                                                 | Partial | `SwipeRow` uses `data-no-swipe` to block `Shell` tab swipes, and uses `navigator.vibrate` (no-op on iOS). `SwipeRow` handles delete + edit well, though no swipe-to-mark-paid exists on invoice rows yet. `Shell` horizontal swipe ignores `.recharts-wrapper` / `.fc` / `[data-no-swipe]`, NOT D3 `svg` unless parent has `data-no-swipe`.                                                                                                     | 1–2                                  | Partial                                                 | **KEEP / FIX**     | Keep `SwipeRow` (add quick status/paid action later); ensure mobile header icon buttons meet `44×44px` (currently `h-9 w-9` = `36px`).           |
| **BentoGrid Layout Editor** (`BentoGrid.tsx`)                                                                | Yes     | 1,153 lines (`@dnd-kit` drag-and-drop widget resizer + custom dashboard tabs) persisted separately in 4 `localStorage` keys (`rv-bento-*`). Heavy cognitive/code weight for single-user mobile workflow.                                                                                                                                                                                                                                        | 3+                                   | Partial                                                 | **CUT / SIMPLIFY** | High complexity & bundle weight for mobile users; replace with fixed clean responsive layout sections in Phase 1/2.                              |
| **CaseStudyBuilder & DesignMedia** (`CaseStudyBuilder.tsx`, `DesignMediaTools.tsx`, `PortfolioShowcase.tsx`) | Yes     | Works for building & exporting portfolio sheets using IDB blobs; multiple `text-xs` inputs (`892`–`1125`) zoom iOS Safari; `PortfolioShowcase` table uses `min-w-[680px]`.                                                                                                                                                                                                                                                                      | 4+                                   | Partial                                                 | **KEEP (Work)**    | Keep inside Work/Portfolio (lazy-loaded on `/work`), fix `<16px` inputs on mobile.                                                               |
| **Error Reporting Helpers** (`lovable-error-reporting.ts`, `error-capture.ts`, `error-page.ts`)              | Yes     | Used by `__root.tsx` / `start.ts` / `server.ts` for SSR/boundary fallback rendering (`__lovableEvents` is a no-op if undefined).                                                                                                                                                                                                                                                                                                                | —                                    | Yes                                                     | **KEEP**           | Lightweight server/root error safety; zero runtime cost.                                                                                         |
| **Unused Hook** (`src/hooks/use-mobile.tsx`)                                                                 | Dead    | `0` imports across `src/` and `api/`.                                                                                                                                                                                                                                                                                                                                                                                                           | —                                    | —                                                       | **CUT (Done)**     | Deleted in Phase 0 cleanup.                                                                                                                      |

---

## 2. Persistence Layer & Data Duplication Report

### Current Architecture

- **No external database:** All application state is **client-local** (`localStorage` + browser `IndexedDB`). There is no backend CRUD API.
- **Serverless API (`api/scan-receipt.ts` + `src/server.ts`):** Exposes a single endpoint, `POST /api/scan-receipt`, handled by `src/lib/receipt-scanner.ts` (origin validation, optional `SCAN_API_TOKEN` bearer auth, in-memory per-IP rate limiting, image magic-byte validation, and server-side Gemini `@google/genai` call). If unavailable or unconfigured, the client automatically falls back to on-device Tesseract OCR (`src/lib/local-receipt-ai.ts`).

### Storage Location by Entity / State

| Store Mechanism | Key / Store Name                                                                          | Entities / Data Stored                                                                                                                                                                                                                                                                | Source File(s)                                          |
| --------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `localStorage`  | `rothvan-studio-v3` (`SCHEMA_VERSION = 4`, fallback read from `v2` / `v1`)                | `clients`, `services`, `projects`, `invoices` (incl. quotations, agreements, delivery notes), `payments`, `expenses` (`Studio` & `Personal`), `personalIncome`, `studioIncome`, `workTasks`, `reminders`, `learnedReceiptRules`, `goals`, `settings`, `categoryLimits`, `caseStudies` | `src/lib/store.ts`                                      |
| `localStorage`  | `rothvan-studio-pre-restore`                                                              | Snapshot saved automatically right before backup import so user can roll back                                                                                                                                                                                                         | `src/lib/store.ts`, `src/routes/settings.tsx`           |
| `localStorage`  | `rv-theme`                                                                                | `"light"` / `"dark"` UI theme preference                                                                                                                                                                                                                                              | `src/components/rv/Shell.tsx`                           |
| `localStorage`  | `rv-hide-bal`                                                                             | Balance privacy blur toggle (`"1"` / `"0"`) — **only read on `/`!**                                                                                                                                                                                                                   | `src/routes/index.tsx`                                  |
| `localStorage`  | `rv-cal-holidays-v1`                                                                      | KH holiday / ថ្ងៃសីល / popular day toggle flags                                                                                                                                                                                                                                       | `DashboardCalendar.tsx` **AND** `WorkTasksCalendar.tsx` |
| `localStorage`  | `rv-project-boards-v1`                                                                    | Custom Kanban board columns/visibility                                                                                                                                                                                                                                                | `src/routes/projects.tsx`                               |
| `localStorage`  | `rv-bento-layouts-v1`, `rv-bento-autofill-v1`, `rv-bento-learned-v1`, `rv-custom-tabs-v1` | Widget grid spans, autofill flags, learned choices, custom Studio tabs                                                                                                                                                                                                                | `src/components/rv/BentoGrid.tsx`                       |
| `IndexedDB`     | `rv-design-media-v1` (`blobs` objectStore)                                                | Large base64/dataURL design images, attachments, and PDFs referenced by `DesignMedia.id` in `projects`, `workTasks`, `reminders`                                                                                                                                                      | `src/lib/media-store.ts`                                |

### Duplicated Data, State & Components Found

1. **Fragmented `localStorage` outside `store.ts`:** 9 extra keys sit outside `DB` (`rv-hide-bal`, `rv-theme`, `rv-cal-holidays-v1`, `rv-project-boards-v1`, and 4 `rv-bento-*` keys). JSON export/restore in `settings.tsx` has to manually enumerate `localStorage` and `IndexedDB` separately; privacy-eye state (`rv-hide-bal`) is trapped inside `index.tsx` rather than global app state.
2. **Duplicated Calendar Holiday State & Grid Helpers:** Both `DashboardCalendar.tsx` (`3,060` lines) and `WorkTasksCalendar.tsx` (`769` lines) maintain identical `HOLIDAY_TOGGLE_STORAGE_KEY = "rv-cal-holidays-v1"`, `loadHolidayToggles()`, `buildMonthGrid()`, and `shiftMonth()` logic, while `projects.tsx` runs a third standalone `<LazyFullCalendar />`.
3. **Duplicated Finance Views & Visualizers:** `MoneyFlowSankeyCard` (`index.tsx`, `personal.tsx`), `BreakdownPieCard` + `PeriodBarPulseCard` (`Charts.tsx` used in `studio.tsx`, `personal.tsx`, `finance.tsx`), and `BudgetShelf` (`FinanceVisuals.tsx` used in `studio.tsx`, `personal.tsx`, `finance.tsx`) overlap heavily in calculation and UI responsibilities.
4. **Money Precision Risk:** Amounts are currently stored as JS `number` floats (e.g., `Math.round(n * 100) / 100` for USD in `QuickTxDrawer.tsx`) rather than integer minor units (cents / riel), leaving aggregation prone to floating-point drift over long histories.

---

## 3. Mobile `390×844` Audit Findings (iPhone 13 Safari)

1. **CSS Cascade Bug Triggering iOS Safari Auto-Zoom (`<16px` Inputs):**
   - `src/styles.css` defines `@utility field { font-size: 0.875rem; }` with `@media (max-width: 639px) { .field { font-size: 1rem; } }`.
   - However, **30+ `<input>`, `<select>`, and `<textarea>` elements** pass `className="field text-xs"` or `className="field text-sm"` (e.g., `ReceiptScanner.tsx`, `CommandPalette.tsx`, `QuickTxDrawer.tsx`, `DashboardCalendar.tsx`, `FinanceVisuals.tsx`, `CaseStudyBuilder.tsx`, `services.tsx`, `work.tsx`, `PortfolioShowcase.tsx`). In Tailwind CSS v4, `.text-xs` (`12px`) and `.text-sm` (`14px`) override `.field`'s `16px` mobile rule, causing iOS Safari to zoom the viewport on focus.
2. **Pie & Money Flow Chart Issues on 390px:**
   - **D3 Pie (`D3MoneyFlowChart.tsx`):** At 390px screen width, the SVG container is ~318px wide (`h ≈ 261px`). `pieGeometry` sets `outerR = h * 0.5 - 34 = 96.5px`, and outer percentage labels are positioned at `outerR + 22 = 118.5px` — only ~12px from top/bottom SVG borders, causing label clipping at 12 and 6 o'clock.
   - **D3 River (`MoneyFlowSankey.tsx`):** Mobile view uses hardcoded `width: 356`, `bucketX = 86`, `tgtX = 206`. Long target/bucket names truncate aggressively at 10 chars and crowd horizontally when many categories appear.
   - **Recharts Pie (`Charts.tsx` `BreakdownPieCard` & `PortfolioShowcase.tsx`):** Uses fixed `192×192` / `208×208` containers with hover-oriented Recharts `<Tooltip>`, leaving sticky tooltips on touch taps.
3. **Touch Target Size Violations (`< 44×44px`):**
   - Static audit found **186 instances** of `h-7`, `h-8`, `min-h-[30px]`, `min-h-[32px]`, `min-h-[34px]`, or `min-h-[36px]` buttons/controls across routes and `Shell.tsx` (including mobile top bar icon buttons `h-9 w-9` = `36px`, `BreakdownPieCard` toggles `min-h-[30px]`, `ReceiptScanner` method buttons `min-h-[34px]`, and `invoices.$id.tsx` document switcher chips).
4. **Horizontal Overflow Traps:**
   - `src/routes/projects.tsx:2358` renders a `min-w-[820px]` table container.
   - `src/components/rv/PortfolioShowcase.tsx:503` renders a `min-w-[680px]` table.
   - `src/routes/print.$id.tsx` renders fixed `.paper { width: 210mm }` directly inside a flex column without responsive scaling below `794px`.
   - `src/routes/index.tsx:618` packs 4 quick-action tiles (`grid-cols-4`) into ~342px inner width (~79px per tile).
5. **Calendars & Swipe Gestures:**
   - Desktop FullCalendar hides below `md` (`768px`) in `DashboardCalendar.tsx` and `WorkTasksCalendar.tsx` behind a custom 7-column mobile touch grid (good), whereas `projects.tsx` mounts `<LazyFullCalendar />` directly on mobile viewports where daygrid cells tighten considerably.
   - `Shell.tsx` global horizontal tab swipe checks `[data-no-swipe]`, `.recharts-wrapper`, `.fc`, and `scrollWidth > clientWidth`, so interactive drag controls without `data-no-swipe` can accidentally trigger tab navigation.

---

## 4. Bundle & Lazy-Loading Report

Measured from production build output (`.output/public/assets/` before and verified after Phase 0 cleanup):

- **Total built client assets directory:** `5.4 MB` across 40+ chunks (excluding lazy `/public/tessdata/*`: `5.0 MiB` `eng.traineddata` + `1.4 MiB` `khm.traineddata`).
- **Largest client JS & CSS chunks (uncompressed):**
  - `index-*.js` (App shell + router + Motion + core entry): **1,020 KB** _(initial load)_
  - `BarChart-*.js` (Recharts Cartesian + shared internals): **735 KB** _(loaded eagerly on `/`, `/studio`, `/personal`, `/finance`)_
  - `ui-*.js` (shared UI/Lucide icons/Radix select & context-menu): **650 KB** _(initial load)_
  - `core-*.js` (React + TanStack internals): **294 KB** _(initial load)_
  - `rothvan-seed-*.js` (seed dataset — **lazy-loaded** on first empty run): **249 KB**
  - `store-*.js` (store, migrations, helpers): **182 KB** _(initial load)_
  - `styles-*.css` (Tailwind v4 + FullCalendar + print CSS): **170 KB** _(initial load)_
  - `d3-shape-*.js` (D3 charting): **136 KB** _(lazy-loaded via `D3MoneyFlowChart`)_
  - `ReceiptScanner-*.js` (scanner UI + local-receipt-ai): **119 KB** _(lazy-loaded via `ReceiptScannerContext`)_
  - `SwipeRow-*.js`: **106 KB**
  - `DashboardCalendar-*.js`: **105 KB** _(lazy-loaded on `/`)_
  - `Charts-*.js` (Recharts cards): **103 KB**

### Not Lazy-Loaded (Should Be Deferred in Later Phases)

1. **Recharts (`BarChart-*.js`, `735 KB` + `Charts-*.js`, `103 KB`):** Imported statically by routes (`/personal`, `/finance`, `/studio`, and indirectly `/`) via `Charts.tsx` and `FinanceVisuals.tsx`. Lazy-loading Recharts or consolidating on D3 cuts initial JS dramatically.
2. **Tesseract OCR (`tesseract.js`):** Already dynamically imported inside `local-receipt-ai.ts` (`await import("tesseract.js")`) inside lazy `ReceiptScanner.tsx`, and now points to `/tessdata/` so `6.4 MB` of `.traineddata` is only fetched when the scanner opens.
3. **Unused Dependencies in `package.json` (0 imports in `src/` or `api/`):** 30+ template packages (`@hookform/resolvers`, `25` unused `@radix-ui/react-*` packages, `class-variance-authority`, `cmdk`, `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`, `vaul`, `zod`). While Vite tree-shakes them out of `.output/public`, they bloat `node_modules` and `bun.lock` (`cmdk`/`vaul`/`date-fns`/`zod` can be leveraged in Phase 1+ or pruned if unwanted).

---

## 5. Security Pass

- **API Key Exposure Check:**
  - Inspected all files in `src/`, `api/`, `public/`, `.env.example`, and built `.output/public/` client bundle.
  - **Zero API keys or secrets** exist anywhere in the repository or built client assets (`GEMINI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `SCAN_API_TOKEN` appear strictly on server code paths `api/scan-receipt.ts` → `src/lib/receipt-scanner.ts`).
  - Zero `VITE_*` secret variables exist.
  - Zero `window.alert`, `window.open`, or `window.confirm` calls exist in `src/`.
- **Required Server Environment Variables:**
  1. `GEMINI_API_KEY` (required for Gemini Vision OCR on `/api/scan-receipt`; `GOOGLE_GENERATIVE_AI_API_KEY` supported as alias).
  2. `APP_URL` (recommended production origin for strict CORS/Origin checks).
  3. `SCAN_API_TOKEN` (optional token gate for `POST /api/scan-receipt`).

---

## 6. Phase 0 Cleanup Actions Completed

1. **Removed root `.patch` files:** Deleted `rvd-all-changes.patch`, `rvd-mobile-fixes.patch`, and `rvd-update-3.patch`.
2. **Moved OCR models to lazy static path:** Moved `eng.traineddata` (5.0 MiB) and `khm.traineddata` (1.4 MiB) from repo root into `public/tessdata/`, and updated `src/lib/local-receipt-ai.ts` (`getReceiptOcrWorkerOptions`) to pass `{ langPath: "/tessdata", gzip: false }` inside the lazy-imported `ReceiptScanner` drawer (loaded only when the scanner opens, backed by unit test).
3. **Package manager & lockfile:** Confirmed `bun.lock` is the single lockfile matching `.github/workflows/ci.yml` (no `package-lock.json` or `yarn.lock` present).
4. **Unused hosting config removed:** Deleted `.wrangler/` and added `.wrangler/` to `.gitignore` (production hosting is Vercel; `@lovable.dev/vite-tanstack-config` runs Nitro with Cloudflare as build default).
5. **Removed dead code/assets:** Deleted unused `src/hooks/use-mobile.tsx` (`0` imports), duplicate root `favicon.ico` (canonical icon is `public/favicon.ico`), and outdated root `roadmap.md`.
6. **Documentation & Env Config:** Updated `.env.example` (`GEMINI_API_KEY`, `APP_URL`, optional `SCAN_API_TOKEN`) and rewrote `README.md` with accurate setup, env vars, scripts, Vercel deploy instructions, and folder map.

---

## 7. Phase 9 — Independent Architecture Review & Super-App Direction

**Review date:** 2026-11-29  
**Review basis:** Repository source, README, package manifest, latest commit, existing audit, and GitHub commit status. This is a source review, not a full live-device QA sign-off.

### 7.1 Current verified repository state

- Repository default branch: `main`.
- Latest inspected commit: `4b8c66472644c493a2a293dce9a9a6af9ba8661e` (2026-11-29).
- Latest commit message: dependency and project configuration update; adds Dexie, Zustand, and fake-indexeddb, updates environment documentation and service-worker cache version.
- Package scripts include `build`, `lint`, `test`, and `typecheck`.
- CI workflow `.github/workflows/ci.yml` is configured to run lint, typecheck, tests and production build on pushes to `main` and pull requests.
- The latest commit's combined status returned a successful Vercel status. No GitHub Actions run was returned by the commit-workflow-runs query. Therefore this review does not claim that the latest commit passed all four CI stages.
- The README and previous audit report state that local tests/build/typecheck/lint passed. Those are repository-authored claims, not independently rerun results in this review.

### 7.2 Architecture assessment

**Frontend:** React 19, TypeScript, TanStack Start/Router, Vite 8, Tailwind CSS 4, Motion, TanStack Query, Zustand.

**Local persistence:** Dexie IndexedDB with Zod schemas, migration and repository abstractions; a separate IndexedDB media store is used for larger attachments.

**AI:** Google Gen AI SDK, with `gemini-4-hydrogen` configured in `src/ai/server.ts` and `src/lib/receipt-scanner.ts`. AI request modes are quick-add, ask, brief and draft. The ask path exposes six read-only business/finance tools. Quick-add supports expense, income, invoice, reminder, work-task and event proposals. Client code converts model output into a preview proposal; preserve explicit confirmation before committing financial or business records.

**API routes:** `/api/ai`, `/api/scan-receipt`, `/api/calendar.ics`, and `/api/telegram-notify`.

**Cloud persistence:** `RepositorySyncAdapter` is defined in `src/lib/repository.ts`, but this review did not find evidence of a concrete Supabase/Postgres adapter being registered and used for two-way sync. Do not describe the current IndexedDB database as a cloud database.

### 7.3 Key findings requiring engineering follow-up

1. **Persistence error visibility:** `enqueueWrite()` catches and logs write errors. The queue can therefore resolve after a failed write, while the UI may not receive a failure state. Make persistence errors observable; never show a successful save until the local transaction has committed.
2. **Sync adapter completeness:** Define and test an actual sync adapter before advertising cross-device sync. Include per-user ownership, stable IDs, server revisions, conflict resolution, retries, tombstones, offline queueing and attachment synchronization.
3. **Activity history:** `summarizeDiffAction()` primarily compares collection lengths. Updates to an existing record may not create an activity entry. Move to explicit entity-level create/update/delete events with before/after metadata and actor/time.
4. **AI proposal certainty:** Do not mark a generated proposal high-confidence merely because the proposal kind is known. Validate required fields and date ranges, expose confidence per field, and ask a clarification when an amount, client, date, currency or account is uncertain.
5. **Natural-language date handling:** Review date shortcuts such as “next month”; adding a fixed 30 days is not equivalent to advancing one calendar month. Use calendar-aware date arithmetic and tests around month ends, leap years and year boundaries.
6. **AI authorization:** Origin validation is not authentication. Require a valid user session and server-side authorization for protected AI/data operations. Keep AI read tools read-only unless an explicit action is separately authorized and confirmed.
7. **Telegram endpoint:** The notification endpoint accepts requests without an Origin header and has no meaningful user-session authorization in the inspected handler. If a bot token is configured, protect the endpoint with authenticated authorization, server-side recipient allowlists, strict payload limits and distributed abuse controls before production use.
8. **Rate limiting:** In-memory maps are process-local and do not provide dependable global rate limiting across serverless instances. Use a shared rate-limit store or provider-level protection.
9. **Financial correctness:** Keep USD cents and KHR riel as integer minor units throughout persistence and calculations. Avoid converting to floating-point values until formatting for display. Add reconciliation tests for transfers, partial payments, FX snapshots, refunds and document conversions.
10. **Data integrity:** Add referential checks for client/project/document/payment links, duplicate submission protection, atomic multi-record operations, and safe deletion/archiving policies.

### 7.4 Recommended target architecture

Use a local-first, cloud-backed design:

- **Local database:** Dexie IndexedDB remains the offline cache and local write store.
- **Central database:** Supabase PostgreSQL becomes the canonical multi-device data store.
- **Authentication:** Supabase Auth, with a single-user owner model initially and team roles only when needed.
- **Authorization:** Row Level Security on every exposed table. Never expose service-role secrets to the browser.
- **Files:** Supabase Storage for shared documents and design attachments; IndexedDB remains a temporary/offline cache.
- **Data access:** One typed repository/data-access layer for all modules. UI components must not independently call database APIs or duplicate business rules.
- **Synchronization:** An explicit outbox/inbox process with retries, idempotency keys, server revisions, conflict handling and a visible sync state.
- **AI:** One central assistant/orchestrator with typed tools, role checks, validated inputs, permission checks, confirmation gates and audit logs.
- **API boundary:** Keep secrets and privileged operations on the server. Validate every request with Zod, enforce authentication, authorization, quotas, timeouts and safe error responses.

Do not run Supabase and Firebase as competing primary databases. Choose one canonical source of truth. Supabase is the recommended fit for the current relational CRM, project, invoice and finance data.

### 7.5 Useful integrations — prioritized

| Integration                           | Purpose                                                                                                     | Priority |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| Supabase Auth + PostgreSQL + RLS      | User identity, relational cloud database and secure data access                                             | P0       |
| Supabase Storage                      | Shared documents, receipts, logos and design attachments                                                    | P0       |
| Google Gemini API                     | Existing OCR and AI assistant; structured extraction and tool calling                                       | P0       |
| Google Calendar API                   | Optional two-way calendar/event synchronization                                                             | P1       |
| Google Drive API                      | Optional user-controlled archive/backup of deliverables and documents                                       | P1       |
| Telegram Bot API                      | Existing reminder delivery; secure it before enabling broadly                                               | P1       |
| Bakong KHQR / payment verification    | Optional payment status reconciliation, only with approved merchant/API access and server-side verification | P2       |
| Email provider (Resend or equivalent) | Invoice, quotation and reminder email delivery with delivery logs                                           | P2       |

Keep the current ICS subscription as a low-friction calendar export even if Google Calendar integration is later added. Do not add integrations without a concrete workflow, permission model, error handling and test plan.

### 7.6 UX/UI direction

Design for a professional creative-agency operating system, not a generic admin template.

**Primary navigation**

- Today
- Calendar
- Money
- Projects
- More

**Global controls**

- Global search / command palette
- Universal quick-add
- Personal / Studio scope switch
- Central AI assistant
- Notification center
- Sync status and profile/settings

**Workflow principles**

- One primary action per screen.
- Keep the most frequent task within one or two meaningful actions.
- Preserve context when opening a drawer or detail editor.
- Use contextual defaults only when they are safe and visible.
- Prefer inline editing, quick-add drawers and sensible keyboard shortcuts.
- Use progressive disclosure for advanced options.
- Replace wide mobile tables with readable cards.
- Maintain 44×44px minimum touch targets and 16px mobile input text.
- Support keyboard navigation, visible focus, semantic labels and WCAG AA contrast.
- Respect `prefers-reduced-motion`; use short, purposeful transitions rather than decorative motion.
- Use skeletons for loading, optimistic UI only with rollback, and explicit success/error/save states.

### 7.7 Performance direction

- Establish a measured baseline before optimizing.
- Route-level lazy loading and dynamic imports for charts, calendar, OCR and portfolio tooling.
- Avoid importing large visualization libraries into the initial dashboard bundle.
- Use memoization only where profiling shows repeated expensive work.
- Virtualize long lists and paginate/filter large datasets.
- Optimize image dimensions, thumbnails and attachment loading.
- Avoid serial network waterfalls; batch related reads and use query caching.
- Prevent duplicate requests and repeated AI calls.
- Add request cancellation, timeouts and bounded retries.
- Set performance budgets for initial JS, route chunks, LCP, INP and CLS; measure real devices and production deployment.

### 7.8 Required end-to-end quality gates

Do not call a phase complete because the screen looks finished.

For each workflow, test:

- Create, read, update, delete/archive and undo.
- Validation, empty, loading, success, failure and retry states.
- Persistence after reload and browser restart.
- Cross-module relationships and computed totals.
- Offline operation and later synchronization.
- Duplicate submission, concurrent edits and conflict handling.
- Mobile 320px, 390px, tablet and desktop widths.
- Keyboard-only operation and reduced-motion preference.
- API authorization, invalid input, quota, timeout and secret exposure.

Critical workflows to cover:

1. Create client → create project → add service → quotation → agreement → invoice → partial/full payment → delivery note.
2. Add personal/studio income and expenses → transfer → budgets → financial dashboard → monthly report.
3. Create task → assign project → set deadline → calendar → completion.
4. Scan receipt → review OCR → correct fields → confirm → save → verify ledger and report.
5. Create reminder → notification → dismiss/snooze → recurrence.
6. Export backup → import/restore → verify records and attachments.
7. AI asks for a report → reads actual records → returns traceable facts.
8. AI proposes a mutation → validates it → asks for confirmation → saves → supports undo.

---

## 8. Master execution prompt for Google AI / coding agent

Use the following as the consolidated implementation direction. It is intentionally phased: do not attempt a large, unreviewable rewrite in one pass.

### ROLE

You are the principal software architect, senior full-stack engineer, UX/UI designer, QA lead, database engineer and application security reviewer responsible for improving RothVan Studio System.

Repository: `vannarothneou-ship-it/rvd-studio-system`

Product: a professional, responsive, offline-capable creative-agency operating system for RothVan Design.

### PRIMARY OBJECTIVE

Transform the existing application into a cohesive, reliable, fast and professional business super-app.

The objective is not to add the largest number of features. The objective is to make existing workflows easier, reduce unnecessary clicks, remove duplicated logic, connect all records correctly, and make every important operation reliable.

### NON-NEGOTIABLE RULES

1. Inspect the complete repository before changing code. Read `README.md`, `AUDIT.md`, `roadmap.md` if present, package scripts, existing tests, schemas, routes, repositories, API handlers and recent commits.
2. Treat the existing application and user data as valuable. Do not replace working functionality with mock screens or sample-only implementations.
3. Do not delete or rename existing routes, database fields, settings, data or features without a documented migration and regression tests.
4. Do not make a visual-only implementation. Every visible button, menu, form, filter, chart action and shortcut must perform its stated function.
5. Do not claim tests passed unless the test command was actually run and its output inspected.
6. Do not claim cloud sync until two-device synchronization, authentication, conflict handling and offline recovery have been tested.
7. Never put API keys, service-role keys, bot tokens or privileged secrets in client-side code or `VITE_*` variables.
8. Keep financial arithmetic deterministic and independently tested. AI must not fabricate, estimate or silently alter financial records.
9. All AI-generated financial, invoice, client and project mutations require validation and explicit user confirmation.
10. Make small, reviewable commits. Work on a feature branch and preserve a clean rollback path.

### PHASE 0 — BASELINE AND DISCOVERY

- Map every route, screen, component, database entity, API and external integration.
- Identify duplicate components, duplicate calculations, unused dependencies, large files and circular dependencies.
- Trace every important user journey from entry point to successful persistence.
- Record current build, lint, typecheck, test and bundle-size results.
- Inspect existing test coverage and identify missing scenarios.
- Verify the deployed app separately from local test results.
- Produce a prioritized defect register with file paths, reproduction steps, severity and acceptance criteria.

Deliverable: `docs/phase-0-baseline.md`.

### PHASE 1 — DATA FOUNDATION

- Preserve Dexie as the offline-first local store.
- Implement Supabase PostgreSQL as the canonical remote store.
- Add Supabase Auth and per-user ownership.
- Create normalized migrations for clients, services, projects, tasks, events, accounts, transactions, budgets, goals, documents, payments, files, notes, reminders, settings and audit events.
- Add RLS to every exposed table; explicitly configure grants and policies for each operation.
- Keep privileged keys server-side.
- Implement a typed repository interface and concrete local and cloud adapters.
- Implement transactional writes, outbox queue, retry, idempotency, server revisions, conflict handling and soft deletion.
- Ensure attachments are uploaded/downloaded safely and referenced by stable IDs.
- Display clear states: Local only, Syncing, Synced, Offline, Conflict and Sync error.

Acceptance: a record created on one authenticated device becomes available on another device; offline changes synchronize after reconnection without duplicated records or silent data loss.

### PHASE 2 — ONE CONNECTED BUSINESS DATA MODEL

Define clear relationships:

- Client → Projects → Tasks
- Client → Quotations → Agreements → Invoices → Payments
- Project → Services → Deliverables → Files
- Account → Transactions → Budgets → Financial reports
- Task / Project / Invoice / Reminder → Calendar events and notifications

Use stable IDs and foreign-key constraints. Do not connect entities using display names alone.

All dashboards and reports must use shared selectors/services. Eliminate duplicate financial calculations and conflicting module-specific data stores.

### PHASE 3 — CENTRAL AI OPERATING ASSISTANT

Build a single assistant interface accessible from all modules.

The assistant must understand the current page, selected record, current workspace scope, authenticated user permissions and relevant database context.

Provide typed tools grouped into:

- Read: search clients, projects, documents, transactions, payments, tasks, calendar and reports.
- Prepare: draft quotations, invoices, messages, project plans and reports.
- Propose: create or update supported records as validated proposals.
- Execute: only after permission checks and explicit confirmation.
- Verify: read the saved record back and report the actual outcome.

AI safety requirements:

- Use Zod schemas for all inputs and outputs.
- Never trust model-generated IDs or authorization claims.
- Resolve relationships through the database.
- Ask for clarification when critical information is missing.
- Show a preview of changes before execution.
- Use idempotency keys for writes.
- Log the user, action, timestamp, affected record and result.
- Provide undo where safe.
- Never claim an action succeeded before the database confirms it.
- Separate AI suggestions from verified accounting calculations.

Use Gemini structured output and function calling. Keep model configuration centralized and configurable by task. Use a fast/low-cost mode for classification and extraction; use stronger reasoning only for complex analysis and multi-step planning. Monitor usage, latency, quotas and failures.

### PHASE 4 — UX/UI REDESIGN

Adopt a consistent design system:

- Professional, calm, premium creative-agency visual language.
- Consistent typography, spacing, color, elevation, borders, iconography and component states.
- Responsive layouts for mobile, tablet and desktop.
- Clear page hierarchy and one dominant primary action.
- Unified navigation: Today, Calendar, Money, Projects, More.
- Global search, quick-add, AI, notifications and sync status.
- Context-aware drawers and inline editing.
- Mobile card layouts instead of forced wide tables.
- Accessible focus, keyboard navigation, contrast and touch targets.

Reduce clicks by:

- Making common actions directly available from the relevant list/card.
- Reusing current client/project context when creating related records.
- Prefilling safe defaults.
- Supporting keyboard shortcuts and command search.
- Avoiding repeated navigation between related records.
- Showing relevant next actions after successful operations.

Do not hide essential actions in excessive menus or sacrifice clarity for fewer clicks.

### PHASE 5 — MOTION AND INTERACTION

Use the existing Motion library consistently:

- Short, purposeful page transitions.
- Smooth drawer, modal and tab transitions.
- Subtle hover, pressed, focus and selection feedback.
- Skeleton-to-content transitions.
- Optimistic interactions with rollback.
- Respect reduced-motion preferences.
- Avoid layout shifts, animation-heavy charts and unnecessary continuous motion.

### PHASE 6 — PERFORMANCE

- Establish route-level bundle budgets.
- Lazy-load charts, OCR, FullCalendar and portfolio editor.
- Remove duplicate dependencies only after import verification.
- Optimize images, attachment previews and fonts.
- Virtualize large datasets.
- Cache reads with invalidation after successful mutations.
- Batch related requests and avoid waterfalls.
- Add cancellation, timeouts, bounded retries and error boundaries.
- Profile production builds and actual mobile devices.

Target: fast perceived interaction, stable layouts and measurable improvements—not arbitrary optimization claims.

### PHASE 7 — SECURITY AND API GOVERNANCE

- Authenticate all protected endpoints.
- Authorize every action on the server.
- Treat Origin/CORS checks as supplemental protection, not authentication.
- Use distributed rate limiting and request quotas.
- Validate file types, content size and payloads.
- Keep Telegram notifications behind authenticated, allowlisted server operations.
- Use OAuth scopes only for the requested Google Calendar/Drive functionality.
- Store secrets in deployment environment settings.
- Add structured logs without exposing personal financial data or tokens.
- Apply least privilege and audit all privileged mutations.

### PHASE 8 — FULL QA AND RELEASE

Build automated tests for:

- All CRUD workflows.
- Finance arithmetic, FX snapshots, KHR integer precision and account transfers.
- Document conversion and partial payments.
- Client/project/document relationships.
- Receipt OCR and manual correction.
- AI structured output, clarification, permissions and confirmation.
- Local persistence, cloud sync, offline mode and conflict recovery.
- Backups, imports and attachment restoration.
- Notifications and calendar exports.
- Mobile responsiveness, accessibility and reduced motion.
- API security, malformed input, quotas and error handling.

Run:

```bash
bun install
bun run lint
bun run typecheck
bun run test
bun run build
```

Fix failures before proceeding. Test critical workflows on real mobile browsers and desktop. Record actual outcomes and remaining defects.

### REQUIRED DELIVERY REPORT

At the end of every phase, report:

1. What changed.
2. Files changed.
3. Features completed.
4. Bugs fixed.
5. Tests executed and actual results.
6. Remaining failures.
7. Security implications.
8. Performance impact.
9. Migration/rollback instructions.
10. Recommended next phase.

Do not mark incomplete work as complete.

### FINAL PRODUCT STANDARD

The finished RothVan Studio System should feel like one integrated product—not separate applications sharing a navigation bar.

A user should be able to manage a client, project, quotation, invoice, payment, task, expense, schedule and report without repeatedly entering the same information.

The AI should understand the connected business data, but the database remains the source of truth.

Prioritize correctness, simplicity, security, responsiveness and measurable performance over visual novelty or feature count.

---

## 9. Owner-Only Implementation Decisions — Confirmed 2026-11-29

These decisions supersede any conflicting assumptions in earlier planning sections:

- **Cloud database:** Supabase (PostgreSQL, Auth, RLS and Storage).
- **AI permissions:** Automatic execution is desired for approved routine actions, with risk-based safeguards.
- **Users:** One business owner initially. Do not build a full multi-tenant/team administration product in the first release.

### 9.1 Scope and architecture consequences

Build a single-owner application with a secure authenticated owner identity. Every cloud-owned record must still carry an immutable `owner_id` and be protected by Supabase RLS. This is a security boundary, not a multi-tenant feature.

Avoid premature implementation of invitations, team seats, complex role management, agency switching and organization billing. Keep the schema extensible enough to introduce team membership later without making it a current delivery dependency.

Supabase is the canonical cloud source of truth. Dexie remains the offline-first local cache/write queue. Do not create parallel Firebase persistence.

### 9.2 AI automatic-action policy

“Auto” means the assistant may execute only explicitly allowlisted, low-risk, reversible actions after server-side validation. It does not mean unrestricted authority over the business.

**May execute automatically after validation:**

- Create a draft task, note, reminder or calendar item.
- Categorize a transaction as a _suggestion_ without changing a reconciled ledger record.
- Prepare a draft quotation, invoice, email or report without sending or issuing it.
- Update non-financial descriptive metadata such as a task title or project note.
- Mark an assistant-created reminder complete, where reversible.

**Must ask for explicit owner confirmation before execution:**

- Create, edit, void or delete a posted financial transaction.
- Record or reconcile a payment, change account balances, perform a transfer or alter an FX rate.
- Issue, send, approve or materially change an invoice, quotation, agreement or other external document.
- Send an email, Telegram message, calendar invitation or any external communication.
- Delete, bulk-edit, import, restore or export sensitive business data.
- Change authentication, permissions, integrations, bank/payment settings or security configuration.
- Perform any action with uncertain target, amount, recipient, date, currency or material consequence.

**Always enforced:**

1. Tool permissions are enforced by the server, never by prompt instructions alone.
2. The model cannot grant itself permissions or supply trusted owner IDs.
3. Every tool has a strict Zod input schema, allowlisted operation and bounded scope.
4. Resolve record references against the authenticated owner's database rows.
5. Require idempotency keys for mutations and prevent duplicate execution.
6. Log actor, tool, input summary, affected record, timestamp, result and confirmation evidence; redact secrets and unnecessary personal data.
7. Show the result only after the database confirms the operation.
8. Provide undo for reversible actions and a clear audit trail.
9. If classification, target matching or required fields are uncertain, ask rather than guess.
10. The owner can disable AI execution globally and review recent AI actions.

### 9.3 Refined delivery sequence

**P0 — Stabilize and protect existing data**

- Inventory all routes, entities, local persistence paths and integrations.
- Fix swallowed persistence errors and make save failures visible.
- Add/verify backups and a tested restore procedure before schema migration.
- Fix Telegram/API authentication and server-side authorization.
- Capture baseline lint, typecheck, test, build and production performance results.

**P1 — Supabase single-owner foundation**

- Configure Supabase project, Auth and owner account.
- Add migrations and typed schema for current business entities.
- Add `owner_id`, foreign keys, indexes, constraints and RLS policies.
- Keep service-role credentials server-only.
- Implement the concrete cloud repository adapter.
- Test authorization with the owner session and unauthenticated/foreign-owner negative cases.
- Do not migrate all production data until backup, dry-run, row counts and reconciliation are verified.

**P2 — Offline-first synchronization**

- Implement outbox/inbox, stable IDs, idempotency, revisions, tombstones and conflict resolution.
- Add sync states and retry controls.
- Synchronize attachment metadata and Storage objects safely.
- Test offline create/update/delete, reload, reconnection, duplicate delivery and concurrent edits.
- Verify local and cloud record counts and financial totals after migration.

**P3 — Unified domain workflows**

- Connect clients, services, projects, tasks, quotations, agreements, invoices, payments, accounts, transactions, budgets, calendar and files through stable foreign keys.
- Centralize calculations and shared selectors.
- Ensure dashboard and reports read the same canonical domain logic.
- Add workflow-level tests for client-to-payment and expense-to-report journeys.

**P4 — AI assistant with guarded autonomy**

- Centralize Gemini tools and context.
- Add server-side owner authorization, per-tool permissions, Zod validation, audit logging and idempotency.
- Implement the low-risk automatic-action allowlist.
- Add confirmation previews for financial and external actions.
- Add global AI pause, action history and undo where safe.
- Test prompt injection, invalid tool arguments, cross-owner ID attempts, duplicate calls, timeouts and partial failures.

**P5 — UX/UI and interaction refinement**

- Consolidate navigation into Today, Calendar, Money, Projects and More.
- Add global search, quick-add, AI entry point and sync status.
- Optimize frequent owner workflows and contextual defaults.
- Redesign mobile lists/forms and ensure responsive layouts.
- Add purposeful Motion transitions, reduced-motion support and accessible interaction states.

**P6 — Performance and release hardening**

- Lazy-load heavy routes and tools; profile production bundles.
- Add query invalidation, cancellation, bounded retries and list virtualization where justified.
- Test desktop and real mobile browsers, offline mode and poor connectivity.
- Run all quality gates and document remaining limitations.

### 9.4 Owner-focused acceptance criteria

The first release is accepted only when:

- The owner can sign in securely and access only their own cloud records.
- Existing local data can be backed up, migrated and reconciled without loss.
- A record created offline syncs after reconnection without duplication.
- Related client, project, document and payment records remain linked.
- Finance totals reconcile across the ledger, dashboard and reports.
- AI can perform only allowlisted low-risk actions automatically.
- High-impact financial and external actions require owner confirmation.
- Every AI mutation is auditable and the result is verified from persisted data.
- Core workflows work at mobile and desktop widths.
- Lint, typecheck, tests and production build have actual recorded passing results.

**Implementation instruction:** Start with P0 and P1. Do not begin a broad visual redesign or enable automatic AI mutations against production data until data integrity, authentication, authorization, backups and audit logging are in place.
