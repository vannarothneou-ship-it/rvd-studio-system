# RothVan Studio Ledger — QA Checklist & Section 8 Verification Script

This document tracks the repeatable **Section 8 QA Script** executed at the end of every phase.

---

## Section 8 — Phase-End QA Script

Run these checks locally before declaring any phase complete:

```sh
bun run typecheck
bun run lint
bun run test
bun run build
```

Plus static hygiene & bundle safety scans:

1. **Zero secrets / client env leaks:** `grep -rnE "AIzaSy|GEMINI_API_KEY|TELEGRAM_BOT_TOKEN|SCAN_API_TOKEN" .output/public` (must show zero secrets) and `grep -rnE "VITE_.*(SECRET|TOKEN|KEY|PASSWORD)|window\.(alert|open|confirm)\b" src api public`.
2. **Chart engine uniformity:** `grep -rnE "recharts" src api package.json` (must return 0 matches; D3 is the single chart engine).
3. **Mobile input zoom guard:** Verify `.field` `@media (max-width: 639px) { font-size: 1rem; }` in `src/styles.css` and ensure no `<input>`/`<select>`/`<textarea>` overrides it with unprefixed `text-xs` or `text-sm`.
4. **Dependency hygiene:** `fake-indexeddb` lives strictly under `devDependencies`, canonical lockfile is `bun.lock`, zero root `.patch` files, Tesseract `.traineddata` resides in `public/tessdata/` and loads lazily on demand.

---

## Phase 0 QA Record (2026-11-28)

| Check                                                   | Status                                      | Evidence                                                                                                                                                                                                                                                                                    |
| :------------------------------------------------------ | :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck (`tsc --noEmit`)                              | **PASS**                                    | `npm run typecheck` exited 0 (`0` errors).                                                                                                                                                                                                                                                  |
| ESLint (`eslint .`)                                     | **PASS**                                    | `0` errors (`30` pre-existing `react-refresh/only-export-components` warnings).                                                                                                                                                                                                             |
| Unit & E2E Tests (`vitest run`)                         | **PASS**                                    | `24` test files, `174` tests passed (incl. `src/test/qa-hardening.e2e.test.tsx`, `src/lib/local-receipt-ai.test.ts`, `src/lib/scanner-v2.test.ts`, `src/lib/click-budget-flows.test.ts`).                                                                                                   |
| Production Build (`vite build`)                         | **PASS**                                    | Client + Nitro SSR build succeeded cleanly without `recharts` chunks (`BarChart-*.js` 735 KB eliminated).                                                                                                                                                                                   |
| Root `.patch` cleanup                                   | **PASS**                                    | Zero `*.patch` files in workspace root.                                                                                                                                                                                                                                                     |
| Single package manager                                  | **PASS**                                    | Single lockfile `bun.lock` matching CI workflow.                                                                                                                                                                                                                                            |
| `fake-indexeddb` in `devDependencies`                   | **PASS**                                    | Moved from `dependencies` to `devDependencies` in `package.json`.                                                                                                                                                                                                                           |
| Tesseract `traineddata` lazy-loaded in `public/`        | **PASS**                                    | `public/tessdata/eng.traineddata` + `khm.traineddata` loaded lazily only inside `ReceiptScanner`.                                                                                                                                                                                           |
| Single Chart Library (D3 only) & iOS touch safety       | **PASS (Automated) / Device Check Pending** | Migrated `Charts.tsx`, `FinanceVisuals.tsx`, and `PortfolioShowcase.tsx` from `recharts` to touch-tap `D3Primitives.tsx` (`data-no-swipe`, dismissible tap tooltips, 44px mobile category/card toggles). Removed `recharts` from `package.json`. Physical iPhone 13 Safari testing pending. |
| Mobile `390×844` / `320px` / landscape / reduced-motion | **PASS (Automated) / Device Check Pending** | Verified `<16px` input guard, `env(safe-area-inset-top/bottom)`, `prefers-reduced-motion`, and jsdom viewports; physical Safari verification pending.                                                                                                                                       |
| Zero secrets in repo & bundle                           | **PASS**                                    | Verified via grep on `src/`, `api/`, `public/`, and `.output/public/`.                                                                                                                                                                                                                      |

