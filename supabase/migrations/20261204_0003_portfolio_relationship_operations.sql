-- Atomic, owner-scoped replacement of portfolio document relationships.
-- These functions delete relationship rows only; they never touch source assets or R2 objects.

create or replace function public.rv_portfolio_replace_deck_assets(
  p_deck_id uuid,
  p_assets jsonb
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_assets) is distinct from 'array' or jsonb_array_length(p_assets) > 500 then
    raise exception 'Deck assets must be an array of at most 500 items' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.rv_portfolio_decks
    where id = p_deck_id and user_id = auth.uid()
  ) then
    raise exception 'Deck not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_assets) as entry(value)
    where jsonb_typeof(entry.value) is distinct from 'object'
      or ((nullif(entry.value->>'assetId', '') is null) = (nullif(entry.value->>'caseStudyId', '') is null))
      or coalesce(nullif(entry.value->>'role', ''), 'content') not in ('cover', 'hero', 'content', 'gallery', 'detail', 'deliverable')
      or (entry.value ? 'slideConfig' and jsonb_typeof(entry.value->'slideConfig') is distinct from 'object')
  ) then
    raise exception 'Invalid deck asset relationship payload' using errcode = '22023';
  end if;

  delete from public.rv_portfolio_deck_assets
  where user_id = auth.uid() and deck_id = p_deck_id;

  insert into public.rv_portfolio_deck_assets (
    user_id, deck_id, asset_id, case_study_id, sort_order, slide_role, slide_config
  )
  select
    auth.uid(),
    p_deck_id,
    nullif(entry.value->>'assetId', '')::uuid,
    nullif(entry.value->>'caseStudyId', '')::uuid,
    (entry.position - 1)::integer,
    coalesce(nullif(entry.value->>'role', ''), 'content'),
    coalesce(entry.value->'slideConfig', '{}'::jsonb)
  from jsonb_array_elements(p_assets) with ordinality as entry(value, position);
end;
$$;

create or replace function public.rv_portfolio_replace_case_study_assets(
  p_case_study_id uuid,
  p_assets jsonb
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_assets) is distinct from 'array' or jsonb_array_length(p_assets) > 500 then
    raise exception 'Case study assets must be an array of at most 500 items' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.rv_portfolio_case_studies
    where id = p_case_study_id and user_id = auth.uid()
  ) then
    raise exception 'Case study not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_assets) as entry(value)
    where jsonb_typeof(entry.value) is distinct from 'object'
      or nullif(entry.value->>'assetId', '') is null
      or coalesce(nullif(entry.value->>'role', ''), 'gallery') not in ('cover', 'hero', 'gallery', 'detail', 'deliverable')
  ) then
    raise exception 'Invalid case study asset relationship payload' using errcode = '22023';
  end if;

  delete from public.rv_portfolio_case_study_assets
  where user_id = auth.uid() and case_study_id = p_case_study_id;

  insert into public.rv_portfolio_case_study_assets (
    user_id, case_study_id, asset_id, sort_order, role, caption
  )
  select
    auth.uid(),
    p_case_study_id,
    (entry.value->>'assetId')::uuid,
    (entry.position - 1)::integer,
    coalesce(nullif(entry.value->>'role', ''), 'gallery'),
    left(coalesce(entry.value->>'caption', ''), 1000)
  from jsonb_array_elements(p_assets) with ordinality as entry(value, position);
end;
$$;

revoke all on function public.rv_portfolio_replace_deck_assets(uuid, jsonb) from public;
revoke all on function public.rv_portfolio_replace_case_study_assets(uuid, jsonb) from public;
grant execute on function public.rv_portfolio_replace_deck_assets(uuid, jsonb) to authenticated;
grant execute on function public.rv_portfolio_replace_case_study_assets(uuid, jsonb) to authenticated;
