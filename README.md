# RothVan Studio Ledger

Personal and studio operations ledger for **RothVan Design** (Phnom Penh, Cambodia). Manages clients, services, quotations, design agreements, invoices (including KHQR & print/PDF), delivery notes, project schedules, full-time design work tasks, personal & studio dual-currency (USD + zero-decimal KHR) cash flow, unified calendar & `.ics` sync, AI quick-add/briefing, and Scanner v2 receipt OCR.

**Production URL:** `https://rvd-studio-system.vercel.app/`

## Tech Stack

- **Framework:** React 19, TypeScript (strict), TanStack Start + TanStack Router (file-based routing), Vite 8 + Nitro
- **Storage & State:** Dexie v2 (IndexedDB + offline `syncQueue`) + Zod validation + versioned schema migrations (`src/lib/db.ts`, `schemas.ts`, `migration.ts`, `repository.ts`), Supabase (Auth, Postgres with RLS, private Storage behind `/api/supabase` + `supabase-adapter.ts`), IndexedDB binary attachments (`media-store.ts`), TanStack Query (`ledger-queries.ts`), Zustand (`ui-store.ts`)
- **Styling & Motion:** Tailwind CSS v4 (`@import "tailwindcss";`, Noto Sans Khmer, safe-area mobile viewport support), Motion (`LazyMotion` + `prefers-reduced-motion`), Sonner Undo toasts
- **Visualizations & Interaction:** Lazy-loaded D3 charts (`D3Primitives`, `D3MoneyFlowChart`, `MoneyFlowSankey`), FullCalendar, `@dnd-kit`, Bakong KHQR payload generation (`khqr.ts`)
- **OCR & AI:**
  - **Scanner v2 (`/api/scan-receipt`):** Canvas pre-process (grayscale, contrast, deskew, resize) -> server-side Gemini Vision structured JSON -> lazy on-device `tesseract.js` (`eng` + `khm` in `/public/tessdata/`) fallback -> delimiter & math validation (`:7` / POS `$39.10` / Khmer / blurry retake guard) -> side-by-side confirm screen
  - **AI Layer (`/api/ai` + `src/ai/`):** Natural-language quick add (`<AiConfirmCard />`), read-only query tools, daily brief + weekly review, smart suggestions, and document draft assistant
- **Calendar, PWA & Alerts:** Derived Calendar view (`src/lib/calendar-derived.ts`) unifying tasks, project milestones, invoice due dates, reminders & Cambodia holidays + ODO maintenance reminders + RFC 5545 `/api/calendar.ics` subscription, offline PWA (`sw.js` + `manifest.json`), in-app & Web Push notifications, and optional server-side Telegram bot alerts (`/api/telegram-notify`)
- **Testing & Quality:** Vitest + Testing Library + `fake-indexeddb`, ESLint, Prettier, TypeScript (`tsc --noEmit`)

## Local Setup

Use **Bun** (canonical lockfile: `bun.lock`, matching `.github/workflows/ci.yml`).

```sh
bun install
cp .env.example .env
bun run dev
```

Open `http://localhost:3000`.

## Environment Variables

See `.env.example` for exact defaults. All secrets stay server-side (never prefix with `VITE_`).

| Variable                    | Required           | Used In                                                                 | Purpose                                                                                                                                        |
| --------------------------- | ------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `GEMINI_API_KEY`            | Yes (for cloud AI) | `api/scan-receipt.ts`, `api/ai.ts`, `src/ai/server.ts`, `src/server.ts` | Server-side Gemini Vision receipt OCR and `/api/ai` assistant (`GOOGLE_GENERATIVE_AI_API_KEY` also accepted). Offline OCR/NL works without it. |
| `APP_URL`                   | Recommended        | `src/lib/receipt-scanner.ts`, `api/ai.ts`, `api/supabase.ts`            | Canonical deployment origin allowed by API origin/CORS checks.                                                                                 |
| `SCAN_API_TOKEN`            | Optional           | `src/lib/receipt-scanner.ts`, `api/scan-receipt.ts`                     | Shared `x-scan-token` / Bearer secret to restrict `POST /api/scan-receipt`.                                                                    |
| `TELEGRAM_BOT_TOKEN`        | Optional           | `api/telegram-notify.ts`, `src/lib/telegram-notify.ts`                  | Telegram Bot API token for server-side due reminder/ODO alert delivery.                                                                        |
| `TELEGRAM_CHAT_ID`          | Optional           | `api/telegram-notify.ts`, `src/lib/telegram-notify.ts`                  | Default Telegram chat/channel ID (can also be overridden in Settings).                                                                         |
| `SUPABASE_URL`              | Optional           | `api/supabase.ts`, `src/lib/supabase-server.ts`                         | Supabase project URL for cloud auth, RLS Postgres snapshot sync, and private storage. App works 100% offline in Dexie without it.              |
| `SUPABASE_ANON_KEY`         | Optional           | `api/supabase.ts`, `src/lib/supabase-server.ts`                         | Server-side Supabase anon key paired with verified user Bearer JWTs (`auth.uid() = user_id` RLS enforced).                                     |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional           | Server maintenance routes only                                          | Optional admin key; never exposed to browser code or used for standard user CRUD.                                                              |
| `SUPABASE_STORAGE_BUCKET`   | Optional           | `api/supabase.ts`, `src/lib/supabase-server.ts`                         | Private Supabase Storage bucket for attachments (defaults to `rothvan-attachments`).                                                           |

