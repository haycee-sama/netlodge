# 02 — TEST Database Reset (Execution Report)

**Status:** ✅ SUCCESSFULLY EXECUTED
**Execution date:** 2026-11-09 (UTC)
**Target database:** NetLodge TEST — project ref `mmepornkpjfuvsmbzrlg`
**Plan reference:** `02-test-database-reset-plan.md`
**Backup reference:** `docs/rebuild/backups/test_schema_pgdump.sql` (restore-validated)

> **PROD was not modified.** PROD is physically unreachable from this environment
> (no PROD credentials held). The connection helper's safety guard verified the
> TEST project ref before, during, and after execution.

---

## 1. TEST project reference

| Check | Value |
|---|---|
| Project ref (authorised) | `mmepornkpjfuvsmbzrlg` |
| Project ref (connected) | `mmepornkpjfuvsmbzrlg` |
| Database | `postgres` |
| Endpoint | `aws-0-eu-west-2.pooler.supabase.com` (session pooler, port 5432) |
| PostgreSQL version | 17.11 |
| PROD reachable | **No** — no PROD credentials in environment |

---

## 2. Backup reference & validation status

- **`docs/rebuild/backups/test_schema_pgdump.sql`** — 496 KB / 14,373 lines, produced
  with `pg_dump` 17.11 (matches server version). Schema-only, `--no-owner --no-privileges`.
- **Restore-validated** into a disposable local PG 17 instance: all 76 tables,
  2 views, 54 enums, 99 application functions, 36 triggers, 195 policies,
  273 indexes, all PK/FK/unique/check constraints, RLS on all 76 tables
  reproduced exactly. Only restore "error": benign `schema "public" already exists`.
  Full report: `backup-validation-report.md`, `docs/rebuild/backups/restore_report.json`.
- **Seed data** backed up at `test_seed_backup.sql` (universities, neighbourhoods,
  platform_settings).

---

## 3. Objects removed

All drops ran in a **single transaction** (all-or-nothing) with `IF EXISTS` +
`CASCADE`. **231 destructive operations committed.**

| Object type | Removed | Method |
|---|---|---|
| Base tables | 76 | `DROP TABLE IF EXISTS public.<t> CASCADE` |
| Views | 2 (`audit_logs_safe`, `public_properties`) | `DROP VIEW IF EXISTS public.<v> CASCADE` |
| Functions / procedures | 99 | `DROP FUNCTION IF EXISTS public.<name>(<args>) CASCADE` |
| Enum types | 54 | `DROP TYPE IF EXISTS public.<e> CASCADE` |
| Triggers | 36 | removed via table CASCADE |
| RLS policies | 195 | removed via table CASCADE |
| Indexes | 273 | removed via table CASCADE |
| PK constraints | 76 | removed via table CASCADE |
| FK constraints | 155 | removed via table CASCADE |
| Unique constraints | 33 | removed via table CASCADE |
| Check constraints | 43 | removed via table CASCADE |
| Application grants | 1,554 | removed (tables gone) |

The legacy `user_role` enum, the old `profiles`/`user_roles` role model, the
booking schema, the financial ledger schema, and all role-specific RPC functions
are retired.

---

## 4. Infrastructure preserved

