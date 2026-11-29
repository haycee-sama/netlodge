# GAP-F3 Booking RPC — Root-Cause Investigation (Finalized)

**Programme:** NetLodge API — GAP-F3 (`create_booking` returns HTTP 500)
**Task type:** Strictly diagnostic (read-only). No code, migration, RLS, role, grant, data, or credential changes were made in this task.
**Date:** 2026-11-29
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `357ed67d666789561a4a0756e56d7661a1caa3ba` (local = remote; `main` unchanged at `4f0b87e`)
**TEST database inspected:** Supabase project `mmepornkpjfuvsmbzrlg` (read-only catalogue queries only)
**Predecessor:** `docs/api/API_1B_GAP_F3_PART1_DIAGNOSTICS.md` (GAP-F3 Part 1 — diagnostic instrumentation)

---

## 1. Summary

The reported GAP-F3 failure (`POST /api/v1/student/bookings` → HTTP 500) has been investigated read-only across the repository and the TEST database. The originally suspected causes — a missing migration, function-definition drift, an application/RPC argument mismatch, and a schema/type mismatch — are all **disproven** against the live TEST database.

The **probable** cause, supported by read-only catalogue and data-state inspection, is the defense-in-depth KYC trigger `bookings_verify_student_before_insert` (migration 0074): it raises a Postgres exception when the booking student is not KYC-approved, and the TEST database contains **zero** approved student profiles, so the trigger rejects every booking attempt. That rejection is **expected database behaviour** (a legitimate verification gate). The defect surfaced as an HTTP 500 is an **API handling gap**: the route does not map the trigger's message to a `verification_required` client error, so it falls through to the generic `internal_error` 500 fallback.

**Two findings must be kept distinct:**

1. **Probable cause of the observed failure (the 500):** the KYC trigger rejecting an unverified student, combined with the API's failure to map that rejection to a 403. This is supported by read-only inspection but **not yet confirmed by a live HTTP reproduction** that captures the actual `rpc_error_code`.
2. **Confirmed facts (read-only):** migrations applied, deployed function definition, deployed trigger, and the TEST student verification data state. These are recorded in §3 and §4.

The exact live HTTP `rpc_error_code` remains **uncaptured**. The read-only inspection establishes that the trigger is the most likely reachable failure point, but it does **not** prove that no other runtime error can occur before the trigger fires (for example, an exception in `self_profile_id()`, `is_account_active()`, or `has_permission()` would propagate before the booking INSERT and would also surface as a 500). Capturing the live code is a prerequisite for final confirmation and is explicitly out of scope here (it requires creating a real booking, which needs separate authorization — see §6).

---

## 2. Preserved state

