# NetLodge Phase 11 — Production Deployment Readiness Plan

**Phase:** 11 (Workstream H)
**Date:** 2026-11-26
**PROD status:** Read-only during Phase 11. No production migration, data
modification, reset, cleanup, or deployment has been executed. This plan is
for review and approval before any PROD action.

## 1. Pre-deployment database backup

Before any PROD migration:

1. **Logical backup (pg_dump):** Take a full schema + data dump of the PROD
   database. Store offsite (not on the Supabase project itself).
   ```bash
   pg_dump "$PROD_DSN" --format=custom --file=netlodge_prod_pre_phase11_$(date +%Y%m%d).dump
   ```
   Verify the dump file size is non-zero and matches expected data volume.

2. **Supabase automated backup:** Confirm the Supabase project's daily
   automated backup completed within the last 24 hours. Note the backup
   timestamp in the deployment runbook.

3. **PITR (Point-in-Time Recovery):** If the Supabase plan includes PITR,
   confirm it is enabled and note the earliest recoverable timestamp.

**RPO:** Pending formal authorization. The directive requires approved RPO/RTO
values only if formally authorized. Until then, RPO = last Supabase daily
backup (≤24h).

## 2. Backup verification

1. Restore the pg_dump to a disposable Supabase project (or local Postgres).
2. Run `python3 scripts/install/verify_schema.py "$RESTORE_DSN"` — must pass.
3. Run `python3 scripts/install/verify_zero_seed.py "$RESTORE_DSN"` — record
   the row counts (PROD will have business data; this verifies the restore is
   complete, not zero).
4. Run a sample business query (e.g. `select count(*) from bookings`) and
   compare with PROD.

## 3. Migration-history reconciliation

Run `python3 scripts/install/migrate.py "$PROD_DSN" --status`:

- **Expected:** PROD ledger has 0112 as the highest applied migration (PROD
  has not yet received 0113).
- **Content-hash drift:** If any historical migration's content_hash differs
  from the committed file, investigate before proceeding. The Phase 10
  repairs to 0049/0080 will show as drift on PROD (PROD applied the original
  defective versions). This is EXPECTED and is the reason 0113 exists.
- **Orphaned entries:** If PROD has ledger entries not in the committed files,
  investigate individually (apply the Workstream C reconciliation methodology).

**Action:** Do NOT run `--repair` on PROD without explicit approval. The
ledger must reflect actual applied state.

## 4. Schema-drift assessment

Run `python3 scripts/install/migrate.py "$PROD_DSN" --hash-check`:

- **Modified historical migrations:** 0049 and 0080 will show as modified
  (PROD applied the defective originals; the committed files are now repaired).
  This is the expected drift that 0113 resolves.
- **Other modified migrations:** Any OTHER migration showing drift indicates
  an unauthorized historical edit. STOP and investigate before proceeding.

## 5. Required migration order

PROD must apply migrations in the canonical sorted order. The only pending
migration for PROD is:

1. `0113_fix_fresh_install_defects.sql` — CREATE OR REPLACE for the 5
   functions affected by the 0049/0080 defects.

**Do NOT apply 0049 or 0080 again** — PROD already applied them (defective
versions). 0113 supersedes them via CREATE OR REPLACE.

The runner (`migrate.py --apply`) enforces sorted order and skips
already-applied migrations. PROD will only apply 0113.

## 6. Expected execution time and locking risks

- **0113 execution time:** < 1 second (5 CREATE OR REPLACE FUNCTION
  statements). No long-running locks.
- **Locking risks:** CREATE OR REPLACE FUNCTION acquires an
  `AccessExclusiveLock` on the function briefly. Concurrent calls to these
  functions will wait briefly (< 10ms). No blocking risk.
- **Recommended window:** Any low-traffic window. 0113 does not require a
  maintenance window, but deploying during off-peak is good practice.

## 7. High-risk migrations

**0113 is LOW risk** because:
- It uses CREATE OR REPLACE (idempotent).
- The replacement definitions are identical to the TEST definitions (verified
  in Workstream D3 — TEST and fresh-install definitions match).
- It does not alter table structure, constraints, or data.
- It does not change RLS policies or grants.

**No high-risk migrations are pending for PROD.** The Phase 10 high-risk
changes (0049 repair, 0080 repair, seed removal) are NOT applied to PROD
directly — 0113 carries the corrected function definitions forward.

## 8. Non-transactional migration handling

0113 is fully transactional (CREATE OR REPLACE FUNCTION can run inside a
transaction). The runner uses psql with `ON_ERROR_STOP=1`, which runs each
migration file as a single transaction. If 0113 fails partway, the entire
migration is rolled back and NOT recorded in the ledger.

**No non-transactional migrations are pending for PROD.**

## 9. Rollback and forward-recovery decisions

- **Schema rollback:** 0113 has a matching `0113_rollback.sql` file. If 0113
  causes an issue, apply the rollback to restore the previous function
  definitions. NOTE: the rollback restores the DEFECTIVE definitions (the
  ones PROD had before 0113). Use rollback only if 0113 introduces a NEW
  regression; otherwise, forward-repair is preferred.

