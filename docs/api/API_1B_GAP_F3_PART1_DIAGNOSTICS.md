# API-1B GAP-F3 Part 1 — Booking RPC Error Diagnostics

**Workstream:** API-1B — GAP-F3 Part 1 ONLY (safe RPC error diagnostics)
**Author:** Engineering (automated)
**Date:** 2026-11-27
**Authorisation:** Chief Engineer, "GAP-F3 PART 1 ONLY — SAFE RPC ERROR DIAGNOSTICS"
**Status:** Implemented, tested, type-checked, lint-clean. **Not committed, not pushed.** Stopped per authorisation.

---

## 1. Objective

Identify the actual reason `POST /api/v1/student/bookings` returns HTTP 500 when the `create_booking` RPC fails, by capturing the raw structured RPC error server-side — **without** exposing internal database details to the client, **without** changing the public API contract, and **without** invoking `create_booking` or writing any data.

The TEST DB diagnostic (B0.2, Outcome B) already confirmed migration 0098 is applied and the deployed function uses corrected columns. This task does **not** revisit that conclusion.

---

## 2. Exact files changed

| File | Change | Lines |
|---|---|---|
| `src/app/api/v1/student/bookings/route.ts` | Modified — added RPC-error capture + structured log at the fallback boundary | +27 / −2 |
| `src/__tests__/app/api/v1/student/bookings/route.test.ts` | **New** — 9 focused tests for the diagnostic path | +315 |

**No other files changed.** No migrations, no DB schema, no `create_booking` function, no business logic, no fee calculation, no payment processing, no state transitions, no other routes. The three B0 reports (`API_1B_B0_INTEGRATION_REPORT.md`, `API_1B_B0_BOOKING_DIAGNOSTIC.md`, `API_1B_B0_GAP_FIX_PROPOSALS.md`) are untouched.

---

## 3. The change — `src/app/api/v1/student/bookings/route.ts`

### 3.1 Location

The existing POST handler (`export async function POST`, line 155) calls `supabase.rpc("create_booking", {...})` at lines 197-206. The error-mapping block is at lines 208-224. The **defect** was line 223 (before this change):

```typescript
return fail("internal_error", "Booking creation failed");
```

This was the **last-resort fallback** — fired only when the RPC error matched none of the ~12 specific message patterns (lines 210-222) or the `23505` duplicate-key code (line 222). It discarded `error.message`, `error.code`, `error.details`, and `error.hint`, returning a bare 500 with no server-side log. The actual GAP-F3 500 hit this fallback, making the root cause invisible.

### 3.2 The fix (lines 223-252, after the `23505` branch)

```typescript
if (error.code === "23505") return fail("conflict", "Duplicate booking");
// GAP-F3 Part 1: capture the raw RPC error for server-side diagnosis
// without leaking internal details to the client. The Postgres SQLSTATE
// code (e.g. P0001, 42703, 23503) is opaque and safe to surface — it
// lets an operator correlate the client's report with this log entry
// via the shared correlationId. The message, details, hint, and any
// payload are logged server-side ONLY.
const cid = randomUUID();
console.error("[bookings.create] RPC failed", {
  correlationId: cid,
  rpc_error_code: error.code ?? "unknown",
  rpc_error_message: error.message ?? null,
  rpc_error_details: error.details ?? null,
  rpc_error_hint: error.hint ?? null,
  payload: {
    unit_id: parsed.data.unit_id,
    property_id: parsed.data.property_id,
    check_in: parsed.data.check_in,
    check_out: parsed.data.check_out,
    rental_period: parsed.data.rental_period,
    hold_minutes: holdMinutes,
  },
});
return fail("internal_error", "Booking creation failed", {
  correlationId: cid,
  details: { rpc_error_code: error.code ?? "unknown" },
});
```

A one-line import change accompanied this: `import { createHash } from "node:crypto";` → `import { createHash, randomUUID } from "node:crypto";` (line 30).

### 3.3 Error fields captured internally (server-side log only)

