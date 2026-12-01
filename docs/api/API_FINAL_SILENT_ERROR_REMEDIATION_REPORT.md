# API Final Silent-Error Remediation Report (FC-2)

**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `d4b646a99d30b4e1ce61f45252133797cb65ff3f` (FC-1 remediation)
**Scope:** Investigate and remediate the 13 silent-success query-error paths reported by the API-2 final consistency scan's wider sweep (FC-1's audit was admin-scoped; this pass covered student/landlord/agent routes).
**Defect class:** DB/query failure silently converted to an HTTP 200 empty or zero-value response (`if (error) return ok(...)`), with no `fail`, no server-side log, and no stable error code — the same class as the Batch 6 carryovers and FC-1.

---

## 1. Summary

- **Routes inspected:** 13 (all reported).
- **Confirmed defects:** 13 / 13.
- **False positives / intentional behavior:** 0.
- **Fixed in this commit:** 13.
- **New findings discovered (registered here, NOT fixed in this commit — out of scope):** FC-3 (4 routes, unchecked sibling destructures) + FC-4 (1 route, validation-as-success). See §5. **Both were resolved in the subsequent FC-3/FC-4 remediation commit** (`API_FC3_FC4_REMEDIATION_REPORT.md`).

Every reported site genuinely swallowed a genuine DB/query failure into a 200. None were intentionally-optional queries — each is a primary list/overview query for the authenticated user, where a failure must surface as an error rather than a misleading "empty" or "zero balances" response.

---

## 2. Route-by-route detail

For each route: the exact query fixed, the old behavior, the new behavior, and the contract preserved.

| # | Route | Query / site | Old (DB error) | New (DB error) | Contract preserved |
|---|---|---|---|---|---|
| 1 | `student/refunds` | `support_tickets` list (L42) | `ok([])` 200 | `fail("internal_error","Lookup failed")` 500 + log | authz (`requireAccountActive`), `refund_enquiry` filter, ownership (`requester_id=profileId`), limit 50, mapping shape |
| 2 | `student/reviews/eligible` | `bookings` list (L23) | `ok([])` 200 | `fail(...)` 500 + log | authz (`student.reviews.submit`), status filter, limit 50, eligible-filter logic |
| 3 | `student/conversations/[id]/messages` | `messages` list (L26) | `ok([])` 200 | `fail(...)` 500 + log | uuid path validation, authz (`student.messaging.read`), order, limit 100 |
| 4 | `student/conversations` | `conversations` list (L26) | `ok([])` 200 | `fail(...)` 500 + log | authz (`student.messaging.read`), ownership, limit 50, derived unread/last-message shape |
| 5 | `student/support/tickets` | `support_tickets` list (L23) | `ok([])` 200 | `fail(...)` 500 + log | authz (`requireAccountActive`), ownership, order, limit 50 |
| 6 | `landlord/agents` | `property_agent_assignments` list (L37) | `ok([])` 200 | `fail(...)` 500 + log | authz (`landlord.agents.read_assigned`), ownership-via-`property_ownerships`, service-client cross-tenant join, order |
| 7 | `landlord/reviews` | `reviews` list (L40) | `ok([])` 200 | `fail(...)` 500 + log | authz (`landlord.reviews.respond`), optional `status` filter, RLS, ownership post-filter, limit 50 |
| 8 | `landlord/finance/overview` | `get_user_balance` RPC (L20) | `ok({all-zero balances})` 200 | `fail(...)` 500 + log | authz (`landlord.finance.read_own`), balance field shape |
| 9 | `landlord/finance/ledger` | `financial_ledger_entries` list (L22) | `ok([],{total:0})` 200 | `fail(...)` 500 + log | authz (`landlord.finance.read_own`), `page`/`per_page` (max 50), `count:"exact"`, order, pagination shape |
| 10 | `landlord/support/tickets` | `support_tickets` list (L23) | `ok([])` 200 | `fail(...)` 500 + log | authz (`requireAccountActive`), ownership, order, limit 50 |
| 11 | `agent/payouts` | `payout_requests` list (L45) | `ok([],{total:0,summary:zeros})` 200 | `fail(...)` 500 + log | authz (`agent.payouts.read_own`), `party_type=referrer`, optional `status`, `limit` (max 50), pagination + summary shape |
| 12 | `agent/support/tickets` | `support_tickets` list (L23) | `ok([])` 200 | `fail(...)` 500 + log | authz (`requireAccountActive`), ownership, order, limit 50 |
| 13 | `agent/commissions` | `booking_financial_allocations` list (L45) | `ok([],{total:0,summary:zeros})` 200 | `fail(...)` 500 + log | authz (`agent.commissions.read_own`), `referrer_attributed=true`, `limit` (max 50), pagination + summary shape |

**Fix pattern (uniform):** `if (error) { console.error("[<route-tag>] <query> failed", { code: error.code, message: error.message }); return fail("internal_error", "Lookup failed"); }`. The stable message `"Lookup failed"` is used everywhere — no raw DB/PostgREST `message`/`code` reaches the client. `fail` was added to the import in the 7 routes that lacked it (`student/refunds`, `student/reviews/eligible`, `landlord/reviews`, `landlord/finance/overview`, `landlord/finance/ledger`, `agent/payouts`, `agent/commissions`).

