-- RothVan Portfolio Library: normalized metadata and private object references.
-- Binary media is stored in object storage (Cloudflare R2); PostgreSQL stores metadata only.
-- Additive migration: does not alter or delete existing ledger, projects, attachments, or IndexedDB data.

create extension if not exists pgcrypto;

create table if not exists public.rv_portfolio_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null check (length(trim(slug)) between 1 and 140),
  parent_id uuid,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, slug),
  constraint rv_portfolio_categories_parent_fk
    foreign key (user_id, parent_id)
    references public.rv_portfolio_categories(user_id, id)
    on delete set null (parent_id)
);

create table if not exists public.rv_portfolio_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text,
  client_id text,
  source_asset_id uuid,
  asset_kind text not null default 'file'
    check (asset_kind in ('file', 'pdf_page')),
  original_name text not null check (length(trim(original_name)) between 1 and 512),
  title text not null default '',
  description text not null default '',
  design_notes text not null default '',
  mime_type text not null,
  extension text not null default '',
  size_bytes bigint not null check (size_bytes >= 0),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  page_count integer check (page_count is null or page_count > 0),
  page_number integer check (page_number is null or page_number > 0),
  sha256 char(64),
  storage_provider text not null default 'r2'
    check (storage_provider in ('r2', 'supabase', 'indexeddb', 'external')),
  original_key text,
  preview_key text,
  thumbnail_key text,
  original_etag text,
  visibility text not null default 'private'
    check (visibility in ('private', 'portfolio', 'client-specific')),
  permission_status text not null default 'unknown'
    check (permission_status in ('unknown', 'approved', 'restricted')),
  publication_status text not null default 'draft'
    check (publication_status in ('draft', 'published', 'archived')),
  featured boolean not null default false,
  metadata_source text not null default 'manual'
    check (metadata_source in ('manual', 'imported', 'ai-suggested', 'ai-confirmed')),
  processing_status text not null default 'pending'
    check (processing_status in ('pending', 'processing', 'ready', 'failed')),
  processing_error text,
  industry text not null default '',
  project_year integer check (project_year is null or project_year between 1900 and 2200),
  uploaded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  constraint rv_portfolio_assets_project_fk
    foreign key (user_id, project_id)
    references public.rv_projects(user_id, id)
    on delete set null (project_id),
  constraint rv_portfolio_assets_client_fk
    foreign key (user_id, client_id)
    references public.rv_clients(user_id, id)
    on delete set null (client_id),
  constraint rv_portfolio_assets_source_fk
    foreign key (user_id, source_asset_id)
    references public.rv_portfolio_assets(user_id, id)
    on delete cascade,
  constraint rv_portfolio_assets_pdf_page_check
    check (
      (asset_kind = 'pdf_page' and source_asset_id is not null and page_number is not null)
      or
      (asset_kind = 'file' and source_asset_id is null and page_number is null)
    ),
  constraint rv_portfolio_assets_sha256_check
    check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  constraint rv_portfolio_assets_original_key_owner_check
    check (original_key is null or original_key like user_id::text || '/%'),
  constraint rv_portfolio_assets_preview_key_owner_check
    check (preview_key is null or preview_key like user_id::text || '/%'),
  constraint rv_portfolio_assets_thumbnail_key_owner_check
    check (thumbnail_key is null or thumbnail_key like user_id::text || '/%')
);

create unique index if not exists idx_rv_portfolio_assets_user_sha256
  on public.rv_portfolio_assets(user_id, sha256)
  where sha256 is not null and asset_kind = 'file';
create index if not exists idx_rv_portfolio_assets_user_uploaded
  on public.rv_portfolio_assets(user_id, uploaded_at desc);
create index if not exists idx_rv_portfolio_assets_user_project
  on public.rv_portfolio_assets(user_id, project_id);
create index if not exists idx_rv_portfolio_assets_user_client
  on public.rv_portfolio_assets(user_id, client_id);
create index if not exists idx_rv_portfolio_assets_user_status
  on public.rv_portfolio_assets(user_id, processing_status, publication_status);
create index if not exists idx_rv_portfolio_assets_user_visibility
  on public.rv_portfolio_assets(user_id, visibility, permission_status);

create table if not exists public.rv_portfolio_asset_categories (
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null,
  category_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, asset_id, category_id),
  foreign key (user_id, asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete cascade,
  foreign key (user_id, category_id)
    references public.rv_portfolio_categories(user_id, id) on delete cascade
);

create table if not exists public.rv_portfolio_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null check (length(trim(slug)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, slug)
);

create table if not exists public.rv_portfolio_asset_tags (
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null,
  tag_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, asset_id, tag_id),
  foreign key (user_id, asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete cascade,
  foreign key (user_id, tag_id)
    references public.rv_portfolio_tags(user_id, id) on delete cascade
);

