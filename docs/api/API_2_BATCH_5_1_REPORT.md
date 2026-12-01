# API-2 Batch 5.1 — Verify Retained Nested Wildcards

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 5.1 — focused review of the three nested wildcards retained in Batch 5
**Date:** 2026-12-01
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `9bf2d490c2311ffa3a9b178559929ec15918cce4` (API-2 Batch 5)
**Scope:** `admin/finance/transactions/[id]` nested relationships `bookings(*)`, `booking_cost_breakdowns(*)`, `booking_financial_allocations(*)`

## Background

Batch 5 provisionally retained three nested `select("*")` wildcards in `admin/finance/transactions/[id]/route.ts`, documenting a dependency: no frontend consumer of the route body, no provider secrets on those tables, and an enumeration-fragility cost. Batch 5 was accepted with the condition that a focused column-by-column review confirm whether the wildcards can safely remain. This is that review.

## Method

For each of the three nested tables I produced a column-by-column inventory from `src/lib/supabase/database.types.ts` (Row types) and the migration that defines the table (`0031_booking_engine_schema.sql`, `0036_financial_ledger.sql`). Each column was classified by data category (personal/financial/provider/operational/internal), judged for necessity to a *finance transaction detail* view, and checked against every actual consumer (frontend page, application client, test, documented API contract). The "no frontend consumer" claim from Batch 5 was re-verified across the whole repository.

## Re-verification: no consumer of the route body

The Batch 5 claim was confirmed and strengthened:

- The **only** frontend reference to the detail path is `src/app/(app)/admin/finance/transactions/page.tsx:62` — a `<Link href>` to `/admin/finance/transactions/${p.id}`. **No `[id]/page.tsx` component exists**, so the link 404s at the page layer and never fetches the API route body.
- **Zero `fetch()` calls** target `admin/finance/transactions/<id>` anywhere in the codebase.
- The **only** test that imports the detail route is the Batch 5 regression test (`api2_batch5_wildcard_compat.test.ts`). Every other test reference imports the **LIST** route (`transactions/route.ts`), not `[id]`.
- Remaining references are docs/inventory metadata, not consumers.

Conclusion: no frontend page, no application client, no test (other than the Batch 5 regression test), and no documented API contract reads the detail route's response body. Narrowing carries no contract risk.

## Column-by-column inventory

### `bookings` (15 columns) — **NARROWED**

| Column | DB type | Category | Necessary for finance detail? | Disposition |
|---|---|---|---|---|
| `id` | uuid | operational | yes (linkage key) | keep |
| `reference` | text | operational | yes (human txn ref) | keep |
| `status` | booking_status enum | operational | yes | keep |
| `check_in_date` | date | operational | yes (txn context) | keep |
| `check_out_date` | date | operational | yes | keep |
| `rental_period` | rental_period enum | operational | yes | keep |
| `created_at` | timestamptz | operational | yes | keep |
| `student_id` | uuid | **personal (student identifier)** | **no** — finance view, not identity | **drop** |
| `property_id` | uuid | operational | no — not finance-purpose | drop |
| `notes` | text | **internal notes** | no | **drop** |
| `hold_expires_at` | timestamptz | operational | no | drop |
| `cancellation_reason` | text | internal | no | drop |
| `cancelled_at` | timestamptz | internal | no | drop |
| `cancelled_by` | uuid | **internal actor id** | no | **drop** |
| `updated_at` | timestamptz | internal | no | drop |

`student_id` (a student PII identifier) and `notes` (free-text internal notes) are exactly the categories the Batch 5.1 directive flagged ("student identifiers and contact information, internal notes"). This route is scoped to `finance.transactions.read`, not student identity, so exposing `student_id` is inappropriate. Allowlist: `id, reference, status, check_in_date, check_out_date, rental_period, created_at` (7 of 15).

### `booking_financial_allocations` (13 columns) — **NARROWED**

