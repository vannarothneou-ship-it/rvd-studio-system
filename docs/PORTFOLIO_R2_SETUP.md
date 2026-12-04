# Cloudflare R2 setup for RothVan Portfolio Storage

The application now exposes an authenticated server endpoint at `/api/portfolio-storage`. It returns a configuration status without exposing secrets and signs narrowly scoped object operations only after validating the Supabase access token.

## 1. Create a private bucket

Create a Cloudflare R2 bucket (suggested name: `rothvan-portfolio`). Keep public access disabled. Use a dedicated R2 API token with Object Read & Write permissions scoped to this bucket.

Configure these server-side environment variables in the runtime that executes the app. **You do not need to deploy to Vercel to prepare or test this integration.** For local development, place them in the repository-root `.env.local` file (keep it untracked); the existing Vite dev API adapter passes local process environment variables to the server handlers. For a hosted environment, use that host's private server-environment settings. Vercel is only one possible host configuration:

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`
- `R2_S3_ENDPOINT` (optional; defaults to `https://<account-id>.r2.cloudflarestorage.com`)
- `R2_SIGNED_URL_TTL_SECONDS` (optional; server clamps this to 30–900 seconds)

Keep all credentials server-side. Do not use a `VITE_` prefix and do not commit actual values.

## 1A. Local development without a deployment

Before testing uploads locally, also configure these server-side Supabase values in `.env.local`:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

These are required to validate the signed-in Supabase user and to write portfolio metadata under that user's RLS policy. Use the same Supabase project that contains the app's existing owner account. Do not add a service-role key for this workflow.

Recommended local sequence:

1. Create the private R2 bucket and a bucket-scoped Object Read & Write token.
2. Add the Supabase and R2 variables above to the ignored `.env.local` file. Never commit it or paste secret values into chat.
3. Apply `supabase/migrations/20261204_0001_portfolio_library.sql` to the intended Supabase project using the Supabase SQL editor or your established migration workflow. Review the target project before applying; this is a schema change.
4. Add the local development origin (normally `http://localhost:3000`) to the bucket CORS AllowedOrigins list, alongside only the exact origins you control.
5. Run `npm run dev` and sign into the app with the Supabase owner account.
6. Open `GET http://localhost:3000/api/portfolio-storage`. Check `configured` (R2 variables), `supabaseConfigured` (Supabase URL and anon key), and `ready` (both sets of variables present). These are configuration-presence checks only; they do not validate token permissions, the Supabase project/session, CORS, or object operations.
7. Use the Portfolio Studio upload flow for a small test file first. Confirm upload completion, R2 HEAD verification, and the corresponding `rv_portfolio_assets` metadata row before testing a large multipart file.
8. For the multipart test, use a non-sensitive disposable file larger than 64 MiB. Confirm part ETags are exposed by CORS, complete-object verification succeeds, and metadata is saved. Then test interruption/resume with a reselected matching source file.

Do not use a production portfolio original as a test file. Do not delete local IndexedDB data during these tests. A successful local test does not require a Vercel deployment and does not consume Vercel deployment storage.

## 2. Configure bucket CORS

Add a CORS rule for the exact application origins that will upload and preview private assets. Example policy (replace the origin with the real production and preview origins you use):

