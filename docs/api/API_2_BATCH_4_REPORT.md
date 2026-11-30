# API-2 Batch 4 — Admin Message Leaks and Miscellaneous Validation Risks

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 4 — M-X1–M-X6 + L-7 (admin message leaks + miscellaneous validation)
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `65d336d3f8682c9da4eaa6a06c0c0734bd4a0fdd` (API-2 Batch 3.1)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (M-misc + L clusters)

## Scope

Batch 4 closes the seven findings the audit assigned to it:

- **M-X1** — `student/favourites/route.ts:135` dead `|| true` operand
- **M-X2** — `student/discover/route.ts:31-32` double `requireAccountActive()` call
- **M-X3** — `support/tickets/route.ts:53-69` invalid filters silently dropped (200 unfiltered)
- **M-X4** — `admin/verification/cases/[id]/route.ts:18-34` three sub-queries' `error` unchecked
- **M-X5** — `admin/users/[id]/route.ts:24-27` `user_roles` query `error` unchecked
- **M-X6** — `admin/users/[id]/status/route.ts:86` `.single()` on missing row (error masked as 404)
- **L-7** — 6 admin routes forwarding raw RPC `m`/`msg` in `fail()` (message leaks)

No Critical findings. No authorization, RLS, tenant-boundary, or business-logic changes. No API contract changes (one intended validation-status correction — M-X3, see below). No migrations. No PROD contact.

## Implementation matrix

| Finding | Exact route/file | Existing defect | Intended correction | Regression test |
|---|---|---|---|---|
| M-X1 | `student/favourites/route.ts:135` | `if (existing && (!parsed.data.unit_id \|\| true))` — `\|\| true` makes the `!parsed.data.unit_id` operand dead; the whole guard collapses to `if (existing)`. The inner unit/null branches already handle correctness, so the bug is cosmetic + misleading, not a logic error. | Remove the dead `\|\| true`; the guard becomes `if (existing)` with a comment explaining the inner branches already distinguish unit-level vs property-level duplicates. No behavior change. | Favourites POST still rejects property-level + unit-level duplicates (409); inserts when no duplicate. |
| M-X2 | `student/discover/route.ts:31-32` | `requireAccountActive()` called twice — line 31 result discarded, line 32 destructured. Double auth cost. | Call once, destructure `profileId`. | Discover GET calls `requireAccountActive` exactly once; returns 200. |
| M-X3 | `support/tickets/route.ts:53-69` | Invalid `status`/`priority`/`category` matched against inline allow-lists; a non-matching value silently skipped the `.eq()` → 200 unfiltered (the staff queue appears unfiltered, masking a malformed request). | Replace ad-hoc parsing with a single `.strict()` Zod schema (`ticketQueueSchema`) with enum validators mirroring the DB CHECK constraints (migration 0054). Invalid value → `400 validation_failed` with details. **Intended contract correction**: silent-drop → 400. | Invalid status/priority/category → 400; valid filter → 200; no filters → 200; DB error → 500 (M-S2 preserved). |
| M-X4 | `admin/verification/cases/[id]/route.ts:18-34` | Three sub-queries (`verification_cases`, `verification_documents`, `verification_decisions`) with `error` not destructured/checked → a DB error on docs/decisions silently returned `[]`, masking a real failure as an incomplete case detail. | Destructure + check `error` on all three; `fail("internal_error", "Lookup failed")` + server-side `console.error` on failure. | DB error on any of the 3 → 500 (no leak); all succeed → 200 full detail; missing case → 404. |
| M-X5 | `admin/users/[id]/route.ts:24-27` | Secondary `user_roles` query `error` not checked → DB error silently returned `roles: []`, masking a real failure as an incomplete user detail. | Destructure + check `error`; `fail("internal_error", "Lookup failed")` on failure. | DB error on roles query → 500; both succeed → 200 with roles; missing user → 404. |
| M-X6 | `admin/users/[id]/status/route.ts:86` | `.single()` on `profiles` lookup — a missing row raises `PGRST116` (error, not null); a real DB error was indistinguishable from "user not found" and masked as 404. | Use `.maybeSingle()` + check `error` explicitly: `null` → 404, error → `500 internal_error` (no leak). | DB error → 500 (not masked as 404); missing user → 404; valid change → 200. |
| L-7 | 6 files, 7 sites (see below) | Raw RPC `m`/`msg` forwarded as the `message` in `fail()` — same leak class as the H-leak cluster (Batch 1). | Replace each raw message with a stable client-safe string; preserve the `code`. | Raw RPC text (incl. a planted "SECRET") never appears in the response; `code` preserved; valid workflow still 200. |

