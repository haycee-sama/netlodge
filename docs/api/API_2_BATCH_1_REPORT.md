# API-2 Batch 1 — Implementation Report

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 1 of 6 — Error-message leak elimination (H-leak cluster)
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `15239b923b71d5c60956bd745477be9c7faf8062` (API-1 / GAP-F3 FINAL)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (H-L1..H-L10)

## Scope

Batch 1 eliminates raw PostgREST / RPC / storage `error.message` interpolation from client-facing `fail()` responses across 10 sites in 9 route files. This is the dominant HIGH finding from the API-2 audit — it directly violates the `response.ts` contract ("Never leaks internal details on errors") and is the safest possible change to start the programme: only the error `message` text changes (clients branch on the stable `code`, not `message`), business logic / authorization / DB calls are untouched, and no API contract changes.

## Files changed (10 routes, 9 files + 1 test + 2 docs)

| File | Fix |
|---|---|
| `src/app/api/v1/landlord/profile/route.ts` | H-L1: `profErr.message` / `lpErr.message` → static + `console.error` |
| `src/app/api/v1/agent/profile/route.ts` | H-L2: `profErr.message` / `apErr.message` → static + `console.error` |
| `src/app/api/v1/landlord/properties/[propertyId]/submit/route.ts` | H-L3: `updateErr.message` → static + `console.error` |
| `src/app/api/v1/agent/properties/[id]/submit/route.ts` | H-L4: `updateErr.message` → static + `console.error` |
| `src/app/api/v1/landlord/properties/route.ts` | H-L5: `error?.message` (create_property RPC) → static + `console.error` |
| `src/app/api/v1/student/bookings/route.ts` | H-L6: list fallback `fb.error.message` → static + `console.error` |
| `src/app/api/v1/student/bookings/[id]/route.ts` | H-L7: detail fallback `fbErr.message` → static + `console.error` |
| `src/app/api/v1/student/avatar/route.ts` | H-L8: storage `upErr.message` → static + `console.error` (uses `statusCode`, not `code` — StorageError type) |
| `src/app/api/v1/verification/cases/[id]/route.ts` | H-L9: submit_for_review fallback `msg` → static + `console.error` (mapped RPC errors still return their specific safe codes) |
| `src/app/api/v1/student/profile/route.ts` | H-L10: FK 23503 `details: error.message` → drop `details`, static message + `console.error` |
| `src/__tests__/api/api2_batch1_error_leak.test.ts` | NEW — 12 tests covering all 10 leak sites + mapped-error preservation + positive control |
| `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` | NEW — full audit (this batch's source) |
| `docs/api/API_2_BATCH_1_REPORT.md` | NEW — this report |
| `docs/api/API_PROGRAMME_STATUS.md` | Updated — API-2 Batch 1 status |

## Correction pattern (uniform)

```ts
// Before (leaks internal schema/SQL/provider text to the client):
if (err) return fail("internal_error", `Operation failed: ${err.message}`);

// After (static message to client; full diagnostic server-side only):
if (err) { console.error("[route] operation failed", { code: err.code, message: err.message }); return fail("internal_error", "Operation failed"); }
```

- The stable `error.code` (`internal_error` / `validation_failed`) and HTTP status are unchanged — clients that branch on `code` are unaffected.
- The `error.message` is now a documented static string.
- Internal diagnostics (PostgREST `code` + `message`) are logged server-side via `console.error` with a route tag, for operator correlation.
- For `verification/cases/[id]` (H-L9), the existing safe pattern-matching of mapped RPC errors (`not_found` / `conflict` / `unauthorized`) is preserved — only the unmapped fallback was de-leaked.
- For `student/profile` (H-L10), the `details: error.message` field (which leaked the FK constraint name) is removed entirely.

## Response-contract impact

**None.** The `{ error: { code, message, correlationId, details } }` shape is preserved. Only the `message` text content changes (from interpolated internal text to a static string), and one `details` field is removed (H-L10). The `code` and HTTP status are unchanged. No success-response shape changes. Clients that parse `message` for control flow would already be broken (the contract says `code` is the stable handle); clients that display `message` to users now see a clean string instead of internal SQL.

## Tests run and exact results

### Focused unit tests (Batch 1)

`src/__tests__/api/api2_batch1_error_leak.test.ts` — **12 passed, 0 failed, 0 skipped.**

Each test mocks the Supabase client / storage / auth to return a known internal error string containing obvious schema markers (`relation "internal_schema.secret_table" does not exist; column "secret_column" violates constraint "uk_secret"`), then asserts the HTTP response:
- uses the stable `error.code` (`internal_error` / `validation_failed`)
- uses the documented static `message`
- does NOT contain the leaked internal string (`secret_table`, `PGRST123`)
- (H-L10) has no `details` field

Plus a positive control (valid student-profile PATCH → 200) and a mapped-error preservation test (verification submit `conflict` → 409, not `internal_error`).

### Full safe unit suite (vitest)

**280 passed, 33 skipped** (33 = `blocked.test.ts` integration stubs, skipped by design — not counted as passed). The 12 new Batch 1 tests are included. No regressions.

### Live HTTP integration suites (real Next.js server + real TEST Supabase)

| Suite | Result | Notes |
|---|---|---|
| Student API | 17 passed, 0 failed | Exercises `student/bookings`, `student/profile`, `student/avatar` fixes |
| Verification API | 21 passed, 0 failed | Exercises `verification/cases/[id]` fix |
| Agent API | 21 passed, 0 failed | Exercises `agent/profile`, `agent/properties/[id]/submit` fixes |
| Landlord API | 10 passed, 10 failed | **Pre-existing** — see below |

### Skipped tests (with exact reasons)

| Suite | Reason |
|---|---|
| `e2e-paystack-real` | Real Paystack payments (§5 exclusion) |
| `http-payment-api`, `http-finance-api` | Payment/payout lifecycle (§5 exclusion) |
| `http-phase9` / `http-phase91` | Real notifications (§5 exclusion) |
| `http-landlord-images` / `http-unit-images` | Real Cloudinary uploads |
| `http-phase11` | Support tickets + notifications |
| `http-financial-integrity` / `http-finding-fee-logic` | Pre-existing property-selection fragility + financial-allocation side effects (API-1 F10) |
| `http-admin-api`, `http-booking-api`, `http-phase14`, etc. | Not re-run this batch (no Batch-1 changes in their routes; already green at API-1) |

### Landlord suite — pre-existing failure analysis (NOT a Batch 1 regression)

The landlord suite fails 10/10 at `landlord A POST property → 500`. **Verified pre-existing by stashing all Batch 1 changes and running against the pristine `15239b9` code: the suite fails identically (10/10, same assertions).** The pristine route's interpolated message reveals the root cause:

> `Property creation failed: Landlord verification required before creating properties. Please complete your KYC verification.`

The `create_property_with_ownership` RPC enforces a KYC gate (the same defense-in-depth pattern GAP-F3 added for student bookings, migration 0074) — the landlord integration test provisions an unverified landlord, so property creation is rejected, and the 9 downstream failures (property not created → unit CRUD 404s) cascade from that single root cause.

**Classification: pre-existing defect + test-fixture staleness** (the test predates the landlord KYC gate, exactly analogous to the API-1 booking-test student-KYC issue). It is out of Batch 1's scope (error-message leaks) and is recorded as a finding for a future batch. Batch 1 actually *improved* this path: the pristine route leaked the internal RPC message; the fixed route returns a safe static message.

## Typecheck / lint / diff / secret-scan

| Gate | Result |
|---|---|
| `bun run typecheck` (`tsc --noEmit`) | exit 0 ✓ (one fix applied: `StorageError` has `statusCode`, not `code`) |
| `bun run lint` (`eslint .`) | exit 0 ✓ |
| `git diff --check` | clean ✓ |
| Secret scan (changed files) | clean — no literal secrets; passwords are runtime-generated where applicable ✓ |
| Migration review | **no migrations** — Batch 1 is application-layer only ✓ |

## Database / PROD confirmation

- **No migrations applied.** Batch 1 touches only application-layer route handlers + tests + docs.
- **No RLS / role / grant / constraint / trigger changes.**
- **No PROD contact.** TEST project `mmepornkpjfuvsmbzrlg` only; PROD guard active.
- **No credentials changed.**

## Deferred findings (out of Batch 1, recorded for future batches)

- **Landlord KYC gate vs. landlord test fixture** (pre-existing, F-class) — future batch: update the landlord test to verify its landlord (mirror the API-1 booking-test fix).
- **H-inj** (admin `search` PostgREST filter-injection, H-I1/H-I2) — Batch 2.
- **H-val** (unvalidated admin query strings, broken `payment-exceptions` query, `system-health` env leak) — Batch 2.
- **M-swallow** (swallow-into-success on reads) + **M-audit** (unchecked audit/persistence RPCs) — Batch 3.
- **M-X1–M-X6** + **L-7** admin message leaks — Batch 4.
- **L-6** wildcard selects (response-shape, needs compat check) — Batch 5.
- **L-1–L-5, L-8, L-9** (pagination helper adoption, uuid path validation, koboAmount reuse, auth-gate alignment) — Batch 6.

## Remaining API-2 batches

| Batch | Priority | Scope | Status |
|---|---|---|---|
| 1 | 3 (error handling) | H-leak cluster (10 sites) | **DONE (this task)** |
| 2 | 2 (validation gaps) | H-inj + H-val (admin search injection + unvalidated admin query) | Pending |
| 3 | 3 (error handling) | M-swallow + M-audit (swallow-into-success + unchecked audit RPCs) | Pending |
| 4 | 3 (error handling) | M-X1–M-X6 + L-7 admin message leaks | Pending |
| 5 | 4 (response shape) | L-6 wildcard selects (compat check) | Pending |
| 6 | 5 (medium/low) | L-1–L-5, L-8, L-9 consistency | Pending |

**API-2 is NOT complete.** Batch 1 of 6 is implemented, tested, and published. Batches 2–6 remain.

---

*End of API-2 Batch 1 report. No API-2 batch is complete until its quality gates pass and it is committed + pushed. API-2 as a whole is not declared complete.*