---

## Phase 1 QA Record (2026-11-28)

| Check                                             | Status                   | Evidence                                                                                                                                                                                                              |
| :------------------------------------------------ | :----------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck (`tsc --noEmit`)                        | **PASS**                 | Zero TypeScript errors across strict mode (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).                                                                                                                 |
| ESLint (`eslint .`)                               | **PASS**                 | `0` errors (`0` new warnings introduced).                                                                                                                                                                             |
| Unit & E2E Tests (`vitest run`)                   | **PASS**                 | All Phase 0 + Phase 1 tests pass (Dexie v1→v2 non-destructive upgrade, offline `syncQueue` retry/flush, versioned backup migrations, `/api/supabase` auth/origin/RLS/path sanitization, `buildDerivedCalendarItems`). |
| Production Build (`vite build`)                   | **PASS**                 | Client + Nitro SSR build passes cleanly with zero secrets in `.output/public`.                                                                                                                                        |
| Unified schema & non-destructive migration        | **PASS**                 | `PaymentRecord`, `AttachmentRecord`, `SyncQueueItem` added in `schemas.ts`; Dexie `version(2).upgrade(...)` backfills `payments` without wiping existing IndexedDB stores.                                            |
| Supabase RLS & zero client keys                   | **PASS**                 | Postgres RLS policies (`auth.uid() = user_id`) + private `rothvan-attachments` storage policies defined in `supabase/migrations/`; server-only env vars checked via grep (`ZERO_BUNDLE_SECRETS`).                     |
| Derived Calendar view                             | **PASS**                 | `buildDerivedCalendarItems` unifies tasks, project milestones, invoice due dates, reminders, events, and Cambodia holidays.                                                                                           |
| Live Supabase Cloud Round-Trip & iPhone 13 Safari | **Manual Check Pending** | Requires setting `SUPABASE_URL` + `SUPABASE_ANON_KEY` on Vercel/Supabase and applying `supabase/migrations/20261128_0001_rothvan_ledger.sql`.                                                                         |

---

## Phase 2 QA Record (2026-11-29)

| Check                                               | Status                   | Evidence                                                                                                                                                                                                                                   |
| :-------------------------------------------------- | :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck (`tsc --noEmit`)                          | **PASS**                 | `npm run typecheck` exited `0` under strict `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`.                                                                                                                                   |
| ESLint (`eslint .`)                                 | **PASS**                 | `lint_applet` ran cleanly with `0` errors across all Phase 2 routes & components.                                                                                                                                                          |
| Unit & Interaction Tests (`vitest run`)             | **PASS**                 | `27` test files, `189` tests passed (including `src/lib/phase2-interactions.test.tsx` + `src/lib/click-budget-flows.test.ts` + `src/test/qa-hardening.e2e.test.tsx`).                                                                      |
| Production Build (`vite build`)                     | **PASS**                 | `compile_applet` client + Nitro SSR build succeeded with zero client secret leaks in output bundle.                                                                                                                                        |
| Global Quick Add + `cmdk` Command Palette           | **PASS**                 | `CommandPalette` rebuilt on `cmdk` (`shouldFilter={false}`, `loop`), Enter-to-confirm NL quick add (`AiConfirmCard`), Quick Add trigger, Privacy Eye toggle, Scope switcher, and masked facts. Verified in `phase2-interactions.test.tsx`. |
| Swipe-to-delete (Undo) + Swipe-right Edit/Duplicate | **PASS**                 | `SwipeRow` supports dual right-swipe `Edit` + `Duplicate` (`136px` tray) & `RowMenu` `Duplicate`; wired with `showUndoToast` on Home feed, Personal/Studio/Combined ledgers, Documents, Projects, Work tasks, Clients, and Quick Notes.    |
| Inline editing & Recent 5–8 items show/hide         | **PASS**                 | Inline edit on Projects, Work tasks (`title`, `status`, `dueDate`/`completedDate`, `artworkCount`), and Quick Notes (`title`, `scope`, `body`); defaults capped at 6–8 items with show/hide toggles across primary routes.                 |
| Remembered filters across routes & reloads          | **PASS**                 | `useRememberedFilter` persists validated selections under `localStorage["rv-filters-v1"]` across all major views (`index`, `personal`, `finance`, `studio`, `invoices`, `clients`, `projects`, `work`).                                    |
| Eye-icon Privacy toggle (`privacyHidden`)           | **PASS**                 | `AnimatedNumber`, KPIs, Sankey/charts, drawers, and `CommandPalette` mask monetary figures (`••••`) while keeping counts visible; verified in unit tests.                                                                                  |
| 3-tap click budget                                  | **PASS**                 | Verified via automated flows (`phase2-interactions.test.tsx`, `click-budget-flows.test.ts`) for quick expense, NL parse+save, 1-tap doc conversion, privacy toggle, and scope switch.                                                      |
| Physical iPhone 13 Safari & touch swipe gestures    | **Device Check Pending** | Desktop/iOS touch swipe ergonomics implemented (`44px` touch targets, `text-base sm:text-xs` inputs, `data-no-swipe`), live device QA awaiting preview verification.                                                                       |

