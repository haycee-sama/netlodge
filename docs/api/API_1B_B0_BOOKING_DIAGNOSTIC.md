# API-1B B0.2 — Booking Diagnostic Report (GAP-F3)

**Workstream:** API-1B B0.2 — Diagnose GAP-F3 against TEST
**Author:** Engineering (automated)
**Date:** 2026-11-27
**TEST project:** `mmepornkpjfuvsmbzrlg` (Supabase, eu-west-2)
**Status:** Diagnostic complete and **re-verified this turn** (2026-11-27) with freshly re-provided TEST credentials. The §6 access limitation from the prior turn is now resolved — see updated §6.

---

## 1. Objective

Determine whether the deployed TEST database has the corrected `create_booking` function from migration 0098, and classify the evidence as:

- **Outcome A:** Migration 0098 is missing or the deployed function still contains incorrect column references.
- **Outcome B:** Migration 0098 appears applied and the deployed function uses the corrected column references.
- **Outcome C:** Database state is inconsistent or the evidence is insufficient.

---

## 2. Classification: **Outcome B**

**Migration 0098 IS applied to TEST. The deployed `create_booking` function uses the corrected column references.** GAP-F3 is **not** caused by a missing or unapplied migration. The booking 500 originates elsewhere (see §5).

This classification is **not** based on the mere presence of migration 0098 in the repository — it is based on three independent pieces of live-DB evidence (§3) that jointly confirm the deployed state.

---

## 3. Diagnostic evidence

### 3.1 Diagnostic A — Deployed function definition (`pg_get_functiondef`)

```sql
SELECT pg_get_functiondef(
  'public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)'::regprocedure
);
```

**Result (prior turn, against live TEST DB):** Function found, body 7273 chars. The `INSERT INTO booking_cost_breakdowns` statement inside the deployed function uses the **corrected** 13-column list:

```sql
insert into public.booking_cost_breakdowns (
  booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
  legal_fee_kobo, caution_fee_kobo, total_kobo,
  currency, rental_period,
  service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version
) values ( ... );
```

The body also contains the explicit comment `-- Phase 4.1 (migration 0098): FIXED column names to match actual schema` and the 0096 `expire_overlapping_holds_for_unit` call. The pre-0098 broken column names (`service_rate`, `finding_rate`, `rule_version`, `is_repeat_booking`) appear **only** as plpgsql local-variable names in the `DECLARE` block (`v_service_rate`, `v_finding_rate`, `v_rule_version`, `v_is_repeat`) — **not** as column references in the INSERT. The function is the correct, post-0098 version.

### 3.2 Diagnostic B — Migration ledger

**User's exact query:**

```sql
SELECT version, name
FROM supabase_migrations.schema_migrations
WHERE version IN ('0094', '0096', '0098')
ORDER BY version;
```

**Result:** **0 rows.** This is **not** evidence that the migrations are missing — it is evidence that the ledger does **not** store bare numeric prefixes. Per the instruction "If the ledger schema differs, inspect its available columns and report the actual result," I inspected the ledger and found the version column stores the **full migration filename stem** (e.g. `0094_update_create_booking_add_batch_expiry`). This convention is confirmed by the repo's own `supabase/migrations/phase3_security_tests.sql:330-339`, which queries the same ledger with full filename stems.

**Corrected query (using the verified version format):**

```sql
SELECT version, name
FROM supabase_migrations.schema_migrations
WHERE version IN (
  '0094_update_create_booking_add_batch_expiry',
  '0096_expired_hold_release_in_create_booking',
  '0098_fix_create_booking_cost_breakdowns_columns'
)
ORDER BY version;
```

**Result:** **3 rows, all present:**

| version | name |
|---|---|
| `0094_update_create_booking_add_batch_expiry` | `0094_update_create_booking_add_batch_expiry.sql` |
| `0096_expired_hold_release_in_create_booking` | `0096_expired_hold_release_in_create_booking.sql` |
| `0098_fix_create_booking_cost_breakdowns_columns` | `0098_fix_create_booking_cost_breakdowns_columns.sql` |

All three migrations are recorded as applied.

