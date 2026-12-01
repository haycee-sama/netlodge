# API-2 Batch 6 — Final Validation and Dashboard Query Consistency

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 6 — final planned implementation batch of API-2
**Date:** 2026-12-01
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `fecdd6799a64fe1897f2d14084a5d30d11652b55` (API-2 Batch 5.1)
**Scope:** L-1–L-5, L-8, L-9, M-X7 dashboard full-table scans, plus the two tracked silent-swallow carryovers

## Preflight note

Starting commit confirmed: local HEAD = remote = `fecdd67`; `main`/`origin/main` = `4f0b87e`; TEST project `mmepornkpjfuvsmbzrlg` (no PROD contact); `.env.local` `0600`/git-ignored; 6 `gap_f3_*` scripts preserved. Working tree had 0 staged / 0 unstaged content changes and 0 untracked non-`gap_f3` files. The branch was at the expected commit (not behind), so the strict-ancestor fast-forward caveat did not apply.

**`core.fileMode` setting:** `false` (introduced locally in Batch 5.1 to accommodate sandbox-injected executable-bit drift on tracked files). Because `git diff`/`git status` suppress mode-only differences under this setting, the file-mode integrity audit did **not** rely solely on git's suppressed detection. An independent check (`git ls-tree -r --full-tree HEAD` + `os.lstat`, bypassing `core.fileMode`) confirmed all 829 mode divergences are mode-only (`100644`→`100755` on the filesystem, HEAD content hash matching the working tree) — the same sandbox artifact Batch 5.1 documented. No content divergence, no unexplained changes. The Batch 6 commit stages only content changes; mode-only drift is excluded.

## Findings addressed

All eight documented findings (L-1–L-5, L-8, L-9, M-X7) were resolved, and both tracked silent-swallow carryovers were closed. No finding was deferred.

### L-1 — pagination helper adoption (RESOLVED)

**Issue:** 11 list routes used inline `per_page` (snake_case, max 50) or manual `Math.min(50,…)` parsing instead of the shared `paginationSchema` (camelCase `perPage`, max 100).

**Resolution:** Added `paginationQuerySchema` to `src/lib/api/validation.ts` — a plain `ZodObject` (so routes can `.extend()`/`.merge()`/`.strict()` on it) that accepts both `perPage` (canonical, max 100, default 20) and the legacy `per_page` alias (max 100, optional). A `per_page`/`perPage` value > 100 is **rejected with 400**, not silently clamped. Routes resolve `parsed.data.per_page ?? parsed.data.perPage` so an explicit `?per_page=` is honored.

**Routes converted (10 of 11 listed):** `student/bookings`, `student/payments`, `student/discover`, `student/favourites`, `verification/cases`, `landlord/properties`, `landlord/bookings`, `agent/bookings`, `agent/properties`, `agent/assignments`. (`support/tickets` — the 11th listed route — already used max 100 and was left inline, not converted in Batch 6, to avoid scope creep; `student/discover` also picked up L-3 + L-8-spirit fixes in the same edit.) *Correction (final consistency remediation): an earlier draft of this report stated "8 routes converted"; the accurate count is 10, matching the enumeration above.*

**Compatibility:** the `?per_page=` query contract is preserved (accepted as an alias). `?perPage=` is newly accepted. Unknown keys are still rejected by `.strict()`.

### L-2 — notifications non-standard pagination (RESOLVED)

**Issue:** `student/notifications` used `?limit=` only (no `page`).

**Resolution:** Standardized on `page`+`perPage` via `paginationQuerySchema` merged with a `filter`/`limit` schema. `?limit=` is kept as a **deprecated alias** for `perPage` (the notification bell and older clients pass `?limit=`); `?page=` is now accepted and used for `.range()`. Backward-compatible: a client sending only `?limit=20` still gets 20 items (now page 1 via range, was `.limit(20)`).

### L-3 — discover duplicated propertyType enum (RESOLVED)

**Issue:** `student/discover` duplicated the 6-value `propertyTypeSchema` enum locally.

**Resolution:** Replaced the local enum with the shared `propertyTypeSchema` from `validation.ts`. The route's `min_rent_kobo`/`max_rent_kobo` filters were also switched to `koboAmount` (L-8 spirit) in the same schema.

### L-4 — receipt/retry weak auth gate (RESOLVED)

**Issue:** `student/bookings/[id]/receipt` and `student/payments/[id]/retry` used `requireAccountActive()` instead of `requirePermission(...)`.

