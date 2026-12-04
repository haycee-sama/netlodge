# Priority 2 — Migration Runner & Inventory Final Verification

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 2 (Migration runner + inventory verification)
**Inspection base:** `a65840aa27425f940991c50d878f19c63ddc94e5`
**Status:** **PASS WITH LIMITATIONS.** File classification reconciles exactly
to 155; runner discovery/ordering verified by 10 unit tests (no DB); one
defect fixed (diagnostic files now excluded). Fresh-DB replay still BLOCKED
on infrastructure (see P3).

---

## 1. Migration file classification — reconciled counts

Every `.sql` file under `supabase/migrations/` classified into exactly one
category via `scripts/remediation_p2_classify.py` (comment-stripping +
statement-level DDL/DML detection + psql-meta detection + numeric-prefix
no-op rule).

| Category | Count | Rule |
|---|---|---|
| 1. Forward schema migration | **119** | numeric-prefixed, contains statement-level DDL/DML/GRANT/REVOKE/DO-$$ (or is an intentional no-op stub like 0045/0073) |
| 2. Manual rollback | **34** | filename ends `_rollback.sql` |
| 3. Diagnostic / query-only | **2** | `phase2_verification_queries.sql`, `phase3_security_tests.sql` |
| 4. Other operational SQL | **0** | — |
| **TOTAL** | **155** | reconciles exactly |

**Reconciliation: PASS** (119 + 34 + 2 + 0 = 155 = total files).

### 1.1 The two diagnostic files explained

**`phase2_verification_queries.sql`** (419 lines): a psql-formatted security
verification suite. Uses psql meta-commands (`\set ECHO none`, `\pset pager
off`, `\echo`) which are **not valid SQL for psycopg2** — applying it via the
Python runner would crash. Header states "read-only... run with psql". 0
DDL/DML statements. **Not a schema migration.**

**`phase3_security_tests.sql`** (341 lines): a pure-SQL security test suite.
46 `SELECT CASE WHEN ... 'PASS/FAIL'` queries against `information_schema` /
`pg_policy` / `pg_constraint`. 0 DDL/DML statements at statement level (the
words "TRUNCATE"/"revoke" appear only inside SELECT result strings like
`'PASS — anon has no TRUNCATE on any public table'`). Would execute
harmlessly but pollute the migration ledger. **Not a schema migration.**

### 1.2 The two no-op forward stubs (0045, 0073)

- **`0045_fix_claim_outbox_v5.sql`**: explicit no-op (`select 1;`). Header:
  "Superseded by 0046 (no-op)... retained for migration history consistency."
  0046 uses DROP+CREATE instead (0045 attempted CREATE OR REPLACE to change a
  return type, which PostgreSQL disallows). Classified **forward** (it's in
  the applied sequence, intentionally does nothing).
- **`0073_phase3_permission_catalogue_completion.sql`**: comment-only. Header
  states the INSERT statements were removed in Phase 10 Workstream C and
  relocated to `supabase/bootstrap/reference_data.sql`. The schema DDL was
  already applied in earlier migrations. Classified **forward** (in the
  applied sequence, content relocated to bootstrap).

---

## 2. Runner behaviour verification (no database)

`scripts/remediation_p2_runner_test.py` — 10 unit tests of the
discovery/ordering logic, run **without connecting to any database**.
All 10 PASS:

| # | Test | Result |
|---|---|---|
| 1 | baseline `0000_reset_baseline.sql` is first | PASS |
| 2 | no duplicate forward files | PASS |
| 3 | no rollback files in forward sequence | PASS |
| 4 | diagnostic files excluded | PASS |
| 5 | no duplicate version stems (ledger PK safe) | PASS |
| 6 | no unexpected empty/comment-only migrations | PASS |
| 7 | ledger skip works (applied excluded, rest apply) | PASS |
| 8 | failed migration not marked success (tx wraps apply+insert) | PASS |
| 9 | forward count = 119 (155 − 34 rollback − 2 diagnostic) | PASS |
| 10 | numeric-prefixed migrations sort in order | PASS |

### 2.1 Behaviour details (code inspection of `apply_migrations.py`)

- **Baseline-first:** `sorted(glob(...))` puts `0000_reset_baseline.sql`
  first; the prior skip was removed in Batch C. The baseline is idempotent
  and creates the ledger. ✓
- **Forward-once:** `SELECT 1 FROM supabase_migrations.schema_migrations
  WHERE version=%s` skips already-recorded versions (line 51). ✓
- **No rollbacks:** `endswith("_rollback.sql")` filter (line 42). ✓
- **Diagnostics excluded:** NEW — `DIAGNOSTIC_FILES` set filter added this
  batch (was a gap; phase2 would have crashed psycopg2). ✓
- **Duplicate stems:** none exist today; if one appeared, the ledger INSERT
  would hit the `version` PRIMARY KEY and hard-fail (acceptable). ✓
