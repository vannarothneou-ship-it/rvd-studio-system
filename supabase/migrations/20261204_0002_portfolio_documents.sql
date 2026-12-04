-- Portfolio document persistence foundation.
-- Additive only: preserves all existing rows and local IndexedDB data.
-- Uses caller JWT + auth.uid() and RLS (SECURITY INVOKER; never service-role access).

alter table public.rv_portfolio_decks
  add column if not exists description text not null default '',
  add column if not exists document_version integer not null default 1,
  add column if not exists document_data jsonb not null default '{}'::jsonb;

alter table public.rv_portfolio_case_studies
  add column if not exists description text not null default '',
  add column if not exists document_version integer not null default 1,
  add column if not exists document_data jsonb not null default '{}'::jsonb;

alter table public.rv_portfolio_decks
  drop constraint if exists rv_portfolio_decks_document_version_check;
alter table public.rv_portfolio_decks
  add constraint rv_portfolio_decks_document_version_check
  check (document_version > 0);

alter table public.rv_portfolio_case_studies
  drop constraint if exists rv_portfolio_case_studies_document_version_check;
alter table public.rv_portfolio_case_studies
  add constraint rv_portfolio_case_studies_document_version_check
  check (document_version > 0);

create index if not exists idx_rv_portfolio_decks_user_updated
  on public.rv_portfolio_decks(user_id, updated_at desc, id desc);
create index if not exists idx_rv_portfolio_case_studies_user_updated
  on public.rv_portfolio_case_studies(user_id, updated_at desc, id desc);

create table if not exists public.rv_portfolio_document_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_type text not null
    check (document_type in ('deck', 'case-study')),
  document_id uuid not null,
  version integer not null check (version > 0),
  title text not null,
  document_data jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, document_type, document_id, version)
);

create index if not exists idx_rv_portfolio_document_revisions_lookup
  on public.rv_portfolio_document_revisions(user_id, document_type, document_id, version desc);

alter table public.rv_portfolio_document_revisions enable row level security;
drop policy if exists rv_portfolio_document_revisions_owner_all
  on public.rv_portfolio_document_revisions;
create policy rv_portfolio_document_revisions_owner_all
  on public.rv_portfolio_document_revisions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete
  on public.rv_portfolio_document_revisions to authenticated;

create or replace function public.rv_portfolio_save_deck(
  p_id uuid,
  p_title text,
  p_description text,
  p_project_id text,
  p_client_id text,
  p_document_version integer,
  p_document_data jsonb,
  p_assets jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
  v_version integer;
  v_asset record;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.rv_portfolio_decks (
      user_id, title, description, project_id, client_id,
      document_version, document_data
    )
    values (
      v_user_id, p_title, coalesce(p_description, ''),
      p_project_id, p_client_id,
      greatest(coalesce(p_document_version, 1), 1),
      coalesce(p_document_data, '{}'::jsonb)
    )
    returning id, document_version into v_id, v_version;
  else
    update public.rv_portfolio_decks
    set title = p_title,
        description = coalesce(p_description, ''),
        project_id = p_project_id,
        client_id = p_client_id,
        document_version = greatest(document_version + 1, coalesce(p_document_version, 1)),
        document_data = coalesce(p_document_data, '{}'::jsonb)
    where id = p_id and user_id = v_user_id
    returning id, document_version into v_id, v_version;

    if v_id is null then
      raise exception 'Deck not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.rv_portfolio_document_revisions (
    user_id, document_type, document_id, version, title, document_data
  )
  values (v_user_id, 'deck', v_id, v_version, p_title, coalesce(p_document_data, '{}'::jsonb))
  on conflict (user_id, document_type, document_id, version) do nothing;

  delete from public.rv_portfolio_deck_assets
  where user_id = v_user_id and deck_id = v_id;

  for v_asset in
    select value, ordinality
    from jsonb_array_elements(coalesce(p_assets, '[]'::jsonb)) with ordinality
  loop
    insert into public.rv_portfolio_deck_assets (
      user_id, deck_id, asset_id, case_study_id, sort_order, slide_role, slide_config
    )
    values (
      v_user_id,
      v_id,
      nullif(v_asset.value->>'assetId', '')::uuid,
      nullif(v_asset.value->>'caseStudyId', '')::uuid,
      (v_asset.ordinality - 1)::integer,
      coalesce(nullif(v_asset.value->>'role', ''), 'content'),
      coalesce(v_asset.value->'slideConfig', '{}'::jsonb)
    );
  end loop;

  return v_id;
