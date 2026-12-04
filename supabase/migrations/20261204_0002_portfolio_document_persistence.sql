-- Durable portfolio document payloads and optional ledger associations.
-- Additive only: legacy IndexedDB documents remain untouched and are not backfilled here.

alter table public.rv_portfolio_decks
  add column if not exists description text not null default '',
  add column if not exists project_id text,
  add column if not exists client_id text,
  add column if not exists document_version integer not null default 1,
  add column if not exists document_data jsonb not null default '{}'::jsonb;

alter table public.rv_portfolio_case_studies
  add column if not exists description text not null default '',
  add column if not exists document_version integer not null default 1,
  add column if not exists document_data jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'rv_portfolio_decks_project_fk'
      and conrelid = 'public.rv_portfolio_decks'::regclass
  ) then
    alter table public.rv_portfolio_decks
      add constraint rv_portfolio_decks_project_fk
      foreign key (user_id, project_id)
      references public.rv_projects(user_id, id)
      on delete set null (project_id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'rv_portfolio_decks_client_fk'
      and conrelid = 'public.rv_portfolio_decks'::regclass
  ) then
    alter table public.rv_portfolio_decks
      add constraint rv_portfolio_decks_client_fk
      foreign key (user_id, client_id)
      references public.rv_clients(user_id, id)
      on delete set null (client_id);
  end if;
end
$$;

alter table public.rv_portfolio_decks
  add constraint rv_portfolio_decks_document_version_check
  check (document_version > 0);

alter table public.rv_portfolio_case_studies
  add constraint rv_portfolio_case_studies_document_version_check
  check (document_version > 0);

create index if not exists idx_rv_portfolio_decks_user_updated
  on public.rv_portfolio_decks(user_id, updated_at desc, id desc);

create index if not exists idx_rv_portfolio_decks_user_project
  on public.rv_portfolio_decks(user_id, project_id);

create index if not exists idx_rv_portfolio_decks_user_client
  on public.rv_portfolio_decks(user_id, client_id);

create index if not exists idx_rv_portfolio_case_studies_user_updated
  on public.rv_portfolio_case_studies(user_id, updated_at desc, id desc);

-- A deck should not contain duplicate references to the same asset. Sort order
-- remains the stable slide ordering key in the existing relationship table.
create unique index if not exists idx_rv_portfolio_deck_assets_unique_asset
  on public.rv_portfolio_deck_assets(user_id, deck_id, asset_id)
  where asset_id is not null;

-- These columns contain editable document data only. R2 object keys and signed
-- URLs are not document references; document_data must persist cloudAssetId values.
