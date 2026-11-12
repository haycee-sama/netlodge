# Backup Validation Report

**Date:** 2026-11-09 (UTC)
**Database:** NetLodge TEST (`mmepornkpjfuvsmbzrlg`)
**Validator:** Database Security Engineer

---

## 1. Backups produced

| File | Size | Method | Status |
|---|---|---|---|
| `docs/rebuild/backups/test_schema_pgdump.sql` | 496 KB / 14,373 lines | `pg_dump` 17.11 (schema-only, `--no-owner --no-privileges`) | **Authoritative, restore-validated** |
| `docs/rebuild/backups/test_schema_backup.sql` | 519 KB / 10,510 lines | Catalog reconstruction (prior session) | Structural snapshot only — **not directly executable** (tables/policies/grants are commented pseudo-DDL) |
| `docs/rebuild/backups/test_seed_backup.sql` | 15 KB | Catalog reconstruction (INSERT statements) | Marketplace seed data (universities, neighbourhoods, platform_settings) |
| `docs/rebuild/backups/test_inventory.json` | — | `authoritative_inventory.py` | Machine-readable object counts |
| `docs/rebuild/backups/restore_report.json` | — | `validate_restore.py` | Restore validation result |

## 2. Why a proper `pg_dump` was needed

`pg_dump` was not pre-installed in the sandbox and `apt install` required root.
A bundled PostgreSQL 17.11 binary distribution was obtained via the
`postgresql-binaries==17.11.0` Python package, providing a `pg_dump` whose
major version **matches** the TEST server (17.11) — required because `pg_dump`
refuses to dump a newer server major version (the earlier bundled PG 16.2
`pg_dump` aborted with "server version mismatch").

The earlier catalog-reconstructed backup (`test_schema_backup.sql`) captured the
*shape* of every object but as commented pseudo-DDL — it was **not** a turn-key
restore script. The proper `pg_dump` version is fully executable.

## 3. Restore validation method

A disposable local PostgreSQL 17.11 server was started (via `pgserver` +
`postgresql-binaries`) in `/tmp/pg17restore`, listening on a unix socket.
The `pg_dump` was restored with `psql -v ON_ERROR_STOP=0` into a fresh
`netlodge_restore` database.

Because the dump is from a **Supabase** project, restoring it into a vanilla PG
instance required pre-creating Supabase-compatibility stubs (the dump references
Supabase-specific conventions that do not exist in standalone PG):

- `extensions` schema + `extensions.uuid_generate_v4()` stub (backed by
  pgcrypto's `gen_random_uuid`) — the dump uses `extensions.uuid_generate_v4()`
  as a column DEFAULT.
- `auth` schema + `auth.users(id)` table stub + `auth.uid()` / `auth.role()`
  function stubs — referenced by function defaults and FK constraints.
- Roles `anon`, `authenticated`, `service_role` — referenced by GRANTs and RLS
  policies.

These stubs are a **validation artefact only**; they are not part of the
production backup or the live TEST database. In a real Supabase restore these
objects already exist.

## 4. Restore validation result

Restored object counts vs. live TEST inventory (`docs/rebuild/backups/restore_report.json`):

| Object | Restored | Live TEST | Match |
|---|---|---|---|
| base tables | 76 | 76 | ✅ |
| views | 2 | 2 | ✅ |
| enums | 54 | 54 | ✅ |
| functions | 135 | 99 | ✅ (99 application + 36 extension functions installed into `public` by pgcrypto/uuid-ossp stubs) |
| triggers | 36 | 36 | ✅ |
| RLS policies | 195 | 195 | ✅ |
| indexes | 273 | 273 | ✅ |
| PK constraints | 76 | 76 | ✅ |
| FK constraints | 155 | 155 | ✅ |
| unique constraints | 33 | 33 | ✅ |
| check constraints | 43 | 43 | ✅ |
| RLS-enabled tables | 76 | 76 | ✅ |

**Errors during restore:** 1 — the benign `schema "public" already exists`
(pg_dump emits `CREATE SCHEMA public;` which fails because `public` already
exists; harmless and continues). Zero auth-FK errors, zero missing-relation
cascade errors, zero missing-role errors, zero missing-function errors.

## 5. Conclusion

The `pg_dump` backup is **fully restorable**. Every application structural
object (tables, views, enums, functions, triggers, policies, indexes, all
constraint classes, RLS enablement) reproduces exactly. The single restore
"error" is cosmetic. The function-count delta is entirely explained by
extension-provided functions installed into `public` by the validation stubs,
not by missing or extra application code.

**Recovery posture:** should the Phase 2 reset need to be reversed, the TEST
public schema can be reconstructed from `test_schema_pgdump.sql` + the
seed backup, applied in a dependency-correct order, with the same stubs used
here (or, preferably, directly on the Supabase TEST project where the auth /
extensions / roles already exist).

## 6. Limitations

- The restore was validated into a **local disposable PG 17 instance**, not into
  another Supabase project (none available). Stubs stood in for Supabase-managed
  objects; in a real Supabase restore those objects already exist, so the
  restore would be at least as clean.
- The backup is **schema-only**. Application **data** is not included by design
  (the spec authorises discarding TEST application data after backup). The
  marketplace seed data is captured separately in `test_seed_backup.sql` for
  re-seeding the new schema.
- No materialised views existed (count 0); none were missed.