### L-7 sites (7 leak points across 6 files)

| File | Site | Old | New (stable) |
|---|---|---|---|
| `admin/users/[id]/roles/route.ts:176` | `missing_permission` | `fail("missing_permission", msg)` | `fail("missing_permission", "Missing permission for this role assignment")` |
| `admin/finance/payouts/[id]/approve/route.ts:29` | `missing_permission` | `fail("missing_permission", m)` | `fail("missing_permission", "Missing permission to approve payouts")` |
| `admin/finance/payouts/[id]/reject/route.ts:33` | `missing_permission` | `fail("missing_permission", m)` | `fail("missing_permission", "Missing permission to reject payouts")` |
| `admin/finance/refunds/[id]/approve/route.ts:48` | `missing_permission` | `fail("missing_permission", m)` | `fail("missing_permission", "Missing permission to approve refunds")` |
| `admin/finance/refunds/[id]/reject/route.ts:48` | `missing_permission` | `fail("missing_permission", m)` | `fail("missing_permission", "Missing permission to reject refunds")` |
| `admin/risk/flags/route.ts:80-81` | `validation_failed` (×2) | `fail("validation_failed", m)` | "A required field is missing" / "One or more fields exceed the maximum length" |
| `admin/risk/flags/[id]/notes/route.ts:39` | `validation_failed` | `fail("validation_failed", m)` | `fail("validation_failed", "Note body is missing or too long")` |

## Files changed

| File | Change |
|---|---|
| `src/app/api/v1/student/favourites/route.ts` | M-X1: removed dead `\|\| true` operand; guard is now `if (existing)` |
| `src/app/api/v1/student/discover/route.ts` | M-X2: single `requireAccountActive()` call |
| `src/app/api/v1/support/tickets/route.ts` | M-X3: `.strict()` `ticketQueueSchema` (status/priority/category enums); invalid → 400 validation_failed |
| `src/app/api/v1/admin/verification/cases/[id]/route.ts` | M-X4: `error` checked on all 3 sub-queries; stable `internal_error` + server-side log |
| `src/app/api/v1/admin/users/[id]/route.ts` | M-X5: `user_roles` query `error` checked; stable `internal_error` |
| `src/app/api/v1/admin/users/[id]/status/route.ts` | M-X6: `.single()` → `.maybeSingle()` + explicit `error` check (DB error → 500, missing → 404) |
| `src/app/api/v1/admin/users/[id]/roles/route.ts` | L-7: stable `missing_permission` message |
| `src/app/api/v1/admin/finance/payouts/[id]/approve/route.ts` | L-7: stable `missing_permission` message |
| `src/app/api/v1/admin/finance/payouts/[id]/reject/route.ts` | L-7: stable `missing_permission` message |
| `src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts` | L-7: stable `missing_permission` message |
| `src/app/api/v1/admin/finance/refunds/[id]/reject/route.ts` | L-7: stable `missing_permission` message |
| `src/app/api/v1/admin/risk/flags/route.ts` | L-7: stable `validation_failed` messages (2 sites) |
| `src/app/api/v1/admin/risk/flags/[id]/notes/route.ts` | L-7: stable `validation_failed` message |
| `src/__tests__/api/api2_batch4_admin_validation.test.ts` | **New** — 29 focused tests for M-X1–M-X6 + L-7 |
| `src/__tests__/app/api/batch3-security-hardening.test.ts` | Updated: the `status=bogus` list test now asserts 400 validation_failed (M-X3 contract correction) |

## Root cause + correction per finding

