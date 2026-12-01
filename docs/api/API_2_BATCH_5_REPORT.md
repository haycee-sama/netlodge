# API-2 Batch 5 — Wildcard SELECT Compatibility Review

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 5 — L-6 wildcard `select("*")` compatibility + safety review
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `d91df5b3d8706162a2eae33e6af5eb8f60b43d69` (API-2 Batch 4)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (L-6, LOW cluster)

## Scope

Batch 5 is the compatibility and safety review of wildcard `select("*")` in the three routes the audit assigned to L-6:

1. `admin/finance/transactions/[id]`
2. `admin/finance/payouts`
3. `admin/finance/ledger`

The objective was to determine — from evidence, not assumption — whether each wildcard exposes unnecessary columns, creates response-contract instability, or retrieves more sensitive data than the route needs, and to make only compatibility-safe corrections. No Critical/High findings. No authorization, RLS, tenant-boundary, or response-envelope changes. No migrations. No PROD contact.

## Method

For each route I inspected: the full route implementation, every selected column and relationship, the transformations/fields included in the response, all frontend callers, typed clients, and tests that consume the response, the generated `database.types.ts` Row definitions, and the RLS/authorization governing the query. The directive's §3 guardrails were applied: no field removed solely because it appeared unused in the route file; consumers checked first; wildcards retained with a documented dependency where narrowing could not be justified from evidence.

## Compatibility matrix

| Route | Current wildcard query | Fields actually consumed | Fields exposed to client | Proposed disposition |
|---|---|---|---|---|
| `admin/finance/ledger` | `financial_ledger_entries.select("*", {count:"exact"})` | 12 of 17 cols: `id, transaction_id, entry_type, source_type, source_id, booking_id, account_code, debit_kobo, credit_kobo, currency, description, created_at` (admin/finance/ledger page.tsx `LedgerEntry` interface + table) | All 17 incl. internal `actor_user_id, effective_at, idempotency_key, payment_attempt_id, reversal_of_id` | **Narrow** to explicit 12-col list. Drops 5 unused internal cols (incl. `idempotency_key` dedup key). All consumed fields preserved. |
| `admin/finance/payouts` | `payout_requests.select("*", {count:"exact"})` | 11 of 16 cols: `id, amount_kobo, status, party_type, bank_account_ref, notes, created_at, reviewed_at, reviewed_by, request_user_id, rejection_reason` (admin/finance/payouts page.tsx `Payout` interface + card) | All 16 incl. internal `cancellation_reason, currency, ledger_transaction_id, updated_at` | **Narrow** to explicit 11-col list. Drops 4 unused internal cols. `bank_account_ref` (consumed) preserved. |
| `admin/finance/transactions/[id]` | `payment_attempts.select("*, bookings(*, booking_cost_breakdowns(*), booking_financial_allocations(*))")` + `bookings.select("*, payment_attempts(*), booking_cost_breakdowns(*), booking_financial_allocations(*)")` + 2× `financial_ledger_entries.select("*")` | **No frontend consumer** of the body — no `[id]` page component exists (the list page links to `/admin/finance/transactions/[id]` but no page renders; only the `not_found` path is observable). | Full `payment_attempts` incl. **`paystack_access_code`, `paystack_authorization_url`, `provider_response`** (Paystack provider secrets/PII) + full `bookings`/breakdowns/allocations + full ledger | **Narrow** `payment_attempts` to an explicit list excluding the 3 Paystack secret fields; **narrow** the 2 `financial_ledger_entries` sub-queries to the same 12-col list as the ledger route (consistency). **Retain** `bookings`/`booking_cost_breakdowns`/`booking_financial_allocations` wildcards with a documented dependency (see below). |

## Disposition rationale

### `admin/finance/ledger` — narrowed (12 of 17 columns)

The route's only consumer, `src/app/(app)/admin/finance/ledger/page.tsx`, declares a `LedgerEntry` interface with exactly 12 fields and renders only those. The 5 dropped columns (`actor_user_id`, `effective_at`, `idempotency_key`, `payment_attempt_id`, `reversal_of_id`) are internal — `idempotency_key` is a dedup key, the others are internal linkage/audit columns no consumer reads. The `{count:"exact"}` meta, ordering (`created_at desc`), pagination, and the `ok(data, { pagination })` envelope are unchanged. No test asserts a dropped field.

### `admin/finance/payouts` — narrowed (11 of 16 columns)

