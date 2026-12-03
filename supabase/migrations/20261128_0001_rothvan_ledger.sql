-- RothVan Studio Ledger — Phase 1 Supabase Postgres + RLS + Storage Schema
-- Scope: Single unified normalized data model per authenticated user (`user_id = auth.uid()`).

create extension if not exists pgcrypto;

-- 1. Clients
create table if not exists public.rv_clients (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null default '',
  name text not null,
  type text not null default '',
  industry text not null default '',
  contact text not null default '',
  email text not null default '',
  telegram text not null default '',
  phone text not null default '',
  source text not null default '',
  status text not null default 'Active',
  notes text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 2. Projects
create table if not exists public.rv_projects (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null default '',
  client_id text not null default '',
  service_id text not null default '',
  name text not null,
  status text not null default 'In production',
  start_date text not null default '',
  due_date text not null default '',
  delivered_date text not null default '',
  quote_minor bigint not null default 0,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 3. Tasks (Studio & Personal design / work tasks)
create table if not exists public.rv_tasks (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null default '',
  title text not null,
  status text not null default 'Design',
  scope text not null default 'Studio' check (scope in ('Studio', 'Personal')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  project_name text not null default '',
  due_date text not null default '',
  completed_date text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 4. Commercial Documents (Quotation, Agreement, Invoice, Delivery note)
create table if not exists public.rv_documents (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  doc_no text not null default '',
  kind text not null default 'Invoice' check (kind in ('Invoice', 'Quotation', 'Agreement', 'Delivery note')),
  client_id text not null default '',
  project_id text not null default '',
  issue_date text not null default '',
  due_date text not null default '',
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  sent boolean not null default false,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 5. Invoice Payments (minor units + historical FX)
create table if not exists public.rv_payments (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id text not null,
  date text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  exchange_rate numeric(12, 4) not null check (exchange_rate > 0),
  usd_minor bigint not null check (usd_minor >= 0),
  method text not null default '',
  reference text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 6. Unified Transactions (scope Studio | Personal; minor units)
create table if not exists public.rv_transactions (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  tx_kind text not null check (tx_kind in ('expense', 'personal-income', 'studio-income', 'invoice-payment', 'transfer')),
  scope text not null check (scope in ('Studio', 'Personal')),
  to_scope text check (to_scope is null or to_scope in ('Studio', 'Personal')),
  date text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  exchange_rate numeric(12, 4) not null check (exchange_rate > 0),
  usd_minor bigint not null check (usd_minor >= 0),
  category_or_source text not null default '',
  account_method text not null default '',
  description text not null default '',
  project_id text not null default '',
  invoice_id text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 7. Accounts
create table if not exists public.rv_accounts (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  scope text not null check (scope in ('Studio', 'Personal')),
  method text not null,
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  is_default boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 8. Categories & Monthly Budgets
create table if not exists public.rv_categories (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  scope text not null check (scope in ('Studio', 'Personal')),
  kind text not null check (kind in ('expense', 'income')),
  budget_limit_minor bigint check (budget_limit_minor is null or budget_limit_minor >= 0),
  is_custom boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 9. Goals
create table if not exists public.rv_goals (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('cash', 'clients', 'manual')),
  target numeric(14, 2) not null check (target >= 0),
  current numeric(14, 2) not null check (current >= 0),
  account text check (account is null or account in ('Studio', 'Personal')),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 10. Reminders (Car ODO, birthdays, special dates, bills, general)
create table if not exists public.rv_reminders (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  date text not null,
  category text not null check (category in ('car-odo', 'birthday', 'special', 'bill', 'general')),
  odo_km integer,
  current_odo_km integer,
  notify_days_before integer not null default 3,
  recurrence text not null default 'none',
  notes text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 11. Calendar Events (Standalone events, milestones, deadlines)
create table if not exists public.rv_calendar_events (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  date text not null,
  end_date text,
  scope text not null default 'Work' check (scope in ('Studio', 'Personal', 'Work')),
  kind text not null default 'event' check (kind in ('event', 'milestone', 'deadline', 'holiday')),
  project_id text not null default '',
  recurrence text not null default 'none',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 12. Attachments Metadata (files stored in private Supabase Storage bucket)
create table if not exists public.rv_attachments (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  mime_type text not null,
  kind text not null check (kind in ('image', 'pdf', 'design')),
  size_bytes bigint not null check (size_bytes >= 0),
  storage_path text not null,
  linked_type text,
  linked_id text,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 13. Notes
create table if not exists public.rv_notes (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  scope text not null default 'Personal' check (scope in ('Personal', 'Studio', 'Work')),
  pinned boolean not null default false,
  linked_project_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 14. Activity Log (audit trail)
create table if not exists public.rv_activity_log (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  timestamp timestamptz not null default now(),
  action text not null,
  entity text not null,
  entity_id text,
  summary text not null,
  primary key (user_id, id)
);

-- 15. Canonical Ledger Snapshots (versioned atomic sync state behind repository adapter)
create table if not exists public.rv_ledger_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schema_version integer not null default 5,
  snapshot jsonb not null,
  updated_at timestamptz not null default now()
);

-- Helpful query indexes
create index if not exists idx_rv_transactions_user_date on public.rv_transactions (user_id, date desc);
create index if not exists idx_rv_transactions_user_scope on public.rv_transactions (user_id, scope);
create index if not exists idx_rv_documents_user_due on public.rv_documents (user_id, due_date);
create index if not exists idx_rv_tasks_user_due on public.rv_tasks (user_id, due_date);
create index if not exists idx_rv_reminders_user_date on public.rv_reminders (user_id, date);
create index if not exists idx_rv_activity_user_ts on public.rv_activity_log (user_id, timestamp desc);

-- Enable Row-Level Security on every table
alter table public.rv_clients enable row level security;
alter table public.rv_projects enable row level security;
alter table public.rv_tasks enable row level security;
alter table public.rv_documents enable row level security;
alter table public.rv_payments enable row level security;
alter table public.rv_transactions enable row level security;
alter table public.rv_accounts enable row level security;
alter table public.rv_categories enable row level security;
alter table public.rv_goals enable row level security;
alter table public.rv_reminders enable row level security;
alter table public.rv_calendar_events enable row level security;
alter table public.rv_attachments enable row level security;
alter table public.rv_notes enable row level security;
alter table public.rv_activity_log enable row level security;
alter table public.rv_ledger_snapshots enable row level security;

-- Owner-only RLS policies (`auth.uid() = user_id`)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'rv_clients',
    'rv_projects',
    'rv_tasks',
    'rv_documents',
    'rv_payments',
    'rv_transactions',
    'rv_accounts',
    'rv_categories',
    'rv_goals',
    'rv_reminders',
    'rv_calendar_events',
    'rv_attachments',
    'rv_notes',
    'rv_activity_log',
    'rv_ledger_snapshots'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', tbl || '_owner_all', tbl);
    execute format(
      'create policy %I on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      tbl || '_owner_all',
      tbl
    );
  end loop;
end
$$;

-- Private storage bucket + per-user folder RLS for attachments (`<user_id>/<attachment_id>`)
insert into storage.buckets (id, name, public)
values ('rothvan-attachments', 'rothvan-attachments', false)
on conflict (id) do nothing;

drop policy if exists "rothvan_attachments_owner_select" on storage.objects;
create policy "rothvan_attachments_owner_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'rothvan-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rothvan_attachments_owner_insert" on storage.objects;
create policy "rothvan_attachments_owner_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'rothvan-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rothvan_attachments_owner_update" on storage.objects;
create policy "rothvan_attachments_owner_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'rothvan-attachments' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'rothvan-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rothvan_attachments_owner_delete" on storage.objects;
create policy "rothvan_attachments_owner_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'rothvan-attachments' and (storage.foldername(name))[1] = auth.uid()::text);
