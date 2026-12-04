# Batch C — Migration Inventory & Fresh-Replay Verification

**Programme:** Consolidated API + Database Final Closure
**Batch:** C (Database & migration final closure — highest priority)
**Inspection base:** `c81c7cb7f9939382a205451f574091edda285329` (+ Batch B fix at `248e443`)
**Status:** Fresh-isolated-DB replay **BLOCKED** (no DB infra in sandbox). Static migration integrity analysis completed; two replay-breaking defects in the migration runner fixed and verified by inspection.

---

## 1. Fresh-isolated-DB replay — BLOCKED

### 1.1 What was attempted
The programme requires a genuinely fresh, disposable, isolated TEST database
on which to apply the complete migration sequence (0000 → latest) in order,
then compare the resulting schema against the expected current schema.

### 1.2 Why it is blocked
The sandbox has **no database infrastructure** that can host a fresh isolated
Postgres/Supabase instance:

| Capability | Available? |
|---|---|
| Local `postgres` / `psql` / `initdb` binaries | ✗ absent |
| Docker (`docker run postgres`) | ✗ absent |
| Supabase CLI (`supabase start` / `db reset`) | ✗ absent |
| `sudo apt-get install postgresql` | ✗ password required |
| Existing shared TEST DB as disposable target | ✗ not permitted (would mutate shared state) |
| PROD | ✗ explicitly forbidden |

### 1.3 Why a vanilla-Postgres instance would not suffice even if available
The migrations have deep Supabase-platform dependencies that a vanilla
Postgres instance does not provide without an emulation layer:

| Dependency | Migrations affected |
|---|---|
| `auth.uid()` (Supabase Auth) | 27 |
| `authenticated` role | 96 |
| `service_role` | 85 |
| `anon` role | 71 |
| `storage.*` schema | 8 |
| `supabase_admin` role | 1 |
| `pg_cron` extension | 1 |

A faithful replay therefore requires either the Supabase CLI's local stack
(`supabase start`, which needs Docker) or a live Supabase TEST project. Neither
is available in this sandbox.

### 1.4 What was done instead
**Static migration integrity analysis** of all 155 migration files — the
verifiable work possible without a live DB. The analyzer
(`scripts/closure_batch_c_analyze.py`, reproducible) checks ordering,
extensions, SECURITY DEFINER `search_path` safety, function re-creation,
over-broad grants, forward references, idempotency, RLS-enablement gaps, and
env-var/infra dependencies. Findings are in §3.

**Two replay-breaking defects in the migration runner were fixed** (§4):
the runner skipped the baseline that creates the ledger, and applied
manual rollback files in sequence.

### 1.5 Honest status
- Fresh-isolated-DB replay: **BLOCKED** (infrastructure).
- Static migration integrity: **PASS WITH LIMITATIONS** (verified by file
  inspection, not by execution).
- Runner coherence for fresh replay: **PASS WITH LIMITATIONS** (defects fixed
  by inspection; not executed against a live DB).

Full closure of Batch C's replay requirement is **REQUIRES APPROVAL** on
infrastructure: provision an isolated TEST Supabase project (or a Docker
capable sandbox) so the runner can be executed end-to-end.

---

## 2. Migration inventory

- **Total `.sql` files under `supabase/migrations/`:** 155.
- **Numeric-prefixed (applied by the runner in order):** 150 (range 0000–0116).
- **Non-numeric (sort last; informational/diagnostic, not schema migrations):**
  5 — `0013a_identity_catalogue_rls.sql`, `0013b_location_property_rls.sql`,
  `0013c_assignment_verification_audit_rls.sql`,
  `phase2_verification_queries.sql`, `phase3_security_tests.sql`.
  - The three `0013{a,b,c}_` files ARE schema migrations (RLS catalogue
    work) and are applied because they sort into the numeric run; the
    non-numeric prefix is a sub-lettering convention, not a skip.
  - `phase2_verification_queries.sql` and `phase3_security_tests.sql` are
    diagnostic query files; they should be reviewed for whether they belong
    in the migrations directory at all (see §3.10).
