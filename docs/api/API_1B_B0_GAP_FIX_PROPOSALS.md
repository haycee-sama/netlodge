# API-1B B0 — GAP-F1, GAP-F2a, GAP-F3 Fix Proposals

**Workstream:** API-1B B0 — Prepare (do not implement) next fixes
**Author:** Engineering (automated)
**Date:** 2026-11-27
**Status:** Proposals only. **No files modified.** Stopped per Chief Engineer's stop condition.

---

## Summary

| Gap | File | Lines | Root cause established? | Fix type |
|---|---|---|---|---|
| GAP-F1 | `src/app/api/v1/landlord/properties/route.ts` | 73 | ✓ Trigger `check_landlord_verified_for_ownership` raise swallowed as 500 | Add error-pattern mapping → 403 |
| GAP-F3 | `src/app/api/v1/student/bookings/route.ts` | 223 | ✗ Root cause of RPC failure unknown (0098 confirmed applied) | Capture + log raw RPC error; add fallback mappings |
| GAP-F2a | 8 `scripts/tests/*.test.ts` | per-file | ✓ `.order("created_at").limit(2)` picks legacy orphan properties | Filter by slug + unit count ≥ 2 |

All three are **pre-existing** (not API-1A regressions). API-1A changed zero source.

---

## GAP-F1 — Landlord property-creation returns 500 instead of 403

### File path and line numbers

- **Route handler:** `src/app/api/v1/landlord/properties/route.ts`
  - Line 49: `export function POST(request: Request)`
  - Line 61-72: `supabase.rpc("create_property_with_ownership", {...})` call
  - **Line 73: `if (error || !propertyId) return fail("internal_error", \`Property creation failed: ${error?.message ?? "no data returned"}\`);`** ← the defect
- **Root-cause trigger:** `supabase/migrations/0074_phase6_verification_enforcement_audit_completeness.sql`
  - Lines 74-89: `create or replace function public.check_landlord_verified_for_ownership() returns trigger`
  - Line 82: `raise exception 'Landlord verification required before creating properties. Please complete your KYC verification.';`
  - Lines 91-92: `create trigger ownerships_verify_landlord_before_insert before insert on public.property_ownerships for each row execute function public.check_landlord_verified_for_ownership();`

### Current behaviour

1. The route calls the `create_property_with_ownership` RPC (migration 0024). That RPC itself has **no KYC check** — it checks auth, account-active, and `landlord.properties.create` permission, then INSERTs into `properties` (succeeds) and `property_ownerships`.
2. The `BEFORE INSERT` trigger `ownerships_verify_landlord_before_insert` (migration 0074) fires on the `property_ownerships` INSERT and calls `check_landlord_verified_for_ownership()`, which raises `exception 'Landlord verification required before creating properties. Please complete your KYC verification.'` when `is_verified(new.landlord_user_id, 'landlord')` is false.
3. The RPC aborts (the whole transaction rolls back, so the `properties` row is also removed). The Supabase client receives `error.message = 'Landlord verification required before creating properties. Please complete your KYC verification.'` and `error.code` likely `P0001` (RAISE) or `21000` (depending on raise form).
4. **`route.ts:73`** catches this with a single unconditional branch: `return fail("internal_error", ...)` → HTTP **500**. The KYC message is forwarded inside the message string but the status code and error code are wrong.

### Actual root cause (established)

A **mismatch between the route's error mapping and the trigger's exception**. The route has no pattern-match for the verification message, so every KYC-gated rejection becomes a 500. The booking route (`src/app/api/v1/student/bookings/route.ts:208-223`) demonstrates the correct pattern — it maps ~12 specific `raise exception` messages to structured codes. The landlord route lacks an equivalent mapping for the verification gate.

### Proposed minimal correction

Add a verification-message mapping **before** the generic `internal_error` fallback at `route.ts:73`. Mirror the booking route's pattern:

```typescript
// Replace line 73:
if (error || !propertyId) {
  const msg = error?.message ?? "";
  if (/Landlord verification required/i.test(msg)) {
    return fail("email_not_verified",
      "Landlord verification (KYC) required before creating properties. Please complete your verification.",
      { details: { kyc_required: true } });
  }
  if (/Not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
  if (/Account not active/i.test(msg)) return fail("account_suspended", "Account not active");
  if (/Missing permission/i.test(msg)) return fail("missing_permission", msg);
  return fail("internal_error", `Property creation failed: ${msg || "no data returned"}`);
}
```

The `email_not_verified` error code is preferred over `missing_permission` because the trigger's raise explicitly cites KYC verification, not the `landlord.properties.create` permission (the RPC already checked that). The code `email_not_verified` should resolve to HTTP 403 via `statusFor()` in `src/lib/api/errors.ts` — verify this mapping exists; if not, add it (a one-line addition to the `API_ERROR_CODES` → status map). Alternatively reuse an existing 403 code like `unauthorized` if the team prefers not to add a new code.

### Regression tests required

1. **Route unit test** (Vitest, mocked): `POST /api/v1/landlord/properties` with a mocked RPC that returns `error.message = 'Landlord verification required...'` → assert response status `403`, body `error.code === 'email_not_verified'` (or chosen 403 code), and that the KYC hint appears in `details.kyc_required`.
2. **Route unit test**: mocked RPC returns `error.message = 'Missing permission: landlord.properties.create'` → assert `403` + `missing_permission`.
3. **Route unit test**: mocked RPC returns a generic error (e.g. `connection refused`) → assert `500` + `internal_error` (regression guard for the fallback).
4. **Integration test** (`scripts/tests/http-landlord-api.test.ts`): the existing 12 failing tests that create a fresh landlord without KYC should now assert `403` + `email_not_verified` instead of crashing on the 500. Update those assertions (or, per the known-gaps doc, complete KYC before property creation in the test setup).

### Risk of changing existing API contracts

**Low.** The change converts an incorrect `500 internal_error` into a correct `403 email_not_verified`. No current legitimate client depends on receiving 500 for a KYC-gated rejection — a 500 is, by definition, a bug. The response body shape (`{ error: { code, message, correlationId, details } }`) is unchanged; only the `code`, `message`, and status change. The `details.kyc_required` addition is additive and optional. **One caveat:** if any caller currently parses the 500's `message` string for the KYC text (unlikely but possible in internal tooling), that caller would need to read `error.code` instead — a strict improvement.

---

## GAP-F3 — Booking route discards the underlying RPC error

### File path and line numbers

- **Route handler:** `src/app/api/v1/student/bookings/route.ts`
  - Line 155: `export async function POST(request: Request)`
  - Lines 197-206: `supabase.rpc("create_booking", {...})` call
  - **Lines 208-223: error-mapping block**
  - **Line 223: `return fail("internal_error", "Booking creation failed");`** ← the defect (swallows `error.message` and `error.code`)
- **Error helpers:** `src/lib/api/response.ts:36-56` (`fail`), `src/lib/api/response.ts:59-83` (`withErrorHandling`)

### Current behaviour

The route's POST handler calls `create_booking` and, on error, maps ~12 specific `raise exception` message patterns to structured codes (lines 210-222): `not authenticated`→401, `account not active`→403, `missing permission`→403, `property not found`→404, `property is not published`→409, `unit not found`→404, `does not belong to`→409, `not bookable`→409, `not available`→409, `check_in_date must be before`→422, `cannot be in the past`→422, `idempotency key conflict`→409, plus `error.code === "23505"`→409.

**Any error not matching those patterns falls through to line 223:** `return fail("internal_error", "Booking creation failed")` — a generic 500 with **no logging** and **no surfacing of `error.message` or `error.code`**. The actual RPC failure (the GAP-F3 500) hits this fallback, so its root cause is invisible without server logs.

### Actual root cause of the RPC failure

**Not yet established.** The B0.2 diagnostic (Outcome B) confirmed migration 0098 is applied and the deployed `create_booking` function uses the corrected column references. The 500 therefore originates from one of:

1. A runtime failure inside `create_booking` (missing sequence `booking_reference_seq`, missing helper function, RLS/constraint violation on one of the six INSERTs, or a trigger raise).
2. A precondition the route assumes but TEST doesn't satisfy (seed property/unit not `published`/`available`; test student lacks `student.bookings.create`; `is_account_active`/`has_permission` returning false).
3. A `get_active_config_value` RPC failure at lines 182-194 (the `holdMinutes` lookup) that throws before `create_booking` is even called — though this would be caught by `withErrorHandling` as a generic 500, not the line-223 path.

**The line-223 fallback prevents diagnosis.** Pinpointing the cause requires capturing the real `error.message` and `error.code`.

### Proposed minimal correction

**Two-part fix.** Part 1 is mandatory and safe; Part 2 depends on what Part 1 reveals.

**Part 1 — Stop swallowing the error (mandatory, low-risk):**

```typescript
// Replace line 223:
console.error("[bookings.create] RPC failed", {
  correlationId: crypto.randomUUID(),
  errorCode: error.code,
  errorMessage: error.message,
  errorDetails: error.details,
  errorHint: error.hint,
  payload: { unit_id: parsed.data.unit_id, property_id: parsed.data.property_id,
             check_in: parsed.data.check_in, check_out: parsed.data.check_out,
             rental_period: parsed.data.rental_period, hold_minutes: holdMinutes },
});
return fail("internal_error", "Booking creation failed", {
  details: { rpc_error_code: error.code ?? "unknown" },
});
```

This logs the full error server-side (with a correlation ID) and exposes the non-sensitive `error.code` in the response `details` so the client/test can see e.g. `42703` (undefined column), `23503` (FK violation), `P0001` (RAISE), `42P01` (undefined table), etc. **No PII is logged** — only ids and the error metadata.

**Part 2 — Add specific mappings once Part 1 reveals the code** (deferred until Part 1 runs):

Once the real `error.code`/`error.message` is known, add a matching branch before line 223. Examples (illustrative — pick based on actual evidence):
- If `error.code === "42P01"` (undefined table/function) → the deployed schema is missing an object the function references; this is a DB-state issue, not a route fix.
- If `error.code === "23503"` (FK violation) → the seed property/unit/student doesn't satisfy a foreign key; this is test-data setup, not a route fix.
- If `error.message` matches a new `raise exception` pattern from a trigger → add a pattern mapping to the appropriate 4xx code.

### Regression tests required

