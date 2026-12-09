# NetLodge TEST Reset Execution Record — 2026-12-09

## Authorization
The user explicitly approved an in-place destructive reset of Supabase project `netlodge-test` (`mmepornkpjfuvsmbzrlg`), including the loss of existing Auth users and application data, and confirmed that no paid Supabase development branch should be created. Work remains on the existing project and the GitHub branch `rebuild/fresh-supabase-foundation`.

## Scope
- Target: existing TEST project only; PostgreSQL 17.11, region eu-west-2.
- No new Supabase project or paid development branch.
- Existing Git migration history remains preserved in GitHub.
- The database reset is an in-place operation and is not reversible without a backup.

## Pre-reset inventory
- 992 Auth users.
- 79 public base tables, 4 views, 350 public routines.
- 126 applied migration ledger rows.
- 13 Storage objects and 6 Storage buckets.
- Full logical backup and independent restore were not verified.

## Execution boundary
The Supabase connector provides SQL/migration operations but no Storage object deletion API. Deleting rows directly from `storage.objects` would not be a verified way to delete the underlying object-store bytes and could orphan files. Therefore Storage objects/buckets are intentionally left untouched until a supported Storage API deletion path is available. Do not describe Storage as reset.

## Required verification after the SQL reset
- Confirm `public` contains no application tables, views, routines, or policies.
- Confirm Auth user count is zero.
- Confirm the migration ledger contains only the new clean baseline marker.
- Confirm Storage object and bucket counts remain unchanged pending supported API cleanup.
- Rebuild the schema from reviewed migrations on the existing project.
