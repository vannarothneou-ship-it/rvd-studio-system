# Legacy Case Study Migration

## Purpose

Migrate eligible legacy case studies into the existing Supabase + Cloudflare R2 architecture without deleting or rewriting the original browser data. The workflow is owner-scoped, sequential, resumable, and requires an explicit user confirmation before cloud writes.

## Inventory classifications

- **Already synced:** the local case-study record contains a cloud document UUID. This is an inventory classification, not proof that every referenced cloud asset is currently readable.
- **Ready:** the source project/work item exists and every referenced image has a cloud asset ID.
- **Local media:** at least one referenced source image has no cloud asset ID. It must pass the separate Local Portfolio Migration workflow before the case study becomes eligible.
- **Missing source:** the source project/work item cannot be resolved. It is not selectable and must be reviewed manually.

The inventory is deterministic and read-only. It does not upload, rewrite, or delete source media.

## Cloud case-study migration

The adapter in `src/lib/portfolio-studio/legacy-case-study-migration-adapter.ts` reuses the existing document and metadata clients.

1. Confirm the authenticated owner and stable source/item key.
2. Resolve the local source item and its case-study record.
3. Prepare a durable document payload; transient preview URLs and local-only media are not accepted.
4. Resolve each cloud asset through the owner-scoped metadata API.
5. Require ready metadata, matching asset identity, size and MIME type, then fetch the original R2 object and verify it is readable and non-empty.
6. Look up an existing document by stable item key before creating anything.
7. Reopen existing documents and verify owner, source identity, version, content, and persisted media relationship rows. Equivalent documents are idempotent successes; conflicts are never overwritten.
8. If no document exists and the local record has no unresolved cloud link, save once.
9. Fetch the new document back through the owner-scoped API and compare its UUID, version, stable item key, durable payload, and persisted asset relationships.
10. Only a verified adapter result is eligible for a migration checkpoint.

The adapter exposes explicit states: `already-migrated`, `safe-to-create`, `cloud-newer`, `local-newer`, `ownership-mismatch`, `asset-verification-failed`, `document-verification-failed`, and `ambiguous-existing-record`.

## Case-study checkpoint and recovery

The case-study checkpoint is version 1 and contains completed stable item keys plus an ISO timestamp. Browser storage is namespaced by authenticated owner:

`rvd-legacy-case-study-migration:v1:<owner-id>`

Before resume, the UI validates the version, key list, timestamp, and filters keys against the current inventory. Invalid checkpoints stop migration rather than being silently reset. The Web Locks API prevents two tabs for the same owner from running the case-study migration concurrently.

The sequential runner writes a checkpoint only after the adapter returns a fetch-back-verified result. If the cloud save succeeds but browser checkpoint persistence fails, the item remains incomplete in the checkpoint. Retry looks up the stable item key, reopens and verifies the existing document, and does not create another document. A failed item does not advance the checkpoint. Pause takes effect after the current item finishes; resume continues from the last successful checkpoint.

The checkpoint is browser-local. It survives refreshes in the same browser profile but is not a cross-device migration journal. The cloud documents themselves remain available through the normal owner-scoped cloud retrieval APIs.

## Local-only media workflow

The separate Portfolio > Migration panel uses `src/lib/portfolio-local-migration.ts`.

- Scanning is read-only and inventories referenced local media from the existing IndexedDB stores and Portfolio Studio snapshot.
- Cloud-backed media is excluded from the local-only inventory. Missing, unreadable, and orphaned media are reported rather than silently uploaded.
- The user reviews individual files, selects which files to upload, and confirms before writes begin.
- Uploads reuse the existing Cloudflare R2 upload helper, including multipart resume support and stable asset IDs.
- Existing assets may be reused only through owner-scoped SHA-256 lookup and subsequent metadata/R2 read verification.
- Newly uploaded assets are reopened through owner-scoped metadata lookup; the original R2 object is fetched and checked for readiness, exact size, MIME type, and SHA-256 when available.
- Source records and Portfolio Studio references are updated only after verification succeeds.
- Checkpoints are stored in a separate IndexedDB journal, namespaced by owner and migration version. The Web Locks API prevents duplicate concurrent local-media migration runs.
- A pause request stops after the current file. Retry reuses the journal and deduplicates by hash where full-file hashing is supported.

Original IndexedDB media and local case-study records are never deleted. Local migration checkpoints are browser-local and do not move between devices.

## Known limitations and operational notes

- The actual browser inventory counts are not available from repository CI. They must be read from the authenticated Portfolio Studio migration screen; no counts should be inferred from tests or source code.
- Large files above the bounded in-memory SHA-256 threshold use the existing multipart fingerprint/session protections and exact object-size verification rather than a full-file SHA-256 comparison.
- Browsers without the Web Locks API fail closed for migration writes to avoid unsafe concurrent runs.
- Local media migration is a separate user-confirmed step. Opening the panel or scanning does not upload anything.
- No production database migration, deployment, branch merge, local cleanup, or production data write is performed by CI.

## Verification

The migration runner, cloud adapter, local media conversion/checkpoint utilities, and local R2 read-back verifier have unit coverage. The GitHub Actions workflow runs formatting, ESLint, TypeScript, unit tests, and the production build. A green CI run validates code only; it does not execute a live migration or certify the contents of a user's cloud library.
