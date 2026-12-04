# Cloud Asset References in Portfolio Studio

## Purpose

Connect the Cloud Portfolio Library to Deck Studio and Case Study Studio without copying large originals into document JSON, persisting expiring signed URLs, or deleting source media when a document is edited.

## Current behavior and constraints

- Portfolio Studio uploads originals to R2 when cloud storage is configured, then creates an asset row in `rv_portfolio_assets`.
- The editor separately creates a lightweight local working copy in IndexedDB. Current image blocks refer to the working copy through `src` strings.
- The master deck document is saved in the browser's `pfstudio` IndexedDB store. It does not currently have a persistent `rv_portfolio_decks.id`.
- Case-study documents are currently stored in the app's existing local DB snapshot. Their legacy identifiers are application keys, not UUIDs from `rv_portfolio_case_studies`.
- `rv_portfolio_deck_assets` and `rv_portfolio_case_study_assets` require the UUID of a persisted parent deck or case study. A local deck snapshot key or legacy case-study key must not be sent as that UUID.
- R2 object keys are stable references; signed read URLs are short-lived credentials and must never be stored in a deck/case-study snapshot.

## Required document reference contract

A studio image reference should distinguish these concepts:

| Field | Purpose | Persistence |
|---|---|---|
| `cloudAssetId` | Stable UUID of `rv_portfolio_assets` row | Persist |
| `cloudObjectKey` | Private R2 object key, only if required for server-side resolution | Prefer server lookup by asset ID; do not expose in public exports |
| `src` | Current editor display URL or local blob/data URL | Runtime/cache only for cloud-backed assets |
| `localMediaId` | Existing IndexedDB media record ID | Persist for backward compatibility |

The asset UUID is the canonical reference. The editor should request a fresh signed read URL when it hydrates or previews a cloud-backed asset. Never persist a signed URL in IndexedDB, localStorage, a case-study snapshot, a deck JSONB layout, or an exported metadata record.

## Safe implementation sequence

1. **Cloud asset picker — initial version implemented.** The Studio Assets panel can list up to 100 authenticated-user R2 image assets and import a selected image through a short-lived signed URL. The URL is used only to fetch the image and is not saved. The editor creates a lightweight local preview (maximum 2200 px) and stores the stable `cloudAssetId` on both the library item and placed image block. This keeps the full original in R2 while allowing the existing editor renderer and IndexedDB workflow to continue working.
2. **Add durable references to the editor model.** Store `cloudAssetId` on the library asset and image block. Keep existing `src` behavior for local assets. Removing an image from a page removes only the document reference, never the source asset.
3. **Add authenticated single-asset metadata/read resolution.** The server validates the Supabase bearer token, scopes the metadata lookup by the authenticated user, reads `original_key` (or a processed preview key) from the owned asset row, then asks the storage service for a short-lived URL. The browser must not be allowed to supply an arbitrary object key for this operation.
4. **Make serialization explicit.** Cloud-backed document references serialize as asset IDs, not signed URLs. Existing local media IDs and old snapshots remain readable. If local cached bytes are available, they may remain as a non-authoritative editing cache.
5. **Persist parent documents before relationship rows.** Create or resolve a real UUID in `rv_portfolio_decks` / `rv_portfolio_case_studies` first. Only then upsert ordered rows in `rv_portfolio_deck_assets` / `rv_portfolio_case_study_assets`. Keep legacy local documents working until a verified migration is complete.
6. **Use ordered, idempotent relationship writes.** Validate every asset ID against the authenticated owner, bound the number of links, enforce allowed role values, and use deterministic sort order. Updating a relationship must never delete or mutate the source asset.
7. **Test recovery and privacy.** Cover cross-user asset IDs, missing assets, expired signed URLs, local-only snapshots, mixed local/cloud assets, reorder operations, and removal of a link without deleting the original.

## Important migration rule

Do not infer or fabricate a database parent UUID from a legacy document key. Do not backfill relationships until the owner has a persistent parent record and the migration can map each legacy document deterministically. Keep the old IndexedDB and local database data intact until the migrated document can be opened, edited, saved, and exported successfully.