| Infrastructure | Status | Evidence |
|---|---|---|
| Supabase Auth (`auth.users`) | ✅ intact | 36 auth users remain |
| Storage buckets | ✅ intact | 4 buckets: `property-images`, `room-photos`, `ticket-attachments`, `verification-evidence` |
| Storage policies | ✅ retained | 10 storage policies (will be re-aligned to new schema in a later phase) |
| Extensions | ✅ intact | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` |
| Supabase-managed schemas | ✅ intact | `auth`, `extensions`, `graphql`, `graphql_public`, `pgbouncer`, `realtime`, `storage`, `vault` |
| Supabase roles | ✅ intact | `anon`, `authenticated`, `service_role`, `postgres`, `supabase_admin` present |
| `netlodge_internal` schema | ✅ preserved | 1 table (`_migrations`) — not application, left intact |
| PostgreSQL system schemas | ✅ preserved | `pg_catalog`, `information_schema` untouched |
| Pooler connectivity | ✅ intact | post-reset connectivity + read/write test passed |
| **PROD** | ✅ untouched | unreachable |

---

## 5. Migration baseline created

- **Repo:** `supabase/migrations/0000_reset_baseline.sql` — idempotent marker that
  creates the standard `supabase_migrations.schema_migrations` tracking table and
  records the `0000_reset_baseline` row.
- **Database:** baseline migration applied to TEST. `supabase_migrations.schema_migrations`
  now contains exactly 1 row: `('0000_reset_baseline', 'reset_baseline', ...)`.
- **Agreement:** the database migration-tracking state and the repo migration
  files now agree — one baseline migration recorded, no legacy migrations claimed
  as applied.
- The legacy ad-hoc `netlodge_internal._migrations` table is preserved (harmless;
  not used by the new migration workflow).

New architecture migrations (`0001_identity_and_authorization.sql`, etc.) are
added in the next milestone — **not** in Phase 2.

---

## 6. Before-and-after object counts

| Object type (public schema) | Before | After |
|---|---|---|
| base tables | 76 | 0 |
| views | 2 | 0 |
| enums | 54 | 0 |
| functions / procedures | 99 | 0 |
| triggers | 36 | 0 |
| RLS policies | 195 | 0 |
| indexes | 273 | 0 |
| grants | 1,554 | 0 |

| Infrastructure | Before | After |
|---|---|---|
| auth.users | 36 | 36 |
| storage buckets | 4 | 4 |
| extensions | 5 | 5 |
| Supabase-managed schemas | 8 | 8 |
| Supabase roles | 5 | 5 |
| netlodge_internal tables | 1 | 1 |

---

## 7. Verification results

A full post-reset verification suite ran against the live TEST database:

| Check | Result |
|---|---|
| Connectivity (`SELECT 1`) | ✅ pass |
| public base tables = 0 | ✅ 0 |
| public functions = 0 | ✅ 0 |
| public enums = 0 | ✅ 0 |
| public RLS policies = 0 | ✅ 0 |
| public triggers = 0 | ✅ 0 |
| public grants = 0 | ✅ 0 |
| Extensions present (5) | ✅ `pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp` |
| auth.users queryable | ✅ 36 rows |
| storage buckets queryable | ✅ 4 buckets |
| Supabase roles present | ✅ 5 |
| Supabase-managed schemas present | ✅ 8 |
| netlodge_internal preserved | ✅ 1 table |
| Migration tracking consistent | ✅ 1 row (`0000_reset_baseline`) |
| Basic read/write test (TEMP table) | ✅ pass |

---

## 8. Failed or skipped operations

**None.** All 231 planned destructive operations committed successfully in a
single transaction. No operation was skipped, and no unexpected dependency was
encountered. The verification query initially flagged `supabase_schemas_intact:
false`, but investigation confirmed this was an over-counted expectation in the
check (it included `_realtime`, which does not exist on this project — the
project uses only `realtime`). All 8 actual Supabase-managed schemas are
present and intact.

---

## 9. Repository changes (database-related only)

- `supabase/migrations/0000_reset_baseline.sql` — new clean migration baseline.
- `scripts/db/reset_test_db.py` — the executed reset script (dependency-aware,
  transactional, idempotent, TEST-guarded).
- `docs/rebuild/02-test-database-reset.md` — this report.
- `docs/rebuild/05-database-schema.md` — post-reset schema state.
- `docs/rebuild/10-remaining-risks.md` — remaining risks.
- `docs/rebuild/08-implementation-progress.md` — updated.

No frontend, shared infrastructure, or integrations were modified. The dead
`src/components/admin/*` and stale `src/lib/supabase/*-service.ts` modules are
**intentionally left in place** for now — they belong to the later
implementation phases that replace them.

---

## 10. Outstanding risks

See `10-remaining-risks.md` for the full register. Key items:
- The public website's data layer (`src/lib/supabase/property-server.ts`) now
  queries tables that no longer exist — the public site's property pages will
  error until Milestone 1C reconnects them. This is expected and sequenced.
- Storage bucket policies still reference the old table structure; they will be
  re-aligned in Phase 8.
- `database.types.ts` is stale; regenerated in Milestone 1B.
