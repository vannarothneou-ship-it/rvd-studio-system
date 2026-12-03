---
mode: ask
description: Audit Supabase queries, RLS policies, and secret exposure
---

Scan the repository for all Supabase client usages, SQL migrations, and environment variables:

1. Verify no service role keys or secrets are leaked to client bundles.
2. Identify N+1 queries or over-fetched `select('*')` calls on large tables (clients, projects, invoices, case studies).
3. Check that auth state and RLS assumptions match how routes and mutations are protected.

Provide concrete refactoring snippets for any weak spots found.
