# Legacy Case Study Migration — Inventory First

## Safety boundary

This phase adds a **read-only inventory and preview foundation**. It does not upload media, write cloud documents, alter IndexedDB/local database records, modify local media, or delete anything. An item marked ready is not yet migrated; a future migration runner must verify every asset and reopen the saved cloud document before checkpointing completion.

## Inventory classifications

- **Already synced:** a legacy local case study already contains a cloud document UUID.
- **Ready:** its source work/project item still exists and all source images expose stable cloud asset IDs.
- **Local media:** at least one source image has no cloud asset ID. These records require a separately confirmed media migration.
- **Missing source:** no matching source item exists in the current work/project index. Review manually; never guess a source mapping.

The inventory reports image counts and preserves original local records. It is deterministic and read-only.

## Checkpoint contract

The versioned checkpoint stores completed legacy keys and an update timestamp. Parsing is defensive and deduplicates keys. A future runner must checkpoint only after source mapping is confirmed, all required assets are owner-verified and readable, the parent case-study UUID is returned, and the cloud document is fetched back and structurally validated. Re-running a completed key must be idempotent.

## Required next implementation

1. Add an explicit user-triggered inventory/preview screen and require confirmation before writes.
2. Implement per-record resumable migration using existing cloud upload/hash verification helpers.
3. Preserve local records and media as rollback copies; never delete source data.
4. Add local/cloud version conflict detection before cloud overwrite.
5. Test against the configured R2/Supabase environment before production use.

No production database migration or deployment is part of this phase.