## Current implementation notes

- Cloud picker supports PNG, JPEG, WebP, GIF, and AVIF records with an R2 original key. It loads the first 100 matching records; server-side search and cursor pagination remain future work.
- The editor preview is a compressed data URL in the existing local studio snapshot. The cloud original remains in R2 and the persisted `cloudAssetId` is the durable reference. This is an intentional lightweight editing cache, not a migration of the source original.
- **Missing-preview recovery — initial version implemented.** On opening a deck or case study, the editor scans cloud-backed library items and image blocks for missing/non-data-URL previews, fetches the authenticated user's first 100 asset metadata rows, resolves only matching owned R2 assets, requests short-lived signed read URLs, and rebuilds lightweight local previews. Recovered previews are written back through the existing autosave path. Signed URLs are never stored. Recovery is best-effort: unavailable objects do not block the document from opening. Assets beyond the first 100 metadata rows may not be recovered yet; cursor-based lookup by asset ID is a follow-up.
- Cloud asset linking to database deck/case-study relationship tables is still pending because parent deck/case-study persistence and UUID mapping must be implemented first.

## Completion criteria

- A cloud asset can be selected from the Studio panel without re-uploading it.
- Reopening a deck or case study recovers missing local previews from stable asset IDs (currently within the first 100 metadata rows).
- Persisted document data contains no R2 signed URL.
- Reordering/removing a placed image updates only the document relationship.
- Local-only assets and existing snapshots still work.
- Cross-user asset references are rejected server-side.
- CI typecheck, lint, tests, and production build pass before merge.


## Single-asset recovery (implemented)

The metadata API now supports `getAssetById` with an authenticated UUID lookup. It scopes the PostgREST query to the verified Supabase user, returns 404 for missing or cross-user IDs, chooses preview/thumbnail/original keys from the database row, and creates a short-lived R2 read URL server-side. The browser never supplies an object key to this lookup. Deck Studio recovery resolves each unique `cloudAssetId` directly, so it is no longer limited to the first 100 library records. If a signed read URL expires, the client requests a fresh URL once. Missing or unavailable media is reported in the editor status without blocking the document. Signed URLs remain transient and are not serialized.


## Durable case-study persistence (implemented — local-first)

Case Study Studio now keeps the existing local CaseStudyDoc save path and, when every referenced image has a stable cloudAssetId, also saves a durable record through the authenticated rv_portfolio_save_case_study RPC. The payload stores the Studio snapshot with preview URLs removed and uses rv_portfolio_case_study_assets for ordered asset references. The generated database UUID is stored locally as cloudDocumentId; the legacy CaseStudyDoc.id remains unchanged for backward compatibility. If local-only images or an image background remain, cloud sync is deferred and the local save is retained. No legacy case-study records are automatically backfilled, and no source media is deleted.

Cloud case-study discovery/hydration is now implemented for a fresh browser profile. The metadata API finds a case study by its stable source/item key while always scoping the query to the authenticated user; the editor restores the saved Studio snapshot, records the returned cloud UUID/version in the local case-study record, and reuses the existing signed-preview recovery path for image assets. Cloud document versions increment on each successful save. Existing local records remain preferred when present so unsynced local edits are not overwritten.

**Next:** build an explicit, resumable migration for legacy local case studies and validate conflict handling between local and cloud versions. Do not infer database UUIDs from legacy case-study keys.


## Durable deck persistence (foundation)

The master deck can now create/update a database-generated `rv_portfolio_decks.id` through the authenticated portfolio documents API. Its serialized document payload omits transient image preview URLs and keeps `cloudAssetId` references; ordered asset relationships are saved atomically by an owner-scoped database function. The local `pfstudio` snapshot remains the first save layer. Cloud synchronization is deferred when the snapshot still contains local-only image data or an image background without a stable cloud asset reference. A fresh browser profile can load the latest cloud deck. When a local snapshot already exists, it is preferred to avoid overwriting unsynced edits. Legacy local deck and case-study records are not automatically migrated.