### 3.3 Diagnostic C — Actual table columns

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'booking_cost_breakdowns'
ORDER BY ordinal_position;
```

**Result:** 15 columns. The corrected (0098) columns are present; the broken (pre-0098) columns are absent.

| column_name | data_type | 0098 status |
|---|---|---|
| `id` | uuid | — |
| `booking_id` | uuid | — |
| `rent_kobo` | bigint | — |
| `service_fee_kobo` | bigint | — |
| `finding_fee_koko` | bigint | — |
| `legal_fee_kobo` | bigint | — |
| `caution_fee_kobo` | bigint | — |
| `total_kobo` | bigint | — |
| `currency` | text | ✓ 0098-added |
| `rental_period` | USER-DEFINED | ✓ 0098-added |
| `service_fee_rate_pct` | numeric | ✓ 0098-added |
| `finding_fee_rate_pct` | numeric | ✓ 0098-added |
| `referrer_user_id` | uuid | ✓ 0098-added |
| `fee_rule_version` | text | ✓ 0098-added |
| `created_at` | timestamp with time zone | — |

**Broken columns that should NOT exist (and don't):** `service_rate`, `finding_rate`, `rule_version`, `is_repeat_booking` — **none present.** Correct.

### 3.4 Three-way corroboration

| Evidence source | Says 0098 applied? |
|---|---|
| Function body uses corrected INSERT columns | ✓ |
| Migration ledger records 0098 as applied | ✓ |
| Table has the 0098-added columns, lacks the broken ones | ✓ |

All three agree. Outcome B is firmly established.

---

## 4. Safety restrictions honored

- ✓ Read-only SQL introspection only (`SELECT`, `pg_get_functiondef`, `information_schema`).
- ✓ Session opened with `set_session(readonly=True)` as belt-and-suspenders.
- ✓ **`create_booking` was NOT invoked** as a diagnostic.
- ✓ The earlier-proposed `DO $$ ... $$` block (Diagnostic 4) was **NOT executed**, nor any SQL that calls business functions, creates bookings, modifies records, acquires business-state locks, or triggers side effects.
- ✓ Migration 0098 was **NOT applied** (it was already applied; no migration application occurred).
- ✓ No database writes of any kind.

---

## 5. What this means for GAP-F3

Since the SQL-layer function is correct, the `POST /api/v1/student/bookings` 500 must originate from one of:

1. **A runtime failure inside `create_booking`** — e.g. a missing sequence (`booking_reference_seq`), a missing helper function (`has_prior_qualifying_booking`, `expire_overlapping_holds_for_unit`), an RLS/constraint violation on one of the six INSERTs the function performs (`bookings`, `booking_items`, `booking_cost_breakdowns`, `booking_idempotency_keys`, `booking_status_history`, `audit_logs`), or a trigger raise.
2. **A precondition the route assumes but TEST doesn't satisfy** — e.g. the seed property/unit not being `published`/`available`, or the test student lacking `student.bookings.create` permission, or `is_account_active`/`has_permission` returning false.
3. **The application-layer call** — `route.ts:197-206` calls `supabase.rpc("create_booking", ...)`. If the error path at `route.ts:208-223` doesn't match the actual error message, the fallback at `route.ts:223` returns generic `internal_error` → 500 with no logging.

**The booking route swallows the real RPC error.** At `src/app/api/v1/student/bookings/route.ts:208-223`, the handler maps ~12 specific error-message patterns to structured codes, but anything else falls through to:

```typescript
return fail("internal_error", "Booking creation failed");
```

This discards `error.message` and `error.code`, making the actual root cause invisible without server logs. **Pinpointing GAP-F3's true cause requires capturing that raw error** — see the proposal in `API_1B_B0_GAP_FIX_PROPOSALS.md` §GAP-F3.

---

## 6. Access — re-verified this turn (2026-11-27)

The Chief Engineer's B0.2 instruction authorized read-only SQL introspection. The diagnostic was first executed in a prior turn, then **re-executed this turn** after the operator re-provided the TEST credentials (the prior sandbox recycle had removed `.env.local`). Both runs produce identical evidence; the TEST DB state is unchanged between turns.

**This turn's re-run (connection via pgbouncer port 6543, `psycopg2`, `set_session(readonly=True)`):**

- Connected to `postgres` as `postgres` on PostgreSQL 17.11.
- Diagnostic A (function def): function found, 7273 chars, corrected INSERT columns. ✓
- Diagnostic B (ledger, exact query): 0 rows (ledger uses full filename stems, not bare prefixes).
- Diagnostic B (corrected query): 3 rows — 0094, 0096, 0098 all APPLIED. ✓
- Diagnostic C (table columns): 15 columns, all 6 corrected present, all 4 broken absent. ✓

The diagnostic script is preserved at `/home/z/my-project/scripts/gap_f3_diagnostic_b02.py`. It:

- Runs the user's **exact** Diagnostic A, B, C queries verbatim.
- Additionally runs the corrected ledger query (full filename stems) because the user's exact query returns 0 rows on this ledger (§3.2).
- Uses `set_session(readonly=True)` and performs no writes, no RPC calls, no `DO` blocks.

The re-provided credentials were written to `/home/z/my-project/netlodge/.env.local` (gitignored per `.gitignore:34` `.env*` with `!.env.example` exception — verified before writing). The operator has stated these credentials are to be revoked after the engagement. **No credential values are printed in this report or any tool output** (the DSN is redacted to `postgresql://postgres.mmepornkpjfuvsmbzrlg:***@...` wherever it appears).

---

## 7. Required conclusion

**GAP-F3 classification: Outcome B — migration 0098 is applied and the deployed `create_booking` function uses the corrected column references.**

GAP-F3 is **not** a missing-migration problem. The 500 error has a different root cause, which requires capturing the real RPC error message (currently swallowed by the route handler). The fix proposal is in `API_1B_B0_GAP_FIX_PROPOSALS.md` §GAP-F3. **GAP-F3 is not declared fixed** — Outcome B only rules out the missing-migration hypothesis; the actual runtime failure remains to be pinpointed with the Chief Engineer's authorization to capture the RPC error.

---

*End of B0.2 booking diagnostic report. No migrations applied. No database writes. No `create_booking` invocation.*