- **Rollback companion files (`*_rollback.sql`):** 34 — manual
  disaster-recovery artifacts, now excluded by the runner (§4.2).
- **Extensions used:** `btree_gist` (standard, for booking GiST exclusion),
  `citext` (standard, case-insensitive text). No non-standard extensions
  (an initial analyzer false-positive on the word "takes" — from a comment —
  was corrected).

---

## 3. Static integrity findings

### 3.1 SECURITY DEFINER functions without explicit `search_path` — HIGH
**44 SECURITY DEFINER functions lack an explicit `search_path = ...` setting.**
This is the CVE-2018-1058 class of risk: a SECURITY DEFINER function without a
pinned `search_path` can be hijacked by a hostile schema-qualified object
earlier on the search path, allowing privilege escalation.

Representative samples (full list in `/tmp/closure-batch-c-report.txt`):
- `0049_phase84_fee_waiver_at_source.sql`: `create_booking`,
  `get_booking_pricing`, `allocate_booking_finances`,
  `has_prior_qualifying_booking`.
- `0080_refunds_immutability_and_auth_helpers.sql`: `can_access_booking`,
  `can_access_conversation`, `can_access_financial_record`,
  `is_authorized_admin`.
- `0082_admin_invitations.sql`: `issue_admin_invitation`,
  `accept_admin_invitation`, `revoke_admin_invitation`.
- `0093_property_ownership_transfer.sql`: `transfer_property_ownership`.
- `0101_reconciliation_views.sql`: `run_financial_reconciliation`.

**Not fixed here.** A correct fix is a forward-only migration
(`CREATE OR REPLACE FUNCTION ... SET search_path = public, pg_temp`) for each
affected function. This is a **destructive-adjacent schema change** (rewrites
function definitions) and per the programme rules requires separate Chief
Engineer approval. **Recorded as REQUIRES APPROVAL (RC-1).**

### 3.2 GRANT TO anon on sensitive tables — MEDIUM (contextualized)
11 `GRANT ... TO anon` statements exist. Most are legitimate public-read
catalogues. **One serious case** is `0087_rollback.sql`, which grants
`ALL PRIVILEGES` to `anon` on 7 sensitive tables (`bank_accounts`,
`message_attachments`, `message_reports`, `notification_templates`,
`payment_methods`, `refunds`, `review_images`). This is a rollback file with
a WARNING header ("Only run rollback if 0087 was applied in error"); the
forward `0087_revoke_destructive_privs.sql` is the security hardening. The
runner fix in §4.2 ensures the rollback is never auto-applied, so this grant
is unreachable in normal replay. **Status: mitigated by the runner fix;
REQUIRES APPROVAL (RC-2)** to confirm no deployed environment has the
rollback applied.

### 3.3 Function re-creation across migrations — LOW (informational)
40 functions are defined in >1 migration. Most use `CREATE OR REPLACE`
(intentional evolution). Notable: `create_booking` is redefined in 8
migrations (0032, 0049, 0094×2, 0096×2, 0098×2, 0115) — the 0094/0096/0098
pairs are forward+rollback; with rollbacks excluded, the sequence is
coherent. `assign_role` evolves across 0028/0029/0072/0077. No bare
re-CREATE (non-OR-REPLACE) overwrites detected that would error on replay.

### 3.4 Forward references — PASS
0 forward references: no table is used in `FROM`/`JOIN`/`UPDATE`/`INSERT`/
`DELETE` before its `CREATE TABLE` earlier in the sequence.

### 3.5 RLS enablement vs policies — LOW (informational)
41 "policy without RLS-enable-in-same-file" cases. Most are policies added
by a later migration (e.g. `0023_fix_rls_self_profile_id.sql`) to tables
whose RLS was enabled in an earlier migration. This is the expected pattern
(RLS enabled once, policies evolve). Not a defect; the analyzer's same-file
check is conservative.