- **Forward repair:** If 0113 reveals an issue, write a new corrective
  migration (e.g. 0114) with the fix. Do NOT edit 0113 (it's now historical).

- **Data recovery:** 0113 does not modify data. No data recovery is needed.
  If a future migration modifies data, distinguish schema rollback (DDL) from
  data recovery (DML) — they are NOT the same. Data recovery requires
  restoring from backup + PITR, not migration rollback.

**Irreversible migrations:** Do NOT promise rollback for irreversible data
migrations (e.g. `DELETE FROM ...`, `UPDATE ...`, `DROP COLUMN`). For these,
the only recovery is backup restore + PITR. Mark such migrations explicitly
in the deployment runbook.

## 10. Post-deployment verification

After applying 0113 to PROD:

1. `python3 scripts/install/migrate.py "$PROD_DSN" --status` — must show 0113
   applied, 0 pending.
2. `python3 scripts/install/migrate.py "$PROD_DSN" --hash-check` — must show
   0 modified (0113's content_hash now matches; 0049/0080 drift remains
   expected and accepted — they're superseded by 0113).
3. Verify the 5 functions have correct definitions:
   ```sql
   select proname, proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and proname in
   ('has_prior_qualifying_booking','can_access_booking','can_access_conversation',
    'can_access_financial_record','is_authorized_admin');
   ```
   All 5 must have `search_path` pinned.
4. Run the Phase 11 regression suite (Workstream G) against PROD in read-only
   mode (the suite is static; it does not modify data).
5. Monitor application error rates for 1 hour post-deployment.

## 11. Monitoring and alerting

- **Supabase dashboard:** Monitor database connections, query latency, and
  error rates for 1 hour post-deployment.
- **Application logs:** Watch for `permission denied for function` errors
  (would indicate a grant issue with 0113's functions).
- **Financial reconciliation:** Run `select * from v_unbalanced_journals`
  post-deployment — must return 0 rows (no ledger impact from 0113).
- **Alerting threshold:** If error rate increases by > 2x baseline, trigger
  rollback consideration.

## 12. Recovery and escalation procedures

- **Level 1 (application error):** Application team investigates. If
  traceable to 0113, consider forward-repair (new migration).
- **Level 2 (database error):** DBA checks locks, connections, logs. If
  0113-related, apply `0113_rollback.sql`.
- **Level 3 (data corruption):** Activate PITR recovery to the pre-0113
  timestamp. Notify incident commander. RTO: pending formal authorization.
- **Escalation path:** Developer → DBA → Engineering Lead → CTO.

## 13. Specific risk assessments

### Booking exclusion constraint
- **Status:** Already deployed (migration 0031 + 0065). Not affected by 0113.
- **Risk:** None. 0113 does not touch booking_items or the GiST exclusion.

### Financial integrity
- **Status:** Ledger immutability triggers, double-entry constraints, and
  reconciliation views are already deployed. 0113 does not touch them.
- **Risk:** None. `v_unbalanced_journals` must return 0 rows post-deployment.

### Identity authorization
- **Status:** 0113 REPLACES the 4 auth helper functions with correct
  definitions (param defaults fixed). This is the primary purpose of 0113.
- **Risk:** LOW. The corrected definitions match TEST (verified). If PROD's
  auth behavior changes unexpectedly, rollback via `0113_rollback.sql`.

### RLS
- **Status:** 165 RLS policies already deployed. 0113 does not modify policies.
- **Risk:** None.

### Storage policies
- **Status:** 21 storage policies already deployed. 0113 does not touch storage.
- **Risk:** None.

### SECURITY DEFINER functions
- **Status:** All 5 functions replaced by 0113 are SECURITY DEFINER with
  `search_path` pinned. 0113 preserves this.
- **Risk:** None. Verified in Workstream D2.

## 14. GO / NO-GO checklist

Before applying 0113 to PROD, confirm ALL of the following:

- [ ] PROD pg_dump backup completed and verified (§1, §2)
- [ ] Supabase daily backup timestamp recorded (§1)
- [ ] `migrate.py --status` shows 0113 as pending, all others applied (§3)
- [ ] `migrate.py --hash-check` shows ONLY 0049/0080 as modified (expected drift) (§4)
- [ ] No other modified migrations (§4)
- [ ] Deployment window scheduled (off-peak preferred) (§6)
- [ ] On-call engineer notified (§12)
- [ ] Rollback plan reviewed (`0113_rollback.sql` available) (§9)
- [ ] Post-deployment verification script ready (§10)
- [ ] Monitoring dashboard open (§11)
- [ ] Explicit written approval from Engineering Lead obtained
- [ ] `NETLODGE_ALLOW_PROD=1` and `NETLODGE_ENV=prod` environment confirmed
- [ ] Interactive confirmation prompt (`I-UNDERSTAND-PROD-RISK`) ready

**If ANY item is unchecked: NO-GO.**

**GO condition:** All items checked + written approval + prod guard
authorization. Execute:
```bash
NETLODGE_ALLOW_PROD=1 NETLODGE_ENV=prod python3 scripts/install/migrate.py "$PROD_DSN" --apply
```

## 15. RPO / RTO

- **RPO (Recovery Point Objective):** PENDING formal authorization. Current
  effective RPO = ≤24h (Supabase daily backup). If PITR is enabled, RPO = ≤5min.
- **RTO (Recovery Time Objective):** PENDING formal authorization. Estimated
  RTO for 0113 rollback = 2 minutes (apply rollback migration). Estimated RTO
  for PITR recovery = 30-60 minutes (Supabase-dependent).

Do NOT commit to RPO/RTO values until formally approved by the business.