```json
[
  {
    "AllowedOrigins": [
      "https://rvd-studio-system.vercel.app"
    ],
    "AllowedMethods": ["GET", "HEAD", "PUT", "POST", "DELETE"],
    "AllowedHeaders": ["Content-Type", "Authorization", "x-amz-*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

Only add preview origins that you control. Avoid a wildcard origin for a private portfolio bucket.

## 3. Current upload flow

1. The browser sends an upload intent to the application endpoint using its Supabase access token.
2. The server validates the token with Supabase Auth and creates a user-scoped object key.
3. The server returns a short-lived signed PUT URL; credentials never leave the server.
4. The browser sends the original file directly to R2 with the signed Content-Type header.
5. The browser calls upload completion; the server performs a signed HEAD request and verifies the actual byte count.
6. The client may then persist the verified key and metadata in Supabase under the user's RLS policy.

Files smaller than 64 MiB use the direct signed PUT path. Files from 64 MiB through 250 MiB use S3-compatible multipart upload with 16 MiB parts and up to three concurrent part transfers. The server signs each part URL, validates the authenticated user asset namespace, checks contiguous part numbers and ETags, completes the multipart request, and verifies the final object size with HEAD before metadata is saved. Failed part transfers are retried up to three times and the client makes a best-effort multipart abort.

The migration workflow persists multipart upload IDs, object keys, part numbers, ETags, and per-part SHA-256 checksums in a separate IndexedDB journal. After a reload, it re-reads the original from the existing local media databases, validates completed parts against the source bytes, and uploads only missing or changed parts. Each R2 multipart object also stores the asset ID, source fingerprint, and a unique upload-session ID as private object metadata; the server checks all three values and the exact byte count when recovering an already-completed upload, preventing an older object at the same key from being mistaken for the current upload. It does not store signed URLs or access tokens. If the original local source is unavailable, migration stops and asks the owner to restore the source; it never deletes the local original. Interrupted sessions that cannot be resumed may remain in R2 until lifecycle cleanup, so configure a rule to abort incomplete multipart uploads after a suitable period (for example, 7 days). Server-side copy remains available for moving or duplicating user-owned objects within the same bucket; the destination is verified with HEAD.

## 4. Verify configuration

Call `GET /api/portfolio-storage` from the application. It reports `configured: false` until all required server variables are present. A configured response confirms that the required variable values exist; it does not prove that the bucket, API token permissions, or CORS policy are valid. The first successful signed upload and HEAD verification is the operational check.

## 5. Deletion safety

The current endpoint can issue a short-lived DELETE URL only for a key inside the authenticated user's asset/deck namespace. The UI must require explicit confirmation and must not invoke object deletion when removing a deck, collection, or case study. Source originals and derivatives must be deleted independently.


## 6. Portfolio metadata prerequisite

Apply `supabase/migrations/20261204_0001_portfolio_library.sql` before calling `POST /api/portfolio-metadata`. The endpoint supports listing, creating, and updating asset metadata. It uses the authenticated user's JWT for PostgREST requests rather than a service-role key, preserving the database owner-only RLS policy. The client implementation is in `src/lib/portfolio-metadata.ts`; UI integration and legacy IndexedDB migration are separate follow-up steps.


## 7. Portfolio Studio integration behavior

When a signed-in owner uploads files in Portfolio Studio and the R2 environment is configured:
- Files below 64 MiB are sent using a short-lived signed PUT URL; larger files use multipart with 16 MiB parts and a maximum of three concurrent transfers.
- Multipart part progress is aggregated in the Studio toolbar; failed parts are retried up to three times.
- The local migration journal stores each completed part ETag and SHA-256 checksum. On resume, completed part bytes are re-hashed from the local source before their ETags are reused; changed or unverifiable parts are uploaded again.
- Multipart upload requires the bucket CORS policy to expose the ETag response header so the browser can submit the completed part list. If ETag is not exposed, multipart completion is intentionally blocked and the local original remains untouched.
- The server completes the multipart request and verifies the final object and exact byte count with HEAD before Supabase metadata is created.
- Asset metadata defaults to private, permission unknown, and draft.
- If metadata persistence fails after R2 verification, a local retry queue retains the non-secret metadata payload and the toolbar exposes a retry action.
- The editor retains an optimized local working copy in IndexedDB. This is separate from the untouched cloud original.

The current R2 limit is 250 MiB per file (single PUT below 64 MiB; multipart at or above 64 MiB). Full-file SHA-256 deduplication is limited to files up to 32 MiB to avoid large memory copies; larger files use per-part SHA-256 checksums for multipart recovery and are not cross-asset deduplicated by full-file hash. The existing local editor processing limit remains 15 MiB; files larger than that can be stored as cloud originals but will not be placed into the current canvas. The metadata retry queue is device-local and best-effort, so keep the browser profile until pending metadata records have been retried.

## 4. Incomplete multipart upload cleanup

Cloudflare R2 automatically aborts incomplete multipart uploads after **7 days** by default. This limits the lifetime of abandoned part data if a browser is closed, a device is lost, or the local migration journal is no longer available. The client also makes a best-effort abort request when a multipart upload fails before a durable recovery checkpoint has been saved.

If you configure custom bucket lifecycle rules, preserve an equivalent `abortMultipartUploadsTransition` rule with an age of 7 days (604800 seconds) or less. Lifecycle configuration updates can replace the bucket's existing rules, so review and preserve any unrelated rules before changing them. Do not add an object-expiration rule to the `/<user-id>/assets/` prefix: that would delete completed portfolio originals, not just incomplete uploads.

The browser journal is a recovery aid, not the cleanup authority. R2's lifecycle policy is the final cleanup mechanism for incomplete sessions. A stale journal entry may refer to an upload that R2 has already expired; in that case, the upload must be restarted rather than treated as a completed object.

