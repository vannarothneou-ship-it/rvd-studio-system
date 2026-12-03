# Project Context: RVD Studio System (`rvd-studio-system`)

This repository is an internal studio management and portfolio web application for RothVan Design. It manages clients, projects, quotations, invoices, payments, studio expenses, and portfolio case studies.

## Tech Stack & Architecture

- **Language:** TypeScript (strict mode enabled; never use `any` unless explicitly justified).
- **Backend & Database:** Supabase (PostgreSQL, Auth, Storage, Row-Level Security).
- **Deployment:** Vercel.

## Core Coding & Financial Rules

- **Currency & Math:** All quotation totals, taxes, discounts, and invoice balances must use integer cents or explicit precision-safe rounding to prevent floating-point drift. Never calculate financial totals solely on the client without server/database validation.
- **Database & RLS:** Every new Supabase table or query must account for Row-Level Security (RLS) policies. Never expose `SUPABASE_SERVICE_ROLE_KEY` in client-side code.
- **Error Handling:** Wrap all Supabase mutations and async API calls in structured `try/catch` blocks with user-facing error states.
- **Naming Conventions:** Use `camelCase` for variables/functions, `PascalCase` for components/types/interfaces, and `kebab-case` for file and route names.

## UI & Design System

- Follow existing minimalist, dark-mode-first component tokens (black, white, gold, and emerald/olive accents) rather than introducing ad-hoc colors or inline styles.
- Keep components modular: separate data-fetching/Supabase hooks from presentational UI components.

## Pull Request & Testing Standards

- Before finishing any task, verify TypeScript compilation (`tsc --noEmit`) and ensure no unused imports or console logs remain.
- When modifying quotation, invoice, or payment logic, include unit tests covering edge cases (partial payments, zero tax, overdue status).