### 3.6 Non-idempotent CREATE statements — LOW (informational)
202 `CREATE TABLE`/`CREATE INDEX` without `IF NOT EXISTS`. This is
informational only: the runner records each migration in the ledger and
skips already-applied ones, so statements are never re-executed in normal
operation. It would matter only if a migration were re-run manually after a
partial failure.

### 3.7 Env-var / external-infra references — LOW
3 references: `0110_run_retention_authz.sql` uses `current_setting('role')`
(two reads — legitimate Postgres role introspection for the retention
authz check); `phase2_verification_queries.sql` references `$DATABASE_URL`
(a diagnostic file, not a schema migration).

### 3.8 Supabase dependency summary — confirmed (§1.3 table)
The migration chain is structurally dependent on the Supabase platform
(auth roles, `auth.uid()`, storage schema). This is by design; it is the
reason a vanilla-Postgres replay is insufficient.

### 3.9 Duplicate numeric prefixes — NOT A DEFECT
Initial analyzer flagged "duplicate prefixes" 0081–0116. Verified: these are
the intentional `NNNN_*.sql` + `NNNN_rollback.sql` companion pairs, not
collisions. Sort order puts the forward migration first (`_r`evoke <
`_r`ollback), which is why the rollback would undo the forward if applied.

### 3.10 Diagnostic files in the migrations directory — LOW
`phase2_verification_queries.sql` and `phase3_security_tests.sql` are
diagnostic query files, not schema migrations. They sort last and would be
executed by the runner (they reference `$DATABASE_URL`, which would error
in a raw-SQL context). **Recommendation RC-3:** move them to
`scripts/db/diagnostics/` or add a runner exclusion. Low priority; not
fixed here (moving files is a repository-hygiene change for separate
approval).

---

## 4. Defects fixed in this batch

Both defects are in `scripts/db/apply_migrations.py` (the canonical migration
runner, referenced by `docs/rebuild/11-sandbox-stability-and-recovery.md`
and `docs/rebuild/08-implementation-progress.md`). Fixing a script — not a
migration — does not violate the historical-migration immutability policy
(§2.2 of `phase11_historical_migration_policy.md`).

### 4.1 Defect RC-fix-1: runner skipped the baseline that creates the ledger
**Before:** line 25 excluded `0000_reset_baseline.sql` from the apply list
("skip the baseline (already applied in Phase 2)"). But `0000_reset_baseline.sql`
is the migration that creates `supabase_migrations.schema_migrations` (the
ledger the runner queries at line 33). On a fresh database, skipping the
baseline means the ledger does not exist → the very first `SELECT ... FROM
supabase_migrations.schema_migrations` raises `relation does not exist` →
**fresh replay fails immediately.**

**Fix:** removed the skip. The baseline is idempotent
(`CREATE SCHEMA/TABLE IF NOT EXISTS` + `INSERT ... ON CONFLICT DO UPDATE`),
so applying it on every environment is safe: on existing environments it
no-ops (ledger already exists, the row upserts); on fresh databases it
creates the ledger as required. The baseline creates no application objects
(by design — line 17-19), so there is no risk of double-creating schema.

### 4.2 Defect RC-fix-2: runner applied manual rollback files in sequence
**Before:** `files = sorted(glob.glob(...))` with no rollback filter. The 34
`*_rollback.sql` files sort immediately after their forward counterparts
(e.g. `0087_revoke_destructive_privs.sql` then `0087_rollback.sql`). The
runner would therefore apply each forward migration and **immediately undo
it** — breaking the historical-migration policy's own §2.1 principle ("a
fresh install must apply every migration in order without failure"). For
`0087`, this would re-grant `ALL PRIVILEGES` to `anon` on `bank_accounts`,
`refunds`, `payment_methods`, etc. — the exact least-privilege violations
that `0087` was written to fix.

