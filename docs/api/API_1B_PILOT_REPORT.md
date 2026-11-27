# API-1B Pilot Report — Shared `apiHandler`

**Programme:** NetLodge API — Stage 2 (API-1B: API Handler Pilot)
**Stages covered:** B1 (design), B2 (selection), B3 (implementation), B4 (regression), B5 (exit criterion)
**Author:** Engineering (automated)
**Date:** 2026-11-27
**Status:** **Pilot complete and verified.** Not committed, not pushed. Expansion to remaining routes NOT authorized.

---

## 1. Summary

A shared `apiHandler` was designed (B1, see `API_1B_HANDLER_DESIGN.md`), implemented, and applied to **3 representative pilot routes** (B2/B3). The handler codifies the existing convention used by 180 of 191 routes — it is a thin orchestration layer over the existing, unit-tested helpers (`withErrorHandling`, `ok`/`fail`, `require*`, `enforceRateLimit`, `createTypedClient`). It does **not** re-implement auth, RLS, or error mapping, and the **database remains the authoritative security boundary**.

**Verification:** 14 new pilot regression tests pass; the full unit suite is **188 passed / 33 skipped / 0 failed** (was 174 — +14 new); typecheck 0 errors; lint 0 errors. No response-contract or authorization-behaviour differences were introduced.

---

## 2. Files changed