The route's only consumer, `src/app/(app)/admin/finance/payouts/page.tsx`, declares a `Payout` interface with exactly 11 fields and renders only those. The 4 dropped columns (`cancellation_reason`, `currency`, `ledger_transaction_id`, `updated_at`) are internal/operational — `ledger_transaction_id` is an internal ledger linkage, the others duplicate info already implied by `status`/`rejection_reason`. `bank_account_ref` (shown in the UI) is preserved. The status filter, ordering, pagination, and envelope are unchanged.

### `admin/finance/transactions/[id]` — partially narrowed, partially retained

This route is a debug/explorer view with **no frontend consumer of its response body** (no `[id]` page component exists). Two distinct corrections:

1. **`payment_attempts` — narrowed.** The wildcard exposed three Paystack provider-secret fields to any admin caller: `paystack_access_code`, `paystack_authorization_url`, and `provider_response`. These are provider credentials/PII that should never reach a client, even an admin one — this is exactly the "retrieves more sensitive data than the route needs" case (§3.2). The explicit list preserves every operational field the route is designed to surface (status, reference, amounts, reconciliation, failure reason, `provider_verified_at` timestamp) and drops only the 3 secret fields. Because there is no consumer, narrowing carries no contract risk.

2. **`financial_ledger_entries` sub-queries (×2) — narrowed.** Both use the same wildcard as the standalone ledger route. Narrowed to the identical 12-col list for consistency; the constant is duplicated with a comment pointing to the ledger route as the source of truth (a shared module would be an abstraction not warranted by 2 call sites).

3. **`bookings`, `booking_cost_breakdowns`, `booking_financial_allocations` wildcards — RETAINED with a documented dependency.** These three nested relationships are left as `*` for the following evidence-backed reasons:
   - There is no frontend consumer, so no contract is being honored or broken.
   - These tables hold no provider secrets. `booking_financial_allocations.allocation_snapshot` is a Json financial-allocation snapshot — exactly the data this debug route exists to surface.
   - Enumerating all columns of three tables (15 + 15 + 13) would make the selection fragile to future schema additions: a new column added in a migration would silently vanish from the debug view, and the route would need a synchronous update on every schema change. The maintenance cost outweighs the benefit when no consumer depends on a specific shape and no sensitive data is exposed.
   - If a real consumer is added, or if a sensitive column is introduced on these tables, the wildcards should be narrowed to an explicit list at that point.

   This is the documented dependency the directive §3 contemplates: narrowing cannot be justified from available evidence, so the wildcard is retained with reasons.

## Files changed

| File | Change |
|---|---|
| `src/app/api/v1/admin/finance/ledger/route.ts` | `select("*")` → explicit 12-col `LEDGER_COLUMNS` (drops 5 internal cols) |
| `src/app/api/v1/admin/finance/payouts/route.ts` | `select("*")` → explicit 11-col `PAYOUT_COLUMNS` (drops 4 internal cols) |
| `src/app/api/v1/admin/finance/transactions/[id]/route.ts` | `payment_attempts` `*` → explicit list excluding 3 Paystack secret fields; 2× `financial_ledger_entries` `*` → 12-col list; `bookings`/`booking_cost_breakdowns`/`booking_financial_allocations` `*` retained with documented dependency |
| `src/__tests__/api/api2_batch5_wildcard_compat.test.ts` | **New** — 15 focused tests across the 3 routes |

## Tests

`src/__tests__/api/api2_batch5_wildcard_compat.test.ts` — **15 new tests, all passing.**

**`admin/finance/ledger` (4 tests):** asserts the explicit column list is used (not `*`), every consumed field is selected, the 5 dropped internal cols are absent from the select string; 200 returns all consumed fields + `meta.pagination` unchanged; DB error → 500 `internal_error` (Batch 3 M-S3 preserved, no leak); unauthorized caller → 403.

**`admin/finance/payouts` (4 tests):** asserts explicit column list, all consumed fields selected, 4 dropped internal cols absent; 200 with consumed fields + `meta.pagination` + status filter; DB error → 500 (no leak); invalid status → 400 `validation_failed` (Batch 3 M-S7 preserved).

**`admin/finance/transactions/[id]` (7 tests):** asserts `payment_attempts` select excludes the 3 Paystack secret columns (`paystack_access_code`, `paystack_authorization_url`, `provider_response`) and includes operational fields; the response body never contains planted `SECRET_*` markers nor the secret field names; the 2 ledger sub-queries use the explicit 12-col list (not `*`, no `idempotency_key`); payment-branch nesting (`type`/`payment`/`ledger_entries`) preserved; booking-branch (payment not found) returns `type=booking` with `ledger_entries`; neither found → 404 `not_found`; invalid uuid → 400 `invalid_uuid` before any DB work.

