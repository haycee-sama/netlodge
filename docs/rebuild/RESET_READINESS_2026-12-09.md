# Reset Readiness Check — 2026-12-09

**Environment:** `netlodge-test` / `mmepornkpjfuvsmbzrlg`  
**Database engine:** PostgreSQL 17.11  
**Repository branch:** `rebuild/fresh-supabase-foundation`

## Live counts (read-only)

| Object | Current count |
|---|---:|
| `auth.users` | 992 |
| `public.profiles` | 5 |
| `public` base tables | 79 |
| `public` views | 4 |
| `public` routines | 350 |
| RLS-enabled public tables | 79 |
| Migration ledger rows | 126 |
| `storage.objects` | 13 |

Critical marketplace/business tables currently have zero rows in this snapshot: properties, units, bookings, payment attempts, financial ledger entries, payout requests, verification cases, messages, and reviews. This does **not** mean the database is empty: Auth users, profiles, storage objects, reference/configuration data, and other tables still exist.

## Migration reconciliation

The repository's main branch contains migration files through 0113 (116 files including the 0000 baseline). The live ledger contains ten additional versions, 0114–0123. The ledger stores at most 5,000 characters for several of these migration statements, so it is not a complete source archive for every missing migration. Reconstructing the missing source solely from ledger text would be unsafe; compare live function/trigger/policy definitions and retrieve original SQL from Git history or the original migration authoring environment.

## Backup finding

The backup report describes a restore-validated **schema-only** dump, but the referenced `test_schema_pgdump.sql` and seed SQL are absent at the reported Git paths. The report itself says application data was excluded. There is currently no verified complete backup of the 992 Auth users and all application/storage data.

## Security advisor snapshot

The current advisor reports 4 security-definer views, 2 SECURITY DEFINER functions executable by anon, 73 SECURITY DEFINER functions executable by authenticated, 6 mutable-search-path functions, 8 RLS auth-initplan findings, 12 multiple-permissive-policy findings, one duplicate index pair, two extensions in public, and disabled leaked-password protection. Function warnings require a per-function authorization review; bulk revocation would likely break legitimate application flows.

## AI provider dependency

The package manifest includes `z-ai-web-dev-sdk`. The shared chat widget documents a live dependency on it through `/api/chat`; therefore it is not safe to remove the package as an unused dependency. The rebuild should first replace the chat provider behind a provider-neutral server interface, test fallback behavior and rate limits, then remove the package and lockfile entry.

## Readiness decision

**Not ready for destructive reset.** No database DDL or data changes were made during this check. Proceed with schema provenance recovery and isolated validation. Before a live reset, create a complete recoverable backup (including Auth/application data and Storage objects) or obtain explicit confirmation that all such data is disposable after the user has reviewed these counts and the backup limitation.