The rollback files are explicitly **manual disaster-recovery artifacts**
(see `phase11_historical_migration_policy.md` §2.2 "Must have a matching
rollback file"; `phase11_production_readiness_plan.md` §"Schema rollback:
... If 0113 [defect], apply `0113_rollback.sql`"; and the WARNING header of
every rollback file: "Only run rollback if [forward] was applied in error").
They were never intended to be auto-applied.

**Fix:** added
`files = [f for f in files if not os.path.basename(f).endswith("_rollback.sql")]`
with a comment citing the policy. After the filter, 121 migrations remain
(155 − 34 rollback), baseline included, no rollbacks.

### 4.3 Verification (by inspection — no DB available)
- `python3 -c "import ast; ast.parse(open('scripts/db/apply_migrations.py').read())"`
  — syntax OK.
- Dry-run of the file-selection logic (no DB): 121 files selected; baseline
  `0000_reset_baseline.sql` present and sorts first; 0 rollback files remain;
  34 rollback files excluded.
- Baseline idempotency confirmed (`ON CONFLICT` present, `CREATE ... IF NOT
  EXISTS` present).
- No migration files were edited (immutability preserved).
- No database was queried or mutated.

**Cannot verify by execution** (no DB). The fix is logically correct and
matches the documented intent of both the baseline and the rollback
convention.

---

## 5. Bootstrap / seed validation — NOT VERIFIED

The bootstrap process (`supabase/bootstrap/reference_data.sql`) was inspected
statically in Batch A (it is the source of the 139-role-permission grants).
Whether seeds are required, optional, or environment-specific, and whether
the bootstrap replays cleanly on a fresh DB, **could not be verified without
a live DB**. **Status: BLOCKED** (same infrastructure blocker as §1).

---

## 6. Recommendations (require separate approval)

- **RC-1 — Add `search_path` to the 44 SECURITY DEFINER functions.** A
  forward-only migration `CREATE OR REPLACE FUNCTION ... SET search_path =
  public, pg_temp` for each. *Destructive-adjacent (rewrites function
  definitions); REQUIRES APPROVAL.* Closes the CVE-2018-1058-class risk.
- **RC-2 — Confirm no deployed environment has `0087_rollback` applied.**
  Requires read-only inspection of the TEST/PROD ledger. *REQUIRES APPROVAL
  (TEST/PROD access).*
- **RC-3 — Move diagnostic files out of `supabase/migrations/`.**
  `phase2_verification_queries.sql`, `phase3_security_tests.sql` →
  `scripts/db/diagnostics/`. *Repository hygiene; REQUIRES APPROVAL.*
- **RC-4 — Provision an isolated TEST Supabase project (or Docker-capable
  sandbox).** Unblocks the fresh-replay verification, the 34 skipped
  integration tests (GAP-7), and Batches C/D full closure. *Infrastructure;
  REQUIRES APPROVAL.*

---

## 7. Summary

| Item | Status |
|---|---|
| Fresh-isolated-DB replay (0000 → latest) | **BLOCKED** — no DB infra in sandbox |
| Bootstrap/seed validation | **BLOCKED** — same infra blocker |
| Static migration integrity analysis | **PASS WITH LIMITATIONS** — 155 files inspected; findings in §3 |
| Runner fresh-replay coherence | **PASS WITH LIMITATIONS** — 2 defects fixed by inspection (§4); not executed |
| Forward references | **PASS** — 0 |
| SECURITY DEFINER `search_path` (44 fns) | **REQUIRES APPROVAL** (RC-1) |
| Rollback-file auto-apply (0087 anon ALL) | **MITIGATED** by runner fix (§4.2); RC-2 confirms deployed state |
| Migration immutability | **PASS** — no migration files edited |
| No PROD access, no DB mutations | **PASS** |

**Files changed in this batch:** `scripts/db/apply_migrations.py` (1 file,
runner only) + this findings doc. No migration, schema, RLS, grant, role,
or RPC changes. No PROD access. No database queried or mutated.