| Field | Source | Logged? | Sent to client? |
|---|---|---|---|
| `error.code` | Postgres SQLSTATE (e.g. `42703`, `23503`, `P0001`) | ✓ as `rpc_error_code` | ✓ as `details.rpc_error_code` (opaque, non-sensitive) |
| `error.message` | Raw RAISE / PG message | ✓ as `rpc_error_message` | ✗ **never** |
| `error.details` | PG error detail | ✓ as `rpc_error_details` | ✗ **never** |
| `error.hint` | PG error hint | ✓ as `rpc_error_hint` | ✗ **never** |
| `correlationId` | Fresh UUID v4 per failure | ✓ | ✓ as `error.correlationId` (linkage) |
| `payload` | Request inputs (unit_id, property_id, dates, rental_period, hold_minutes) | ✓ | ✗ **never** |

The structured log follows the codebase's existing convention (`console.error("[module] ...", { ...structured fields })`), as seen in `src/app/api/internal/notification-worker/route.ts:272`, `src/lib/notifications/notify.ts:135`, and `src/app/api/webhooks/paystack/route.ts:109`. There is **no logging library** (pino/winston/etc.) in the project — `console.error` with a `[module]` prefix and a structured object IS the established logger.

### 3.4 Public error response retained (contract preserved)

The client response shape is **unchanged** from the existing `ApiErrorBody` contract (`src/lib/api/errors.ts:31-38`):

```json
{
  "error": {
    "code": "internal_error",
    "message": "Booking creation failed",
    "correlationId": "<uuid v4>",
    "details": { "rpc_error_code": "<sqlstate or 'unknown'>" }
  }
}
```

| Contract element | Before | After |
|---|---|---|
| HTTP status | 500 | 500 (unchanged) |
| `error.code` | `"internal_error"` | `"internal_error"` (unchanged) |
| `error.message` | `"Booking creation failed"` | `"Booking creation failed"` (unchanged) |
| `error.correlationId` | generated inside `fail()` but **not linked** to any log | generated at the failure boundary and **shared** with the log |
| `error.details` | absent | `{ rpc_error_code: "<opaque sqlstate>" }` — additive |

**No raw DB message, SQL, constraint name, hint, or stack trace is ever sent to the client.** Only the opaque SQLSTATE code (e.g. `42703`) is surfaced, which is a stable, documented Postgres code that reveals no schema internals — it lets an operator triage without leaking implementation. The `details` field is additive; clients that ignore `details` are unaffected.

---

## 4. Tests added — `src/__tests__/app/api/v1/student/bookings/route.test.ts`

This is the **first route-handler unit test** in the repo (resolving a slice of GAP-B5). 9 tests across 4 describe blocks. Supabase, auth, and rate-limit are mocked via `vi.mock` (the established pattern from `authorization.test.ts`); no real DB, no network.

### 4.1 Test inventory and results

| # | Describe / test | Asserts | Result |
|---|---|---|---|
| 1 | unmapped → "logs the raw structured RPC error server-side with a correlationId" | `console.error` called once with `[bookings.create] RPC failed` label + payload containing `correlationId` (UUID v4), `rpc_error_code=42703`, `rpc_error_message`, `rpc_error_details`, `rpc_error_hint`, and full `payload` (unit_id, property_id, dates, rental_period, hold_minutes=45) | ✓ pass |
| 2 | unmapped → "returns the SAME correlationId to the client as in the log (linkage)" | `body.error.correlationId === spy.mock.calls[0][1].correlationId` | ✓ pass |
| 3 | unmapped → "client response is 500 + internal_error with generic message (no leak)" | status 500; `code=internal_error`; `message="Booking creation failed"`; raw message/details/hint **absent** from JSON-serialized body; `details={rpc_error_code:"42P01"}` | ✓ pass |
| 4 | unmapped → "surfaces rpc_error_code 'unknown' when the RPC error has no code" | status 500; `details.rpc_error_code="unknown"`; log `rpc_error_code="unknown"` | ✓ pass |
| 5 | mapped → "23505 duplicate → 409 conflict (not the diagnostic fallback)" | status 409; `code=conflict`; **`console.error` NOT called** (diagnostic path skipped for mapped errors) | ✓ pass |
| 6 | mapped → "'unit not available' → 409 conflict (not the diagnostic fallback)" | status 409; `code=conflict`; `console.error` NOT called | ✓ pass |
| 7 | success → "returns 200 with the booking payload when create_booking succeeds" | status 200; full `data` payload (booking_id, reference, status, property, unit, cost); `console.error` NOT called | ✓ pass |
| 8 | validation → "invalid JSON body → 400 invalid_request (before any RPC)" | status 400; `code=invalid_request`; `rpc` never called | ✓ pass |
| 9 | validation → "missing required field → 400 validation_failed" | status 400; `code=validation_failed`; `rpc` never called | ✓ pass |

