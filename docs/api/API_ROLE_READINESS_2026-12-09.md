# NetLodge API role readiness review

**Snapshot:** 2026-12-09  
**Repository:** `haycee-sama/netlodge`  
**Branch:** `rebuild/fresh-supabase-foundation`  
**Scope:** API route inventory, role surfaces, current automated test assets, and first hardening changes.

## 1. Current route inventory

The current branch contains **191 API route handlers**. The older API-0 inventory reported 191 and is superseded by this tree-based count.

| Surface | Route handlers | Purpose |
|---|---:|---|
| Student | 35 | Student account, discovery, bookings, payments, messaging, reviews, support |
| Landlord | 42 | Property/unit management, agents, bookings, finance, reviews, support |
| Agent | 24 | Assignments, managed properties, bookings, commissions, referrals, support |
| Admin | 51 | Operations, users/roles, finance, risk, verification, configuration |
| Support | 8 | Staff ticket queue and operations |
| Verification | 6 | Verification officer workflows |
| Referrer | 4 | Referrer profile and finance |
| Current user (`me`) | 2 | Identity and effective permissions |
| Public | 8 | Marketplace discovery and reference data |
| Cron | 8 | Scheduled jobs |
| Internal | 1 | Notification worker |
| Webhooks | 1 | Paystack |
| Chat | 1 | AI chat endpoint |
| **Total** | **191** | |

The current URL structure is intentionally role-scoped. Keep it; share domain services underneath it rather than creating parallel implementations of booking, property, payment, or support rules.

## 2. Role-by-role coverage

Admin subroles share the `/api/v1/admin` route surface and are separated by permission codes and database authorization. A route existing in that namespace does not mean every admin role can call it. The database uses `support_admin`; the auth service intentionally normalizes it to the frontend `support_staff` label.

| Role / role family | Current API surface | Existing named HTTP test | Review status |
|---|---|---|---|
| Student | `/api/v1/student` (35) | `http-student-api.test.ts` | Existing suite; expand cross-student IDOR, validation, rate limits and lifecycle coverage |
| Landlord | `/api/v1/landlord` (42) | `http-landlord-api.test.ts`, `http-landlord-images.test.ts` | Existing suites; re-run against current TEST schema and verify ownership boundaries |
| Agent | `/api/v1/agent` (24) | `http-agent-api.test.ts` | Existing suite; expand assignment scope, start/expiry/revocation and cross-property isolation |
| Manager | No dedicated namespace; no `manager` / `property_manager` role in the current database catalogue | No dedicated manager suite identified | `UserRole` includes a frontend-only `manager` value, but the auth service explicitly notes no matching DB role exists. Define its DB role, assignment model and permission grants before adding manager endpoints |
| Referrer capability (not a standalone DB role) | `/api/v1/referrer` (4) | No dedicated referrer suite identified | `referrer.finance.*` permissions are granted to marketplace roles; add own-attribution, ledger, payout visibility and cross-user denial tests |
| Support staff / support supervisor | `/api/v1/support` (8) | `http-support-api.test.ts` (new; not yet run) | Staff queue requires `support.tickets.manage_all`; suite checks support_admin/supervisor access and student/landlord/agent denial on staff queue, detail and message routes, plus invalid filters. Expand assignment, reply, reopen and attachment tests |
| Verification officer | `/api/v1/verification` (6), plus admin verification endpoints | `http-verification-api.test.ts` (expanded with officer queue access/student denial) | Queue now accepts any of the entity-specific read permissions; RLS must continue to filter cases by entity type. Re-run and verify review/reject and prohibited approval paths |
| Finance admin | Shared admin finance routes | `http-finance-api.test.ts`, `http-financial-integrity.test.ts`, `http-admin-role-boundaries.test.ts` (new; not yet run) | Existing suites plus delegated-role boundary checks; retain maker-checker, self-approval, ledger immutability and idempotency tests |
| Risk admin | Shared admin risk routes | `http-admin-role-boundaries.test.ts` (new; not yet run) | Tests risk-flag access and denies operations/finance/super-admin-only routes; expand risk case lifecycle and disposition tests |
| Operations admin | Shared admin operations routes | `http-admin-role-boundaries.test.ts` (new; not yet run) | Tests operations overview access and denies risk/finance/super-admin-only routes |
| Super admin | Shared admin routes | `http-role-mgmt.test.ts` | Existing role-management coverage; add full privilege matrix and sensitive-action audit assertions |
| Root admin | Shared admin routes | `http-role-mgmt.test.ts` | Existing root assignment/revocation coverage; verify MFA and last-root protections after current migrations |