## Scripts

| Command             | Description                                                 |
| ------------------- | ----------------------------------------------------------- |
| `bun run dev`       | Start Vite dev server on `0.0.0.0:3000`                     |
| `bun run build`     | Build production client + Nitro server output in `.output/` |
| `bun run typecheck` | Run TypeScript type checking (`tsc --noEmit`)               |
| `bun run lint`      | Run ESLint across repository                                |
| `bun run test`      | Run Vitest unit & E2E test suite (`vitest run`)             |
| `bun run format`    | Format codebase with Prettier                               |

## Deployment (Vercel)

1. Deployed to **Vercel** using the serverless functions under `api/` (`scan-receipt.ts`, `ai.ts`, `calendar.ics.ts`, `telegram-notify.ts`, `supabase.ts`) and static/SSR build from `bun run build`.
2. Configure `GEMINI_API_KEY` and `APP_URL` (plus optional `SCAN_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_STORAGE_BUCKET`) in Vercel Project Environment Variables.
3. If enabling Cloud Sync, apply `supabase/migrations/20261128_0001_rothvan_ledger.sql` in the Supabase SQL editor so all tables, RLS policies, and the `rothvan-attachments` private bucket exist.
4. Uncompressed Tesseract language models (`eng.traineddata`, `khm.traineddata`) live in `public/tessdata/` and are served statically at `/tessdata/*` — only fetched when the user opens the Receipt Scanner (`gzip: false`).
5. Note: `@lovable.dev/vite-tanstack-config` runs Nitro with Cloudflare as a build-time default target, which writes `.wrangler/` on `vite build`; `.wrangler/` is gitignored because production hosting is Vercel.

## Folder Map

```text
api/
  ai.ts                  Serverless Gemini AI assistant endpoint
  calendar.ics.ts        RFC 5545 .ics calendar feed generator
  scan-receipt.ts        Vercel serverless endpoint for Gemini receipt scanning
  supabase.ts            Serverless Supabase Auth, Postgres RLS & Storage proxy
  telegram-notify.ts     Serverless Telegram reminder alert relay
supabase/
  migrations/            Versioned Postgres schema + Row-Level Security + storage bucket policies
public/
  tessdata/              Lazy-loaded OCR traineddata (eng.traineddata, khm.traineddata)
  manifest.json, sw.js   PWA manifest, icons, and offline service worker
src/
  ai/                    NL quick-add, read-only DB query tools, daily/weekly briefs, suggestions, drafts
  routes/                TanStack Start routes (/, /calendar, /finance, /projects, /more, /studio, /personal, /clients, /services, /invoices, /invoices/$id, /print/$id, /work, /settings)
  components/rv/         Studio UI, lazy D3 charts, unified calendar, drawers, Scanner v2, AI confirm card, PDF/KHQR docs
  components/ui/         UI primitives (Select, Sonner toaster)
  lib/                   Dexie v2 DB, syncQueue, Zod schemas, versioned migrations, repository, Supabase adapter, derived calendar selector, finance/money math, KHQR
  test/                  Test setup (`fake-indexeddb`), routing checks, Phase 8 Top-10 & edge-case E2E suite
  server.ts              Nitro/TanStack Start SSR & API entry
```