**All 9 pass.** The four authorisation-required assertions are covered:

- ✓ the internal diagnostic log captures the RPC failure (test 1);
- ✓ the correlation ID is included and links log ↔ client (tests 1, 2);
- ✓ the client receives only a safe, stable error response — no raw DB message/details/hint leak (test 3);
- ✓ successful booking behaviour is unchanged (test 7); mapped errors still return their specific codes (tests 5, 6); validation behaviour unchanged (tests 8, 9).

### 4.2 Test design notes

- **Mocked boundaries:** `@/lib/supabase/typed-server` (controls `createTypedClient` → `mockClient`), `@/lib/auth/authorization` (`requirePermission` returns a fixed profileId), `@/lib/api/rate-limit` (`enforceRateLimit` returns `null`), `server-only` (no-op), `next/headers` (no-op cookies). The real `fail`/`ok`/`withErrorHandling` from `@/lib/api/response` are used unmocked — so the test exercises the actual response contract.
- **Helper `setRpcReturns(map)`** configures `mockClient.rpc` per RPC name; `setBookingFetch(booking)` configures the `from("bookings")...maybeSingle()` chain for the success-path fetch.
- **UUIDs:** the test uses valid v4 UUIDs (`11111111-1111-4111-8111-...`) because `uuidSchema` (`src/lib/api/validation.ts`) rejects nil/zero-version UUIDs — an early discovery that produced a helpful test failure (now fixed).
- **Leak verification (test 3):** asserts `JSON.stringify(body)` does **not** contain the raw message, details, or hint strings — proving the no-leak guarantee at the serialization boundary, not just field-by-field.

---

## 5. Verification results

| Gate | Command | Result |
|---|---|---|
| New test file | `bunx vitest run src/__tests__/app/api/v1/student/bookings/route.test.ts` | **9 passed, 0 failed** — exit 0 |
| Full unit suite | `bun run test:unit` | **174 passed, 33 skipped, 0 failed** (was 165 pass; +9 new) — exit 0 |
| Type check | `bun run typecheck` (`tsc --noEmit`) | **0 errors** — exit 0 |
| Lint | `bun run lint` (`eslint .`) | **0 errors** — exit 0 |

### Tests that could not run and why

- **Live integration suites** (`scripts/tests/http-booking-api.test.ts`, `e2e-paystack-real.test.ts`, etc.): these require a running Next.js dev server + the live TEST Supabase + Paystack TEST + Upstash, and use the custom `check()` runner via `npx tsx` (not Vitest). They are **out of scope** for GAP-F3 Part 1 and would require a separate authorisation to run (they create real bookings). Per the authorisation's "If a safe reproduction requires a real booking request or a database write, STOP and request approval," I did **not** run them. The unit tests fully cover the diagnostic logic with mocked RPCs.
- **Observing the real `error.code` from a live `create_booking` failure:** this requires either (a) implementing the fix, deploying, and reproducing the 500 against TEST, or (b) a separate read-only diagnostic that calls `create_booking` — which is **not authorised** ("No database writes or direct RPC invocation for diagnostic purposes"). The fix is designed so that the **next time** the 500 occurs naturally (e.g. when an authorised operator re-runs `http-booking-api.test.ts` against TEST), the real `error.code` will be logged server-side and surfaced as `details.rpc_error_code`, pinpointing the root cause without any further code change.

---

## 6. Limitations and remaining unknowns