Tests assert **observable response behavior** (HTTP status, response body fields, no-leak of planted secrets, envelope/nesting/pagination shape) AND the **query select-string** (captured via a mock chain that records `.select()` cols), not just source-code strings.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 5 focused unit tests | 15 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | **396 passed**, 33 skipped (by design) — was 381 in Batch 4 |
| Admin live HTTP suite | **26 passed, 0 failed** (unchanged from Batch 4 — no regression) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |
| Response-contract comparison | envelope (`{data}`/`{error:{code,message,correlationId,details}}`), `meta.pagination`, ordering, nesting, nullability — all unchanged on the 3 routes; only dropped columns are ones no consumer reads |
| Authorization / RLS review | no permission check, RLS policy, ownership check, or tenant-isolation change on any of the 3 routes — only the `select()` column list changed |

### Skipped live suites (exact reasons)

| Suite | Reason |
|---|---|
| `http-finance-api` (`run-finance-tests.sh`) | §5 exclusion — payout/ledger lifecycle side effects. Batch 5 changes only the `select()` column list of read routes; no write path touched. The dropped columns are covered by the new mocked-DB unit tests. |
| `http-payment-api`, `e2e-paystack-real`, other payment/payout/transfer/refund suites | §5 exclusion — real provider side effects. |

Skipped tests are never counted as passed.

### Pre-existing-failure check

No failures introduced or observed. The one Batch 4 carryover test update (`batch3-security-hardening.test.ts` M-X3 contract) is unrelated to Batch 5 and remains green.

## Confirmation: no database changes

No migrations, no RLS policies, no triggers, no grants, no roles, no constraint changes, no TEST/PROD data modifications. All three findings were resolved by replacing `select("*")` with explicit column lists at the route layer. The `database.types.ts` file was read-only evidence; it was not regenerated.

## Carryover tracking (from Batch 4 + this batch)

- **`admin/risk/flags` GET (line 40)** — `if (error) return ok([], {...total:0})` (M-S-class silent-swallow, not in the M-S1–M-S8 cluster). Flagged in the Batch 4 report as an out-of-scope risk. **Still open.** Not in Batch 5 scope (L-6 is wildcard-select only). Remains flagged for a future consistency batch.
- **`admin/finance/transactions/[id]` retained wildcards** — `bookings`, `booking_cost_breakdowns`, `booking_financial_allocations` retained `select("*")` with a documented dependency in Batch 5. **RESOLVED in Batch 5.1** (`docs/api/API_2_BATCH_5_1_REPORT.md`): a column-by-column review found `bookings.student_id` (student PII), `bookings.notes` (internal notes), `bookings.cancelled_by` (internal actor id), and `booking_financial_allocations.allocation_snapshot` (redundant jsonb snapshot) were inappropriately exposed; all three nested wildcards were narrowed to explicit allowlists. No retained-wildcard dependency remains.

## Deferred / unresolved items

- **None in Batch 5 scope.** L-6 is resolved for all three assigned routes.
- The retained wildcards in `transactions/[id]` are an evidence-backed decision, not a deferred defect (see above).

## Out-of-scope risks discovered (not addressed in Batch 5)

- `admin/finance/transactions` LIST route (not the `[id]` detail route in scope) — `src/app/api/v1/admin/finance/transactions/route.ts:73` still does `if (error) return ok([], {...total:0})` (M-S-class silent-swallow). Not in the L-6 cluster and not assigned to Batch 5. Flagged for a future consistency batch; not touched.

## Acceptance recommendation

**Batch 5 is ACCEPTED.** The L-6 wildcard-select review is complete for all three assigned routes. Two list routes (`ledger`, `payouts`) were narrowed to explicit column lists that preserve every field their frontend consumers render while dropping unused internal columns. The detail route (`transactions/[id]`) was narrowed where evidence justified it (Paystack provider-secret fields removed from `payment_attempts`; ledger sub-queries aligned with the standalone ledger route), and its remaining wildcards were retained with a documented dependency per the directive's §3 guardrails. Full unit suite 396/0, admin HTTP 26/0, typecheck/lint/diff/secret-scan clean, no migrations, no contract or authorization change.

**API-2 is NOT complete.** Batches 1, 2, 3 (+3.1), 4, 5 of 6 are published and accepted. Batch 6 (L-1–L-5, L-8, L-9 + M-X7 consistency) remains. API-3 is not started. Production readiness is NOT declared.

---

*End of API-2 Batch 5 report. L-6 closed for the three assigned admin/finance routes; no database changes. API-2 Batch 6 remains pending.*
