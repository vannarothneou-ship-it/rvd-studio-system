# Changelog

All notable milestone phases for **RothVan Studio Ledger** (`rvd-studio-system`).

## Phase 8 — QA Hardening (2026-11-28)

- **End-to-End & Edge-Case Suite (`src/test/qa-hardening.e2e.test.tsx`):** Automated coverage for Top 10 workflows (expense add + Undo, Scanner v2 receipts, NL task confirm card, quotation → invoice conversion, partial/full payment + Undo, strict scope switching, Dexie IndexedDB backup/restore, calendar/holiday/`.ics` export, car ODO reminder alerts, privacy eye masking) plus empty DB states, 140+ character strings, Khmer Unicode folding, zero-decimal KHR rounding, offline writes, and `320px` / `844×390` landscape / `1440px` desktop checks.
- **No-Decimal KHR & Precision Fixes:** Rounded KHR amounts inside `serviceItem()` and cross-currency USD→KHR `recordPayment()` in `src/lib/store.ts`, plus the `Full balance` quick-fill button in `src/routes/invoices.$id.tsx`.
- **Persistence Sink Resilience:** Attached Dexie persistence sink idempotently on `ledgerRepository.saveSnapshot()` as well as `initialize()` in `src/lib/repository.ts`.
- **Mobile `320px` / Landscape / iOS Focus-Zoom Fixes:** Upgraded remaining sub-`16px` mobile `<input>`, `<select>`, and `<textarea>` fields (`text-base sm:text-*`) across `QuickTxDrawer`, `ReceiptScanner`, `DashboardCalendar`, `FinanceVisuals`, `PortfolioShowcase`, and `CaseStudyBuilder`; tightened `Shell` mobile header/nav spacing for `320px` screens; bounded `CommandPalette` modal height for mobile landscape (`390px` tall); constrained `OfflineIndicator` banner width.
- **Documentation:** Updated `README.md`, updated `AUDIT.md` with post-Phase 8 resolution status, and added `CHANGELOG.md`.

## Phase 7 — Motion, Performance, PWA & Notifications

- Added `LazyMotion` feature loading, `MotionPrimitives`, `Skeletons`, and `prefers-reduced-motion` support.
- Deferred heavy modules (D3 visuals, Tesseract OCR, PDF/print, AI module) via dynamic imports and lazy chunks; debounced search filters and reduced mobile backdrop-blur pressure during active scroll (`src/lib/scroll.ts`).
- Enhanced PWA support (`manifest.json`, `sw.js`, `PWAInstallButton`, `OfflineIndicator`, `SWUpdatePrompt`, iOS Add-to-Home-Screen push notification onboarding hint).
- Added unified notification collector (`src/lib/notifications.ts`), `NotificationManager`, and server-side Telegram reminder relay (`api/telegram-notify.ts`, `src/lib/telegram-notify.ts`).

## Phase 6 — Scanner v2 (Receipts, Slips, POS Screens)

- Added client image pre-processing (grayscale, contrast, deskew, resize) and sharpness blur detection (`src/lib/receipt-validation.ts`).
- Enforced strict structured extraction pipeline: Gemini Vision JSON schema primary (`api/scan-receipt.ts`) -> lazy offline `tesseract.js` (`eng` + `khm`) fallback (`src/lib/local-receipt-ai.ts`).
- Added deterministic validation (`validateScannedReceipt`) handling `:7` colon/comma decimal slips, `$39.10` POS screen totals, Khmer receipts, math verification, and mandatory side-by-side confirm review before transaction save (`src/lib/scanner-v2.test.ts`).

## Phase 5 — AI Layer

- Built `src/ai/` module and serverless `api/ai.ts` endpoint (with offline local fallback) for natural-language quick add (`<AiConfirmCard />`), read-only DB query tools (`src/ai/tools.ts`), daily brief + weekly review (`src/ai/brief-and-suggestions.ts`), smart suggestions, and document draft assistance.
- Integrated discreet AI affordances in header/Command Palette/inline suggestion chips (`src/ai/phase5-ai.test.ts`).

## Phase 4 — Projects, Clients & Documents Workflow

- Implemented click-budget optimizations, unified Documents Hub filtering, one-tap document conversions carrying line items/client/discount/notes, inline editing, IndexedDB binary attachment notes, Service picker, rate privacy eye toggle, print/PDF + Web Share summary (`src/lib/doc-share.ts`), Bakong KHQR payload generation (`src/lib/khqr.ts`), and swipe payment recording (`src/lib/click-budget-flows.test.ts`).

## Phase 3 — Finance Engine

- Built pure deterministic `src/lib/finance-engine.ts` with integer minor-unit USD/KHR math (`src/lib/money.ts`), strict `Personal` vs `Studio` vs `Combined` scope isolation, account balances, inter-account transfers, category budgets, goals, lazy D3 charts (Pie / Bar / Line toggle, touch-safe), receivables ageing, project profitability, client concentration flag, runway metrics, recurring expense detection, set-aside %, and transparent 3-month cash forecast.

## Phase 2 — Today & Unified Calendar

- Built streamlined Today view (`src/routes/index.tsx`) and unified Calendar (`/calendar`, `DashboardCalendar.tsx`) consolidating work tasks, project milestones, invoice due dates, recurring birthdays/custom events, Cambodia holiday layer (`src/lib/kh-holidays.ts`), and ODO car service reminders (`src/lib/reminders.ts`).
- Added RFC 5545 `.ics` export & `/api/calendar.ics` subscription feed (`src/lib/ics.ts`) with `RRULE` and `VALARM` pop-up reminders.

## Phase 1 — Foundation, Dexie Storage & Navigation Consolidation

- Replaced raw `localStorage` primary persistence with Dexie IndexedDB (`src/lib/db.ts`), Zod schemas (`src/lib/schemas.ts`), idempotent legacy storage migration (`src/lib/migration.ts`), repository + backup/restore layer (`src/lib/repository.ts`), TanStack Query sync (`src/lib/ledger-queries.ts`), and Zustand UI state (`src/lib/ui-store.ts`).
- Consolidated top-level navigation to **Today**, **Calendar**, **Money**, **Projects**, and **More** (`/more`).

## Phase 0 — Initial Audit & Cleanup

- Completed initial mobile (`390×844`), persistence, bundle, and security audit (`AUDIT.md`).
- Moved Tesseract `eng`/`khm` traineddata into `/public/tessdata/`, removed legacy patch/dead files, verified zero exposed client secrets, and standardized `.env.example`.