| Column | DB type | Category | Necessary? | Disposition |
|---|---|---|---|---|
| `id` | uuid | operational | yes | keep |
| `booking_id` | uuid | linkage | yes | keep |
| `payment_attempt_id` | uuid | linkage | yes | keep |
| `transaction_id` | uuid | linkage | yes | keep |
| `rent_kobo` | bigint | financial | yes (core) | keep |
| `service_fee_kobo` | bigint | financial | yes | keep |
| `finding_fee_kobo` | bigint | financial | yes | keep |
| `legal_fee_kobo` | bigint | financial | yes | keep |
| `caution_fee_kobo` | bigint | financial | yes | keep |
| `total_kobo` | bigint | financial | yes | keep |
| `referrer_user_id` | uuid | personal-lite (referrer) | marginal | keep (attribution is finance-relevant) |
| `referrer_attributed` | bool | operational | yes | keep |
| `created_at` | timestamptz | operational | yes | keep |
| `allocation_snapshot` | **jsonb** | **snapshot (directive-flagged)** | **no** — redundant | **drop** |

`allocation_snapshot` is `jsonb not null`, documented in `0036_financial_ledger.sql:165` as "full cost snapshot at allocation time" — a denormalized blob duplicating the typed kobo columns already returned by the same query. It is the "snapshots" category the directive flags. Dropping it removes redundant bulk and an unbounded Json surface from the response. Allowlist: all columns except `allocation_snapshot` (12 of 13).

### `booking_cost_breakdowns` (15 columns) — **NARROWED**

| Column | DB type | Category | Necessary? | Disposition |
|---|---|---|---|---|
| `id` | uuid | operational | yes | keep |
| `booking_id` | uuid | linkage | yes | keep |
| `rent_kobo` | bigint | financial | yes | keep |
| `service_fee_kobo` | bigint | financial | yes | keep |
| `finding_fee_kobo` | bigint | financial | yes | keep |
| `legal_fee_kobo` | bigint | financial | yes | keep |
| `caution_fee_kobo` | bigint | financial | yes | keep |
| `total_kobo` | bigint | financial | yes | keep |
| `currency` | text | financial | yes | keep |
| `rental_period` | rental_period enum | operational | yes | keep |
| `referrer_user_id` | uuid | personal-lite (referrer) | yes (attribution) | keep |
| `service_fee_rate_pct` | numeric | financial | yes | keep |
| `finding_fee_rate_pct` | numeric | financial | yes | keep |
| `created_at` | timestamptz | operational | yes | keep |
| `fee_rule_version` | text | **internal config versioning** | no | **drop** |

All columns are pure financial-breakdown data = the route's exact purpose; no PII, no secrets. Only `fee_rule_version` (internal config versioning) is dropped. Allowlist: 14 of 15. Narrowing this table too removes the last wildcard from the route and keeps all three nested selections uniformly explicit.

## Disposition summary

All three nested wildcards were **narrowed to explicit allowlists**. None were retained:

| Nested table | Before | After | Dropped (and why) |
|---|---|---|---|
| `bookings` | `*` (15 cols) | 7-col allowlist | `student_id` (student PII), `notes` (internal notes), `cancelled_by` (internal actor), `cancellation_reason`, `hold_expires_at`, `property_id`, `updated_at` |
| `booking_financial_allocations` | `*` (13 cols) | 12-col allowlist | `allocation_snapshot` (redundant jsonb snapshot, directive-flagged) |
| `booking_cost_breakdowns` | `*` (15 cols) | 14-col allowlist | `fee_rule_version` (internal config versioning) |

No bare `*` remains in the route's nested selections. Response nesting, aliases, nullability, ordering, and the `type`/`payment`/`booking`/`ledger_entries` envelope are unchanged. Authorization (`finance.transactions.read`), RLS, rate-limiting, and the payment-then-booking lookup order are unchanged.

## Files changed

| File | Change |
|---|---|
| `src/app/api/v1/admin/finance/transactions/[id]/route.ts` | Added `BOOKINGS_COLUMNS`, `BOOKING_COST_BREAKDOWNS_COLUMNS`, `BOOKING_FINANCIAL_ALLOCATIONS_COLUMNS` constants; replaced the three `*` nested wildcards (in both the payment-branch and booking-branch `select()` calls) with the explicit allowlists; updated the in-file rationale comment. |
| `src/__tests__/api/api2_batch5_wildcard_compat.test.ts` | Added 6 Batch 5.1 tests (see below). |

## Tests

