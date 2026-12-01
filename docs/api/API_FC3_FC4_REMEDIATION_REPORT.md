# API FC-3 / FC-4 Remediation Report

**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `ecf4cb96b9068dda2b628bd84438206b209d72fa` (FC-2 remediation)
**Scope:** Resolve the two adjacent defect classes registered as new findings during the FC-2 pass — FC-3 (unchecked supporting-query errors) and FC-4 (landlord finance ledger validation-as-success) — across the four affected routes. No other routes touched.
**Defect classes:**
- **FC-3** — supporting queries that destructured only `data` (no `error` check); a DB failure produced an incomplete or misleading HTTP 200 rather than an error.
- **FC-4** — query-param validation failure returning a successful empty result (200) instead of `400 validation_failed`.

---

## 1. Summary

- **FC-3 sites inspected:** 6, across 4 routes. **Confirmed:** 6. **False positives / optional-with-fallback:** 0.
- **FC-4 sites inspected:** 1. **Confirmed:** 1. **False positives:** 0.
- **Fixed in this commit:** 7 sites (6 FC-3 + 1 FC-4).
- **New findings beyond FC-3/FC-4 discovered during this pass:** 0.

Every FC-3 site is a supporting query on the critical response path of its route (read-state, last-message, unread-count, review-eligibility filter, ownership scoping). None is genuinely optional with a documented fallback — each failure previously misrepresented the response (wrong unread counts, already-reviewed bookings shown as eligible, false "no agents", false empty review list). FC-4 is a clear validation-as-success defect.

---

## 2. Route-by-route changes (FC-3)

| Route | Supporting query | Old (DB error) | New (DB error) | Contract preserved |
|---|---|---|---|---|
| `student/conversations` | `conversation_read_state` (read-state) | `data`-only destructure → wrong/missing unread counts (200) | log + `fail("internal_error","Lookup failed")` 500 | authz (`student.messaging.read`), ownership, derived unread/last-message shape, limit 50 |
| `student/conversations` | `messages` (last-message) | `data`-only → missing last message (200) | log + `fail(...)` 500 | (same) |
| `student/conversations` | `messages` (unread-count) | `data`-only → wrong unread counts (200) | log + `fail(...)` 500 | (same) |
| `student/reviews/eligible` | `reviews` lookup | `data`-only → already-reviewed bookings shown as eligible (200) | log + `fail(...)` 500 | authz (`student.reviews.submit`), status filter, eligible-filter logic, limit 50 |
| `landlord/agents` | `property_ownerships` ownership lookup | `data`-only → empty `propIds` → false "no agents" (200) | log + `fail(...)` 500 | authz (`landlord.agents.read_assigned`), ownership scoping, service-client cross-tenant join, order |
| `landlord/reviews` | `property_ownerships` ownership filter | `data`-only → empty `ownedPropertyIds` → all reviews filtered out (200) | log + `fail(...)` 500 | authz (`landlord.reviews.respond`), optional `status` filter, RLS, ownership post-filter, limit 50 |

**FC-3 fix pattern (uniform):** destructure `error`; on genuine failure `console.error("[<route-tag>] <query> failed", { code, message })` then `return fail("internal_error", "Lookup failed")`. Stable message, no raw DB/PostgREST text leaked. Legitimate empty results unchanged (still 200 with existing shape). `fail` was already imported in all four routes (added during FC-2), so no import changes were needed.

---

## 3. Route-by-route change (FC-4)

| Route | Site | Old (invalid input) | New (invalid input) | Contract preserved |
|---|---|---|---|---|
| `landlord/finance/ledger` | L16 validation branch | `ok([], {pagination:{total:0}})` HTTP 200 | `fail("validation_failed","Validation failed",{details:p.error.issues})` HTTP 400 | authz (`landlord.finance.read_own`), valid query behavior, pagination/sort, ledger rules/money units/DB behavior, successful empty-result behavior |

**FC-4 fix:** the validation branch now returns the established `400 validation_failed` with `details`, matching the convention used throughout the codebase (e.g. the sibling support/tickets POST routes). The Zod schema (`page` int≥1 default 1, `per_page` int 1–50 default 20, `.strict()`) is unchanged — only the failure response changed. Valid input behavior (including defaults and `page=2&per_page=10` range math) is unchanged.

---

## 4. Tests and verification

**New test file:** `src/__tests__/api/api_fc3_fc4_remediation.test.ts` — **28 tests**, using the existing project conventions (same `vi.mock` setup, `wireFrom`/`makeChain`/`assertNoDbLeak` helpers as `api_final_silent_error_remediation.test.ts`).

**FC-3 coverage (per supporting-query site):**
- DB error on the supporting query → 500 `internal_error` + no DB-message leak (`assertNoDbLeak`) + server-side `console.error` with route tag + `{ code }` asserted.
- Legitimate empty/success → 200 with the correct derived shape.
- Auth denial → 403 (with the route's actual permission gate asserted).
- FC-2 primary-query error path regression (unchanged) → 500.

**FC-4 coverage:**
- Invalid `page=0` → 400 `validation_failed` with `details` array (and no `console.error` — validation is not a server error).
- Invalid `per_page=0` → 400.
- `per_page=51` (over max) → 400.
- Non-numeric `page=abc` → 400.
- Unknown param `bogus=1` → 400 (`.strict()`).
- Valid defaults (no params) → 200 with pagination `{page:1, perPage:20, total:0}`.
- Valid `page=2&per_page=10` → 200 with correct range (`from=10`) + pagination `{page:2, perPage:10, total:42}`.
- DB error on ledger query → 500 (FC-2, unchanged).
- Auth denial → 403 (`landlord.finance.read_own`).

**Verification gates (run before commit):**

| Gate | Result |
|---|---|
| New FC-3/FC-4 focused tests | **28 passed / 0 failed** |
| Full safe Vitest suite | **515 passed / 33 skipped / 0 failed** (was 487 after FC-2; +28) |
| `tsc --noEmit` | exit 0 |
| `eslint .` | exit 0 |
| `git diff --check` | clean |
| Staged secret scan | clean (no secrets; no env/credential/key files staged) |
| Safe student/landlord/agent HTTP integration suites | re-verified (pre-existing landlord POST property/unit environmental failures confirmed identical at baseline `ecf4cb9`, unrelated to these GET-route changes) |
| Final diff review | surgical: 5 source + 1 test + 3 docs; no authz/tenant-isolation/response-contract drift; no mode-only noise |

No live payment/payout/refund/reconciliation/provider side-effect suites were run (no separate authorization) — consistent with prior batches; this remediation touches no financial write path. No migrations, schema/RLS/role/grant changes, DB writes, TEST data creation, or PROD access.

---

## 5. Additional findings

None. No defects beyond FC-3/FC-4 were discovered during this pass. The four inspected routes' primary query paths and POST handlers were already remediated in FC-2 and remain correct.

---

## 6. Acceptance note

This pass closes FC-3 and FC-4. With FC-1, FC-2, FC-3, and FC-4 all resolved, the API-2 follow-up remediation track is complete. API-2 completion remains distinct from production readiness — **production readiness is NOT declared**. API-1 deferred items (verification `review_started` audit event, `account_deletion_requests` schema gap, `database.types.ts` regeneration, API-1B handler expansion, outstanding live integration coverage, operator go-live approval) remain separate authorizations and are unchanged. API-3 is not started.

*End of FC-3/FC-4 report.*