**Role principle:** frontend role labels and route prefixes are not authorization. Every operation must be authorized by the server-side permission/relationship checks and by RLS/RPC constraints in PostgreSQL. The request must never supply the acting profile ID, role, permission, resource ownership or financial state.

## 3. Existing test assets

The branch contains:

- 9 Vitest test files under `src/__tests__` / `src/lib/**/__tests__` (including assignment-window and role-affordance tests).
- 26 custom live HTTP/integration test scripts under `scripts/tests/` (including new support and admin-subrole boundary suites).
- Role-oriented suites for student, landlord, agent, admin, verification and finance, plus booking, payments, role management, public discovery, concurrency and security regression.

The previous API-1A report recorded 165 unit tests passing and live integration results of 292 assertions passing, 74 failing and 9 suites crashing. Those are **historical results from the earlier environment**, not proof that the current rebuilt TEST database and current branch pass. Re-run the suites against isolated, freshly provisioned TEST identities and fixtures before release.

## 4. Hardening changes in this review

1. **Response correlation IDs:** success, created, no-content and error responses now carry `x-correlation-id`. Error responses retain the same ID in `error.correlationId`. The response JSON success shape remains unchanged.
2. **Agent assignment window:** dashboard aggregation now treats an assignment as active only when it is approved, not revoked, started, and not expired. Invalid timestamps fail closed. Pure-function tests cover these boundaries.
3. **CSP nonce:** the Next.js 16 proxy now inserts the generated nonce into `script-src` and removes `unsafe-inline` from that directive. `unsafe-eval` and inline styles remain and need a separate compatibility/security review.
4. **Supabase SSR cache headers:** proxy cookie refresh now forwards the cache-protection headers returned by Supabase.
5. **Session verification in proxy:** uses `auth.getClaims()` to verify the access-token claims. This is a session-refresh/optimistic page gate only; it does not replace route-level authorization or database RLS.
6. **Support queue:** query filters and pagination are Zod-validated; contradictory assigned/unassigned filters are rejected; database failures return a structured 500 instead of a misleading empty queue.
7. **Referrer finance overview:** balance RPC failures return a structured 500 instead of reporting a false zero balance.
8. **Role affordances:** the frontend action map now reflects the database's least-privilege grants: verification officers cannot see approval controls; operations and risk admins no longer inherit super-admin controls; support staff no longer receive unsupported verification/knowledge-base actions; support supervisors receive only their additional risk-review affordances.
9. **Staff queue boundary:** the support queue endpoint now requires `support.tickets.manage_all`; ordinary marketplace users with `support.tickets.read` can no longer enter the staff queue.
10. **List endpoint correctness:** agent assignment, verification review queue, payout list and admin role catalogue endpoints now return structured validation/database errors instead of false empty-success responses.
11. **Student dashboard boundary:** dashboard access now requires `student.bookings.read_own` (and therefore an active account) rather than any authenticated session; its dependent query failures are no longer hidden.
12. **Landlord dashboard accuracy:** booking totals are computed across all owned-property bookings, not only the latest ten; ownership, booking, payout, review, notification and balance query errors fail visibly.
13. **Agent/admin dashboards:** assignment, profile, activity and admin metric query failures now fail visibly rather than returning incomplete zero-valued dashboards.
14. **Finance exception scans:** removed unsupported PostgREST subquery filters from payment-exception and reconciliation endpoints. They now compare bounded result sets and return scan limits; query errors return structured 500 responses.
15. **Finance lists:** refund and transaction filters are validated; commission, refund and transaction query failures no longer return empty-success responses. Landlord/referrer balance and ledger endpoints also surface query failures.
16. **Support RLS privilege separation:** live TEST inspection confirmed that `support.tickets.read` was granted to student, landlord and agent while the same permission enabled staff-wide ticket, assignment, attachment and public-message visibility in RLS. Migration `20261209065407_separate_requester_and_staff_ticket_read_permissions` is now applied and committed. Requester roles receive `support.tickets.read_own`; staff-wide `support.tickets.read` remains only on support_admin, support_supervisor, super_admin and root_admin. Requester detail/message/reopen routes now require `read_own`; staff queue requires `manage_all`; staff detail/message routes retain staff-only `read`. Internal notes remain protected by `support.tickets.internal_notes`.

