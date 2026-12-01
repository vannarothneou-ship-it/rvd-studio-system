# RothVan Studio Ledger — Engineering Progress Log

## Phase 0 — Audit, Repo Cleanup & Single Chart Standardization (2026-11-28)

### What Changed

- **Standardized Charting on D3 & Removed Recharts:** Created reusable touch-friendly D3 SVG primitives (`src/components/rv/D3Primitives.tsx`) with `ResizeObserver` sizing, `data-no-swipe` touch protection, and tap-to-inspect / outside-tap-to-dismiss tooltips. Migrated `src/components/rv/Charts.tsx`, `src/components/rv/FinanceVisuals.tsx`, and `src/components/rv/PortfolioShowcase.tsx` off `recharts`, removed `.recharts-wrapper` from `src/components/rv/Shell.tsx`, upgraded mobile `"By Category"` / `"By Card"` controls to `44px` touch targets, and removed `recharts` from `package.json`.
- **Dependency & Repo Hygiene:** Moved `fake-indexeddb` from `dependencies` to `devDependencies` in `package.json`; confirmed zero `.patch` files at repo root, single `bun.lock` lockfile, lazy-loaded OCR models under `public/tessdata/`, and `.wrangler/` excluded via `.gitignore`.
- **QA & Documentation:** Created `/docs/QA.md` (Section 8 script + Phase 0 verification evidence) and `/docs/PROGRESS.md`; updated `README.md` to reflect D3 standardization.

### Files Touched

- `src/components/rv/D3Primitives.tsx` _(new)_
- `src/components/rv/Charts.tsx`
- `src/components/rv/FinanceVisuals.tsx`
- `src/components/rv/PortfolioShowcase.tsx`
- `src/components/rv/Shell.tsx`
- `package.json`
- `README.md`
- `docs/QA.md` _(new)_
- `docs/PROGRESS.md` _(new)_

### Tests Run

- `npm run typecheck` (`tsc --noEmit`) — PASS (`0` errors)
- `npm run lint` (`eslint .`) — PASS (`0` errors, `30` warnings)
- `npx vitest run` — PASS (`24` files, `174` tests)
- `compile_applet` (`vite build`) — PASS

### Known Issues

- Physical iPhone 13 Safari visual/touch verification (focus-zoom, chart tap responsiveness, safe-area bars, PWA offline reload, mobile Lighthouse score) cannot run inside headless Linux jsdom and awaits on-device QA against the preview/production URL.
- `bun.lock` was not regenerated via `bun install` locally after removing `recharts` and moving `fake-indexeddb` in `package.json` (`package.json` is updated; run `bun install` on next lockfile sync).
- `src/lib/rothvan-seed.ts` and `src/lib/personal-expenses-seed.ts` remain from the legacy repository baseline; confirm whether the owner wants those seed entries replaced with strictly fictional placeholder names/records before Phase 1.

### Next Phase

- **Phase 1 — Data foundation:** Unified normalized schema (`Client`, `Project`, `Task`, `Document`, `Payment`, `Transaction[studio|personal]`, `Account`, `Category`, `Goal`, `Reminder`, `Attachment`, `Note`, `ActivityLog`), Supabase (Auth, Postgres RLS, Storage) behind repository + Dexie offline cache/sync queue (or owner confirmation on hosting/Postgres target), versioned migrations, and JSON backup/restore.

---

## Phase 1 — Data Foundation (2026-11-28)

### What Changed

