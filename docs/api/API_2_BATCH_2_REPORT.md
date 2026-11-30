# API-2 Batch 2 — Implementation Report

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 2 of 6 — Admin search injection remediation + admin query validation
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `e8207748a9ca7e4bccfbb923dd4ccf958001ed0b` (API-2 Batch 1)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (H-inj + H-val clusters)

## Scope

Batch 2 remediates the two HIGH clusters from the API-2 audit that concern admin input handling:

- **H-inj** — PostgREST filter-injection in admin `search` parameters (`admin/users`, `admin/properties`).
- **H-val** — unvalidated admin query strings, broken pagination, a structurally broken aggregate query, and an internal env-name leak (`admin/bookings`, `admin/finance/refunds`, `admin/finance/commissions`, `admin/finance/transactions`, `admin/finance/payment-exceptions`, `admin/system-health`).

No Critical findings existed. No business logic, authorization, RLS, or response-envelope changes. No API contract changes for valid requests.

## Findings addressed (exact routes + parameters)

| ID | Route | Parameter(s) | Original defect | Mitigation |
|---|---|---|---|---|
| H-I1 | `GET /api/v1/admin/users` | `search` | `.or(`email.ilike.%${search}%,...`)` interpolates raw `search`; `,`/`.`/`()` can inject a second filter term | `sanitizePostgrestIlike(search)` escapes PostgREST grammar + ILIKE wildcards before interpolation; `search` now `.trim().max(100)`; validation failure now `fail("validation_failed")` (was `ok([])`) |
| H-I2 | `GET /api/v1/admin/admin/properties` | `search`, `status`, `verification_status`, `limit` | `.or()` interpolation; NO validation at all; `status`/`verification_status` cast `as any` | Added `.strict()` Zod with `propertyStatusSchema` + `verificationStatusSchema` enums (from DB CHECK constraints); `search` escaped; `limit`→`page`/`per_page` + `.range()`; `as any` removed |
| H-V1 | `GET /api/v1/admin/bookings` | `status`, `limit` | `status` raw from query (no enum); ad-hoc `limit`, no `page` | `bookingStatusSchema` enum (from `public.booking_status`); `page`/`per_page` pagination; `as any` removed; validation failure `fail` |
| H-V2 | `GET /api/v1/admin/finance/refunds` | `status` | `status` raw; invalid → returns ALL; hardcoded `.limit(50)`; `svc: any` | `status` enum (`all`+`pending`/`approved`/`rejected`/`processed`); `page`/`per_page`; `serviceClientUntyped()` (no `as any`) |
| H-V3 | `GET /api/v1/admin/finance/commissions` | (none) | no pagination; hardcoded `.limit(50)`; misleading `total`; `svc: any` | `page`/`per_page` + `.range()`; `serviceClientUntyped()` |
| H-V4 | `GET /api/v1/admin/finance/transactions` | `search`, `status`, `page`, `per_page` | `search` unvalidated; ad-hoc pagination; `status` cast `as any` | `.strict()` Zod; `search` bounded + `sanitizePostgrestIlike` on `.ilike()`; `paymentStatusSchema` enum; `as any` removed |
| H-V5 | `GET /api/v1/admin/finance/payment-exceptions` | (none) | `select('reference, booking_id, count')` with no GROUP BY — structurally broken (returns error/garbage) | Replaced with a correct JS-side duplicate computation from fetched rows (no DB aggregate/migration needed) |
| H-V6 | `GET /api/v1/admin/system-health` | (none) | `.from("storage.buckets")` (not a real table, fragile); leaks `NODE_ENV` in `configuration.environment` | Uses Storage API `listBuckets()` in try/catch (can't break endpoint); `environment: NODE_ENV` → `is_production: boolean` (operational signal without raw env name) |

## Implementation summary

### New shared helper — `sanitizePostgrestIlike(value)` (`src/lib/api/validation.ts`)

PostgREST filters are NOT SQL parameters — the entire filter string is parsed by PostgREST's own grammar, where `,` separates OR/AND terms, `.` separates `column.operator.value`, and `()` nest expressions. A raw user value can break out of its intended `col.ilike.%value%` term and inject an arbitrary filter clause. Additionally, SQL `ILIKE` treats `%` and `_` as wildcards.

The helper escapes all five PostgREST filter metacharacters (`,`, `.`, `(`, `)`, `\`) and both ILIKE wildcards (`%`, `_`) with a leading backslash, producing a value safe to interpolate as a literal substring. Callers must still bound length via Zod `.max(N)` (escaping does not limit size). A companion `searchSchema` (trim/min(1)/max(100)/optional) is exported for reuse.

### New shared helper — `serviceClientUntyped()` (`src/lib/api/service-client.ts`)

A narrowly-scoped service-role client WITHOUT the `Database` type parameter, for tables/columns absent from the generated `database.types.ts` (`refunds`, `referral_attribution_snapshots` — added by migrations 0071/0066 after the last type regen). This lets the Batch 2 routes drop `as any` at call sites without expanding into a `database.types.ts` regen (a separate, tracked API-1 deferred task). Same service-role key and usage rules as `serviceClient()`.

### Enum allowlists (derived from DB schema, not invented)

- `property_status` (migration 0004): `draft, pending_verification, verified, rejected, published, unpublished, archived, suspended`
- `properties.verification_status` CHECK (migration 0112): `not_submitted, pending, under_review, approved, rejected, resubmission_required`
- `booking_status` (migration 0031): `draft, pending_payment, payment_processing, confirmed, checked_in, occupied, checked_out, completed, cancelled, expired`
- `refunds.status` CHECK (migration 0071): `pending, approved, rejected, processed` (+ `all` to disable filtering)
- `payment_attempts.status` (existing inline allowlist): `initialized, pending, processing, success, failed, abandoned, reversed`

### Why the mitigation is safe for PostgREST

- `.eq("col", value)` passes `value` as a SQL parameter — not an injection vector. The audit did not flag `.eq()`; the `as any` casts were removed because the enum Zod schemas now produce correctly-typed string literals.
- `.or(`col.ilike.%${s}%,...`)` and `.ilike(col, `%${s}%`)` interpolate `s` into the filter STRING (not a parameter) — this IS the injection vector. `sanitizePostgrestIlike(s)` neutralizes it by escaping every metacharacter that could alter filter structure or match unintended patterns.
- The `payment-exceptions` `count` aggregate was replaced by a JS computation (no migration, no RPC) — correct and safe.

## Compatibility impact

- **Valid requests:** unchanged behavior. `page`/`per_page` defaults preserve prior effective limits (e.g. commissions was `.limit(50)`, now `per_page` default 50; refunds was `.limit(50)`, now default 50).
- **`admin/properties` `limit` param:** removed (replaced by `page`/`per_page`). The audit documented this route as having NO validation; `limit` was an ad-hoc unvalidated param. Clients using `?limit=N` will now get a `validation_failed` 400. This is the one intentional contract correction in Batch 2 — documented here per §3. Clients should migrate to `?per_page=N`.
- **`admin/system-health` `configuration.environment`:** replaced by `configuration.is_production` (boolean). The raw `NODE_ENV` string is no longer exposed to admin clients. This is a minor response-shape change; documented here per §3. The `payouts_enabled` boolean is preserved.
- **`admin/finance/payment-exceptions`:** adds a `duplicate_references` array + `counts.duplicate_references` (the previously-broken `duplicateRefs` was never correctly returned). This is a fix, not a regression.
- **Error responses:** validation failures now return `fail("validation_failed", ..., { details })` (400) instead of `ok([], ...)` (200 with empty data). This is a correctness improvement — silent empty-success on bad input was the defect.

## Regression tests

`src/__tests__/api/api2_batch2_admin_validation.test.ts` — **30 tests, all passing.**

Coverage by requirement (§5):
- **Injection patterns (commas, parens, quotes, backslashes, %, _, operator fragments):** 7 `sanitizePostgrestIlike` unit tests + 2 route-level assertions that the `.or()` argument contains no injected second term (`x,id.eq.ROOT`, `x,status.eq.published`).
- **Empty / whitespace / excessively long / malformed search:** Zod `trim().min(1).max(100)` enforced; tests assert `validation_failed` on bad values.
- **Invalid UUIDs and enum values:** `account_status`, `status` (property/booking), `verification_status`, payment `status`, refund `status` enum rejections all tested.
- **Invalid pagination / sort / unsupported params:** `per_page>100`, `per_page=0`, unknown params (`?evil=1`), legacy `?limit=` all rejected (strict schemas).
- **Valid existing search + filtering:** positive controls for users, properties, bookings, refunds (`all`), commissions, transactions.
- **Authorization preserved:** explicit test that `admin/users` still calls `requirePermission("admin.users.read_all")` before any query.
- **Error contract:** all validation failures assert `body.error.code === "validation_failed"` and HTTP 400; no internal text leaked.
- **`payment-exceptions` correctness:** test that `duplicate_references` is computed correctly from fetched rows (DUP-REF appears twice → count 2; UNIQUE-REF excluded).
- **`system-health` env leak + storage:** test that `configuration.environment` is absent, `is_production` is boolean, `storage.buckets` PostgREST query is replaced by `listBuckets()`, and a storage failure doesn't break the endpoint.

Tests verify **actual query construction** (the mocked `.or()` / `.ilike()` / `.range()` arguments are inspected), not just source text or schema existence.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 2 focused tests | 30 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | 310 passed, 33 skipped (`blocked.test.ts` stubs, by design — not counted as passed) |
| Admin live HTTP suite | 20 passed, 0 failed |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |

### Skipped live suites (exact reasons)

| Suite | Reason |
|---|---|
| `http-finance-api` (`run-finance-tests.sh`) | §5 exclusion — payment/payout lifecycle side effects (32 paystack/payout references). The safe admin read routes it would exercise are already covered by the admin suite (20/0) and the Batch 2 unit tests (30/30). |
| `http-payment-api`, `e2e-paystack-real`, `http-phase9/91`, `http-landlord-images`, `http-unit-images`, `http-phase11`, `http-financial-integrity`, `http-finding-fee-logic` | Carried-forward §5 exclusions from Batch 1 (real payments/payouts/notifications/Cloudinary; pre-existing fixture fragility). None of these routes were modified in Batch 2. |

Skipped tests are never counted as passed.

## Deferred findings (out of Batch 2)

- **`database.types.ts` regeneration** (API-1 deferred) — `refunds` + `referral_attribution_snapshots` are absent from generated types; `serviceClientUntyped()` is the interim bridge. Regen + caller migration is a separate task.
- **M-swallow cluster** (admin read routes returning `ok([])` on DB error) — Batch 3. Batch 2 left the existing error-swallow behavior intact on the read routes (only added validation + injection fixes + `console.error` server-side logging where errors are now checked).
- **`admin/finance/reconciliation` + `payment-exceptions` raw `"(select ...)"` constant subquery strings** (audit P4) — not injectable today (constants, no user input). Left as-is; recommend a Postgres view/RPC in a future batch.
- **`admin/finance/transactions` response-shape inconsistency** (search branch returns `{payments, bookings}` without pagination meta) — audit H-V4 noted it; left unchanged (response-contract, Batch 5 territory). Validation + escape applied; shape preserved.
- **Landlord KYC gate vs landlord test fixture** (pre-existing, F-class) — separate batch.

## Database / production confirmation

- **No migrations applied.** Batch 2 touches only application-layer route handlers + shared helpers + tests + docs.
- **No RLS / role / grant / constraint / trigger changes.**
- **No PROD contact.** TEST project `mmepornkpjfuvsmbzrlg` only; PROD guard active.
- **No credentials changed.** `.env.local` remains `0600`, git-ignored.

## Remaining API-2 batches

| Batch | Scope | Status |
|---|---|---|
| 1 | H-leak cluster (error-message leaks) | DONE (`e8207748`) |
| 2 | H-inj + H-val (admin search injection + admin query validation) | **DONE (this task)** |
| 3 | M-swallow + M-audit (swallow-into-success + unchecked audit RPCs) | Pending |
| 4 | M-X1–M-X6 + L-7 admin message leaks | Pending |
| 5 | L-6 wildcard selects (response-shape, needs compat check) | Pending |
| 6 | L-1–L-5, L-8, L-9 consistency | Pending |

**API-2 is NOT complete.** Batch 2 of 6 is implemented, tested, and published. Batches 3–6 remain. API-3 is not started.

---

*End of API-2 Batch 2 report. No API-2 batch is complete until its quality gates pass and it is committed + pushed. API-2 as a whole is not declared complete.*