create table if not exists public.rv_portfolio_case_studies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text,
  client_id text,
  slug text not null,
  title text not null check (length(trim(title)) between 1 and 180),
  summary text not null default '',
  objective text not null default '',
  challenge text not null default '',
  visual_direction text not null default '',
  solution text not null default '',
  deliverables text[] not null default '{}',
  client_impact text not null default '',
  industry text not null default '',
  project_year integer check (project_year is null or project_year between 1900 and 2200),
  featured_asset_id uuid,
  permission_status text not null default 'unknown'
    check (permission_status in ('unknown', 'approved', 'restricted')),
  publication_status text not null default 'draft'
    check (publication_status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, slug),
  foreign key (user_id, project_id)
    references public.rv_projects(user_id, id) on delete set null (project_id),
  foreign key (user_id, client_id)
    references public.rv_clients(user_id, id) on delete set null (client_id),
  foreign key (user_id, featured_asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete set null (featured_asset_id)
);

create table if not exists public.rv_portfolio_case_study_assets (
  user_id uuid not null references auth.users(id) on delete cascade,
  case_study_id uuid not null,
  asset_id uuid not null,
  sort_order integer not null default 0,
  role text not null default 'gallery'
    check (role in ('cover', 'hero', 'gallery', 'detail', 'deliverable')),
  caption text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, case_study_id, asset_id),
  foreign key (user_id, case_study_id)
    references public.rv_portfolio_case_studies(user_id, id) on delete cascade,
  foreign key (user_id, asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete cascade
);

create table if not exists public.rv_portfolio_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 140),
  description text not null default '',
  visibility text not null default 'private'
    check (visibility in ('private', 'portfolio', 'client-specific')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table if not exists public.rv_portfolio_collection_assets (
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_id uuid not null,
  asset_id uuid not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, collection_id, asset_id),
  foreign key (user_id, collection_id)
    references public.rv_portfolio_collections(user_id, id) on delete cascade,
  foreign key (user_id, asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete cascade
);

create table if not exists public.rv_portfolio_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 180),
  purpose text not null default 'custom',
  selected_services text[] not null default '{}',
  template_id text not null default 'rothvan-editorial',
  layout_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table if not exists public.rv_portfolio_deck_assets (
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_id uuid not null,
  asset_id uuid,
  case_study_id uuid,
  sort_order integer not null default 0,
  slide_role text not null default 'content',
  slide_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (asset_id is not null or case_study_id is not null),
  primary key (user_id, deck_id, sort_order),
  foreign key (user_id, deck_id)
    references public.rv_portfolio_decks(user_id, id) on delete cascade,
  foreign key (user_id, asset_id)
    references public.rv_portfolio_assets(user_id, id) on delete restrict,
  foreign key (user_id, case_study_id)
    references public.rv_portfolio_case_studies(user_id, id) on delete restrict
);

create table if not exists public.rv_portfolio_deck_exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_id uuid not null,
  format text not null default 'pdf' check (format in ('pdf')),
  quality text not null check (quality in ('high-resolution', 'lightweight')),
  filename text not null,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  storage_key text,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'ready', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (user_id, deck_id)
    references public.rv_portfolio_decks(user_id, id) on delete cascade,
  constraint rv_portfolio_deck_exports_key_owner_check
    check (storage_key is null or storage_key like user_id::text || '/%')
);

create index if not exists idx_rv_portfolio_asset_categories_category
  on public.rv_portfolio_asset_categories(user_id, category_id, asset_id);
create index if not exists idx_rv_portfolio_asset_tags_tag
  on public.rv_portfolio_asset_tags(user_id, tag_id, asset_id);
create index if not exists idx_rv_portfolio_case_studies_project
  on public.rv_portfolio_case_studies(user_id, project_id);
create index if not exists idx_rv_portfolio_case_study_assets_order
  on public.rv_portfolio_case_study_assets(user_id, case_study_id, sort_order);
create index if not exists idx_rv_portfolio_collection_assets_order
  on public.rv_portfolio_collection_assets(user_id, collection_id, sort_order);
create index if not exists idx_rv_portfolio_deck_assets_order
  on public.rv_portfolio_deck_assets(user_id, deck_id, sort_order);
create index if not exists idx_rv_portfolio_deck_exports_deck
  on public.rv_portfolio_deck_exports(user_id, deck_id, created_at desc);

create or replace function public.rv_portfolio_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'rv_portfolio_categories',
    'rv_portfolio_assets',
    'rv_portfolio_case_studies',
    'rv_portfolio_collections',
    'rv_portfolio_decks'
  ]
  loop
    execute format('drop trigger if exists %I on public.%I', tbl || '_set_updated_at', tbl);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.rv_portfolio_set_updated_at()',
      tbl || '_set_updated_at',
      tbl
    );
  end loop;
end
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'rv_portfolio_categories',
    'rv_portfolio_assets',
    'rv_portfolio_asset_categories',
    'rv_portfolio_tags',
    'rv_portfolio_asset_tags',
    'rv_portfolio_case_studies',
    'rv_portfolio_case_study_assets',
    'rv_portfolio_collections',
    'rv_portfolio_collection_assets',
    'rv_portfolio_decks',
    'rv_portfolio_deck_assets',
    'rv_portfolio_deck_exports'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_owner_all', tbl);
    execute format(
      'create policy %I on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      tbl || '_owner_all',
      tbl
    );
  end loop;
end
$$;