- **Unified Schema & Non-Destructive Dexie v2 Migration:** Added `paymentRecordSchema` (`PaymentRecord`), `attachmentSchema`/`AttachmentRecord`, and `syncQueueItemSchema` (`SyncQueueItem`) in `src/lib/schemas.ts`. Upgraded `RothVanLedgerDB` (`src/lib/db.ts`) from v1 to v2 adding `payments` and `syncQueue` stores with an additive `.upgrade(...)` backfill so existing IndexedDB records are never wiped.
- **Versioned Migrations & Offline Sync Queue:** Added deterministic `runVersionedSchemaMigrations` (`v1→v5`) and `payments` mapping in `src/lib/migration.ts`, plus coalesced `syncQueue` enqueueing, failure retry tracking (`attempts`/`lastError`), `flushSyncQueue`, and `pullFromCloud` in `src/lib/repository.ts` without clearing `syncQueue` across local writes.
- **Supabase Cloud Sync (Auth, Postgres RLS, Private Storage):** Added `supabase/migrations/20261128_0001_rothvan_ledger.sql` covering all unified tables with `auth.uid() = user_id` Row-Level Security and the private `rothvan-attachments` storage bucket. Added server-side `/api/supabase` (`api/supabase.ts`, `src/lib/supabase-server.ts`, mounted in `src/server.ts`) enforcing Origin validation, rate limiting, Bearer JWT verification against `/auth/v1/user`, RLS forwarding, and attachment path sanitization. Added memory-only client session + `createSupabaseRepositoryAdapter` (`src/lib/supabase-adapter.ts`) and a Cloud Sync & Offline Queue card in `src/routes/settings.tsx`. Documented env variable names cleanly in `.env.example` and `README.md`.
- **Derived Calendar Selector:** Created `src/lib/calendar-derived.ts` (`buildDerivedCalendarItems`) unifying tasks, project milestones, invoice due dates + quotation/agreement follow-ups, reminders (incl. car ODO), custom events, and Cambodia holidays, and wired `DashboardCalendar.tsx` finance due derivation through it.

### Files Touched

- `src/lib/schemas.ts`
- `src/lib/db.ts`
- `src/lib/migration.ts`
- `src/lib/repository.ts`
- `src/lib/supabase-server.ts` _(new)_
- `src/lib/supabase-adapter.ts` _(new)_
- `src/lib/calendar-derived.ts` _(new)_
- `api/supabase.ts` _(new)_
- `src/server.ts`
- `supabase/migrations/20261128_0001_rothvan_ledger.sql` _(new)_
- `src/components/rv/DashboardCalendar.tsx`
- `src/routes/settings.tsx`
- `.env.example`
- `README.md`
- `src/lib/repository.test.ts`
- `src/lib/supabase-server.test.ts` _(new)_
- `src/lib/calendar-derived.test.ts` _(new)_
- `docs/QA.md`
- `docs/PROGRESS.md`

### Tests Run

- `npx prettier --write` on all touched files — PASS
- `npm run typecheck` (`tsc --noEmit`) — PASS
- `npm run lint` (`eslint .`) — PASS
- `npx vitest run` — PASS
- `vite build` (`compile_applet`) — PASS

### Known Issues