end;
$$;

create or replace function public.rv_portfolio_save_case_study(
  p_id uuid,
  p_slug text,
  p_title text,
  p_description text,
  p_project_id text,
  p_client_id text,
  p_summary text,
  p_objective text,
  p_challenge text,
  p_visual_direction text,
  p_solution text,
  p_deliverables text[],
  p_client_impact text,
  p_industry text,
  p_project_year integer,
  p_featured_asset_id uuid,
  p_permission_status text,
  p_publication_status text,
  p_document_version integer,
  p_document_data jsonb,
  p_assets jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
  v_version integer;
  v_asset record;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.rv_portfolio_case_studies (
      user_id, slug, title, description, project_id, client_id,
      summary, objective, challenge, visual_direction, solution,
      deliverables, client_impact, industry, project_year,
      featured_asset_id, permission_status, publication_status,
      document_version, document_data
    )
    values (
      v_user_id, p_slug, p_title, coalesce(p_description, ''),
      p_project_id, p_client_id, coalesce(p_summary, ''),
      coalesce(p_objective, ''), coalesce(p_challenge, ''),
      coalesce(p_visual_direction, ''), coalesce(p_solution, ''),
      coalesce(p_deliverables, '{}'::text[]), coalesce(p_client_impact, ''),
      coalesce(p_industry, ''), p_project_year, p_featured_asset_id,
      coalesce(p_permission_status, 'unknown'),
      coalesce(p_publication_status, 'draft'),
      greatest(coalesce(p_document_version, 1), 1),
      coalesce(p_document_data, '{}'::jsonb)
    )
    returning id, document_version into v_id, v_version;
  else
    update public.rv_portfolio_case_studies
    set slug = p_slug,
        title = p_title,
        description = coalesce(p_description, ''),
        project_id = p_project_id,
        client_id = p_client_id,
        summary = coalesce(p_summary, ''),
        objective = coalesce(p_objective, ''),
        challenge = coalesce(p_challenge, ''),
        visual_direction = coalesce(p_visual_direction, ''),
        solution = coalesce(p_solution, ''),
        deliverables = coalesce(p_deliverables, '{}'::text[]),
        client_impact = coalesce(p_client_impact, ''),
        industry = coalesce(p_industry, ''),
        project_year = p_project_year,
        featured_asset_id = p_featured_asset_id,
        permission_status = coalesce(p_permission_status, 'unknown'),
        publication_status = coalesce(p_publication_status, 'draft'),
        document_version = greatest(document_version + 1, coalesce(p_document_version, 1)),
        document_data = coalesce(p_document_data, '{}'::jsonb)
    where id = p_id and user_id = v_user_id
    returning id, document_version into v_id, v_version;

    if v_id is null then
      raise exception 'Case study not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.rv_portfolio_document_revisions (
    user_id, document_type, document_id, version, title, document_data
  )
  values (v_user_id, 'case-study', v_id, v_version, p_title, coalesce(p_document_data, '{}'::jsonb))
  on conflict (user_id, document_type, document_id, version) do nothing;

  delete from public.rv_portfolio_case_study_assets
  where user_id = v_user_id and case_study_id = v_id;

  for v_asset in
    select value, ordinality
    from jsonb_array_elements(coalesce(p_assets, '[]'::jsonb)) with ordinality
  loop
    insert into public.rv_portfolio_case_study_assets (
      user_id, case_study_id, asset_id, sort_order, role, caption
    )
    values (
      v_user_id,
      v_id,
      (v_asset.value->>'assetId')::uuid,
      (v_asset.ordinality - 1)::integer,
      coalesce(nullif(v_asset.value->>'role', ''), 'gallery'),
      coalesce(v_asset.value->>'caption', '')
    );
  end loop;

  return v_id;
end;
$$;

revoke all on function public.rv_portfolio_save_deck(uuid, text, text, text, text, integer, jsonb, jsonb)
  from public, anon;
revoke all on function public.rv_portfolio_save_case_study(uuid, text, text, text, text, text, text, text, text, text, text, text[], text, text, integer, uuid, text, text, integer, jsonb, jsonb)
  from public, anon;

grant execute on function public.rv_portfolio_save_deck(uuid, text, text, text, text, integer, jsonb, jsonb)
  to authenticated;
grant execute on function public.rv_portfolio_save_case_study(uuid, text, text, text, text, text, text, text, text, text, text, text[], text, text, integer, uuid, text, text, integer, jsonb, jsonb)
  to authenticated;