- **Ledger semantics:** `version` (filename stem) is PK; `statements` stores
  `sql[:5000]` (truncated — see §4 limitation). ✓
- **Failed-not-success:** apply + ledger-INSERT are in one transaction
  (`conn.autocommit = False`); on exception both roll back and `raise`
  propagates (lines 59-71). A failed migration is never marked success. ✓

---

## 3. Defect fixed in this batch

### 3.1 Diagnostic files were not excluded (runner gap)

**Before:** `apply_migrations.py` excluded only `*_rollback.sql`. The two
diagnostic files (`phase2_verification_queries.sql`,
`phase3_security_tests.sql`) would be applied during a normal replay.
`phase2` uses psql meta-commands (`\set`, `\pset`, `\echo`) which are not
valid SQL for psycopg2 → **the runner would crash** when it reached
`phase2` (which sorts last). `phase3` would execute its SELECTs harmlessly
but pollute the migration ledger with non-schema entries.

**After:** added a `DIAGNOSTIC_FILES` exclusion set with a comment explaining
why each is excluded. Forward count: 121 → **119** (the 2 diagnostics now
excluded).

**File changed:** `scripts/db/apply_migrations.py` (runner only; no
migration files touched — immutability preserved).

**Verification:** Python syntax OK; 10/10 runner unit tests PASS; dry-run
confirms 119 forward files, baseline-first, 0 rollbacks, 0 diagnostics.

---

## 4. Limitations (not fixed — recorded)

- **Ledger `statements` truncation:** the runner stores `sql[:5000]` (first
  5000 chars) as the `statements` column, not a content hash. This means
  drift detection via the ledger is weak — a migration file could change in
  bytes 5001+ without the ledger reflecting it. **Not fixed here** (changing
  the ledger schema is a migration itself, out of scope). Recorded as RP-1.
- **No content-hash:** the Supabase CLI uses a `content_hash` column for
  drift detection; the custom runner does not. Same root cause as above.

---

## 5. Custom runner vs official Supabase CLI — comparison

The project's documented deployment workflow is the **custom
`apply_migrations.py`** (per
`docs/rebuild/11-sandbox-stability-and-recovery.md` §3: "Apply migrations
via the existing `apply_migrations.py`"), NOT the official Supabase CLI.

| Aspect | Custom `apply_migrations.py` | Official `supabase db push` |
|---|---|---|
| Filter rollbacks | ✓ excludes `*_rollback.sql` | ✗ applies ALL `.sql` by default |
| Filter diagnostics | ✓ excludes `phase2`/`phase3` (this batch) | ✗ applies them (phase2 would crash) |
| Ledger | `supabase_migrations.schema_migrations` (version PK, `statements` truncated) | same table, but with `content_hash` + `name` columns |
| TEST guard | ✓ `assert_test_db()` verifies project ref `mmepornkpjfuvsmbzrlg`, refuses PROD markers | ✗ no such guard (would apply to whatever project is linked) |
| Transaction | one tx per migration (apply + ledger-insert atomic) | one tx per migration |
| Failed handling | rollback + raise (hard stop) | rollback + hard stop |

**Risk of using the official Supabase CLI on this repo:** `supabase db push`
would apply the 34 rollback files and 2 diagnostic files by default,
self-undoing forward migrations (e.g. 0087_rollback re-grants ALL to anon on
sensitive tables) and crashing on phase2's psql meta-commands.

**Correct supported deployment procedure:** use `apply_migrations.py` (the
custom runner), which now correctly excludes rollbacks and diagnostics. Do
NOT use `supabase db push` against this repo without first moving the
rollback and diagnostic files out of `supabase/migrations/` (recommendation
RP-2, separate approval — repo hygiene).

---

## 6. Summary

| Item | Status |
|---|---|
| File classification reconciles to 155 | **PASS** (119 + 34 + 2 + 0) |
| phase2/phase3 explained as diagnostic | **PASS** |
| Runner discovery/ordering (no DB) | **PASS** — 10/10 unit tests |
| Baseline-first | **PASS** |
| Forward-once / no-rollbacks | **PASS** |
| Diagnostics excluded | **PASS** (fixed this batch) |
| Duplicate/malformed detection | **PASS** |
| Ledger semantics | **PASS WITH LIMITATIONS** (statements truncated, no hash — RP-1) |
| Failed-not-success | **PASS** |
| Custom vs Supabase CLI comparison | **PASS** — documented; custom runner is the supported workflow |
| Fresh-DB replay | **BLOCKED** (no infra — see P3) |
| Migration immutability | **PASS** (no migration files touched) |

**Files changed:** `scripts/db/apply_migrations.py` (runner — diagnostic
exclusion) + this report. No migration, schema, RLS, grant, role, or RPC
changes. No PROD access. No database queried or mutated.

Reproducibility: `python3 scripts/remediation_p2_classify.py` (classification)
and `python3 scripts/remediation_p2_runner_test.py` (runner tests).