## 5. Outstanding API work

### P0 — prove role isolation
- Provision isolated users for every role and admin subrole.
- Build a role × endpoint × expected status matrix.
- Test anonymous (401), inactive account (403), wrong role/permission (403), wrong owner/tenant (404), and valid access.
- Test body-supplied actor IDs and role/permission spoofing.
- Test cross-student, cross-landlord, cross-agent, cross-referrer, cross-ticket and cross-verification-case access.
- Exercise all 47 remaining authenticated SECURITY DEFINER signatures through realistic user flows where reachable.

### P1 — close consistency gaps
- Re-inventory all 191 handlers for query/body/path validation.
- Confirm rate limiting on every authenticated read and mutation; use IP-based controls for public routes.
- Audit every service-role client call site and maintain an explicit allowlist.
- Standardize response headers, pagination metadata and error mapping without breaking existing clients.
- Ensure database errors are not silently converted into successful empty dashboards.

### P2 — shared domain services and contracts
- Extract shared booking, property, payment, verification and support service functions while preserving role-scoped projections.
- Add idempotency to eligible non-financial mutations; preserve database-native idempotency for payments and financial operations.
- Generate and validate an OpenAPI 3.1 specification from route schemas.
- Document each permission code, role assignment and response contract.

## 6. Validation gate

GitHub Actions run `48247812842` for commit `d88bea0c329c29db25c4bc9667cfda67b6c15a99` completed successfully with typecheck and unit tests passing. The database hardening assertion script also passed against TEST after migration 0150. The Supabase security advisor still reports 47 authenticated SECURITY DEFINER signatures, unchanged by this migration. Live HTTP integration scripts, lint and a production build have not yet been verified against the latest code. No Vercel deployment was found for this latest commit; the newest READY preview observed was for an earlier commit. No production readiness claim is made.

Release gate:
- Typecheck and lint pass.
- All unit tests pass.
- Role-based HTTP suites pass against the current TEST database.
- No unresolved cross-tenant/IDOR or privilege-escalation findings.
- Migration + database regression assertions pass.
- Production build and deployment checks pass.
- Backup restoration is verified before production data is introduced.


## Audit follow-up — 2026-12-09

The route hardening follow-up is documented in [API_ROUTE_HARDENING_AUDIT_2026-12-09.md](API_ROUTE_HARDENING_AUDIT_2026-12-09.md). Since this readiness snapshot was first written:

- The unused saved-searches cron placeholder was removed; the current branch route count is 191 and the remaining scheduled cron count is 8.
- Public anonymous reads now use IP-keyed fail-closed rate limits.
- Cron routes use a shared constant-time secret verifier.
- Assignment scope checks now delegate to the scope-aware database predicate.
- Admin user, landlord property and agent unit list endpoints reject invalid filters and surface database failures.
- Public review aggregates are computed in PostgreSQL through an RLS-preserving SECURITY INVOKER RPC.
- The retention job no longer deletes notification/outbox records without approved retention policies.
- The integration-test command now invokes the aggregate live TEST runner; it has not yet been run against provisioned TEST identities.

This does not close the outstanding route-by-route review, 47 authenticated SECURITY DEFINER reviews, service-role call-site review, or live cross-role HTTP tests. Production promotion remains blocked.
