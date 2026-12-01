# API-2 — Validation, Consistency & Error-Handling Audit

**Programme:** NetLodge API — API-2 (validation, response consistency, error handling)
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `15239b923b71d5c60956bd745477be9c7faf8062` (API-1 / GAP-F3 FINAL — READY FOR API-2)
**Methodology:** Read-only audit of all 192 route files across 9 domain directories (`admin`, `agent`, `landlord`, `student`, `me`, `support`, `referrer`, `verification`, `v1` root). Three parallel sweeps covered (1) admin + verification, (2) landlord + agent, (3) student + me + support + referrer + verification. Established shared helpers (`src/lib/api/{validation,response,errors,handler}.ts`) reviewed first; `apiHandler` non-use was NOT flagged (pilot-only by design).

## Established contract (must preserve)

- **Success:** `{ data }` or `{ data, meta }` via `ok` / `created` / `noContent`
- **Error:** `{ error: { code, message, correlationId, details } }` via `fail` with stable `ApiErrorCode`; **never leak internal details** (stack traces, SQL, raw provider/PostgREST errors, schema names, constraint names)
- **Shared schemas:** `uuidSchema`, `uuidParam`, `paginationSchema` (`page`/`perPage`, max 100), `sortSchema`, `koboAmount`, `nairaAmount`, `propertyTypeSchema`, `unitTypeSchema`
- **Authz:** `requireAuth` / `requirePermission` / `requireAccountActive`; RLS is the authoritative boundary

## Severity scale

- **Critical** — security bypass, data corruption, authz failure
- **High** — internal-detail leak; injection vector; validation gap enabling unsafe queries/writes; silent loss of required audit/persistence
- **Medium** — swallow-into-success on reads; unchecked non-critical writes; dead code; contract drift
- **Low** — consistency (param naming, wildcard selects, duplicated enums)
- **No change required** — routes following the established pattern correctly

---

## Confirmed defects by severity

### CRITICAL — 0

No mutation route missing auth; no student route derives `student_id`/`owner_id` from the body; no authz bypass found. Every mutation is gated by `requirePermission` / `requirePropertyManagement` / `requireActiveAssignment` or an `eq(owner, profileId)` filter, with cross-tenant reads concealed behind RLS + 404.

### HIGH — error-message leaks (dominant cluster) + injection + validation gaps

**H-leak cluster: raw PostgREST/RPC/storage `error.message` interpolated into client-facing `fail()` messages.** Violates the response-helper contract. Each is a single-line fix (static message + server-side log).

| ID | File:line | Leaked content | Fix |
|---|---|---|---|
| H-L1 | `landlord/profile/route.ts:85,91` | `profErr.message`, `lpErr.message` | static `"Profile update failed"` / `"Landlord profile update failed"` |
| H-L2 | `agent/profile/route.ts:74,78` | `profErr.message`, `apErr.message` | static messages (mirror landlord) |
| H-L3 | `landlord/properties/[propertyId]/submit/route.ts:54` | `updateErr.message` | static `"Submission failed"` |
| H-L4 | `agent/properties/[id]/submit/route.ts:36` | `updateErr.message` | static `"Submission failed"` |
| H-L5 | `landlord/properties/route.ts:77` | `error?.message` (create_property RPC) | static `"Property creation failed"` |
| H-L6 | `student/bookings/route.ts:108` | `fb.error.message` (list fallback) | static `"Lookup failed"` + correlationId |
| H-L7 | `student/bookings/[id]/route.ts:68` | `fbErr.message` (detail fallback) | static `"Lookup failed"` + correlationId |
| H-L8 | `student/avatar/route.ts:81` | `upErr.message` (storage) | static `"Upload failed"` |
| H-L9 | `verification/cases/[id]/route.ts:103` | `msg` (submit_for_review RPC) | static `"Submission failed"` (align with sibling resubmit branch :121) |
| H-L10 | `student/profile/route.ts:83` | `error.message` in `details` (FK 23503) | drop `details`; static `"Invalid foreign key reference"` |

**H-inj cluster: PostgREST filter-injection in admin `search` (authorization-adjacent).**