**M-X1** — The `|| true` operand was a copy-paste leftover. The condition `(!parsed.data.unit_id || true)` is a tautology, so the guard collapsed to `if (existing)`. The inner `if (parsed.data.unit_id) / else` branches already correctly re-query for unit-level vs property-level duplicates, so duplicate detection was never broken — but the dead operand was misleading and a latent trap. Removed it; no behavior change.

**M-X2** — The route called `requireAccountActive()` twice (the first call's returned `profileId` was discarded). Each call resolves the session + queries the profile + checks account-active. Deduped to a single call. The route's auth contract (active account required) is unchanged.

**M-X3** — The staff ticket queue read query params raw and matched each filter against an inline allow-list; a non-matching value silently skipped the `.eq()` clause, returning the full unfiltered queue as 200. A malformed `status=bogus` was indistinguishable from a valid unfiltered request — the officer sees the whole queue, not an error. Replaced the ad-hoc parsing with a single `.strict()` Zod schema (`ticketQueueSchema`) whose enum validators mirror the DB CHECK constraints (migration 0054: `support_tickets_status`, `support_tickets_priority`, `support_tickets_category`). An invalid value now returns `400 validation_failed` with Zod details. This is an **intended contract correction** (silent-drop → 400), documented in the test that previously asserted the old silent-drop behavior. The `page`/`per_page` parsing also moved into the schema (preserving the `max(100)` bound).

**M-X4** — The reviewer case-detail route ran three sub-queries (case, documents, decisions) and destructured only `data` on the latter two. A DB error on the documents or decisions query silently returned `[]`, so the officer saw an incomplete case detail with no indication of failure. All three now destructure + check `error`; a failure returns `500 internal_error` with a server-side `console.error` (code/message/caseId/profileId) and no raw message leak.

**M-X5** — The admin user-detail route's secondary `user_roles` query had the same defect: `error` not destructured. A DB error silently returned `roles: []`. Now checked; failure → `500 internal_error` + server-side log.

**M-X6** — The status-change route used `.single()` on the `profiles` lookup. PostgREST's `.single()` raises `PGRST116` (error) when zero rows match, so a missing user yielded `{data: null, error: {...}}` — and a real DB error yielded the same shape. The route checked only `if (!current) return 404`, so a DB error was masked as "User not found". Switched to `.maybeSingle()` (which returns `{data: null, error: null}` for zero rows) and added an explicit `error` check: `error` → `500 internal_error` (no leak), `null` data → `404`. The downstream history-insert + profile-update + audit flow is unchanged.

**L-7** — Six admin routes mapped a `missing permission` (or `required`/`too long`) RPC error to `fail(code, rawMessage)`, forwarding the raw RPC `message` string to the client. This is the same leak class as the H-leak cluster Batch 1 closed (raw DB/provider/internal text in the response). Each site now forwards a stable client-safe string while preserving the `code` (`missing_permission` / `validation_failed`). The RPC `message` is still logged server-side where the route already does so (or is available via the error object for future logging). No code semantics changed.

## Tests

`src/__tests__/api/api2_batch4_admin_validation.test.ts` — **29 new tests, all passing.**

**M-X3 (6 tests):** invalid status/priority/category → 400 validation_failed; valid status → 200; no filters → 200; DB error → 500 (M-S2 preserved, no leak).

**M-X4 (5 tests):** DB error on case/documents/decisions sub-query → 500 (no leak); all succeed → 200 full detail; missing case → 404.

**M-X5 (3 tests):** DB error on `user_roles` → 500 (no leak); both succeed → 200 with roles; missing user → 404.

**M-X6 (3 tests):** DB error on current-status lookup → 500 (not masked as 404, no leak); missing user → 404; valid change → 200.

**L-7 (8 tests):** each of the 6 routes' leak site returns the correct `code` and **never** contains a planted "SECRET" marker in the response; valid role assignment → 200 (contract preserved).

**M-X1/M-X2 (4 tests):** discover calls `requireAccountActive` exactly once + 200; favourites rejects property-level duplicate (409); rejects unit-level duplicate (409); inserts when no duplicate (<400).

**Updated existing test:** `src/__tests__/app/api/batch3-security-hardening.test.ts` — the `list: invalid uuid-style query is ignored` test (which asserted the old M-X3 silent-drop → 200 contract) now asserts `400 validation_failed` (the corrected M-X3 contract).

Tests assert **observable route behavior** (HTTP status, response body, code, no-leak of planted secrets, contract shape) and **relevant provider/RPC calls**, not implementation details.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 4 focused unit tests | 29 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | **381 passed**, 33 skipped (`blocked.test.ts` stubs, by design) |
| Admin live HTTP suite | **26 passed, 0 failed** (unchanged from Batch 3.1 — no regression) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |
| Route review (authz + contract) | no authorization, RLS, ownership, or tenant-boundary change; response envelopes unchanged (M-X3's silent-drop→400 is the only status-semantics change, and it is an intended correction) |
| DB-interaction review (unchecked errors + unsafe retry) | all newly-checked errors fail-loudly with stable codes; no write path touched, so no retry/idempotency concern |

### Pre-existing-failure check

The one failure observed during the run (`batch3-security-hardening.test.ts:375` — `list: invalid uuid-style query is ignored → expected 200`) was **introduced by Batch 4 by design**: M-X3 changes invalid-filter handling from silent-drop (200) to `400 validation_failed`. The test explicitly asserted the old silent-drop contract that M-X3 corrects. The test was updated to assert the new correct contract. No pre-existing failure is dismissed without evidence.

### Skipped live suites (exact reasons)

| Suite | Reason |
|---|---|
| `http-finance-api` (`run-finance-tests.sh`) | §5 exclusion — payment/payout lifecycle side effects. Batch 4 touches no payment init/verify path; the L-7 finance-route fixes are message-text only (RPC error mapping), covered by mocked-RPC unit tests. |
| `http-payment-api`, `e2e-paystack-real`, other payment/payout/transfer/refund suites | §5 exclusion — real provider side effects. |

Skipped tests are never counted as passed.

## Confirmation: no database changes

No migrations, no RLS policies, no triggers, no grants, no roles, no constraint changes, no TEST/PROD data modifications. All seven findings were resolved at the route/application layer with Zod validation + error-checking + stable message strings.

## Deferred / unresolved items

- **None in Batch 4 scope.** All seven findings (M-X1–M-X6 + L-7) are resolved and verified.
- **M-X7** (dashboard full-table scans + service-role bypass) — NOT in Batch 4 (the audit assigns it to the M-misc table but the programme status doc lists it under Batch 6 / dashboard consistency). Left untouched.
- **L-1–L-6, L-8, L-9** — Batches 5 (L-6 wildcard-select compat) and 6 (L-1–L-5, L-8, L-9 consistency). Not in Batch 4 scope.

## Out-of-scope risks discovered (not addressed in Batch 4)

- The `admin/risk/flags/route.ts` GET handler (line 40) still does `if (error) return ok([], {...total:0})` — the same M-S-class silent-swallow pattern Batch 3 fixed elsewhere. This is a read route not listed in the M-S cluster (M-S1–M-S8) and not assigned to Batch 4. Flagged for a future consistency batch; not touched here.
- `admin/users/[id]/roles/route.ts` GET (line 68) uses a `.select(...)` with a nested `roles!inner(...)` join; if the join shape ever drifts it could throw. Not a Batch 4 finding; not touched.

## Acceptance recommendation

**Batch 4 is ACCEPTED.** All seven assigned findings (M-X1–M-X6 + L-7) are resolved at the route/application layer with no schema, RLS, contract, or authorization changes. The single status-semantics change (M-X3: invalid filter → 400 instead of silent-drop → 200) is an intended, documented correction with an updated regression test. Full unit suite 381/0, admin HTTP 26/0, typecheck/lint/diff/secret-scan clean, no migrations.

**API-2 is NOT complete.** Batches 1, 2, 3 (+3.1), 4 of 6 are published and accepted. Batches 5 (L-6 wildcard-select compat) and 6 (L-1–L-5, L-8, L-9 consistency) remain. API-3 is not started. Production readiness is NOT declared.

---

*End of API-2 Batch 4 report. M-X1–M-X6 + L-7 closed at the route/application layer; no database changes. API-2 Batches 5 and 6 remain pending.*