1. **The actual GAP-F3 root cause is still unknown.** This Part 1 change is a *diagnostic instrument*, not a fix. It will reveal the cause the next time the 500 fires (via `rpc_error_code` in the log and the client `details`), but it does not itself resolve the 500. The hypothesis space (from B0.2 §5) remains: a runtime failure inside `create_booking` (missing sequence/helper, RLS/constraint violation, trigger raise), an unsatisfied precondition (seed property/unit not published/available, test student lacking permission), or a `get_active_config_value` failure.
2. **No live verification yet.** The fix is unit-tested with mocked RPCs but has not been exercised against the real TEST `create_booking`. A live reproduction is the next step (see §7) but requires authorisation because it entails a booking request.
3. **`console.error` is the logger.** There is no structured-logging library in the project; the existing convention is `console.error("[module] ...", { fields })`. On Vercel/Next.js serverless, these go to the platform log stream with structured JSON. If the team later adopts pino/axiom/otel, the single `console.error` call here should be migrated to that logger — a one-line change.
4. **`details.rpc_error_code` is a new public field.** It is additive and opaque, but it is technically a contract addition. If the team prefers zero additions to the error body, the `details` field can be dropped (keeping only the server-side log + `correlationId`) — the diagnostic value is mostly in the log, not the client field. Left in for now because the SQLSTATE code materially helps triage from a client report alone.

---

## 7. Next smallest diagnostic step

**Reproduce the 500 against TEST with the new instrumentation in place.** This requires authorisation because it entails a real booking request (a database write via `create_booking`). Concretely:

1. Start the Next.js dev server with `.env.local` loaded (`bun run dev` or `next dev -p 3001`).
2. Authenticate as the seed student (`seed_student_phase57@test.netlodge` / `Test1234!`).
3. POST a valid booking body to `http://localhost:3001/api/v1/student/bookings` using a seed property + unit (from `seed_public_discovery.py`).
4. Observe:
   - The HTTP response: `500` with `error.details.rpc_error_code` (e.g. `42703`, `23503`, `P0001`).
   - The server log: `[bookings.create] RPC failed { correlationId, rpc_error_code, rpc_error_message, rpc_error_details, rpc_error_hint, payload }`.
5. The `rpc_error_code` + `rpc_error_message` will pinpoint the root cause. For example:
   - `42703` (undefined column) → the deployed function references a column missing from TEST (schema drift vs. the function def).
   - `23503` (FK violation) → the seed property/unit/student doesn't satisfy a foreign key.
   - `P0001` (RAISE) → a `raise exception` inside the function or a trigger (e.g. the `bookings_verify_student_before_insert` KYC trigger from migration 0074).
   - `42P01` (undefined table/function) → a referenced object is missing from TEST.

This is **not authorised under the current GAP-F3 Part 1 scope** (which says "If a safe reproduction requires a real booking request or a database write, STOP and request approval"). Awaiting the Chief Engineer's authorisation to perform the live reproduction, or to proceed to GAP-F3 Part 2 (the actual fix, scoped to whatever `rpc_error_code` reveals).

---

## 8. Authorisation boundaries honored

- ✓ Only GAP-F3 Part 1 implemented. No GAP-F1, no GAP-F2a, no unrelated refactoring.
- ✓ No database schema changes, no migrations, no `create_booking` function changes.
- ✓ No database writes, no direct RPC invocation for diagnostics, no booking created, no TEST data altered.
- ✓ No changes to booking business logic, fee calculations, payment processing, or state transitions.
- ✓ No PROD access or changes.
- ✓ Raw database errors (message, details, hint, SQL) are **not** exposed in HTTP response bodies — only the opaque SQLSTATE code.
- ✓ No credentials printed or committed (`.env.local` is gitignored; the route change contains no secrets).
- ✓ **Not committed, not merged, not pushed.** Local `main` remains at `4f0b87e`. The route change and new test file are unstaged/untracked.
- ✓ The three B0 reports are intact and unchanged.

---

## 9. Summary

GAP-F3 Part 1 is implemented as a **purely additive diagnostic instrument** at the booking route's RPC-failure fallback. It captures the raw structured Postgres error (`code`, `message`, `details`, `hint`) plus the request payload into a server-side log keyed by a correlation ID, and returns that same correlation ID (plus the opaque SQLSTATE code) to the client. The public error contract is preserved (status 500, `internal_error`, generic message); only `correlationId` and `details.rpc_error_code` are added. 9 focused unit tests prove the log capture, correlation linkage, no-leak guarantee, and unchanged success/mapped-error/validation behaviour. Type-check, lint, and the full 174-test unit suite are green. The actual GAP-F3 root cause remains to be pinpointed by a live reproduction (next step, requires authorisation).

---

*End of GAP-F3 Part 1 diagnostics report. Stopped. Awaiting the Chief Engineer's review and next authorisation.*
