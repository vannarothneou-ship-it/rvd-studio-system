# RothVan Studio Ledger

Personal and studio operations ledger for **RothVan Design** (Phnom Penh, Cambodia). Manages clients, services, quotations, design agreements, invoices (including KHQR & print/PDF), delivery notes, project schedules, full-time design work tasks, personal & studio dual-currency (USD + zero-decimal KHR) cash flow, unified calendar & `.ics` sync, AI quick-add/briefing, and Scanner v2 receipt OCR.

**Primary Hosting:** Cloudflare Workers (`wrangler.jsonc` -> `rothvan-studio`) with `STUDIO_SYNC_KV` / R2 auto-sync (`/api/cloud-sync`). *(Legacy Vercel endpoint stubs remain in `api/` only for backwards compatibility.)*

## Tech Stack

- **Framework:** React 19, TypeScript (strict), TanStack Start + TanStack Router (file-based routing), Vite 8 + Nitro (Cloudflare target)
- **Storage & State:** Dexie v2 (IndexedDB + offline `syncQueue`) + Zod validation + versioned schema migrations (`src/lib/db.ts`, `schemas.ts`, `migration.ts`, `repository.ts`), **Cloudflare KV / R2 zero-click auto-sync (`/api/cloud-sync` + `r2-sync-adapter.ts`)**, optional legacy Supabase fallback (`/api/supabase` + `supabase-adapter.ts`), IndexedDB binary attachments (`media-store.ts`), TanStack Query (`ledger-queries.ts`), Zustand (`ui-store.ts`)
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
| `OWNER_API_TOKEN`           | Recommended        | `src/lib/r2-sync-server.ts`, `src/lib/api-guard.ts`                     | Shared Studio Sync Passcode protecting `/api/cloud-sync`, Telegram, Web Push, and AI endpoints.                                               |
| `STUDIO_SYNC_KV`            | Cloudflare binding | `wrangler.jsonc`, `src/lib/r2-sync-server.ts`                           | Cloudflare Workers KV namespace binding for cross-device ledger sync.                                                                          |
| `GEMINI_API_KEY`            | Yes (for cloud AI) | `src/ai/server.ts`, `src/lib/receipt-scanner.ts`, `src/server.ts`       | Server-side Gemini Vision receipt OCR and `/api/ai` assistant (`GOOGLE_GENERATIVE_AI_API_KEY` also accepted). Offline OCR/NL works without it. |
| `APP_URL`                   | Recommended        | `src/lib/api-guard.ts`                                                  | Canonical deployment origin allowed by API origin/CORS checks.                                                                                 |
| `SCAN_API_TOKEN`            | Optional           | `src/lib/receipt-scanner.ts`                                            | Optional token fallback for `POST /api/scan-receipt` (uses `OWNER_API_TOKEN` if unset).                                                       |
| `TELEGRAM_BOT_TOKEN`        | Optional           | `src/lib/telegram-notify.ts`                                            | Telegram Bot API token for server-side due reminder/ODO alert delivery.                                                                        |
| `TELEGRAM_CHAT_ID`          | Optional           | `src/lib/telegram-notify.ts`                                            | Default Telegram chat/channel ID (can also be overridden in Settings).                                                                         |
| `SUPABASE_URL` / `ANON_KEY` | Optional legacy    | `src/lib/supabase-server.ts`                                            | Optional legacy Postgres/Auth cloud sync fallback if not using Cloudflare KV/R2 sync.                                                          |

## Scripts

| Command             | Description                                                 |
| ------------------- | ----------------------------------------------------------- |
| `bun run dev`       | Start Vite dev server on `0.0.0.0:3000`                     |
| `bun run build`     | Build production client + Cloudflare Workers output in `.output/` |
| `bun run deploy:cf` | Build and deploy to Cloudflare Workers (`npx wrangler deploy`) |
| `bun run typecheck` | Run TypeScript type checking (`tsc --noEmit`)               |
| `bun run lint`      | Run ESLint across repository                                |
| `bun run test`      | Run Vitest unit & E2E test suite (`vitest run`)             |
| `bun run format`    | Format codebase with Prettier                               |

## Deployment (Cloudflare Workers)

1. Deployed to **Cloudflare Workers** via `wrangler.jsonc` (`name: "rothvan-studio"`) with `src/server.ts` handling all `/api/*` routes (`/api/cloud-sync`, `/api/ai`, `/api/scan-receipt`, `/api/bakong`, `/api/telegram-notify`, `/api/web-push`, `/api/calendar.ics`, etc.) and Nitro serving SSR + static assets.
2. Bind `STUDIO_SYNC_KV` (in `wrangler.jsonc`) and set Worker secrets (`OWNER_API_TOKEN`, plus optional `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `APP_URL`) via `npx wrangler secret put <KEY>` or the Cloudflare Dashboard.
3. Deploy updates with `bun run deploy:cf`.
4. **Regional access (`workers.dev`):** Some mobile carriers and ISPs block or throttle `*.workers.dev` domains. Attach a **Custom Domain** under Cloudflare Dashboard → Workers & Pages → `rothvan-studio` → Settings → Domains & Routes for reliable access everywhere.
5. Uncompressed Tesseract language models (`eng.traineddata`, `khm.traineddata`) live in `public/tessdata/` and are served statically at `/tessdata/*` — only fetched when the user opens the Receipt Scanner.

## Folder Map

```text
api/
  ai.ts, supabase.ts...  Legacy Vercel serverless shims (Cloudflare uses src/server.ts directly)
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