Six new tests added to `api2_batch5_wildcard_compat.test.ts` (21 total now: 15 Batch 5 + 6 Batch 5.1). Per the directive, the tests inspect the **actual nested PostgREST select string** passed to `.select()` — not a mocked response object that already omits the fields. A disallowed column absent from the select string is unretrievable by construction.

A `nestedSelect(sel, rel)` helper extracts the parenthesized sub-selection for a given relationship (e.g. `bookings(id, reference, ...)` → `id, reference, ...`), balancing parentheses so assertions are scoped to the correct nested table rather than the whole select string (which legitimately still contains `student_id` on `payment_attempts`).

- **payment-branch nested allowlist:** each of `bookings(...)`/`booking_cost_breakdowns(...)`/`booking_financial_allocations(...)` is non-empty, not `*`, and free of its disallowed columns.
- **booking-branch nested allowlist:** same assertions for the booking-branch `select()`.
- **allowlist completeness:** every *allowed* column IS requestable (proves the allowlist isn't accidentally too narrow).
- **no bare `bookings(*)` / `booking_cost_breakdowns(*)` / `booking_financial_allocations(*)`:** regex guard against any nested wildcard.
- **booking-branch top-level bookings select is not `*`.**
- **no-leak via select:** planted sensitive column names are absent from their own sub-selections, while allowed financial data (e.g. `total_kobo: 57500`, `reference: BK-1`) is surfaced.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 5 + 5.1 focused unit tests | 21 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | **402 passed**, 33 skipped (was 396 in Batch 5) |
| Admin live HTTP suite | **26 passed, 0 failed** (no regression) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |
| Authorization / RLS review | no permission check, RLS policy, ownership check, or tenant-isolation change — only nested `select()` column lists changed |

### Skipped live suites

| Suite | Reason |
|---|---|
| `http-finance-api`, `http-payment-api`, e2e-paystack-real, other payment/payout/transfer/refund suites | §4 exclusion — real provider / financial side effects. Batch 5.1 changes only nested `select()` column lists on a read-only admin detail route; no write path touched. The dropped columns are covered by the new select-string unit tests. |

Skipped tests are never counted as passed.

## Confirmation: no database changes

No migrations, no RLS policies, no triggers, no grants, no roles, no constraint changes, no TEST/PROD data modifications. `database.types.ts` was read-only evidence; not regenerated.

## Carryover tracking (unchanged from Batch 5, kept for Batch 6)

- **`admin/risk/flags` GET (line 40)** — `if (error) return ok([], {...total:0})` (M-S-class silent-swallow). Open.
- **`admin/finance/transactions` LIST (line 73)** — same silent-swallow pattern. Open.
- **Other Batch 6 items** — L-1–L-5, L-8, L-9 + M-X7 consistency (pagination helper, uuid path validation, koboAmount reuse, auth-gate alignment, dashboard scans).

The Batch 5 "retained wildcards" carryover is now **resolved** by this batch — all three nested wildcards were narrowed, so there is no longer a "narrow if a consumer is added" deferred dependency.

## Acceptance recommendation

**Batch 5.1 is ACCEPTED.** The column-by-column review found that the three retained nested wildcards inappropriately exposed a student PII identifier (`bookings.student_id`), free-text internal notes (`bookings.notes`), an internal actor id (`bookings.cancelled_by`), and a redundant jsonb snapshot blob (`booking_financial_allocations.allocation_snapshot`) to any admin caller of `finance.transactions.read` — categories the directive explicitly flagged. All three wildcards were narrowed to evidence-backed explicit allowlists preserving every column necessary for a finance transaction detail view. Response nesting, envelope, nullability, ordering, authorization, and RLS are unchanged. Full unit suite 402/0, admin HTTP 26/0, typecheck/lint/diff/secret-scan clean, no migrations. The Batch 5 "retained wildcards" carryover is closed.

**API-2 is NOT complete.** Batches 1, 2, 3 (+3.1), 4, 5, 5.1 of 6 are published and accepted. Batch 6 remains. API-3 is not started. Production readiness is NOT declared.

---

*End of API-2 Batch 5.1 report. All three retained nested wildcards narrowed to explicit allowlists; no database changes. Batch 6 remains pending.*