**Resolution:** `receipt` → `requirePermission("student.bookings.read_own")` (matches the sibling `student/bookings/[id]` and `student/payments` read routes). `retry` → `requirePermission("student.bookings.create")` (retry re-initiates a payment, the same action class as the payment-init sibling `student/bookings/[id]/payment`). `requirePermission()` calls `requireAccountActive()` internally, so this **strictly strengthens** the gate (adds the permission check) without weakening it. RLS scoping is unchanged.

### L-5 — referrer/profile weak auth gate (RESOLVED)

**Issue:** `referrer/profile` used `requireAuth()`.

**Resolution:** `requireAccountActive()` (which calls `requireAuth()` internally and additionally enforces `account_status = 'active'`). No `referrer.profile.*` permission exists in the migrations, so this is the strongest applicable gate; RLS still scopes `referral_codes`/`referrals` to `user_id = self`. Strict strengthening, no weakening.

### L-8 — landlord units inline kobo validation (RESOLVED)

**Issue:** `landlord/properties/[propertyId]/units` and `…/units/[unitId]` inlined `z.number().int().min(0)` instead of reusing `koboAmount`.

**Resolution:** Both schemas now use `koboAmount` (same semantics: non-negative integer) for `rent_kobo`, `caution_fee_kobo`, `legal_fee_kobo`. No kobo unit, rounding, or financial-calculation change — only the validator source.

### L-9 — landlord/agent UUID path-param validation (RESOLVED)

**Issue:** landlord `[propertyId]`/`[unitId]` routes passed raw path params to the ownership RPC, yielding 500 where 400 is correct.

**Resolution:** `landlord/properties/[propertyId]`, `landlord/properties/[propertyId]/units`, and `landlord/properties/[propertyId]/units/[unitId]` now validate `propertyId` (and `unitId`) with `uuidSchema.safeParse` before any DB/RPC use, returning `400 invalid_uuid` on failure. (`agent/properties/[id]/units/[unitId]` already used `uuidSchema`.) RLS still prevents cross-tenant access; this only fixes the status code.

### M-X7 — dashboard full-table scans + no error checks (RESOLVED)

**Issue:** `admin/overview`, `admin/operations/overview`, `admin/system-health` did full-table scans into JS with no `error` checks; DB failures silently surfaced as zero counts (a misleading "all clear" dashboard).

**Resolution:**
- **`admin/operations/overview`** — the two genuine unbounded row-scans (`properties.select("status")` and `bookings.select("status")` tallied in a JS loop) were replaced with per-known-status `head:true` count queries (zero rows fetched; only counts return). The `{status: count}` map semantics are preserved (zero-count statuses are omitted, matching the old JS-tally behavior). All 8 query groups now check `error` and return `500 internal_error` on failure.
- **`admin/overview`** — already count-only (`head:true`); added `error` checks on both query groups → `500` on failure.
- **`admin/system-health`** — already count-only (`head:true`) + bounded `audit_logs.limit(10)`; added a `failOnErr()` helper that checks `error` on all 15 count queries and the audit_logs query → `500` on failure. The `storage.listBuckets()` try/catch is unchanged (best-effort, must not break the health endpoint).

**Bounded-query verification:** the replacement does not load unbounded rows into application memory — every dashboard query is either `head:true` (count-only, no rows) or a bounded `.limit(10)`. Existing totals, status filters, and grouping are preserved. No kobo units, rounding, or financial calculations were touched (these routes return counts only, no money). No migrations, RPCs, indexes, or schema changes were added (out of scope; the audit did not prove them essential).

**Dashboard before/after:**
| Route | Before | After |
|---|---|---|
| `admin/operations/overview` | 2 unbounded `.select("status")` row-fetches into JS + 6 count-only; 0 error checks; DB error → misleading zero totals (200) | 0 row-fetches (all `head:true` per-status counts); error checked on every group; DB error → `500 internal_error` |
| `admin/overview` | 5 count-only (`head:true`); 0 error checks; DB error → zero totals (200) | 5 count-only; error checked on both groups; DB error → `500` |
| `admin/system-health` | 15 count-only + bounded `audit_logs.limit(10)`; 0 error checks on counts; DB error → zero totals (200) | same queries; `failOnErr()` checks every count + audit query; DB error → `500` |

### Carryover A — `admin/risk/flags` GET silent-swallow (RESOLVED)