**Legitimate empty results:** unchanged — a successful query returning zero rows still returns `ok([])` (or `ok({zeros})` for the overview, `ok([], {summary:zeros})` for payouts/commissions) with HTTP 200 and the existing shape.

---

## 3. Routes found NOT to be defects

**None.** All 13 reported sites were confirmed genuine defects. No intentionally-optional queries were found among them.

---

## 4. Tests and verification

**New test file:** `src/__tests__/api/api_final_silent_error_remediation.test.ts` — **39 tests** (3 per route × 13 routes), using the existing project test conventions (same `vi.mock` setup, `wireFrom`/`makeChain`/`capByTable`/`jsonBody` helpers as `api2_batch6_consistency.test.ts` and `api2_final_consistency_remediation.test.ts`).

Per route, three assertions:
1. **DB error → 500 `internal_error`** + response does NOT contain the raw DB message/code (`assertNoDbLeak`) + `console.error` called with the route tag and `{ code }`.
2. **Legitimate empty → 200** with the existing empty shape (list / zero balances / zero summary).
3. **Auth denial → 403** (with the route's actual permission gate asserted: `requirePermission("<perm>")` or `requireAccountActive()`).

**Verification gates (run before commit):**
| Gate | Result |
|---|---|
| New focused tests | **39 passed / 0 failed** |
| Full safe Vitest suite | **487 passed / 33 skipped / 0 failed** (was 448 after FC-1; +39) |
| `tsc --noEmit` | exit 0 |
| `eslint .` | exit 0 |
| `git diff --check` | clean |
| Staged secret scan | clean (no secrets; no `.env`/credential/key files staged) |
| Final diff review | surgical: 13 source + 1 test + 3 docs; no authz/response-contract drift; no mode-only noise |

Live payment/payout/refund/reconciliation/provider side-effect suites were **not** run (no separate authorization) — consistent with prior batches; this remediation touches no financial write path. No migrations, schema changes, RLS changes, role/grant changes, database writes, TEST data creation, or PROD access.

---

## 5. Remaining silent-error findings (registered in this commit; RESOLVED in the subsequent FC-3/FC-4 commit)

The directive's stop-and-document rule applied to defects discovered beyond the 13 reported. Two adjacent defect classes were found during inspection and registered for a separate authorized pass. **Both were resolved in the immediately following FC-3/FC-4 remediation commit** — see `API_FC3_FC4_REMEDIATION_REPORT.md`. The text below is the original FC-2-time record, retained for traceability.

### FC-3 — unchecked data-only destructures (sibling queries)  [RESOLVED in FC-3/FC-4 commit]
In four of the 13 routes, a secondary query destructures only `data` (no `error` check). A failure there produced a partial/misleading 200 rather than an error:
- **`student/conversations`** — `conversation_read_state`, `messages` last-message, `messages` all-messages: a failure yielded conversations with wrong/missing unread counts and last message.
- **`student/reviews/eligible`** — `reviews` lookup: a failure yielded an incomplete `eligible` list (already-reviewed bookings shown as eligible).
- **`landlord/agents`** — `property_ownerships` lookup: a failure yielded empty `propIds` → false "no agents" 200.
- **`landlord/reviews`** — `property_ownerships` ownership filter: a failure yielded empty `ownedPropertyIds` → all reviews filtered out → false empty list 200.

**Resolution (FC-3/FC-4 commit):** each supporting query now destructures and inspects `error`; on genuine failure it logs server-side and returns `fail("internal_error", "Lookup failed")` (500, stable message). Legitimate empty results, authz, ownership, and filters unchanged.

### FC-4 — validation-as-success  [RESOLVED in FC-3/FC-4 commit]
- **`landlord/finance/ledger`** L16: a query-param validation failure returned `ok([], {total:0})` with HTTP 200 instead of `400 validation_failed`. (Different defect class from silent-swallow; pre-existing.)

**Resolution (FC-3/FC-4 commit):** validation failure now returns `fail("validation_failed", "Validation failed", { details })` (400), matching the project convention. Valid input → 200 unchanged; ledger rules/money units/DB behavior unchanged.

These are documented in `API_2_VALIDATION_CONSISTENCY_AUDIT.md` (FC-3/FC-4 register rows + dedicated section) and `API_PROGRAMME_STATUS.md`. They were **not** fixed in the FC-2 commit (per scope discipline) and are **resolved in the FC-3/FC-4 commit**.

---

## 6. Acceptance note

This pass closes the 13 FC-2 paths. The FC-3/FC-4 paths it registered are closed in the immediately following commit. API-2 completion remains distinct from production readiness — **production readiness is NOT declared**. API-1 deferred items (verification `review_started` audit event, `account_deletion_requests` schema gap, `database.types.ts` regeneration, API-1B handler expansion, outstanding live integration coverage, operator go-live approval) remain separate authorizations and are unchanged. API-3 is not started.

*End of FC-2 report.*
