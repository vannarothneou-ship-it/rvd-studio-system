-- Supports owner-scoped duplicate detection without loading the full media library.
create index if not exists idx_rv_portfolio_assets_user_sha256
  on public.rv_portfolio_assets(user_id, sha256, uploaded_at desc)
  where sha256 is not null and storage_provider = 'r2';
