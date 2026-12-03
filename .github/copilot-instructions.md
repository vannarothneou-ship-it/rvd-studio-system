# Copilot Instructions — RVD Studio System

## Project and stack

- This is the RothVan Design studio-management dashboard (clients, projects, studio/personal work, finance, invoices, reminders, calendar, and portfolio features).
- Use TypeScript and React 19. The app is built with Vite 8 and TanStack Start / TanStack Router; it is not a Next.js or Remix app.
- The repository uses Bun (`bun.lock`). Use the existing scripts in `package.json` rather than introducing another package manager or tooling convention.
- Deployment targets Vercel. `vite.config.ts` uses `@lovable.dev/vite-tanstack-config` and redirects the TanStack Start server entry to `src/server.ts`.

## Repository map

- `src/routes/` — TanStack file-based page routes; `__root.tsx` is the application shell.
- `src/routeTree.gen.ts` — generated route manifest; never edit by hand.
- `src/components/` — reusable UI and feature components.
- `src/hooks/` — React hooks.
- `src/lib/` — domain logic, persistence, services, and utilities. Keep business logic here instead of growing route components unnecessarily.
- `src/data/` — app data and fixtures.
- `src/ai/` — AI/server integration.
- `src/server.ts` — server entry and explicit `/api/*` dispatch. API implementation modules live in `src/lib/` and `src/ai/`.
- `src/styles.css` — Tailwind v4 entry point, design tokens, global styles, and custom utilities.
- `src/test/` and `*.test.ts(x)` files — Vitest tests.
- `supabase/migrations/` — versioned PostgreSQL schema, RLS, and Storage migrations.

## Routing and server boundaries

- Add pages as route files in `src/routes/`. Follow the existing route naming convention: `index.tsx` maps to `/`, `clients.tsx` to `/clients`, and `$id` filenames represent dynamic segments (for example `invoices.$id.tsx`). Follow `src/routes/README.md` for nested, optional, and splat route syntax.
- Use TanStack Router APIs and the existing file-route patterns. Do not introduce `src/pages/`, Next.js `app/` conventions, or a second root layout. Preserve the root route's `<Outlet />` and existing shell behavior.
- Never hand-edit `src/routeTree.gen.ts`; the router plugin generates it.
- Server endpoints are dispatched from `src/server.ts`. When adding an endpoint, follow its existing handler-module pattern and wire it there; do not assume a separate framework API-routes directory.
- Keep secrets and privileged integrations server-side. Do not expose server environment variables through `VITE_` or add client-side access to privileged keys.
- **Vite config is sensitive:** the shared Lovable config already installs TanStack Start, React, Tailwind, path aliases, Nitro, and other plugins. Do not add duplicate plugins, set `ssr.external`/`resolve.external`, or add compression; hosting compresses responses at the edge.

## Supabase and persistence

- Supabase is accessed through the app's server proxy at `/api/supabase`, implemented by `handleSupabaseRequest` in `src/lib/supabase-server.ts`. Client-side integrations belong in `src/lib/supabase-adapter.ts`; preserve this boundary rather than creating a direct browser-to-Supabase client path.
- The proxy uses `SUPABASE_URL` and `SUPABASE_ANON_KEY` server-side and forwards the authenticated user's bearer token so Postgres RLS remains authoritative. `SUPABASE_SERVICE_ROLE_KEY` is optional and server-only; never send it to the browser or use it for ordinary user-scoped operations.
- Auth sessions are deliberately memory-only: access and refresh tokens must not be written to `localStorage`, `sessionStorage`, URLs, logs, or other persistent client storage.
- Cloud sync uses the versioned `rv_ledger_snapshots` snapshot adapter with optimistic concurrency (`expectedUpdatedAt`). Preserve the existing push/pull and conflict-handling contract; do not bypass the repository adapter.
- Migrations are under `supabase/migrations/`. New user-owned tables must include a `user_id` linked to `auth.users`, enable RLS, and enforce owner-only access with `auth.uid() = user_id`. Add appropriate constraints and indexes, and update the migration rather than relying on dashboard-only schema changes.
- Attachments use the private `rothvan-attachments` Storage bucket. Preserve per-user object paths (`<user_id>/<attachment_id>`) and the existing Storage RLS policies; never make private user files public.
- Environment variable names and server-only guidance are documented in `.env.example`. Do not commit credentials.

## UI and styling

- Styling uses Tailwind CSS v4 through `@tailwindcss/vite`. The CSS-first configuration is in `src/styles.css`; there is no Tailwind config/PostCSS setup to extend. Keep imports at the top of that stylesheet and use its registered design tokens and utilities.
- Use the existing dark-first, monochrome canvas, semantic `oklch` color variables, blue/positive/warning accents, font tokens, and surface utilities. For new semantic colors, define light and dark values and register the token in `@theme inline`; do not introduce arbitrary palette values or one-off inline styling when an existing token fits.
- Reuse the existing React/Radix-based components and established interaction patterns. Dependencies include Radix UI, `lucide-react`, `sonner`, `clsx`, and `tailwind-merge`; avoid adding another component or styling system without a clear need.
- Preserve responsive behavior, accessible labels/focus states, minimum touch target conventions, and reduced-motion support. Keep app UI consistent with existing components and avoid breaking print/document styles.

## TypeScript, domain logic, and tests

- Keep types explicit and strict; avoid `any` unless there is a specific, documented reason. Follow existing naming conventions: `camelCase` for values/functions and `PascalCase` for components/types.
- Keep finance calculations precision-safe. Store and calculate monetary values in integer minor units (cents/satang as applicable) or use the established money helpers and explicit rounding; never rely on floating-point arithmetic for totals, tax, discounts, FX, or balances. Preserve USD/KHR currency semantics and historical exchange rates.
- Validate untrusted API input with the existing Zod patterns, return structured errors, and handle asynchronous failures with user-facing states. Preserve origin checks, rate limits, body-size checks, authentication, and RLS assumptions when changing endpoints.
- Add or update Vitest tests for changed domain logic and API behavior. Financial tests should cover relevant edge cases such as partial payments, zero tax, rounding, and overdue status. Use the existing test utilities and setup.
- Before finishing, run the relevant tests and checks: `bun run test`, `bun run typecheck`, and `bun run lint`. Use `bun run build` when changes affect routing, server behavior, Vite, or production output.