| Check | Result |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` (expected) ✓ |
| Local HEAD | `357ed67d666789561a4a0756e56d7661a1caa3ba` (expected) ✓ |
| Remote HEAD | `357ed67d666789561a4a0756e56d7661a1caa3ba` (match) ✓ |
| `main` local | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged) ✓ |
| `main` remote | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged) ✓ |
| Working-tree content changes | none (only untracked diagnostic scripts and this report) ✓ |

No reset, rebase, merge, force-push, or discard performed. No credentials exposed, replaced, rotated, or interrupted. No TEST or PROD data modified.

---

## 3. Confirmed repository evidence

### 3.1 The create_booking route and RPC invocation

`src/app/api/v1/student/bookings/route.ts` (POST handler) calls the RPC with **7 named arguments**:

```
p_unit_id, p_property_id, p_check_in, p_check_out,
p_rental_period, p_idempotency_key, p_request_hash, p_hold_minutes
```

`p_hold_minutes` is read from `platform_config_versions` (`booking.hold_duration_minutes`, fallback 30). The actor (`student_id`) is never taken from the request body; the RPC derives it from `self_profile_id()`.

### 3.2 RPC error handling — the unmapped-500 path

On RPC error the route (lines 208-248) maps ~12 message patterns plus SQLSTATE `23505` to client-friendly codes (401/403/404/409/422). Any **unmapped** error falls through to the GAP-F3 Part 1 diagnostic fallback (lines 229-248): it logs the structured Postgres error (`code`, `message`, `details`, `hint`, payload) server-side with a `correlationId`, and returns HTTP 500 `internal_error` with `details.rpc_error_code` (the opaque SQLSTATE) and the `correlationId`.

**The KYC trigger's message — `'Student verification required before booking. Please complete your KYC verification.'` — matches none of the mapped patterns.** It therefore falls through to the generic 500. This is the API handling gap, independent of whether the trigger is the actual runtime cause.

### 3.3 Migration history defining/replacing create_booking

| Migration | Effect on `create_booking` |
|---|---|
| 0031 | Defines `booking_cost_breakdowns` with columns `rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version` (plus `id, booking_id, created_at`). No `service_rate`/`finding_rate`/`rule_version`/`is_repeat_booking` column is ever defined. |
| 0032 | Original `create_booking` RPC. |
| 0049 | Phase 8.4 fee-waiver at source (re-creates related pricing RPCs). |
| 0094 | Re-creates `create_booking` to populate `booking_items` snapshot columns (GiST exclusion). **Introduces a broken `booking_cost_breakdowns` INSERT** referencing non-existent columns `service_rate, finding_rate, rule_version, is_repeat_booking`. |
| 0096 | Re-creates `create_booking` to call `expire_overlapping_holds_for_unit`. **Re-introduces the same broken INSERT.** |
| **0098** | **Fixes** the INSERT to the correct columns (`service_fee_rate_pct, finding_fee_rate_pct, fee_rule_version, referrer_user_id, currency, rental_period`). Header: "without it, NO booking can be created (the function raises UndefinedColumn on every call)." |
| 0098 rollback | Restores the 0096 (broken) version — provided for completeness, should not be applied. |

The broken column names appear **only** in 0094, 0096, and the 0098 rollback — never as actual table columns in any `CREATE TABLE`/`ALTER TABLE`.

### 3.4 Cost-breakdown schema and enums

`booking_cost_breakdowns` (migration 0031, never altered to add the broken names) has exactly the 0098-correct columns. The `rental_period` enum (`annual|quarterly|semester|monthly`) and `booking_status` enum are defined in 0031 and unchanged by 0094/0096/0098.

### 3.5 Application/RPC argument consistency

The route's 7 named arguments exactly match the deployed function signature (confirmed live in §4.2): `(p_unit_id uuid, p_property_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period, p_idempotency_key text, p_request_hash text, p_hold_minutes integer) RETURNS uuid`. **No argument mismatch.**

---

## 4. Confirmed TEST database evidence (read-only)

**Method:** a single `node pg` connection to the TEST `DATABASE_URL`, opened with `BEGIN READ ONLY` as the **first** statement. `BEGIN READ ONLY` is a hard Postgres guarantee: any write or DDL is rejected and the transaction is aborted for the session's lifetime. All queries were `SELECT`s against `pg_catalog` / `information_schema` / `supabase_migrations.schema_migrations`. **No `create_booking` invocation, no writes, no migration application, no RLS/permission/role/grant changes, no TEST/PROD data modification.** Each query ran in its own `SAVEPOINT` so a missing object would not poison the rest. Scripts persisted under `scripts/gap_f3_*.mjs` (safety-reviewed in §7).

### 4.1 Migrations 0094/0096/0098/0099 — recorded as applied

```
0094_update_create_booking_add_batch_expiry
0096_expired_hold_release_in_create_booking
0098_fix_create_booking_cost_breakdowns_columns   ← the fix IS applied
0099_currency_completeness
```
Total applied: 125; highest version `0113_fix_fresh_install_defects`.

→ **Disproves** the "missing migration 0098" hypothesis.

### 4.2 Deployed create_booking = the 0098-corrected definition

- Signature (live): `(p_unit_id uuid, p_property_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period, p_idempotency_key text, p_request_hash text, p_hold_minutes integer) RETURNS uuid`, `plpgsql`, `SECURITY DEFINER`.
- Function comment (live): "Phase 4.1 (migration 0098): FIXED booking_cost_breakdowns INSERT to use correct column names…".
- The deployed body's `booking_cost_breakdowns` INSERT uses the **correct** columns: `service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version, currency, rental_period`.
- The deployed body calls `expire_overlapping_holds_for_unit` (the 0096 addition).
- All helper functions exist: `self_profile_id`, `is_account_active`, `has_permission`, `has_prior_qualifying_booking`, `expire_overlapping_holds_for_unit`.
- Grants: `authenticated` and `service_role` have `EXECUTE`; `anon`/`PUBLIC` revoked.

→ **Disproves** function-definition drift and the broken-column hypothesis.

### 4.3 booking_cost_breakdowns live columns match the function

Live columns (TEST): `id, booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version, created_at`. Exactly the columns the 0098 INSERT targets.

→ **Disproves** schema/type mismatch.

### 4.4 The booking verification trigger — deployed and enabled

```
bookings_verify_student_before_insert  BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION check_student_verified_for_booking()
  tgenabled = 'O' (enabled, fires on origin)