- Live end-to-end cloud round-trip against a real hosted Supabase project requires applying `supabase/migrations/20261128_0001_rothvan_ledger.sql` and setting server-side `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `.env` / Vercel project settings. App runs 100% offline in Dexie when unconfigured.
- Supabase Auth session tokens intentionally live in JS memory only (cleared on hard page refresh to prevent `localStorage` token exposure); future convenience could add an `HttpOnly` refresh cookie if requested by owner.

### Next Phase

- **Phase 2 — Fewer clicks:** Global quick-add sheet, `cmdk` command palette, one-tap document conversion, swipe-to-delete with Undo toast, swipe-right edit/duplicate, inline editing, recent 5–8 items show/hide, remembered filters, eye-icon privacy toggle, and strict 3-tap budget enforcement.

---

## Phase 2 — Fewer Clicks (2026-11-29)

### What Changed

- **`cmdk` Command Palette & Quick-Add Shortcuts (`CommandPalette.tsx`, `QuickAddSheet.tsx`):** Upgraded `CommandPalette` onto `cmdk` (`shouldFilter={false}`, `loop`), added keyboard Enter-to-confirm NL quick add, Quick Add launcher, Privacy Eye toggle, Scope switcher (`All → Personal → Studio`), and monetary fact masking when `privacyHidden` is active. Added `aria-label="Amount"` on `QuickAddSheet` primary input.
- **Swipe-Right Edit / Duplicate & Row Menu (`SwipeRow.tsx`, `RowMenu.tsx`):** Extended `RowMenu` with `onDuplicate` and added a `136px` dual right-swipe tray (`Edit` + `Duplicate`) on `SwipeRow`, wired across Home activity, Personal/Studio/Combined ledgers, Documents (`invoices.tsx`), Projects (`projects.tsx`), Work tasks (`work.tsx`), Clients (`clients.tsx`), and Quick Notes (`more.tsx`) with `showUndoToast` on every duplicate and delete.
- **Inline Editing & Recent 5–8 Default Lists:** Added inline task editing (`title`, `status`, due/completed date, artwork count) on `work.tsx` and inline note editing (`title`, `scope`, `body`) on `more.tsx`. Set primary default list windows to `6–8` rows (`RECENT_TASKS = 8`, `LIST_LIMIT = 6`, `INITIAL_LIMIT = 6`, activity & notes capped at `6`) with Show all / Show recent toggles.
- **Remembered Filters (`useRememberedFilter`):** Added persisted `localStorage["rv-filters-v1"]` hook with `allowedValues` validation in `src/lib/ui-store.ts` and wired route filters, chart modes/lenses, view toggles, and grouping switches across `index.tsx`, `personal.tsx`, `finance.tsx`, `studio.tsx`, `invoices.tsx`, `clients.tsx`, `projects.tsx`, and `work.tsx`.
- **Eye-Icon Privacy Toggle:** Wired `privacyHidden` across `AnimatedNumber` (`isMonetary`), `FinanceVisuals.tsx` (`BudgetShelf`, `CategoryInspectorDrawer`, `GoalRingCard`), `CommandPalette.tsx`, `projects.tsx`, `studio.tsx`, `invoices.tsx`, `clients.tsx`, `personal.tsx`, and `finance.tsx` (`hideBalances={privacyHidden}` on Sankey and AI brief cards).
- **Phase 2 Automated Tests (`src/lib/phase2-interactions.test.tsx`):** Covered `useRememberedFilter` persistence & validation, Privacy Eye masking, `SwipeRow` Edit/Duplicate/Delete, `cmdk` palette actions & NL confirm, `QuickAddSheet` 2-tap expense entry, and 1-tap `Quotation → Agreement → Invoice → Delivery note` conversion.

### Files Touched

- `src/lib/ui-store.ts`
- `src/lib/phase2-interactions.test.tsx` _(new)_
- `src/components/rv/RowMenu.tsx`
- `src/components/rv/SwipeRow.tsx`
- `src/components/rv/FinanceIcons.tsx`
- `src/components/rv/CommandPalette.tsx`
- `src/components/rv/FinanceVisuals.tsx`
- `src/components/rv/QuickAddSheet.tsx`
- `src/routes/index.tsx`
- `src/routes/personal.tsx`
- `src/routes/finance.tsx`
- `src/routes/studio.tsx`
- `src/routes/invoices.tsx`
- `src/routes/clients.tsx`
- `src/routes/projects.tsx`
- `src/routes/work.tsx`
- `src/routes/more.tsx`
- `docs/QA.md`
- `docs/PROGRESS.md`

### Tests Run

- `npx prettier --write` on all Phase 2 touched files — PASS
- `npm run typecheck` (`tsc --noEmit`) — PASS (`0` errors)
- `npx vitest run` — PASS (`27` files, `189` tests)
- `lint_applet` (`eslint .`) — PASS
- `compile_applet` (`vite build`) — PASS

### Known Issues

- Touch drag thresholds on `SwipeRow`, safe-area spacing, and visual density require physical iPhone 13 Safari testing on the deployed preview URL; jsdom tests verify button/action handlers cleanly.

### Next Phase

- **Phase 3 — AI layer:** `/api/ai` Gemini function calling (`createTransaction`, `createTask`, `createReminder`, `createInvoice`, `convertDocument`, `queryFinance`, `summarizeProject`, `draftClientMessage`) with confirm card before every write, structured Gemini vision receipt scanner with sanity checks (keeping Tesseract as offline fallback), daily brief, 30/60/90-day forecast, anomaly flags, and follow-up drafts.

---

## Phase 3 — AI Layer & Confirm Card Polish (2026-11-29)

### What Changed

- **`QuickAddSheet` & `AiConfirmCard` UX Polish (Screenshot Feedback):** Removed browser blue focus outlines on the Quick Add prompt bar, upgraded cramped 4-column confirm card controls to spacious `1→2` column responsive grids, replaced clipped native dropdowns with padded `appearance-none pr-8/pr-9` `<select>` controls paired with `<ChevronDown />` icons, refined date picker calendar indicators to prevent overlap, added inline interactive **Method** (`Debit` / `Credit`), **Category**, **Sub-category** (with automatic AI/rule-based grouping), and an **Expense ↔ Income** toggle directly on `AiConfirmCard` before saving.
- **`/api/ai` Gemini Function Calling & Natural-Language Doc Conversion (`server.ts`, `quick-add.ts`, `client.ts`, `types.ts`):** Upgraded `quick-add` mode to structured `@google/genai` function calling (`FunctionCallingConfigMode.ANY` + `QUICK_ADD_TOOL_DECLARATIONS` covering `createTransaction`, `createTask`, `createReminder`, `createInvoice`, `convertDocument`, `createCalendarEvent`) with `AiConfirmCard` confirmation before every write and full `Undo` rollback. Added natural-language `convert-doc` parsing (`"convert QUO-2026-002 to invoice"`, `"convert Somerset quote to agreement"`) and editable `AiConfirmCard` target-type controls.
- **`summarize_project` Tool & Ask DB Coverage (`tools.ts`, `server.ts`):** Added deterministic `summarize_project` read-only tool alongside `get_financial_summary`, `list_overdue_invoices`, `list_projects_health`, `list_upcoming_schedule`, `lookup_client_summary`, and `list_category_spending`, plus client draft generation (`draftClientMessage`), Daily Brief, Weekly Review, 30/60/90-day cash forecast, and anomaly flags.
- **Vision Receipt Scanner Verification (`receipt-scanner.ts`, `receipt-validation.ts`, `local-receipt-ai.ts`):** Verified structured Gemini Vision JSON schema, item-sum math checks, blurry-photo retake warning, offline Khmer/English Tesseract fallback, `":7"` vs `"17"` slip parsing, `$39.10` POS screen total, and Khmer receipt extraction.
- **Automated Tests (`src/ai/phase5-ai.test.ts`, `src/lib/subcategories.test.tsx`):** Added coverage for NL `convert-doc` + Undo, `summarize_project` tool + `askDataLocal` routing, `QUICK_ADD_TOOL_DECLARATIONS`, and direct `Expense ↔ Income` switching inside `AiConfirmCard`.

### Files Touched

- `src/ai/types.ts`
- `src/ai/tools.ts`
- `src/ai/quick-add.ts`
- `src/ai/client.ts`
- `src/ai/server.ts`
- `src/components/rv/AiConfirmCard.tsx`
- `src/components/rv/QuickAddSheet.tsx`
- `src/ai/phase5-ai.test.ts`
- `src/lib/subcategories.test.tsx`
- `docs/QA.md`
- `docs/PROGRESS.md`

### Tests Run

- `npx prettier --write` on all touched files — PASS
- `npm run typecheck` (`tsc --noEmit`) — PASS (`0` errors)
- `npx vitest run` — PASS (`28` files, `195` tests)
- `lint_applet` (`eslint .`) — PASS (`0` errors)
- `compile_applet` (`vite build`) — PASS

### Known Issues

- Live `/api/ai` and Gemini Vision receipt scanning require server-side `GEMINI_API_KEY` (or `GOOGLE_GENERATIVE_AI_API_KEY`) configured in deployment environment variables; offline local parsers and Tesseract fallback remain active when unconfigured or offline.
- Physical iPhone 13 Safari visual density check on the updated `AiConfirmCard` dropdowns/date pickers awaits verification against the live preview URL.

### Next Phase

- **Phase 4 — Money and payments:** Studio vs Personal separation polish, monthly categories, recurring entries, saving goals, forecast chart, Bakong KHQR on invoices (generate, deeplink, payment check by MD5 in sandbox first), and auto-creating ledger entries when a payment is received.

---

## Phase 4 — Money, Payments, Bakong KHQR & UX/Runtime Cleanup (2026-11-30)

### What Changed

- **Dev Client Entry Runtime Fix (`src/client.tsx`):** Added explicit TanStack Start client hydration entry matching `@tanstack/react-start/dist/plugin/default-entry/client.tsx` to eliminate the `Uncaught TypeError: Failed to fetch dynamically imported module` failure in dev/preview.
- **UX / AI-Slop Refinements:**
  - `Shell.tsx`: Removed duplicate top-bar `Sparkles` "AI" shortcut (Search `⌘K` opens Command Palette) and polished desktop active sidebar state (`bg-primary/12 font-semibold text-primary`).
  - `CaseStudyBuilder.tsx`: Replaced heavy left accent stripe (`border-l-4`) on testimonials with hairline border + clean quotation mark.
  - `CentralAiBrief.tsx` & `styles.css`: Flattened nested stacked bordered boxes in Brief tab into clean hairline dividers; swapped remaining decorative `Sparkles` icons in `index.tsx` and `CentralAiBrief.tsx` for semantic icons (`Layers3`, `ImageIcon`, `ArrowRight`); aligned font stack (`DM Sans`, `Plus Jakarta Sans`, `Noto Sans Khmer`).
  - `index.tsx` & `invoices.$id.tsx`: Flattened Today's compact calendar strip into a clean hairline container and removed the duplicate `Quick Bottom Function Bar` from invoice detail pages.
- **Auto-Created Payment Ledger & Zero Double-Counting (`store.ts`, `schemas.ts`, `db.ts`, `migration.ts`, `finance-engine.ts`, `money-flow.ts`, `ai-central-engine.ts`, `brief-and-suggestions.ts`, route feeds):**
  - `recordPayment` now auto-creates/upserts a linked `StudioIncome` ledger row (`sinc-pay-{id}` with `linkedPaymentId`, `invoiceId`), while `deletePayment` / `restorePayment` atomically clean up or restore both.
  - Exported `isLinkedPaymentStudioIncome` and filtered linked payment ledger rows across every financial aggregator (`store.ts`, `finance-engine.ts`, `money-flow.ts`, `ai-central-engine.ts`, `brief-and-suggestions.ts`) and combined/activity UI feeds (`index.tsx`, `finance.tsx`, `personal.tsx`, `studio.tsx`) so invoice collections are never double-counted.
- **Recurring Schedules & D3 Forecast Chart (`schemas.ts`, `db.ts`, `migration.ts`, `store.ts`, `finance-engine.ts`, `FinanceAnalyticsPanel.tsx`):**
  - Added `RecurringEntry` (`recurringEntries` store in Dexie v3 non-destructive upgrade + normalized v8 JSON/cloud migration), schedule cadence helpers (`advanceRecurrenceDate`, `dueRecurringEntries`, `postRecurringEntry`), forecast integration in `buildThreeMonthCashForecast`, an interactive D3 3-Month Cash Forecast bar chart (`TrendChartCanvas`), and full Recurring Schedule CRUD + Due alerts + one-tap Post with Undo inside `FinanceAnalyticsPanel.tsx`.
- **Bakong KHQR MD5, Deeplink & Sandbox Check (`khqr.ts`, `bakong-server.ts`, `server.ts`, `KHQRCard.tsx`, `invoices.$id.tsx`, `.env.example`):**
  - Added pure-TS RFC 1321 `md5Hex`, `khqrMd5`, and `buildBakongDeeplink` in `src/lib/khqr.ts`.
  - Created server-only `/api/bakong` (`src/lib/bakong-server.ts` + `src/server.ts`) supporting sandbox-first (`BAKONG_SANDBOX="true"`, `sit-api-bakong.nbc.gov.kh`) `checkByMd5` verification and `generateDeeplink` with Origin checks, rate limiting, and Zod validation.
  - Wired `KHQRCard` & `BakongPayActions` onto invoice detail views so verified sandbox payments auto-record `Payment` + linked `StudioIncome` ledger entries with Undo toast.

### Files Touched

- `src/client.tsx` _(new)_
- `src/lib/bakong-server.ts` _(new)_
- `src/lib/phase4.test.ts` _(new)_
- `src/components/rv/Shell.tsx`
- `src/components/rv/CaseStudyBuilder.tsx`
- `src/components/rv/CentralAiBrief.tsx`
- `src/components/rv/KHQRCard.tsx`
- `src/components/rv/FinanceAnalyticsPanel.tsx`
- `src/lib/schemas.ts`
- `src/lib/db.ts`
- `src/lib/store.ts`
- `src/lib/migration.ts`
- `src/lib/finance-engine.ts`
- `src/lib/money-flow.ts`
- `src/lib/ai-central-engine.ts`
- `src/lib/khqr.ts`
- `src/lib/repository.test.ts`
- `src/ai/brief-and-suggestions.ts`
- `src/server.ts`
- `src/styles.css`
- `src/routes/index.tsx`
- `src/routes/finance.tsx`
- `src/routes/personal.tsx`
- `src/routes/studio.tsx`
- `src/routes/invoices.$id.tsx`
- `.env.example`
- `docs/PROGRESS.md`
- `docs/QA.md`

### Tests Run

- `npx prettier --write` on touched files — PASS
- `npx tsc --noEmit` — PASS (`0` errors)
- `npx vitest run` — PASS (`29` test files, `200` tests)
- `compile_applet` + `lint_applet` — Verified at turn end
- Security & hygiene grep (`VITE_*`, `window.alert/open/confirm`, `recharts`, `border-l-4`, `.patch`) — PASS

### Known Issues

- Live Bakong sandbox/production `checkByMd5` API verification requires `BAKONG_API_TOKEN` configured in server environment secrets (sandbox mode defaults to `sit-api-bakong.nbc.gov.kh`; unconfigured returns sanitized `503`).
- Physical iPhone 13 Safari visual/touch pass awaits user verification on the restarted preview URL.

### Next Phase

- **Phase 5 — Calendar and reminders:** Reminders with pop-up N days before (car ODO mileage, birthdays, special days), bundled editable Cambodian holiday JSON, mobile agenda view, drag to reschedule, ICS feed, and optional Telegram bot / Web Push notifications.

---

## Phase 5 — Calendar, Reminders, Editable Cambodia Holidays, ICS & Push Briefs (2026-12-01)

### What Changed

- **Bundled Editable Cambodia Holidays (`src/data/kh-holidays.json`, `kh-holidays.ts`, `HolidayEditorModal.tsx`, `schemas.ts`, `store.ts`):**
  - Bundled fixed and movable Cambodia holidays (`2025–2028`) into typed `kh-holidays.json` with Khmer titles, descriptions, leap-day (`02-29` → `02-28`) handling, lunar ថ្ងៃសីល phases, and persisted `settings.holidayOverrides` (`hiddenIds` + `custom` overrides supporting `repeatYearly`).
  - Built `HolidayEditorModal.tsx` supporting adding/editing/hiding/unhiding holidays, resetting to bundled defaults, and JSON import/export with validation and Undo toasts.
  - Wired `holidayOverrides` through `DashboardCalendar.tsx`, `WorkTasksCalendar.tsx`, `calendar.tsx`, and `ics.ts`.
- **N-Day Advance Reminders, Overdue Alerts, Car ODO Service & Deduplicated Pop-ups (`reminders.ts`, `NotificationManager.tsx`, `DashboardCalendar.tsx`, `calendar.tsx`):**
  - Added overdue severity (`Xd late`), snooze (`+1d` via `snoozeReminder` / `snoozeCalendarEvent`), Car ODO `Service Done` advance (`recordCarOdoService`), dismiss + Undo, and window deduplication in `NotificationManager.tsx` (removing duplicate toast firing in `DashboardCalendar.tsx`).
- **Unified Drag-to-Reschedule & Mobile Agenda Ergonomics (`calendar-reschedule.ts`, `DashboardCalendar.tsx`, `calendar.tsx`):**
  - Extracted shared `applyCalendarReschedule` / `revertCalendarReschedule` supporting drag/resize and mobile long-press / `<CalendarClock>` BottomSheet across all 6 entity kinds (`work`, `studio`, `event`, `reminder`, `invoice`, `follow-up`) with full Undo restoration.
  - Persisted calendar view selection via `useRememberedFilter("cal.viewMode")` and enforced `>=44px` mobile touch targets across calendar controls and header quick actions.
- **RFC 5545 ICS Feed & Export (`ics.ts`, `ics-endpoint.ts`, `api/calendar.ics.ts`):**
  - Added UTF-8-safe 75-octet Khmer line folding (`foldIcsLine`), `VALARM` reminder triggers, `holidayOverrides` support, dynamic `X-WR-CALNAME` honoring `?sel=0`, and `/api/calendar.ics` (`GET`/`HEAD`, `405` on unsupported methods).
- **Web Push (RFC 8291 + VAPID ES256), Service Worker & Daily Brief Dispatch (`web-push-server.ts`, `api/web-push.ts`, `notifications.ts`, `public/sw.js`, `settings.tsx`, `CentralAiBrief.tsx`, `calendar.tsx`):**
  - Implemented pure Web Crypto `aes128gcm` payload encryption and P-256 ECDSA VAPID JWT signing in `web-push-server.ts` + `/api/web-push` with SSRF endpoint validation, origin checks, and rate limiting.
  - Added `dailyBriefWebPush` / `dailyBriefTelegram` toggles, `dailyBriefTime`, and server status badges in `settings.tsx`, plus 1-tap `Push Brief` and `Telegram` dispatch buttons in `calendar.tsx` and `CentralAiBrief.tsx`.
- **Dev Server `/api/*` Routing & Date-Boundary Stability (`vite.config.ts`, `phase4.test.ts`):**
  - Added serve-only Vite middleware (`devApiRoutesPlugin`) dispatching `/api/*` requests directly to `src/server.ts` so extensionless `api/*.ts` endpoints execute as real API handlers during `vite dev` preview instead of returning transformed ESM source.
  - Updated `phase4.test.ts` `buildMoneyFlowData` assertion to pass explicit `"2026-11"` (`YYYY-MM`) so assertions stay deterministic across calendar month rollovers.

### Files Touched

- `src/data/kh-holidays.json` _(new)_
- `src/lib/calendar-reschedule.ts` _(new)_
- `src/lib/ics-endpoint.ts` _(new)_
- `src/lib/web-push-server.ts` _(new)_
- `src/lib/phase5.test.ts` _(new)_
- `api/calendar.ics.ts` _(new)_
- `api/web-push.ts` _(new)_
- `src/components/rv/HolidayEditorModal.tsx` _(new)_
- `src/lib/schemas.ts`
- `src/lib/store.ts`
- `src/lib/kh-holidays.ts`
- `src/lib/reminders.ts`
- `src/lib/calendar-derived.ts`
- `src/lib/ics.ts`
- `src/lib/notifications.ts`
- `src/lib/phase4.test.ts`
- `src/components/rv/NotificationManager.tsx`
- `src/components/rv/DashboardCalendar.tsx`
- `src/components/rv/WorkTasksCalendar.tsx`
- `src/components/rv/CentralAiBrief.tsx`
- `src/routes/calendar.tsx`
- `src/routes/settings.tsx`
- `src/server.ts`
- `vite.config.ts`
- `public/sw.js`
- `.env.example`
- `docs/PROGRESS.md`
- `docs/QA.md`

### Tests Run

- `npx prettier --write` on all touched files — PASS
- `npx tsc --noEmit` — PASS (`0` errors)
- `lint_applet` (`eslint .`) — PASS (`0` errors)
- `npx vitest run` — PASS (`30` test files, `210` tests)
- `compile_applet` (`vite build`) — PASS (`0` secrets in `.output/public`)
- Live dev server HTTP smoke check (`/`, `/calendar`, `/settings`, `/api/calendar.ics`, `/api/telegram-notify`, `/api/web-push`) — PASS (all HTTP `200`)

### Known Issues

- Live Telegram and Web Push delivery require setting `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `VAPID_PUBLIC_KEY`, and `VAPID_PRIVATE_KEY` in server environment variables; when unset, endpoints safely return `configured: false` / `503`.
- Scheduled background delivery of Daily Briefs while the browser is completely closed requires an external cron trigger (e.g. Vercel Cron) calling a configured server push/Telegram job; in-app notifications & manual 1-tap `Push Brief` / `Telegram` triggers work immediately.
- Physical iPhone 13 Safari mobile agenda, drag-to-reschedule touch feel, `.ics` import, and Home Screen PWA push prompt await device verification against the live preview URL.

### Next Phase

- **Phase 6 — Performance and polish:** Route-level code splitting, lazy-loading calendar/charts/OCR/PDF chunks, virtualized long lists, upload image compression, PWA install prompt polish, mobile Lighthouse targets (`LCP < 2.5s`, `INP < 200ms`, `CLS < 0.1`), empty/error states, accessibility pass, and final full QA run.
