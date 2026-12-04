# Portfolio Library Architecture

## Storage boundary

- Supabase PostgreSQL owns portfolio metadata, classifications, relationships, deck documents, and export records.
- Cloudflare R2 owns original media and generated derivatives. R2 buckets remain private.
- Browser code never receives R2 access keys, the Supabase service-role key, or permanent public object URLs.
- The existing Supabase attachment flow remains the storage path for legacy application attachments until a separately tested migration is approved.
- The existing Dexie database remains the local application/offline layer. The legacy `rv-design-media-v1` and `pfstudio` databases must be treated as migration sources and must not be cleared during upload or migration.

## Object key convention

Use user-scoped opaque paths; do not put client names or sensitive project names in object keys.

```text
<user-uuid>/assets/<asset-uuid>/original/<safe-filename>
<user-uuid>/assets/<asset-uuid>/preview/<variant>.webp
<user-uuid>/assets/<asset-uuid>/thumbnail/<variant>.webp
<user-uuid>/decks/<deck-uuid>/exports/<export-uuid>.pdf
```

All keys are generated server-side. The server must derive the user UUID from a validated Supabase bearer token, not from a client-supplied user ID. Before issuing a signed URL it must validate MIME type, file size, asset ID, operation, and ownership. Signed URLs are short-lived and scoped to one object and one HTTP method.

## Upload lifecycle

1. Client validates the file and computes SHA-256 where practical.
2. Authenticated request obtains a short-lived signed PUT URL and a server-generated object key.
3. Browser uploads bytes directly to R2; large uploads use multipart upload with resumable part state.
4. A completion request performs an authenticated object HEAD and compares size and content metadata with the upload intent.
5. Client inserts or updates metadata through Supabase using the user's JWT and RLS.
6. Processing jobs generate previews and thumbnails; original objects are immutable.
7. Asset is marked ready only after derivatives and metadata are verified.

A failed upload must remain in a recoverable pending/failed state. Cleanup is a separate explicit operation and must never delete a source original as a side effect of deleting a deck, collection, case study, or derivative.

## Metadata model

The additive migration `20261204_0001_portfolio_library.sql` creates user-owned normalized tables for assets, categories, tags, case studies, collections, decks, and exports. PDF pages are child asset records linked to their source PDF by `source_asset_id` and `page_number`. Large binaries are never stored in JSONB.

The unique per-user SHA-256 index is the duplicate guard for original files. The application should catch unique conflicts and offer reuse of the existing asset rather than creating a second R2 object.

## Privacy defaults

New assets default to private, permission unknown, draft, and not featured. Deck generation excludes private, restricted, and unapproved work unless the owner explicitly selects an item and confirms its intended client use. Explicit selection must not silently change the asset's publication or permission metadata.

## Required server configuration