**Issue:** line 40 `if (error) return ok([], { pagination: { total: 0 } })` reported a DB error as a 200 empty list.

**Resolution:** `if (error) { console.error(...); return fail("internal_error", "Lookup failed"); }`. The server-side log is retained. (The route's inline `Math.min(100,…)` pagination was left as-is — not in the L-1 finding list — to avoid scope creep.)

### Carryover B — `admin/finance/transactions` LIST silent-swallow (RESOLVED)

**Issue:** line 73 `if (error) { console.error(...); return ok([], { total: 0 }) }` reported a DB error as a 200 empty list (the response-shape inconsistency deferred from Batch 2 H-V4).

**Resolution:** `if (error) { console.error(...); return fail("internal_error", "Lookup failed"); }`. The server-side log is retained. (The search branch's unchecked queries at lines 40/48 are a separate, undocumented site — out of the documented carryover scope — and were not touched.)

## Batch 5.1 allocation-column count correction

The Batch 5.1 report stated `booking_financial_allocations` had 13 total columns. **Corrected against the actual migration and generated types:**

| Table | Migration source | Generated types (`database.types.ts`) | Total columns | Selected by route |
|---|---|---|---|---|
| `bookings` | `0031_booking_engine_schema.sql:84-116` | `database.types.ts` Row | **15** | 7 (Batch 5.1) |
| `booking_cost_breakdowns` | `0031_booking_engine_schema.sql:180-203` | `database.types.ts` Row | **15** | 14 (Batch 5.1) |
| `booking_financial_allocations` | `0036_financial_ledger.sql:152-172` | `database.types.ts` Row | **14** (was misstated as 13) | 13 (Batch 5.1, drops `allocation_snapshot`) |

Both sources (migration `CREATE TABLE` and generated `database.types.ts` Row interface) agree on column count and names for all three tables. The Batch 5.1 selection logic was correct (it drops `allocation_snapshot`); only the report's stated total for `booking_financial_allocations` was wrong (13 → 14). The Batch 5.1 report's own table is not edited here (it is a historical record); this correction is recorded in the programme status and here.

## Files changed

| File | Change |
|---|---|
| `src/lib/api/validation.ts` | +`paginationQuerySchema` (plain ZodObject, per_page alias, max 100) |
| `src/app/api/v1/student/bookings/route.ts` | L-1: paginationQuerySchema + alias resolution |
| `src/app/api/v1/student/payments/route.ts` | L-1 |
| `src/app/api/v1/student/discover/route.ts` | L-1 + L-3 (propertyTypeSchema) + koboAmount for rent bounds |
| `src/app/api/v1/student/favourites/route.ts` | L-1 (manual parse → paginationQuerySchema) |
| `src/app/api/v1/student/notifications/route.ts` | L-2 (limit-only → page+perPage, limit kept as deprecated alias) |
| `src/app/api/v1/verification/cases/route.ts` | L-1 |
| `src/app/api/v1/landlord/properties/route.ts` | L-1 (apiHandler querySchema) |
| `src/app/api/v1/landlord/properties/[propertyId]/route.ts` | L-9 (uuidSchema) |
| `src/app/api/v1/landlord/properties/[propertyId]/units/route.ts` | L-8 (koboAmount) + L-9 (uuidSchema) |
| `src/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/route.ts` | L-8 + L-9 |
| `src/app/api/v1/landlord/bookings/route.ts` | L-1 |
| `src/app/api/v1/agent/bookings/route.ts` | L-1 |
| `src/app/api/v1/agent/properties/route.ts` | L-1 |
| `src/app/api/v1/agent/assignments/route.ts` | L-1 |
| `src/app/api/v1/student/bookings/[id]/receipt/route.ts` | L-4 (requirePermission) |
| `src/app/api/v1/student/payments/[id]/retry/route.ts` | L-4 (requirePermission) |
| `src/app/api/v1/referrer/profile/route.ts` | L-5 (requireAccountActive) |
| `src/app/api/v1/admin/operations/overview/route.ts` | M-X7 (bounded per-status counts + error checks) |
| `src/app/api/v1/admin/overview/route.ts` | M-X7 (error checks) |
| `src/app/api/v1/admin/system-health/route.ts` | M-X7 (error checks via failOnErr) |
| `src/app/api/v1/admin/risk/flags/route.ts` | Carryover A (swallow → fail) |
| `src/app/api/v1/admin/finance/transactions/route.ts` | Carryover B (swallow → fail) |
| `src/__tests__/api/api2_batch6_consistency.test.ts` | new: 24 focused tests |
| `scripts/batch6_l1_pagination.py` | helper script (L-1 bulk conversion) |
| `scripts/batch6_l1_resolve_v2.py` | helper script (L-1 alias resolution) |

## Tests

24 new focused tests in `api2_batch6_consistency.test.ts`. Tests inspect the **actual** select/count strings and `{head, count, rangeCalls}` captured from the mock client (for bounded-query assertions) and the real response status/body — not just pre-filtered mock objects.

Coverage:
- **L-1 pagination:** `per_page` alias honored over default; canonical `perPage`; `perPage>100` → 400; `page<1` → 400; defaults (page=1, perPage=20). Verified on two routes (student/bookings + agent/assignments) to confirm helper reuse.
- **L-9 UUID:** malformed `propertyId` → 400 before any DB use (asserts `requirePermission` not called); malformed `unitId` → 400; malformed `propertyId` on the units/[unitId] route → 400.
- **L-8 kobo boundary:** zero accepted (boundary min); negative rejected; fractional rejected.
- **L-4/L-5 auth consistency:** receipt denial → 403 + asked for `student.bookings.read_own`; retry denial → 403 + asked for `student.bookings.create`.
- **M-X7 dashboard:** operations/overview — every table queried with `head:true` (no row fetch into JS); per-status totals preserved (zero-count statuses omitted); DB error → 500 (not zero totals); empty data → 200 all-zero. admin/overview + system-health — DB error → 500.
- **Carryover A:** risk/flags DB error → 500 (not 200-empty); success still 200 with list + total.
- **Carryover B:** transactions LIST DB error → 500 (not 200-empty).

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 6 focused unit tests | 24 passed, 0 failed |
| Full safe Vitest unit suite | **426 passed**, 33 skipped (was 402 in Batch 5.1; +24 Batch 6) |
| Admin live HTTP suite | **26 passed, 0 failed** (no regression) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| Query-bounds review | operations/overview: 0 row-fetches (all `head:true`); other dashboards unchanged count-only |
| Auth review | L-4/L-5 strictly strengthen gates (each wraps the prior weaker call); no permission check removed from any route |
| Money review | L-8 swaps only the validator source (`z.number().int().min(0)` → `koboAmount`, same semantics); no kobo unit/rounding/calculation change; dashboards return counts only |

### Skipped live suites

| Suite | Reason |
|---|---|
| `http-finance-api`, `http-payment-api`, e2e-paystack-real, other payment/payout/transfer/refund suites | §4/§5 exclusion — real provider / financial side effects. Batch 6 changes no write path and no financial calculation; the L-8 change is validator-source-only and the M-X7 changes are read-only dashboard counts. |

Skipped tests are never counted as passed.

## Confirmation: no database changes

No migrations, no RLS policies, no triggers, no grants, no roles, no constraint changes, no TEST/PROD data modifications. No new RPCs or indexes (the audit did not prove them essential; database-side aggregation is achieved via PostgREST `head:true` count, which the existing schema already supports).

## API-2 completion status

**API-2 is now COMPLETE (all 6 planned batches + 3.1 + 5.1):** Batches 1, 2, 3 (+3.1), 4, 5, 5.1, 6 — all published and accepted. L-1–L-9 and M-X7 are all resolved. The two tracked silent-swallow carryovers (`admin/risk/flags` GET, `admin/finance/transactions` LIST) are closed.

**API-2 completion is NOT equivalent to go-live approval.** Production readiness is NOT declared. API-3 is not started.

## Remaining carryovers (API-1 and API-2)

- **`admin/finance/transactions` LIST search branch** (lines 40, 48) — two unchecked-query sites in the search branch (not the line-73 carryover, which is now fixed). Out of the documented Batch 6 scope; flagged for a future consistency pass.
- **`database.types.ts` regeneration** (API-1 deferred) — `serviceClientUntyped()` remains the interim bridge for `refunds`/Storage.
- **`admin/finance/reconciliation` raw constant subqueries** (P4, not injectable) — deferred.
- **Landlord-test KYC-gate fixture staleness** (pre-existing) — deferred.
- **The deletion-request schema gap, `verification.review_started` enum, API-1B handler expansion, operator go-live** — separate authorizations, not API-2.

---

*End of API-2 Batch 6 report. All eight documented findings resolved; both tracked carryovers closed; no database changes. API-2 complete; production readiness NOT declared.*