| ID | File:line | Issue | Fix |
|---|---|---|---|
| H-I1 | `admin/users/route.ts:31` | `query.or(`email.ilike.%${search}%,...`)` — `search` zod-validated `max(100)` but not escaped for PostgREST operator chars (`,().\`); a crafted `search` injects an arbitrary `.or()` clause | ✅ **Batch 2** — `sanitizePostgrestIlike(search)` escapes PostgREST grammar + ILIKE wildcards; validation failure now `fail("validation_failed")` |
| H-I2 | `admin/properties/route.ts:54` | same `.or()` interpolation; `search` has NO validation at all; `status`/`verification_status` cast `as any` | ✅ **Batch 2** — `.strict()` Zod with `propertyStatusSchema` + `verificationStatusSchema` enums; `search` escaped; `limit`→`page`/`per_page`; `as any` removed |

**H-val cluster: unvalidated admin query strings / broken pagination.**

| ID | File | Issue | Status |
|---|---|---|---|
| H-V1 | `admin/bookings/route.ts:32-47` | `status` raw from query, no enum; `limit` ad hoc, no `page` | ✅ **Batch 2** — `bookingStatusSchema` enum; `page`/`per_page`; `as any` removed |
| H-V2 | `admin/finance/refunds/route.ts:13-23` | `status` raw; invalid → returns ALL; hardcoded `.limit(50)`; `svc: any` | ✅ **Batch 2** — `status` enum (`all`+4); `page`/`per_page`; `serviceClientUntyped()` |
| H-V3 | `admin/finance/commissions/route.ts:13-20` | no pagination; hardcoded `.limit(50)`; misleading `total`; `svc: any` | ✅ **Batch 2** — `page`/`per_page` + `.range()`; `serviceClientUntyped()` |
| H-V4 | `admin/finance/transactions/route.ts:13-30` | ad-hoc pagination; `search` unvalidated; response shape changes when `search` present (no pagination meta) | ✅ **Batch 2** — `.strict()` Zod; `search` bounded + `sanitizePostgrestIlike`; `paymentStatusSchema` enum; `as any` removed. (Response-shape inconsistency deferred to Batch 5.) |
| H-V5 | `admin/finance/reconciliation/route.ts` + `payment-exceptions/route.ts` | raw `"(select ...)"` subquery strings (constant, not injectable today, but fragile); no pagination; `payment-exceptions:43` `select(... count)` is structurally broken (no GROUP BY, `count` not a column) | ✅ **Batch 2 (payment-exceptions only)** — broken `count` aggregate replaced by correct JS-side duplicate computation. (`reconciliation` raw constant subqueries left as-is — not injectable; P4.) |
| H-V6 | `admin/system-health/route.ts:73-76` | queries `storage.buckets` as a table (fragile, may silently return `[]`); leaks `NODE_ENV` + `PAYOUTS_ENABLED` in `configuration.environment` | ✅ **Batch 2** — uses Storage API `listBuckets()` in try/catch; `environment: NODE_ENV` → `is_production: boolean` |

### MEDIUM

**M-swallow cluster: DB/RPC errors mapped to `ok([])`/`ok({zeros})` (swallow-into-success).**

| ID | File:line | Issue | Status |
|---|---|---|---|
| M-S1 | `student/notifications/route.ts:46` | `if (error) return ok([], {...total:0})` | ✅ **Batch 3** — `fail("internal_error","Lookup failed")` + server-side log; zero-row success preserved |
| M-S2 | `support/tickets/route.ts:82` | same pattern | ✅ **Batch 3** — `fail("internal_error","Lookup failed")`. (M-X3 silently-dropped invalid filters left for Batch 4.) |
| M-S3 | `referrer/finance/overview/route.ts:17` | `if (error) return ok({gross_allocated_kobo:0,...})` — user sees false zero balance | ✅ **Batch 3** — `fail("internal_error","Balance unavailable")` (no false-zero) |
| M-S4 | `referrer/finance/ledger/route.ts:14` + `payouts/route.ts:18` | discard `error`, `ok(data ?? [])`; payouts unbounded (no pagination) | ✅ **Batch 3** — `error` destructured + `fail("internal_error","Lookup failed")` on both. (Payouts pagination — L-class, Batch 6.) |
| M-S5 | `support/operations/workload/route.ts:27` | `if (error) return ok([])` | ✅ **Batch 3** — `fail("internal_error","Workload unavailable")`; `serviceClient()`→`serviceClientUntyped()` |
| M-S6 | `admin/roles/route.ts:37`, `admin/permissions/route.ts:30`, `admin/config/route.ts:25` | `if (error) return ok([])` on catalogue reads | ✅ **Batch 3** — catalogue + enrichment query errors all surfaced |
| M-S7 | `admin/verification/cases/route.ts:21`, `admin/users/route.ts:22`, `admin/audit-logs/route.ts:21`, `admin/finance/payouts/route.ts:23`, `admin/finance/ledger/route.ts:16`, `verification/cases/route.ts:27` | validation-failure returns `ok([], ...)` instead of `fail("validation_failed",...)` | ✅ **Batch 3** — all now `fail("validation_failed",...,{details})` (400). (`admin/users` already fixed in Batch 2.) |
| M-S8 | `agent/properties/route.ts:24`, `agent/assignments/route.ts:21`, `agent/properties/[id]/units/route.ts:21` | same `ok([], ...)`-on-invalid-query | ✅ **Batch 3** — validation `fail` + sub-query errors checked |

**M-audit cluster: required audit/persistence writes whose errors are swallowed.**

| ID | File:line | Issue | Status |
|---|---|---|---|
| M-A1 | `verification/cases/route.ts:82` (student POST) | `log_audit_event` RPC error not checked (same defect class GAP-F3 fixed in approve/reject) | ✅ **Batch 3** — `auditErr` checked; fail-loudly (GAP-F3 policy); non-idempotent insert not repeated |
| M-A2 | `admin/users/[id]/status/route.ts:83-89,96` | `user_status_history` insert + `log_audit_event` RPC errors not checked | ✅ **Batch 3** — history insert checked BEFORE `profiles.update` (no partial state); audit RPC fail-loudly |
| M-A3 | `admin/finance/reconciliation/[id]/resolve/route.ts:85-96` | `log_audit_event` RPC error not checked | ✅ **Batch 3** — `auditErr` checked + fixed latent `p_new_value`→`p_metadata` arg-name bug; `serviceClientUntyped()` |
| M-A4 | `admin/verification/cases/[id]/{approve,reject,request-correction}/route.ts` | `verification_cases.update` + profile-table `update` errors not checked after the decision insert (business-state inconsistency: decision recorded but case status stale) | ✅ **Batch 3** — both updates checked; fail-loudly on stale state. **Batch 3.1** closed the exposed latent state-machine bug: reject/request-correction now require `under_review` (matching approve + migration 0103 trigger), returning a stable 409 "start review first" for `pending` cases BEFORE any decision insert (no partial state). No schema/RPC change. Admin HTTP 26/0. |
| M-A5 | `student/bookings/[id]/payment/route.ts:111-138` | post-Paystack-init `payment_attempts.update` + `audit_logs.insert` + `record_payment_failure` errors not checked (potential risk — see P1) | ✅ **Batch 3** — stamp + audit checked; fail-loudly; `record_payment_failure` logged server-side; `serviceClientUntyped()`. **Batch 3.1** added an application-owned idempotency safeguard: a scoped RLS read of the existing attempt's `paystack_authorization_url` before Paystack init — a retry for an already-stamped attempt returns the existing URL WITHOUT re-calling Paystack (no duplicate provider transaction). Contract unchanged; no schema change. |

**M-misc:**

| ID | File | Issue | Status |
|---|---|---|---|
| M-X1 | `student/favourites/route.ts:135` | `if (existing && (!parsed.data.unit_id || true))` — `|| true` makes condition dead/buggy | ✅ **Batch 4** — dead `|| true` operand removed; guard is now `if (existing)` (inner branches already handle unit/null duplicates correctly). No behavior change. |
| M-X2 | `student/discover/route.ts:31-32` | `requireAccountActive()` called twice (double auth cost) | ✅ **Batch 4** — single `requireAccountActive()` call; `profileId` destructured. |
| M-X3 | `support/tickets/route.ts:53-69` | invalid `status`/`priority`/`category` silently dropped (200 unfiltered) instead of 400 | ✅ **Batch 4** — `.strict()` `ticketQueueSchema` with enum validators mirroring DB CHECK constraints (migration 0054); invalid → `400 validation_failed` with details. Intended contract correction (silent-drop → 400). |
| M-X4 | `admin/verification/cases/[id]/route.ts:18-34` | 3 sub-queries' `error` not checked | ✅ **Batch 4** — `error` destructured + checked on all 3 sub-queries (case/documents/decisions); `fail("internal_error","Lookup failed")` + server-side log on failure. |
| M-X5 | `admin/users/[id]/route.ts:24-27` | secondary `user_roles` query `error` not checked | ✅ **Batch 4** — `error` checked; `fail("internal_error","Lookup failed")` on failure. |
| M-X6 | `admin/users/[id]/status/route.ts:81` | `.single()` on missing row (should be `.maybeSingle()`) | ✅ **Batch 4** — `.single()` → `.maybeSingle()` + explicit `error` check (DB error → 500, missing → 404; no leak). |
| M-X7 | `admin/finance/overview/route.ts:34-78` + `admin/operations/overview/route.ts:22-44` + `admin/system-health/route.ts:35-62` | full-table scans into JS; no `error` checks; service-role bypass (intentional for dashboards but fragile) | ✅ **Batch 6** — `operations/overview` two unbounded `select("status")` row-scans replaced with per-known-status `head:true` counts (0 rows fetched; `{status:count}` semantics preserved, zero-count omitted); all 3 dashboard routes now check `error` on every count/scan group → `500 internal_error` (was misleading zero totals). No migrations/RPCs/indexes. |

### LOW

| ID | Files | Issue | Status |
|---|---|---|---|
| L-1 | `student/bookings/route.ts:36`, `student/payments/route.ts:20`, `student/discover/route.ts:11`, `student/favourites/route.ts:25`, `verification/cases/route.ts:12`, `support/tickets/route.ts:41`, `landlord/properties/route.ts:34`, `landlord/bookings/route.ts:18`, `agent/bookings/route.ts:20`, `agent/properties/route.ts:15`, `agent/assignments/route.ts:11` | `per_page` (snake_case) vs `paginationSchema.perPage`; each re-implements pagination inline (max 50) instead of reusing the helper (max 100) | ✅ **Batch 6** — new `paginationQuerySchema` (plain ZodObject, accepts legacy `per_page` alias + canonical `perPage`, max 100, >100 → 400) added to `validation.ts`; 10 of 11 listed routes converted (student/bookings, student/payments, student/discover, student/favourites, verification/cases, landlord/properties, landlord/bookings, agent/bookings, agent/properties, agent/assignments). `support/tickets` (the 11th) already max-100, left inline, not converted in Batch 6. `?per_page=` contract preserved (alias). *Correction (final consistency remediation): an earlier draft stated "8 list routes converted"; the accurate count is 10, matching the enumeration.* |
| L-2 | `student/notifications/route.ts:31` | non-standard pagination (`limit` only, no `page`) | ✅ **Batch 6** — standardized on `page`+`perPage` via `paginationQuerySchema`; `?limit=` kept as a deprecated alias for `perPage` (bell/older clients). `.range()` used instead of `.limit()`. |
| L-3 | `student/discover/route.ts:17-20` | duplicates `propertyTypeSchema` enum locally | ✅ **Batch 6** — local enum replaced with shared `propertyTypeSchema`; `min/max_rent_kobo` also switched to `koboAmount`. |
| L-4 | `student/bookings/[id]/receipt/route.ts:26`, `student/payments/[id]/retry/route.ts:15` | `requireAccountActive` instead of `requirePermission("student.bookings.read_own")` (RLS still scopes) | ✅ **Batch 6** — `receipt` → `requirePermission("student.bookings.read_own")`; `retry` → `requirePermission("student.bookings.create")` (matches payment-init sibling). `requirePermission` wraps `requireAccountActive` — strict strengthening, no weakening. |
| L-5 | `referrer/profile/route.ts:25` | `requireAuth` instead of `requireAccountActive`/`requirePermission` | ✅ **Batch 6** — `requireAuth` → `requireAccountActive` (wraps `requireAuth` + enforces `account_status='active'`). No `referrer.profile.*` permission exists in migrations; RLS still scopes to `user_id=self`. Strict strengthening. |
| L-6 | `admin/finance/transactions/[id]/route.ts`, `admin/finance/payouts/route.ts:26`, `admin/finance/ledger/route.ts:20` | wildcard `select("*")` leaks internal columns (admin-only) | ✅ **Batch 5** — `ledger` + `payouts` narrowed to explicit column lists (12/17 and 11/16 cols) preserving every frontend-consumed field, dropping unused internal columns. `transactions/[id]` `payment_attempts` narrowed to exclude 3 Paystack provider-secret fields (`paystack_access_code`/`paystack_authorization_url`/`provider_response`); its 2 `financial_ledger_entries` sub-queries aligned to the 12-col list; `bookings`/`booking_cost_breakdowns`/`booking_financial_allocations` wildcards retained with a documented dependency (no consumer, no secrets, fragility cost). Envelope/pagination/ordering/authz unchanged. No migrations. **Batch 5.1** then narrowed the three retained nested wildcards to explicit allowlists (`bookings` 7/15, `booking_cost_breakdowns` 14/15, `booking_financial_allocations` 13/14 — drops `student_id`/`notes`/`cancelled_by`/`allocation_snapshot`). |
| L-7 | `admin/users/[id]/roles/route.ts:176,183`, `admin/finance/payouts/[id]/{approve,reject}/route.ts`, `admin/finance/refunds/[id]/{approve,reject}/route.ts`, `admin/risk/flags/route.ts:80`, `admin/risk/flags/[id]/notes/route.ts:39` | raw RPC `msg` forwarded in `fail()` (Low-tier message leaks — same class as H-leak) | ✅ **Batch 4** — all 7 leak sites across 6 files now forward stable client-safe strings; `code` preserved (`missing_permission`/`validation_failed`). No raw RPC text reaches the client. |
| L-8 | `landlord/properties/[propertyId]/units/route.ts:12-14`, `landlord/properties/[propertyId]/units/[unitId]/route.ts:12-14` | inlines `z.number().int().min(0)` instead of reusing `koboAmount` | ✅ **Batch 6** — both schemas now use `koboAmount` (same semantics: non-negative integer). No kobo unit/rounding/calculation change. |
| L-9 | many `[propertyId]`/`[unitId]` landlord/agent routes | no `uuidSchema` path-param validation before DB use (RLS still prevents cross-tenant; yields 500 where 400 is correct) | ✅ **Batch 6** — `landlord/properties/[propertyId]`, `…/units`, `…/units/[unitId]` now validate `propertyId`/`unitId` with `uuidSchema` before any DB/RPC use → `400 invalid_uuid`. (`agent/properties/[id]/units/[unitId]` already used `uuidSchema`.) RLS unchanged. |

### POTENTIAL RISKS (need more evidence — not actioned)

- **P1** `student/bookings/[id]/payment/route.ts:111-138` — post-Paystack-init writes unchecked. Paystack init already succeeded + attempt row exists, so blast radius is stale attempt status + missing audit, not payment loss. Recommend confirming + checking both errors (GAP-F3 principle).
- **P2** `landlord/verification-cases` POST — `landlord_profiles.verification_status` update error not checked; depends on whether a trigger keeps it in sync with the case row.
- **P3** `landlord/properties/[propertyId]/submit:80-84` — `verification_cases` insert failure downgraded to `console.warn`, response still `submitted:true` with `verification_case_id:null`. Confirm reconciliation path.
- **P4** `admin/finance/reconciliation` + `payment-exceptions` raw `"(select ...)"` subquery strings — constant today, fragile if ever refactored to interpolate user input. Recommend a Postgres view/RPC.
- **P5** `request-correction/route.ts:40` logs `verification.rejected` for a correction request — semantically misleading audit action; enum lacks `verification.correction_requested` (carried from API-1 F8).

### ACCEPTABLE (no change required) — representative

`admin/verification/cases/[id]/start-review`, `admin/users/[id]/roles` (GET+POST), `admin/finance/payouts/[id]/{approve,reject}`, `admin/config/versions/[id]/*`, `admin/reviews/*`, `admin/risk/flags/[id]/{status,notes}`, `landlord/bookings/*`, `landlord/verification-cases` GET, `agent/assignments/[id]/{accept,reject}`, `student/bookings` POST, `student/bookings/[id]/{cancel,payment,pricing}`, `student/favourites/[id]` DELETE, `student/payments` GET, `support/tickets/[id]/*`, `verification/cases/[id]/documents/*`, `me/*`.

### DELIBERATELY EXCLUDED

Webhooks (Paystack), cron workers, notification dispatch, public discovery routes with different auth semantics, and the `apiHandler` pilot (3 routes) — out of API-2 scope.

---

## Prioritized batch plan

| Batch | Priority | Scope | Defect class | Contract change? |
|---|---|---|---|---|
| 1 | 3 (error handling) | H-leak cluster — eliminate raw `error.message` leaks across landlord/agent/student (10 sites, 9 files) | Error handling | No (only `message` text changes; `code`/status stable) |
| **2 (this task)** | 2 (validation gaps) | H-inj + H-val — admin `search` injection + unvalidated admin query strings + broken `payment-exceptions` query | Input validation | Minor (admin/properties `limit`→`per_page`; system-health `environment`→`is_production`; validation failures now 400 not 200) |
| **3 (this task)** | 3 (error handling) | M-swallow + M-audit — swallow-into-success on reads + unchecked audit/persistence RPCs | Error handling | Minor (validation failures now 400 not 200; swallowed DB errors now 500 not 200-empty) |
| 4 | 3 (error handling) | M-X1–M-X6 + L-7 admin message leaks | Error handling / consistency | No |
| 5 | 4 (response shape) | L-6 wildcard selects, response-shape review | Response consistency | Possibly (column enumeration) — needs compat check |
| 6 | 5 (medium/low) | L-1–L-5, L-8, L-9 — pagination helper adoption, uuid path validation, koboAmount reuse, auth-gate alignment | Consistency | Minor (param naming — needs compat check) |
| **FC-1 (follow-up)** | 3 (error handling) | Final consistency remediation — 8 remaining unchecked / silent-swallow query paths surfaced by the final acceptance audit: (a) `admin/finance/transactions` **search branch** — 2 unchecked `payment_attempts` + `bookings` queries (lines ~40, ~48) silently returned `{payments:[], bookings:[]}` 200 on DB error; (b) 6 admin list routes returning `ok([], {total:0})` 200 on DB error — `admin/review-reports`, `admin/reviews/queue`, `admin/properties`, `admin/finance/refunds`, `admin/finance/commissions`, `admin/bookings`. Same defect class as the Batch 6 carryovers, outside the documented Batch 6 carryover scope. | Error handling | No (DB error → 500 `internal_error`, stable message; legitimate empty result → 200 unchanged; authz/filters/pagination/sort/response-shape unchanged) |
| **FC-2 (follow-up)** | 3 (error handling) | Final silent-error pass — 13 additional `if (error) return ok(...)` silent-swallow query paths surfaced by the FC-1 wider scan (admin-scoped audit had missed student/landlord/agent routes): `student/refunds`, `student/reviews/eligible`, `student/conversations/[id]/messages`, `student/conversations`, `student/support/tickets`, `landlord/agents`, `landlord/reviews`, `landlord/finance/overview` (RPC → zero balances), `landlord/finance/ledger`, `landlord/support/tickets`, `agent/payouts`, `agent/support/tickets`, `agent/commissions`. Same defect class. | Error handling | No (DB error → 500 `internal_error`, stable message; legitimate empty result → 200 unchanged; authz/filters/pagination/sort/response-shape unchanged) |
| **FC-3 (follow-up)** | 3 (error handling) | Unchecked supporting-query errors — 6 sites across 4 routes (data-only destructures of `data`, no `error` check): `student/conversations` (read-state `conversation_read_state` + `messages` last-message + `messages` unread-count), `student/reviews/eligible` (`reviews` lookup), `landlord/agents` (`property_ownerships` ownership lookup), `landlord/reviews` (`property_ownerships` ownership filter). Failure → partial/misleading HTTP 200. Surfaced during FC-2 inspection. | Error handling | No (DB error → 500 `internal_error`, stable message; legitimate empty result → 200 unchanged; authz/ownership/filters/response-shape unchanged) |
| **FC-4 (follow-up)** | 2 (validation) | Validation-as-success — `landlord/finance/ledger` L16 returned `ok([], {total:0})` with HTTP 200 on query-param validation failure instead of `400 validation_failed`. Surfaced during FC-2 inspection. | Validation | No (invalid input → 400 `validation_failed` with details; valid input → 200 unchanged; authz/pagination/sort/ledger-rules unchanged) |

**Batch 1 selection rationale:** The H-leak cluster is the single largest group of HIGH findings, directly enforces the documented "never leak internal details" contract, is cohesive (one defect class, one fix pattern), is the safest possible change (only error `message` text changes — clients branch on `code`, not `message`), and is independently testable (mock the client to return an error with a known internal string; assert the response does not contain it). It is the natural foundation before adding validation (Batch 2) whose new error paths must themselves be leak-free.

---

## Follow-up remediation — FC-1 (final consistency)

Identified by the API-2 final acceptance audit (independent read-only review at commit `7c53555`) as conditions on the **ACCEPTED WITH CONDITIONS** decision. Eight query-error paths retained false-success (DB failure → HTTP 200 empty) behavior:

- **§2A — `admin/finance/transactions` search branch (2 paths):** the `payment_attempts` and `bookings` search queries destructured only `data`, not `error`; a DB failure returned `{ payments: [], bookings: [] }` with 200.
- **§2B — six admin list routes (6 paths):** `admin/review-reports`, `admin/reviews/queue`, `admin/properties`, `admin/finance/refunds`, `admin/finance/commissions`, `admin/bookings` each had `if (error) return ok([], { total: 0 })` (some logged then still returned 200-empty).

**Resolution:** each path now destructures/checks `error`, logs it server-side with `code`/`message` and a route-prefixed context string, and returns `fail("internal_error", "Lookup failed")` (500, stable client-safe message — no raw DB/PostgREST text leaked). Legitimate empty results still return 200 with the existing pagination shape. Authorization, filters, pagination, sorting, and response contracts are unchanged. No business-rule, DB, migration, RLS, or grant changes.

**Verification:** 22 new focused unit tests (`src/__tests__/api/api2_final_consistency_remediation.test.ts`) — per path: DB error → 500 `internal_error` + no DB-message leak + server-side log asserted; legitimate empty → 200; auth denial → 403. Full safe Vitest suite, admin HTTP suite, typecheck, lint, `git diff --check`, and staged secret scan all clean (see remediation commit). **FC-1 RESOLVED.**

**Acceptance note:** this closes the conditions on the API-2 acceptance decision. API-2 completion remains distinct from production readiness — production readiness is NOT declared. API-1 deferred items (verification `review_started` audit event, `account_deletion_requests` schema gap, `database.types.ts` regeneration, API-1B handler expansion, outstanding live integration coverage, operator go-live approval) remain separate authorizations and are unchanged by this remediation.

---

## Follow-up remediation — FC-2 (final silent-error pass)

Identified by the FC-1 wider scan (the FC-1 acceptance audit was admin-scoped; a follow-up sweep of all v1 routes surfaced 13 additional `if (error) return ok(...)` silent-swallow sites in student/landlord/agent routes). All 13 reported sites were inspected individually; **all 13 were confirmed genuine defects** (0 false positives). None were intentionally-optional queries — each is a primary list/overview query whose failure previously produced a misleading HTTP 200 (empty list, or zero balances / zero summaries for the finance routes).

| # | Route | Site | Old behavior on DB error |
|---|---|---|---|
| 1 | `student/refunds` | L42 | `ok([])` |
| 2 | `student/reviews/eligible` | L23 | `ok([])` |
| 3 | `student/conversations/[id]/messages` | L26 | `ok([])` |
| 4 | `student/conversations` | L26 | `ok([])` |
| 5 | `student/support/tickets` | L23 | `ok([])` |
| 6 | `landlord/agents` | L37 | `ok([])` |
| 7 | `landlord/reviews` | L40 | `ok([])` |
| 8 | `landlord/finance/overview` | L20 | `ok({all-zero balances})` |
| 9 | `landlord/finance/ledger` | L22 | `ok([], {total:0})` |
| 10 | `landlord/support/tickets` | L23 | `ok([])` |
| 11 | `agent/payouts` | L45 | `ok([], {total:0, summary:all-zero})` |
| 12 | `agent/support/tickets` | L23 | `ok([])` |
| 13 | `agent/commissions` | L45 | `ok([], {total:0, summary:all-zero})` |

**Resolution:** each path now logs the underlying error server-side (route-prefixed `console.error` with `code`/`message`) and returns `fail("internal_error", "Lookup failed")` (500, stable client-safe message — no raw DB/PostgREST text leaked). Legitimate empty results still return 200 with the existing shape (list, pagination, or zero summary as appropriate). Authorization, ownership checks, filters, pagination, and sorting are unchanged. No business-rule, DB, migration, RLS, or grant changes. Full route-by-route detail in `API_FINAL_SILENT_ERROR_REMEDIATION_REPORT.md`.

**Verification:** 39 new focused unit tests (`src/__tests__/api/api_final_silent_error_remediation.test.ts`) — 3 per route (DB error → 500 `internal_error` + no DB-message leak + server-side log asserted; legitimate empty → 200; auth denial → 403). Full safe Vitest suite, typecheck, lint, `git diff --check`, and staged secret scan all clean (see remediation commit). **FC-2 RESOLVED.**

**New findings discovered during the FC-2 pass (now RESOLVED in the FC-3/FC-4 remediation):** while inspecting the 13 FC-2 routes, additional silent-failure sites of adjacent classes were found in some of the same files and registered for a separate authorized pass:

- **FC-3 (unchecked destructure, sibling queries) — RESOLVED:** `student/conversations` (read-state, last-message, all-messages queries — data-only destructures, no `error` check; failure → partial/misleading 200), `student/reviews/eligible` (the `reviews` lookup — data-only destructure), `landlord/agents` (the `property_ownerships` ownership lookup — data-only destructure; failure → false "no agents"), `landlord/reviews` (the `property_ownerships` ownership filter — data-only destructure; failure → all reviews filtered out → false empty list).
- **FC-4 (validation-as-success) — RESOLVED:** `landlord/finance/ledger` L16 returned `ok([], {total:0})` with HTTP 200 on query-param validation failure instead of 400 `validation_failed`.

These were registered as new findings in the FC-2 pass (per the stop-and-document rule for defects beyond the 13 reported) and are now **resolved in the FC-3/FC-4 remediation** — see the dedicated section below and `API_FC3_FC4_REMEDIATION_REPORT.md`.

**Acceptance note:** API-2 completion remains distinct from production readiness — production readiness is NOT declared. API-1 deferred items remain separate authorizations and are unchanged.

---

## Follow-up remediation — FC-3 / FC-4

Identified during the FC-2 wider inspection and resolved in a subsequent authorized pass. Two adjacent defect classes, both confirmed genuine on inspection (0 false positives):

- **FC-3 — unchecked supporting-query errors (6 sites / 4 routes):** supporting queries that destructured only `data` (no `error` check). A DB failure produced an incomplete or misleading HTTP 200 rather than an error.
  - `student/conversations` — `conversation_read_state` (read-state), `messages` (last-message), `messages` (unread-count): failure → conversations returned with wrong/missing unread counts and last message.
  - `student/reviews/eligible` — `reviews` lookup: failure → already-reviewed bookings wrongly shown as eligible.
  - `landlord/agents` — `property_ownerships` ownership lookup: failure → empty `propIds` → false "no agents" 200.
  - `landlord/reviews` — `property_ownerships` ownership filter: failure → empty `ownedPropertyIds` → all reviews filtered out → false empty list 200.
- **FC-4 — validation-as-success (1 site):** `landlord/finance/ledger` L16 returned `ok([], {pagination:{total:0}})` with HTTP 200 on query-param validation failure instead of `400 validation_failed`.

**Resolution:** FC-3 — each supporting query now destructures and inspects `error`; on genuine failure it logs server-side (route-prefixed `console.error` with `code`/`message`) and returns `fail("internal_error", "Lookup failed")` (500, stable message — no raw DB/PostgREST text leaked). FC-4 — validation failure now returns `fail("validation_failed", "Validation failed", { details: p.error.issues })` (400), matching the established project convention used throughout the codebase. Legitimate empty results, authorization, ownership checks, relationship filters, response shape, and existing business rules are unchanged. No business-rule, DB, migration, RLS, or grant changes; no ledger calculation/money-unit/financial-rule changes. Full route-by-route detail in `API_FC3_FC4_REMEDIATION_REPORT.md`.

**Verification:** 28 new focused unit tests (`src/__tests__/api/api_fc3_fc4_remediation.test.ts`) — per FC-3 path: DB error on supporting query → 500 `internal_error` + no DB-message leak + server-side log asserted; legitimate empty → 200; auth denial → 403. Per FC-4: invalid `page`/`per_page`/non-numeric/over-max/unknown-param → 400 `validation_failed` with `details`; valid defaults and `page=2&per_page=10` → 200 with correct pagination/range; FC-2 DB-error path unchanged; auth denial → 403. Full safe Vitest suite, relevant safe student/landlord/agent HTTP integration suites, typecheck, lint, `git diff --check`, and staged secret scan all clean (see remediation commit). **FC-3 RESOLVED. FC-4 RESOLVED.**

**Acceptance note:** API-2 completion remains distinct from production readiness — production readiness is NOT declared. API-1 deferred items remain separate authorizations and are unchanged. No additional findings beyond FC-3/FC-4 were discovered during this pass.

---

*End of API-2 audit. Batches 1–6 implemented and accepted; follow-up remediations FC-1, FC-2, FC-3, FC-4 all resolved. See `docs/api/API_2_BATCH_1_REPORT.md` through `API_2_BATCH_6_REPORT.md`, `API_FINAL_SILENT_ERROR_REMEDIATION_REPORT.md`, `API_FC3_FC4_REMEDIATION_REPORT.md`, and this file's FC-1/FC-2/FC-3/FC-4 sections.*