Set these as server-side environment variables (never prefix with `VITE_`):

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `R2_S3_ENDPOINT` (optional override; default is the account's Cloudflare R2 S3 endpoint)
- `R2_SIGNED_URL_TTL_SECONDS` (optional, bounded by server policy)

The R2 bucket must have CORS rules for the deployed application origin, `PUT`, `GET`, `HEAD`, and required headers. Keep the bucket private; do not enable public bucket access for the portfolio.

Until credentials and bucket configuration are supplied, the application must report R2 as not configured and must not claim that an upload has synchronized to cloud storage.


## Implementation status (Phase B foundation)

The branch now includes `src/lib/r2-server.ts`, `src/lib/r2-client.ts`, `src/lib/media-storage.ts`, and the `/api/portfolio-storage` route. The server issues user-scoped signed PUT, GET, HEAD, and DELETE URLs, verifies completed single-PUT uploads with HEAD and exact byte-size comparison, and does not expose credentials. The current maximum single upload is 250 MiB. Multipart/resumable upload, derivative generation, upload UI/progress/retry, and integration of the typed metadata client into the Portfolio Studio UI are not yet implemented. Server-side copy is implemented for user-owned keys and verifies the destination with HEAD. The metadata API foundation is documented in Phase C below. See `docs/PORTFOLIO_R2_SETUP.md` for the required bucket configuration.


## Implementation status (Phase C — metadata API)

The branch now includes `src/lib/portfolio-metadata-server.ts` and `src/lib/portfolio-metadata.ts`. The API supports owner-scoped asset listing, creation, and metadata updates. It verifies the Supabase access token, forwards the user's JWT to PostgREST so database RLS remains the authorization boundary, assigns `user_id` server-side, bounds request bodies, and rejects R2 object keys outside the authenticated user's asset namespace. Asset defaults remain private, permission unknown, and draft. The API does not delete R2 objects when metadata changes.

The typed client is available but is not yet wired into the Portfolio Studio upload/import UI. Apply `20261204_0001_portfolio_library.sql` in Supabase before using these metadata actions. The endpoint is additive and does not change the ledger snapshot sync path.


## Implementation status (Phase D — Portfolio Studio upload integration)

Portfolio Studio now uses the R2 upload pipeline when the owner has an active in-memory Supabase session and R2 is configured. Original bytes upload directly from the browser to a short-lived signed R2 URL. The server verifies the stored byte count with HEAD before the metadata API creates a private, draft asset record. The editor continues to use its local IndexedDB media cache for responsive editing; standalone deck images are now prepared as optimized local copies instead of embedding the full source image as the editor working copy.

The toolbar shows per-file upload progress. Direct PUT uploads retry once with a fresh signed URL. If R2 verification succeeds but the metadata API is unavailable, the metadata payload is retained in a local retry queue (no access token is stored there) and the toolbar offers a metadata retry action. Metadata inserts use the stable asset UUID as an idempotency key, so retrying an uncertain request does not create duplicate records.

The R2 original upload supports files up to 250 MiB. The current local editor processing path remains capped at 15 MiB; larger files can be preserved in the cloud library but are not attached to the current canvas/editor session. R2 must be configured and the Supabase migration applied for this cloud workflow to activate. Without those prerequisites, the existing local workflow remains available.


## Implementation status (Phase E — Cloud Portfolio Library interface)

A dedicated **Cloud Library** view is now available under Portfolio, alongside Summary, Gallery, and Deck Studio. It reads the authenticated owner's asset metadata through the existing metadata API and provides:
- Search across title, original filename, description, design notes, industry, extension, and MIME type.
- Filters for file type, client, project, visibility, and publication status.
- Asset count, image count, and total original storage size.
- Per-asset detail editor for title, description, design notes, industry, project year, linked client/project, visibility, permission status, publication status, and featured state.
- Short-lived signed URL access for private image previews and original downloads. Existing thumbnail/preview object keys are preferred when present; the original is used as a fallback.
- Explicit empty/loading/error feedback. This UI does not delete objects or publish anything automatically.

The list API returns up to 100 assets per request and now supports bounded offset pagination; the Cloud Library loads additional pages on demand. Search and filters are applied client-side to assets loaded so far. Taxonomy/tag management, server-generated thumbnails, and bulk actions remain future work. Preview access requires the R2 object and valid signed-read configuration. Permission status is surfaced prominently: changing visibility does not itself make an asset public, and users should only mark rights as approved after confirming authorization.


## Single-asset preview resolution

`POST /api/portfolio-metadata` accepts `getAssetById` with an asset UUID and requested variant. The API verifies the Supabase session, queries by both asset ID and authenticated user ID, resolves the stored object key from the returned row, validates the key remains inside that asset's user-scoped prefix, and signs a 5-minute GET URL on the server. The response contains a metadata allowlist and the transient URL, not persistent storage credentials or arbitrary object-key access. Deck Studio recovery now resolves stable IDs individually rather than listing only the first 100 records. A missing asset or unavailable variant returns a clear not-found/conflict response; an object removed from R2 after metadata lookup is detected by the subsequent browser GET and kept as an unavailable document reference.


## Persistent document records (foundation)

The additive migrations `20261204_0002_portfolio_document_persistence.sql`, `20261204_0003_portfolio_relationship_operations.sql`, `20261204_0004_portfolio_document_save_rpc.sql`, and `20261204_0005_harden_portfolio_relationship_payloads.sql` extend the existing deck and case-study tables with versioned JSONB document payloads and optional deck-to-ledger associations. Authenticated RPC functions create parent UUIDs in PostgreSQL and atomically replace ordered relationship rows. Relationship replacement never deletes source assets or R2 objects. `POST /api/portfolio-documents` exposes authenticated list/get/save actions through the user's Supabase JWT and RLS. Durable document payloads reject embedded `data:` / `blob:` media and signed URLs; cloud-backed images must be represented by stable asset IDs.

Master Deck Studio now retains its IndexedDB save first and attempts cloud synchronization only when all referenced media has stable cloud asset IDs. If local-only media remains, cloud sync is deferred and the local document is preserved. On a device without a local deck, Studio can load the most recently updated cloud deck. Existing local documents are not automatically backfilled or deleted.