```
Deployed trigger function body (live):
```sql
begin
  if not public.is_verified(new.student_id, 'student') then
    raise exception 'Student verification required before booking. Please complete your KYC verification.';
  end if;
  return new;
end;
```
`is_verified(p_user uuid, p_type text)` (migration 0012) returns `true` for `'student'` only when a row exists in `student_profiles` with `verification_status = 'approved'`.

### 4.5 TEST student population — zero approved

Direct count of `student_profiles` by `verification_status` (the exact predicate `is_verified` evaluates):

| verification_status | count |
|---|---|
| `not_submitted` | 255 |
| `resubmission_required` | 2 |
| `approved` | **0** |

Total `student_profiles`: 257. Via the `is_verified` function over role-joined profiles: 239 students, 0 verified.

The documented Part 1 reproduction seed (`seed_student_phase57@test.netlodge`) is **not present** in the TEST database (empty result).

### 4.6 Other objects (checked for completeness, not the cause)

- `booking_reference_seq` sequence exists (`relkind = 'S'`).
- `bookings` INSERT constraints: 4 CHECK (date order, hold-expiry consistency, cancellation consistency, hold-when-pending), 3 FK (student/property/cancelled_by → profiles/properties), PK, unique reference. None is the operative cause given the trigger fires first on INSERT.
- Only one other booking trigger: `bookings_sync_items_snapshot` (AFTER UPDATE) — does not fire on INSERT.

---

## 5. Disproven hypotheses

| Candidate cause | Verdict | Evidence |
|---|---|---|
| Missing migration (0098 not applied) | **Disproven** | 0094/0096/0098/0099 all recorded applied; 125 migrations, highest 0113 (§4.1) |
| Function-definition drift | **Disproven** | Deployed body is the 0098-corrected version (§4.2) |
| Application/RPC argument mismatch | **Disproven** | Route's 7 args exactly match deployed signature (§3.5, §4.2) |
| Schema/type mismatch (broken columns) | **Disproven** | Live `booking_cost_breakdowns` columns match the function INSERT (§4.3) |

---

## 6. The KYC-trigger finding (probable cause)

### 6.1 What the evidence supports

The read-only inspection shows that, under the current TEST data state, a `create_booking` call that reaches the booking `INSERT` will fire `bookings_verify_student_before_insert`, which calls `is_verified(student, 'student')`. Because **0 of 257** `student_profiles` rows are `approved`, that call returns `false` and the trigger raises a Postgres exception. The exception propagates out of the `SECURITY DEFINER` RPC to the route, where — because the trigger's message is not in the mapped-pattern list — it falls through to the generic 500 diagnostic fallback. This is consistent with the reported symptom and with the Part 1 doc's own leading hypothesis (`P0001` → RAISE → the KYC trigger).

### 6.2 What the evidence does NOT establish

- The **exact live HTTP `rpc_error_code` has not been captured.** A live reproduction (a real authenticated booking request) was not performed in this task and, per the Part 1 doc, requires separate authorization because it creates a real booking.
- The read-only inspection does **not** prove `P0001` is the *only* reachable runtime error. Errors raised *before* the booking INSERT — for example inside `self_profile_id()`, `is_account_active()`, or `has_permission()` — would also propagate to the route and surface as a 500, and would not be ruled out by catalogue inspection alone. The trigger is the **most likely** reachable failure point given the data state, not a certainty.
- The TEST data state (zero approved students) is a property of the **environment**, not a defect in the trigger. The trigger is correct defense-in-depth KYC enforcement (Rule 5); it is doing exactly what it was designed to do.

### 6.3 Two distinct findings

1. **Expected database rejection.** The trigger correctly rejects bookings from unverified students. This is intended behaviour and must be preserved.
2. **Incorrect HTTP handling.** The route maps that rejection to a generic `internal_error` 500 instead of a `verification_required` 403. This is the API defect that turns an expected rejection into a reported "500". It is the part that is appropriate to fix in application code.

---

## 7. Inspection scripts — safety review

Four scripts were created by this diagnostic task and are retained as reproducible evidence artifacts:

| Script | Purpose |
|---|---|
| `scripts/gap_f3_readonly_inspect.mjs` | Migrations applied; deployed `create_booking` signature/body; live `booking_cost_breakdowns` columns; grants; helper functions. |
| `scripts/gap_f3_followup_inspect.mjs` | Migration version storage format; 0098 applied confirmation. |
| `scripts/gap_f3_trigger_inspect.mjs` | Trigger deployment; `is_verified`; sequence; `bookings` constraints; student verification summary. |
| `scripts/gap_f3_verify_status_inspect.mjs` | `student_profiles` `verification_status` distribution (decisive evidence). |

**Safety review results:**
- All four open the TEST connection with `BEGIN READ ONLY` as the first statement (hard Postgres read-only guarantee). ✓
- All queries are `SELECT`s against `pg_catalog` / `information_schema` / `supabase_migrations.schema_migrations`. ✓
- **No write or DDL operations** anywhere in the scripts (`INSERT`/`UPDATE`/`DELETE`/`CREATE`/`ALTER`/`DROP`/`GRANT`/`REVOKE`/`TRUNCATE` — none present). ✓
- **No embedded secrets, connection strings, tokens, or passwords.** `DATABASE_URL` is read from `.env.local` at runtime and never echoed; the only `DATABASE_URL` string in the scripts is the abort message "DATABASE_URL not found in .env.local". ✓
- **No `create_booking` invocation, no RPC calls, no booking creation, no TEST/PROD data modification.** ✓
- Each query runs in its own `SAVEPOINT` so a missing object aborts only that query, not the session. ✓

The scripts are safe, credential-free, read-only, and appropriate to retain. They are included in this commit so the evidence is reproducible.

---

## 8. Minimal remediation proposal (NOT implemented in this task)

This proposal is for separate authorization. It is the **smallest** application correction and intentionally does **not** touch the database, the trigger, migrations, RLS, or TEST/PROD data.

### 8.1 API correction — map the KYC rejection to 403

In `src/app/api/v1/student/bookings/route.ts`, add a mapped branch **before** the generic 500 fallback (before line 229), mirroring the existing pattern:

```ts
// Student must be KYC-approved to book (defense-in-depth trigger from
// migration 0074). The database raises this as a P0001 RAISE; map it to a
// 403 verification_required instead of the generic 500 fallback.
if (/verification required before booking/i.test(msg)) {
  return fail("verification_required", "Student verification required before booking. Please complete your KYC verification.");
}
```

`fail("verification_required", ...)` must produce HTTP 403 (confirm against `src/lib/api/response.ts`'s status mapping; if `verification_required` is not a mapped code, add it to the status table there). Properties of this change:

- **Preserves the trigger and its security purpose** — the database still rejects unverified students; the API only changes how that rejection is surfaced.
- **Does not expose raw SQL errors or database internals** — the client receives the stable `verification_required` code and a human message, not the SQLSTATE, schema names, or stack traces. The server-side diagnostic log + `correlationId` from GAP-F3 Part 1 remain for the genuinely-unmapped errors.
- **No change to the response contract for success or already-mapped errors.** The new branch only catches the one message that currently falls through.
- **Correlation-ID behaviour unchanged** — the new branch returns before the `cid = randomUUID()` block, exactly like the other mapped branches (e.g. `23505`), so mapped errors do not allocate a correlation ID, consistent with existing behaviour.

### 8.2 Unit tests

Add tests to `src/__tests__/app/api/v1/student/bookings/route.test.ts`:

1. **KYC rejection maps to 403 `verification_required`.** Mock the Supabase client so `rpc("create_booking", ...)` resolves with `error = { code: "P0001", message: "Student verification required before booking. Please complete your KYC verification." }`. Assert the response is HTTP 403, `error.code === "verification_required"`, the human message is present, and **no** `correlationId`/`rpc_error_code` is in the body (because it took the mapped branch).
2. **Unrelated RPC error remains generic 500.** Mock `rpc` to resolve with `error = { code: "23503", message: "insert or update on table violates foreign key constraint" }` (a message matching none of the mapped patterns). Assert HTTP 500, `error.code === "internal_error"`, `details.rpc_error_code === "23503"`, a `correlationId` is present, and the raw message is **not** in the body.
3. **No-leak regression.** Assert the raw SQL message string never appears in either response body.
4. **Existing mapped errors unchanged.** Re-run an existing assertion that `23505` → 409 `conflict` still holds, to guard against the new branch shadowing it.

These tests are pure unit tests (mocked RPC) — they do not require a database, a KYC-approved student, or a live booking.

### 8.3 Out of scope for this fix

- Do **not** drop or disable `bookings_verify_student_before_insert`. It is correct defense-in-depth.
- Do **not** roll back migration 0098. The deployed function is correct.
- Do **not** alter `is_verified` semantics.
- Do **not** seed or approve students as part of the API fix (that is a separate TEST-fixture concern, §9).

---

## 9. TEST KYC-approved student fixture — proposal (NOT implemented)

A valid KYC-approved student is needed for TEST integration testing of the booking happy path. This must **not** be achieved by directly editing `student_profiles`, bypassing verification, or fabricating approval evidence. Proposed legitimate mechanism, pending authorization:

### 9.1 Identify the legitimate bootstrap path

Audit `scripts/install/` (`fresh_install.sh`, `migrate.py`, `verify_schema.py`) and `scripts/bootstrap-supabase.ts` to find the intended seed mechanism. The Part 1 doc references `scripts/install/seed_public_discovery.py` and a seed student `seed_student_phase57@test.netlodge` — but that account is **absent** from TEST, and `student_profiles.verification_status` for all 257 rows is `not_submitted` or `resubmission_required`. This indicates the bootstrap seeds profiles but never advances any to `approved` through the real verification flow.

### 9.2 Use the real verification flow

A legitimate KYC-approved fixture should be produced by exercising the **actual** verification submission + approval path (the `verification_cases` / admin-approval RPCs and triggers that the production KYC flow uses), not by a direct `UPDATE student_profiles SET verification_status='approved'`. This keeps the fixture representative and exercises the same code paths a real approved student would.

### 9.3 Required safeguards (must be in place before any fixture work)

- **Authorization:** seeding/approving a student in TEST is a TEST-data write and must be explicitly authorized (the programme safety rule blocks database writes without it).
- **TEST-only:** the fixture must target the TEST project only; no PROD access or changes.
- **Audit trail:** the approval should be recorded through the normal `verification_cases` / `audit_logs` mechanism so it is auditable, not a silent backdoor.
- **Idempotency / repeatability:** the bootstrap step should be re-runnable (idempotent) so a fresh TEST install always yields exactly one approved student.
- **No bypass of enforcement:** the fixture must not weaken `is_verified`, the trigger, or any RLS policy.

### 9.4 Suggested minimal fixture (subject to authorization)

Add a bootstrap step (e.g. `scripts/install/seed_verified_test_student.py` or an extension of the existing seed script) that, for the TEST project only: (a) ensures the seed student profile exists, (b) submits a verification case through the real submission RPC, (c) approves it through the real admin-approval RPC as a service role, leaving the standard audit trail. This makes the approved student a first-class, auditable, reproducible TEST fixture rather than a manual data hack. The exact RPCs and required approver role must be confirmed against the verification module before implementation.

---

## 10. Verification performed in this task

- **Git state verified** (branch, local/remote HEAD, `main` local/remote, working tree) — §2.
- **Read-only TEST inspection** performed via `BEGIN READ ONLY` catalogue queries — §4, §7.
- **Script safety scan** (no secrets, no writes, all read-only) — §7.
- **Repository evidence** re-confirmed (route, migrations, schema) — §3.

No typecheck/lint/test run is applicable to this task: **no application code is changed.** The only deliverables are the diagnostic report (this file) and the four read-only inspection scripts. `git diff --check` will be run before commit to confirm no whitespace errors in the staged files.

---

## 11. Safety and boundaries honored

- ✓ Read-only TEST inspection only (`BEGIN READ ONLY` + catalogue `SELECT`s); no `create_booking` invocation, no writes, no migration application, no RLS/permission/role/grant changes, no TEST/PROD data modification.
- ✓ No API fix implemented; no TEST student created/approved; no migration applied; no PROD access.
- ✓ Hypotheses distinguished from confirmed facts: the trigger is the **probable** cause, the live `rpc_error_code` is explicitly **uncaptured**, and earlier runtime errors are **not** excluded.
- ✓ The intended database rejection (KYC gate) is distinguished from the API's incorrect HTTP 500 handling.
- ✓ No credentials printed, exposed, replaced, rotated, or interrupted.
- ✓ `main` untouched; feature branch advanced only by this diagnostic commit.

---

## 12. Stop condition

This task stops at the finalized evidence-based report and the proposed (not implemented) minimal remediation. The API fix (§8) and the TEST KYC fixture (§9) await separate authorization. No fix has been applied; no TEST/PROD data has been modified; no migration has been applied.

---

*End of GAP-F3 finalized root-cause investigation.*
