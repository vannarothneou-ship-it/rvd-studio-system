-- Ensure the existing RothVan attachment bucket is private.
--
-- The original schema migration inserts this bucket with public = false, but
-- ON CONFLICT DO NOTHING does not correct a bucket that was created earlier
-- with public access enabled. This migration makes the security invariant
-- explicit for both fresh and existing installations.
update storage.buckets
set public = false
where id = 'rothvan-attachments';
