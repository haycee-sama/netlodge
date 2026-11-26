# NetLodge Historical Migration & Compatibility Policy

**Phase:** 11 (Workstream D)
**Date:** 2026-11-26
**Status:** Approved (applies to all future migration changes)

## 1. Purpose

This policy governs how the NetLodge migration chain handles historical
migrations — files that have already been applied to one or more existing
environments (TEST, PROD, fresh-install). The policy balances two competing
requirements:

- **Reproducibility:** A fresh install must apply every migration in order
  without failure.
- **Immutability:** An already-deployed migration must not be silently
  rewritten in a way that causes the migration ledger to drift from the
  actual schema state of existing environments.

## 2. Core principles

### 2.1 An unapplied migration may be corrected freely

A migration that has NOT yet been applied to any existing environment may be
edited, corrected, or replaced without restriction. There is no ledger entry
to drift from, and no deployed schema to reconcile.

**Test for "unapplied":** the migration's stem does not appear in the
`supabase_migrations.schema_migrations` ledger of ANY existing environment
(TEST, PROD, fresh-install).

### 2.2 An already-deployed migration must remain immutable

A migration that HAS been applied to any existing environment must NOT be
edited in a way that changes its effect on the schema. The migration ledger
records that this migration was applied; if the file content changes, the
ledger's `content_hash` will drift (Phase 11 drift detection) and the runner
will report it.

**Exception — controlled historical correction (Phase 10 precedent):**
A defective historical migration MAY be repaired in place IF ALL of the
following are true:

1. The defect causes fresh-install failure (not just a cosmetic issue).
2. The repair preserves the intended function bodies and signatures (no
   behavioral change for environments that applied the original).
3. A compatibility migration (e.g. 0113) using `CREATE OR REPLACE` is
   preserved in the chain to repair existing environments that applied the
   defective version.
4. The repair is documented in a header note in the repaired file.
5. The repository backup tag is created before the repair.
6. The repair is verified on a fresh install AND on an existing environment.

The Phase 10 repairs to 0049 (missing `;` after `$function$`) and 0080
(truncated file + parameter-default bug) satisfy all six conditions.

### 2.3 How to repair existing environments

Existing environments that applied a defective migration are repaired by a
**forward compatibility migration** — a new migration (higher number) that
uses `CREATE OR REPLACE FUNCTION`, `ALTER TABLE ... ADD CONSTRAINT IF NOT
EXISTS`, or similar idempotent DDL to install the correct definitions.

**Rules for compatibility migrations:**

- Must be idempotent (safe to re-apply).
- Must be a no-op on environments that already have the correct definitions.
- Must not introduce duplicate or conflicting objects.
- Must be preserved in the chain indefinitely (not squashed away) until all
  existing environments have been verified to have the correct definitions
  AND a fresh install baseline has been re-established.
- Must have a matching rollback file.

**0113 precedent:** Migration 0113 repairs the 5 functions affected by the
0049/0080 defects. It is idempotent (`CREATE OR REPLACE`), a no-op on
fresh-install (which has the repaired 0049/0080), and repairs TEST/PROD
(which applied the defective originals). It must NOT be removed until PROD
has been verified to have the correct definitions.

### 2.4 Emergency historical corrections

In an emergency (e.g. a production-down defect caused by a historical
migration), the following expedited process applies:

1. Create a backup tag immediately: `git tag -a emergency-backup-$(date +%s) -m "..."`.
2. Write a new compatibility migration (highest available number) using
   idempotent DDL. Do NOT edit the historical file in the emergency path —
   use the forward-repair approach.
3. Test on a disposable environment first.
4. Apply to PROD with explicit written approval and the prod guard
   (`NETLODGE_ALLOW_PROD=1` + interactive confirmation).
5. After the emergency, back-fill the historical file repair (§2.2) in a
   follow-up commit with full documentation.

### 2.5 Migration reproducibility

Every migration file must be reproducible — applying it to an empty schema
must produce the same result every time. This means:

- No reliance on external state (file paths, environment variables, current
  time beyond `now()`).
- No data-dependent DDL (e.g. `CREATE INDEX ... WHERE <data condition>`).
- `CREATE TABLE IF NOT EXISTS` / `CREATE OR REPLACE` for idempotency where
  possible, EXCEPT for historical migrations that were originally
  non-idempotent (changing them now would cause drift).

### 2.6 Migration squashing / baseline creation

Migration squashing (consolidating many historical migrations into a single
baseline) is permitted only under the following conditions:

1. All existing environments have been verified to have the full schema.
2. A new baseline migration (e.g. `9000_consolidated_baseline.sql`) is
   created that produces the same schema as the full chain.
3. The historical migrations are moved to an `archive/` directory (NOT
   deleted) and the migration runner is updated to skip them.
4. Existing environments' ledgers are reconciled via `migrate.py --repair`
   to record the new baseline.
5. Fresh installs apply only the new baseline + post-baseline migrations.

**Current status:** Squashing is NOT planned for NetLodge. The 116-migration
chain installs cleanly in ~5 minutes and the historical context is valuable
for auditing. Squashing would be considered only if the chain grows beyond
500 migrations or install time exceeds 30 minutes.

## 3. The 0049 / 0080 / 0113 relationship (verified Phase 11)

| Migration | Status | Role | Idempotent? |
|---|---|---|---|
| 0049 | Repaired in place (Phase 10) | Creates `has_prior_qualifying_booking` + 3 fee-waiver functions | No (CREATE FUNCTION) |
| 0080 | Repaired in place (Phase 10) | Refund immutability + 4 auth helper functions | No (CREATE FUNCTION) |
| 0113 | Compatibility migration (Phase 9) | CREATE OR REPLACE for all 5 functions affected by 0049/0080 defects | Yes |

**Verification (Phase 11 Workstream D):**
- Repaired 0049: 4 `$function$;` closes (0 bare), file ends with `;`.
- Repaired 0080: 4 `CREATE OR REPLACE FUNCTION` statements, file ends with `;`.
- All 5 functions exist in TEST and fresh-install with matching definitions.
- All 5 are SECURITY DEFINER with `search_path` pinned.
- 0113 re-applied to fresh-install: exit 0 (idempotent on correct definitions).
- 0113 repairs TEST (which had defective definitions): verified.
- 0 duplicate function definitions in either environment.
- 0113 rollback file exists (`0113_rollback.sql`).

## 4. Decision matrix

| Situation | Action |
|---|---|
| New migration, not yet applied to any env | Edit freely |
| Historical migration, applied, has defect causing fresh-install failure | Controlled historical correction (§2.2) + compatibility migration |
| Historical migration, applied, cosmetic issue only | Do NOT edit; document in migration header |
| Historical migration, applied, PROD-down emergency | Forward compatibility migration (§2.4) |
| Need to consolidate 100+ migrations | Squashing (§2.6) — not currently planned |
| Need to remove a compatibility migration | Only after ALL envs verified + fresh baseline re-established |

## 5. Audit trail

Every historical migration change must be recorded with:

- Backup tag (before the change).
- Commit message referencing this policy section.
- Header note in the repaired file (date, rationale, compatibility migration).
- Verification evidence (fresh install + existing env).
- Updated reconciliation report.

The Phase 10 repairs to 0049/0080 + the 0113 compatibility migration are the
reference implementation of this policy.