1. **Route unit test** (Vitest, mocked): mocked RPC returns `error = { code: "23505", message: "duplicate key" }` → assert response status `409` + `conflict` (existing branch, regression guard).
2. **Route unit test**: mocked RPC returns `error = { code: "P0001", message: "some new raise" }` (unmapped) → assert response status `500` + `internal_error` + `details.rpc_error_code === "P0001"`, and assert `console.error` was called with the correlation ID and full error. (Use `vi.spyOn(console, "error")`.)
3. **Route unit test**: mocked RPC returns `error = { code: "42703", message: "column x does not exist" }` → assert `500` + `internal_error` + `details.rpc_error_code === "42703"` (proves the code surfaces even when the message isn't mapped).
4. **Integration test** (`scripts/tests/http-booking-api.test.ts`): once Part 1 is deployed, the existing crash should become a 500 with a readable `rpc_error_code`, which the test can assert and which unblocks triage.

### Risk of changing existing API contracts

**Very low for Part 1.** The response status (`500`) and `error.code` (`internal_error`) are unchanged for the fallback path. The only additions are: (a) a server-side log (no client impact), (b) `details.rpc_error_code` in the response body (additive; clients that don't read `details` are unaffected). The `error.message` is intentionally **not** exposed to the client (to avoid leaking schema internals), only the opaque `error.code`. **Part 2** carries slightly more risk if it changes a status code from 500 to 4xx, but that would be a correctness fix, not a contract break — no legitimate client depends on a 500 for a precondition failure.

---

## GAP-F2a — Eight integration suites crash on seed-property selection

### File path and line numbers

Eight suites share the same defective pattern: select published properties ordered by `created_at` and take the first 1-2, without filtering for seed-freshness or unit count. The TEST DB has 13 legacy orphan properties (slug=NULL, 0-1 units, from 2026-11-11) that sort first by `created_at`, so the test picks a property with <2 units → `throw new Error("need at least 2 units on the seed property")` → suite crash.

| Suite | File | Defective line(s) | Pattern |
|---|---|---|---|
| `http-booking-api` | `scripts/tests/http-booking-api.test.ts` | **109-110** | `.select("id, slug, name").eq("status","published").order("created_at").limit(2)` → `[0]` |
| `http-finding-fee-logic` | `scripts/tests/http-finding-fee-logic.test.ts` | **30** | `.select("id, slug").eq("status","published").limit(2)` → `[0]`, `[1]` |
| `http-financial-integrity` | `scripts/tests/http-financial-integrity.test.ts` | (same pattern) | `.eq("status","published").limit(...)` |
| `http-phase9` | `scripts/tests/http-phase9.test.ts` | **59** | `.select("id, slug").eq("status","published").limit(1).maybeSingle()` |
| `http-phase10` | `scripts/tests/http-phase10.test.ts` | (same pattern) | `.eq("status","published").limit(...)` |
| `http-phase91` | `scripts/tests/http-phase91.test.ts` | **74** | `.select("id, slug").eq("status","published").limit(1).maybeSingle()` |
| `http-payment-api` | `scripts/tests/http-payment-api.test.ts` | **126** | `.select("id, slug").eq("status","published").limit(1)` |
| `e2e-paystack-real` | `scripts/tests/e2e-paystack-real.test.ts` | (same pattern) | `.eq("status","published").limit(...)` |

### Current behaviour

Each suite's setup block selects "the first published property" and assumes it has ≥2 available units. On the current TEST DB, `order("created_at")` returns legacy orphan properties first (created 2026-11-11, before the fresh seed on 2026-11-26). These legacy properties have slug=NULL and 0-1 units, so the subsequent `units.select().eq("property_id", property.id)` returns <2 rows, and the suite throws `"need at least 2 units on the seed property"` (or a null-deref on `property.id`) → process crash → the suite reports 0 pass / 0 fail / CRASHED.

### Actual root cause (established)

**Test-data-selection drift**, not an API bug. The seed script (`scripts/db/seed_public_discovery.py`) creates 3 fresh published properties (3 units each, slug set, 2026-11-26), but does not remove the 13 legacy orphan properties from 2026-11-11. The tests' `.order("created_at")` picks the oldest (legacy) properties first. The fix is to make the tests select by **slug** (the seed uses deterministic slugs) and/or filter to properties with ≥2 units, so they're resilient to legacy orphans.

### Proposed minimal correction

**Option (b) from the known-gaps doc — fix the tests, not the DB.** (Cleaning the 13 legacy properties from TEST is Option (a); it's safe but is a DB-data change requiring separate authorization, and it doesn't prevent future drift.) The test-side fix is a one-line filter change per suite. Replace:

```typescript
const { data: seedProps } = await admin.from("properties")
  .select("id, slug, name").eq("status", "published").order("created_at").limit(2);
```

with a slug filter (the seed uses deterministic slugs like `seed-property-<n>`):

```typescript
const { data: seedProps } = await admin.from("properties")
  .select("id, slug, name")
  .eq("status", "published")
  .like("slug", "seed-property-%")   // only fresh-seed properties
  .order("created_at", { ascending: false })  // newest first
  .limit(2);
```

And add a unit-count guard so the failure is a clear assertion, not a crash:

```typescript
if (!seedProps || seedProps.length < 1) throw new Error("no seed properties (run seed_public_discovery.py)");
const property = seedProps[0];
const { data: seedUnits } = await admin.from("units")
  .select("id, name, unit_type, status, rent_kobo, property_id")
  .eq("property_id", property.id)
  .in("status", ["available", "held"])   // only bookable units
  .order("name").limit(2);
if (!seedUnits || seedUnits.length < 2) {
  throw new Error(`seed property ${property.id} has ${seedUnits?.length ?? 0} bookable units (need ≥2) — seed drift detected`);
}
```

**Verify the actual seed slug pattern first** by inspecting `scripts/db/seed_public_discovery.py` — the `.like("slug", "seed-property-%")` filter above is illustrative; adjust to match the real slug convention. If the seed doesn't set deterministic slugs, filter by `created_at >= '2026-11-26'` (the fresh-seed date) as a fallback, or by a join on `units` count via a nested select.

For the 6 suites that take `limit(1).maybeSingle()` (http-phase9, http-phase91, http-payment-api, etc.), apply the same slug filter and add the unit-count guard before dereferencing `p!.id`.

### Regression tests required

1. The fix **is** the regression test — the 8 suites currently crash; after the fix they should run to completion (pass or fail on real assertions, not crash on setup). Re-run all 8 and confirm 0 crashes.
2. Add a shared helper `pickSeedProperty(admin, minUnits=2)` in `scripts/tests/_helpers.ts` (new file) that encapsulates the slug-filter + unit-count guard, so all 8 suites use one implementation and future suites inherit the fix. Each suite's setup becomes `const { property, units } = await pickSeedProperty(admin);`.
3. **Negative test**: temporarily insert a legacy orphan property (slug=NULL, 0 units) in a test-only fixture and confirm `pickSeedProperty` still returns a fresh-seed property (proves the filter works).

### Risk of changing existing API contracts

**None.** This is a test-only change. No production code, no API routes, no DB schema, no migrations. The only "contract" is the test's own setup, which is currently broken. The fix makes the tests more resilient to seed drift without weakening any assertion. **One caveat:** if the real seed slug pattern differs from `seed-property-%`, the filter could return 0 rows and the suite would still throw — so the slug pattern must be verified against `seed_public_discovery.py` before applying. This is a verification step, not a risk.

---

## Cross-cutting notes

### Ordering of fixes (recommended)

1. **GAP-F3 Part 1 first** (capture the RPC error). This is the cheapest fix (a few lines, no contract change) and it **unblocks** GAP-F3 root-cause diagnosis. Once the real `error.code` is known, Part 2 can be scoped.
2. **GAP-F1** (KYC gate → 403). Independent of GAP-F3; can be done in parallel. Low risk, clear correctness win, unblocks the 12 `http-landlord-api` failures and the `http-landlord-images` crash.
3. **GAP-F2a** (seed-property filter). Independent; test-only. Unblocks 8 suites including the critical `e2e-paystack-real` (which is also blocked by GAP-F3 — so GAP-F2a alone won't turn `e2e-paystack-real` green until GAP-F3 is also fixed).

### What is NOT proposed here

- No migration application (0098 is already applied; no other migration is needed for these three gaps).
- No DB data modification (the legacy orphan properties are left in place; the tests are hardened instead).
- No `create_booking` invocation as a diagnostic (still requires separate authorization).
- No API-1B B0.3 work (route `apiHandler` wrapper, Playwright specs, CI workflow, coverage gates — all deferred per stop condition).
- No merge of the unmerged student frontend branch.

---

## Authorization status

All three proposals are **prepared, not implemented**. No files under `src/`, `scripts/tests/`, or `supabase/migrations/` were modified. The three report files (`API_1B_B0_INTEGRATION_REPORT.md`, `API_1B_B0_BOOKING_DIAGNOSTIC.md`, `API_1B_B0_GAP_FIX_PROPOSALS.md`) were created under `docs/api/` but **not committed and not pushed** per the stop condition. Awaiting the Chief Engineer's next approval to implement any of GAP-F1 / GAP-F2a / GAP-F3 Part 1.

---

*End of B0 GAP-fix proposals. No source code, tests, or migrations were modified.*