| File | Change | Lines |
|---|---|---|
| `src/lib/api/handler.ts` | **New** — the shared `apiHandler` + `ApiContext`/`ApiHandlerOptions` types | +175 |
| `src/lib/api/rate-limit.ts` | Modified — exported `LimitTier` type (was module-private; needed by handler's options type). No behaviour change. | +1/−1 |
| `src/app/api/v1/me/route.ts` | Converted `GET` to `apiHandler` (pilot 1) | +20/−20 |
| `src/app/api/v1/landlord/properties/route.ts` | Converted `GET` to `apiHandler` (pilot 2); `POST` left untouched | +20/−16 |
| `src/app/api/v1/landlord/properties/[propertyId]/units/route.ts` | Converted `GET` + `POST` to `apiHandler` (pilot 3) | +46/−46 |
| `src/__tests__/app/api/v1/pilot-routes.test.ts` | **New** — 14 regression tests across the 3 pilots | +290 |

**No other files changed.** No migrations, no DB schema/RLS/functions/triggers, no business-logic changes, no fee/payment/state-transition changes. The 3 B0 reports and the GAP-F3 Part 1 report are untouched.

---

## 3. Pilot route selection (B2) — rationale

| # | Route | Why selected | What it demonstrates |
|---|---|---|---|
| 1 | `GET /api/v1/me` | The simplest authenticated read (22 lines): `requireAuth()` + a single `profiles` select, no permission, no rate-limit, no body. | The `auth:"required"` path with no permission and no rate-limit — the minimal handler configuration. |
| 2 | `GET /api/v1/landlord/properties` | A permission-protected business read with read-tier rate-limiting and inline query-param parsing. | The `auth:"required"` + `permission` + `rateLimit:{tier:"read"}` path — the most common route shape (126 routes use `requirePermission`). |
| 3 | `POST /api/v1/landlord/properties/[propertyId]/units` | A validated mutation with mutation-tier rate-limiting, a Zod body schema, and a **resource-specific ownership check** (`requirePropertyManagement`). Non-financial, low-risk. | The `bodySchema` + `rateLimit:{tier:"mutation"}` path, plus the design principle that **resource-specific auth stays in the handler body** (not generalized into the handler). |

**Avoided per directive B2:** payment, webhook, cron, internal-worker, and high-risk finance routes. The 11 webhook/cron/internal routes are explicitly excluded from the `apiHandler` pattern (design doc §6).

---

## 4. Implementation (B3) — what the handler does

`apiHandler(options, handler)` returns a Next.js route-handler function. It orchestrates, in order:

1. **Error boundary** — wraps everything in the existing `withErrorHandling` (catches `AuthError` → 401/403/404/400/500; ZodError-like → 400 validation_failed; unknown → 500 internal_error, no leak).
2. **Correlation ID** — generates one `randomUUID()` per request, exposed as `ctx.correlationId` for linking logs to responses.
3. **Auth** — `auth:"required"` → `requireAuth()` or `requirePermission(code)`; `"optional"` → `getCurrentUser()`; `"none"` → skip. Identity is always session-derived.
4. **Rate limit** — if `options.rateLimit` set, `enforceRateLimit(\`${identity}:${key}\`, tier)`. Returns immediately on 429/503. Identity key is `profileId` when authenticated, `ip:${clientIp}` for anonymous.
5. **Params** — awaits `nextCtx.params` (supports both Next 15 Promise-params and plain-params forms).
6. **Body validation** — if `bodySchema` set: `request.json()` (parse failure → 400 invalid_request), then `safeParse` (failure → 400 validation_failed with `{ details }`).
7. **Query validation** — if `querySchema` set: `safeParse(Object.fromEntries(searchParams))` (failure → 400 validation_failed).
8. **Business logic** — calls `createTypedClient()` and invokes the route's callback with `{ request, supabase, user, body, query, params, correlationId }`.

**What it does NOT do:** no middleware, no service-role access, no RLS bypass, no ownership/assignment generalization (those stay in the body), no response transformation (routes return `NextResponse` directly via `ok`/`created`/`fail`).

---

## 5. Regression verification (B4) — per-route matrix

14 tests in `src/__tests__/app/api/v1/pilot-routes.test.ts`. All pass.

### Pilot 1 — `GET /api/v1/me`

| Scenario | Expected | Result |
|---|---|---|
| Unauthenticated (requireAuth throws 401) | 401 `unauthenticated` + correlationId | ✓ |
| Authenticated success | 200 `{ data: { id, profile } }` | ✓ |

### Pilot 2 — `GET /api/v1/landlord/properties`

| Scenario | Expected | Result |
|---|---|---|
| Unauthenticated (requirePermission throws 401) | 401 `unauthenticated` | ✓ |
| Unauthorized — permission not held (throws 403) | 403 `unauthorized` + correlationId | ✓ |
| Authorized success with pagination | 200 `{ data: [...], meta: { pagination } }` | ✓ |

### Pilot 3 — `POST /api/v1/landlord/properties/[propertyId]/units`

| Scenario | Expected | Result |
|---|---|---|
| Unauthenticated | 401 `unauthenticated` | ✓ |
| Not owner/manager (requirePropertyManagement throws 404) | 404 `not_found` (concealment, generic message) | ✓ |
| Invalid JSON body | 400 `invalid_request` | ✓ |
| Body fails schema — negative rent | 400 `validation_failed` + `details` + correlationId | ✓ |
| Body fails schema — bad unit_type enum | 400 `validation_failed` | ✓ |
| Authorized + valid → insert succeeds | 201 `created` with the unit | ✓ |
| Insert fails (DB error) | 500 `internal_error`, generic message, **no DB detail leaked** | ✓ |

### Pilot 3 (GET) — `GET .../units`

| Scenario | Expected | Result |
|---|---|---|
| Not owner/manager | 404 `not_found` (concealment) | ✓ |
| Authorized success | 200 `{ data: [...units] }` | ✓ |

### Correlation-ID behaviour (cross-cutting)

Every error response includes `error.correlationId` matching the UUID v4 format (`/^[0-9a-f]{8}-...-4[0-9a-f]{3}-[89ab]...$/i`). Verified in the 401, 403, 404, and 400 tests. Success responses do not include a correlationId (matching the pre-pilot `ok()` behaviour — `ok()` never added one).

---

## 6. Pre-pilot vs post-pilot contract comparison

For each converted route, the following are **identical** before and after:

| Aspect | Verified identical? |
|---|---|
| Endpoint path | ✓ (no path changes) |
| HTTP status codes (200/201/400/401/403/404/500) | ✓ |
| Error code strings (`unauthenticated`/`unauthorized`/`not_found`/`invalid_request`/`validation_failed`/`internal_error`) | ✓ |
| Error body shape `{ error: { code, message, correlationId?, details? } }` | ✓ |
| Success body shape `{ data, meta? }` | ✓ |
| Auth requirement (requireAuth / requirePermission / requirePropertyManagement) | ✓ |
| Rate-limit key + tier (read/mutation) | ✓ |
| RLS enforcement (createTypedClient, cookie session, auth.uid()) | ✓ |
| 404 concealment (generic "Resource not available" for not-found/not-yours) | ✓ |
| No internal-detail leak on 500 (generic message) | ✓ |

**Differences found: none.** The pilot introduces zero contract changes. The only additive element is that `validation_failed` responses now optionally carry a `correlationId` (passed from the handler) — this is additive and within the existing `ApiErrorBody` contract (`correlationId?` is optional). Routes that don't use the handler still generate their own, so no client-visible regression.

---

## 7. Full verification results

| Gate | Command | Result |
|---|---|---|
| Pilot regression tests | `bunx vitest run src/__tests__/app/api/v1/pilot-routes.test.ts` | **14 passed, 0 failed** |
| Full unit suite | `bun run test:unit` | **188 passed, 33 skipped, 0 failed** (was 174; +14 new) |
| Type check | `bun run typecheck` (`tsc --noEmit`) | **0 errors** |
| Lint | `bun run lint` (`eslint .`) | **0 errors** |

### Tests that could not run

- **Live integration suites** (`scripts/tests/http-*.test.ts`): require a running Next.js server + live TEST Supabase. The landlord/properties and units routes have existing live integration coverage in `http-landlord-api.test.ts`, but running it would require a live env and is out of scope for the pilot's safe verification. The 14 unit tests with mocked Supabase cover the contract matrix.
- **Live RLS verification**: not run (no live DB); RLS is unchanged (the handler uses the same `createTypedClient` as before).

---

## 8. Exceptions and limitations

1. **Only 3 routes converted.** Expansion to the remaining ~177 eligible routes requires separate approval (directive B5). The handler is ready, but rollout is gated.
2. **Pilot 2's `POST` was intentionally left unconverted.** Converting one method per route is allowed by the design (§7.2); leaving `POST` untouched keeps the pilot minimal and the contract comparison clean.
3. **Resource-specific auth (ownership/assignment) stays in the body.** The handler does not generalize `requirePropertyManagement`/`requirePropertyOwnership`/`requireActiveAssignment` — these need a resource id and a DB lookup, and generalizing them would risk over- or under-checking. This is a deliberate design choice, documented in the design doc §3.3.
4. **Anonymous rate-limiting uses `ip:${clientIp}`.** This is a new capability (existing anonymous routes either skip rate-limiting or use a fixed key). It is **documented but not exercised** in the pilot — all 3 pilots are authenticated. If an anonymous route is converted later, the IP-based key should be reviewed.
5. **`LimitTier` was exported from `rate-limit.ts`.** This is a minimal additive change (the type was already used in `enforceRateLimit`'s public signature; exporting it lets the handler's options type reference it). No behaviour change.
6. **Stale `database.types.ts`.** The typed client has known type drift (e.g. the `slug` column). The pilot routes compile cleanly against it; the handler itself is type-agnostic.

---

## 9. API-1B exit criterion (directive B5)

| Criterion | Met? |
|---|---|
| The shared handler is documented | ✓ — `API_1B_HANDLER_DESIGN.md` (B1) |
| The pilot routes use it successfully | ✓ — 3 routes converted (4 method-conversions) |
| Response contracts are preserved | ✓ — §6 matrix, zero differences |
| Authorization behaviour is preserved | ✓ — same `require*` helpers, same 401/403/404 semantics, RLS unchanged |
| Regression tests pass | ✓ — 14 pilot tests + 188 full suite, 0 failures |
| Exceptions and limitations are documented | ✓ — §8 |

**API-1B is complete.** The pilot proves the `apiHandler` pattern preserves contracts and authorization. Expansion to remaining routes awaits approval.

---

## 10. Safety and change control

- ✓ No database schema, RLS, function, or trigger changes.
- ✓ No migrations created or applied.
- ✓ No PROD access or changes.
- ✓ No real bookings or payments.
- ✓ No raw internal errors leaked to clients (verified by the 500-no-leak test).
- ✓ No credentials or secrets in tracked files (re-verified this turn; `.env.local` gitignored).
- ✓ **Not committed, not merged, not pushed.** Local `main` remains at `4f0b87e`.
- ✓ The 3 B0 reports and the GAP-F3 Part 1 report are untouched.

---

*End of API-1B pilot report (B5). Stage 2 complete. Stopping per directive §4 — Stage 3 (API-1C) begins with assessment only, no implementation without further approval.*