---

## Phase 3 QA Record (2026-11-29)

| Check                                               | Status                         | Evidence                                                                                                                                                                                                                                                                                      |
| :-------------------------------------------------- | :----------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck (`tsc --noEmit`)                          | **PASS**                       | `npx tsc --noEmit` exited `0` (`0` errors) across all Phase 3 AI modules, routes, and strict compiler checks.                                                                                                                                                                                 |
| ESLint (`eslint .`)                                 | **PASS**                       | `lint_applet` passed with `0` errors across all source and test files.                                                                                                                                                                                                                        |
| Unit & E2E Tests (`vitest run`)                     | **PASS**                       | `28` test files, `195` tests passed (incl. `src/ai/phase5-ai.test.ts`, `src/lib/subcategories.test.tsx`, `src/lib/scanner-v2.test.ts`, `src/lib/receipt-scanner.test.ts`, `src/components/rv/ReceiptScanner.test.tsx`).                                                                       |
| Production Build (`vite build`)                     | **PASS**                       | `compile_applet` client + Nitro SSR build succeeded cleanly with zero secrets in output bundles.                                                                                                                                                                                              |
| `/api/ai` Gemini Function Calling & Confirm Cards   | **PASS**                       | Server `quick-add` declares `createTransaction`, `createTask`, `createReminder`, `createInvoice`, `convertDocument`, `createCalendarEvent` via `FunctionCallingConfigMode.ANY`; all writes gate behind `AiConfirmCard` with Undo.                                                             |
| `AiConfirmCard` & `QuickAddSheet` Layout / Controls | **PASS**                       | Removed focus outline ring on Quick Add box; upgraded confirm card grid (`1→2` cols), `appearance-none` selects with chevron icons, non-overlapping date inputs, editable Method/Sub-category, and inline `Expense ↔ Income` toggle (`subcategories.test.tsx`).                               |
| Read-Only AI Tools, Briefs, Forecast & Drafts       | **PASS**                       | Verified deterministic `summarize_project`, `get_financial_summary`, `list_overdue_invoices`, `list_projects_health`, `list_upcoming_schedule`, `lookup_client_summary`, `list_category_spending`, Daily Brief, Weekly Review, 30/60/90-day scenario forecast, anomalies, and message drafts. |
| Smart Vision Scan + Offline Fallback                | **PASS**                       | Verified Gemini Vision JSON schema + item-sum checks + blur alert + offline Tesseract (`eng+khm`) fallback + `":7"` vs `"17"`, POS `$39.10`, and Khmer receipt fixtures (`scanner-v2.test.ts`, `receipt-scanner.test.ts`).                                                                    |
| Zero secrets in repo & bundle                       | **PASS**                       | Static grep across `src`, `api`, and `public` confirmed zero `VITE_*SECRET/KEY/TOKEN` exposure and zero inline API keys; `/api/ai` returns sanitized `503` when `GEMINI_API_KEY` is unset.                                                                                                    |
| Physical iPhone 13 Safari & Live Gemini Key         | **Device / Env Check Pending** | Live Gemini calls require `GEMINI_API_KEY` on server; iPhone 13 Safari visual/keyboard inspection of updated confirm card dropdowns awaiting preview check.                                                                                                                                   |
