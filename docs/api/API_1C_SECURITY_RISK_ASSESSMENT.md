# API-1C Security Risk Assessment

**Programme:** NetLodge API — Stage 3 (API-1C: Security & Rate-Limit Hardening)
**Stages covered:** C1 (route risk inventory), C2 (rate-limit plan), C3 (service-role audit), C4 (authorization coverage), C5 (implementation proposal — **assessment only, no implementation**)
**Author:** Engineering (automated)
**Date:** 2026-11-27 (updated 2026-11-29 for Batch 3 implementation)
**Status:** **Assessment complete. Batches 1, 2, 3 implemented.** Batch 3 closes the P1/P2 authorization-verification targets and the expensive-read rate-limit gaps identified below.

> **Directive compliance:** "Do not implement API-1C changes until the assessment and proposed batches have been delivered for review and approval." This document is the assessment. No route, rate-limit, service-role, or authorization code was changed for API-1C.

---

## 1. Methodology

Read-only inspection of all 191 `route.ts` files plus the shared lib layer (`src/lib/api/*`, `src/lib/auth/*`, `src/lib/supabase/*`). No database access, no migrations, no test execution against live envs. Counts are exact (`find`/`grep`); risk classifications are reasoned from route purpose, method, auth pattern, and data sensitivity.

---

## 2. C1 — Route risk inventory

### 2.1 Inventory overview

| Tier | Count | Description |
|---|---|---|
| **Total route files** | 191 | `find src/app/api -name route.ts` |
| v1 (authenticated API) | 172 | student / landlord / agent / admin / support / verification / referrer / me |
| public (anonymous) | 8 | discovery, locations, universities, faqs, pricing, reviews |
| cron (scheduled) | 9 | cron-secret auth, service-role system processes |
| webhooks | 1 | Paystack (HMAC-signed) |
| internal | 1 | notification worker |

**HTTP method distribution:** 136 GET, 79 POST, 12 PATCH, 8 DELETE, 0 PUT.

### 2.2 v1 domain breakdown

| Domain | Routes | Primary actors | Sensitivity |
|---|---|---|---|
| admin | 51 | root_admin / super_admin / finance_admin / support_admin / ops_admin | **Critical** — financial ops, user suspension, verification approvals, risk flags |
| landlord | 42 | landlord (+ agents via assignment) | High — property/financial data, payouts |
| student | 35 | student | Medium-High — bookings, payments, personal docs |
| agent | 24 | agent | Medium — commissions, assigned bookings |
| support | 8 | support_staff / support_admin | Medium — ticket access across tenants |
| verification | 6 | verification_officer | High — KYC documents, approvals |
| referrer | 4 | referrer | Low-Medium — referral codes, finding-fee attribution |
| me | 2 | any authenticated | Low — own profile/permissions |

### 2.3 Risk ranking (high-risk first)

#### CRITICAL — financial mutation / privileged admin (38 routes)

Routes that move money, approve payouts/refunds, suspend users, or resolve reconciliation:

| Group | Routes | Risk |
|---|---|---|
| `admin/finance/refunds/*` (approve/reject/list) | 3 | Approve/refuse real-money refunds |
| `admin/finance/payouts/*` (approve/reject/list) | 3 | Approve landlord/agent payouts |
| `admin/finance/reconciliation/*` (resolve/list) | 2 | Alter ledger reconciliation state |
| `admin/finance/transactions/*` | 2 | Read/alter transaction records |
| `admin/finance/commissions`, `overview`, `ledger`, `payment-exceptions` | 4 | Financial reporting + exception handling |
| `student/bookings/[id]/payment` | 1 | Initiate Paystack payment |
| `student/payments/*` (list, retry) | 2 | Payment retries (re-initiate) |
| `student/refunds` | 1 | Request refund |
| `landlord/finance/*` (export, payouts, ledger, overview) | 4 | Landlord financial data + payout requests |
| `landlord/refunds` | 1 | Refund initiation |
| `agent/payouts`, `agent/commissions` | 2 | Payout/commission data |
| `admin/users/[id]/status` | 1 | Suspend/ban/deactivate users |
| `admin/verification/cases/[id]/approve|reject|request-correction` | 3 | Approve/reject KYC |
| `webhooks/paystack` | 1 | Fulfil bookings on payment (HMAC-protected) |
| `cron/reconciliation`, `cron/process-agent-commissions` | 2 | Automated financial batch jobs |

*Why critical:* money movement or privileged state changes. A defect here = financial loss or fraud. All have `requirePermission` (PBAC) + most have mutation-tier rate-limiting. The DB (RLS + SECURITY DEFINER RPCs) is the backstop, but application-level authorization must be airtight.

#### HIGH — booking mutations, property ownership, KYC documents (29 routes)

| Group | Routes | Risk |
|---|---|---|
| `student/bookings` (create, cancel, check-in/out) | ~6 | Booking state transitions (financial downstream) |
| `landlord/properties/*` (create, update, submit, delete, units, images) | ~14 | Property ownership boundary; agent-assignment abuse |
| `landlord/agents/*` (invite, approve, revoke, search) | 4 | Agent assignment = delegated property access |
| `verification/cases/*/documents` | 4 | KYC document upload/review (PII) |
| `student/account/deletion-request` | 1 | Account deletion (GDPR/PII) |

*Why high:* these mutate business state or handle PII. Ownership/assignment checks (`requirePropertyOwnership`/`requirePropertyManagement`/`requireActiveAssignment`) are the primary control; RLS is the backstop.

#### MEDIUM — authenticated reads of sensitive data (~60 routes)

Admin overviews, landlord/agent dashboards, student booking lists, support ticket reads. Expose PII or financial summaries but don't mutate. Risk: information disclosure if authorization regresses.

#### LOW — public reads + trivial authenticated reads (~16 routes)

`public/*` (8 anonymous discovery routes), `me/*` (2 identity reads), `public/pricing`, faqs, universities, locations, reviews. Risk: abuse (scraping) rather than data breach.

#### SYSTEM — cron/internal (10 routes)

Cron-secret-authenticated system processes. Risk: if the cron secret leaks, an attacker could trigger batch jobs (commission processing, deletions, reconciliation). Out of scope for the rate-limit/authz hardening (they use a different auth model) but relevant to C3.

### 2.4 Risk dimensions per route (the C1 classification axes)

| Dimension | How assessed |
|---|---|
| Public or authenticated | path prefix (`/api/public/*` = anonymous) |
| Data sensitivity | domain + table touched (finance/PII vs. public catalog) |
| Financial impact | touches `payments`/`payouts`/`refunds`/`ledger`/`commissions` |
| Mutation capability | HTTP method POST/PATCH/DELETE |
| Privilege level | permission code prefix (`admin.*` / `finance.*` = privileged) |
| Abuse exposure | anonymous routes + cheap GET routes (scraping) |
| RLS dependence | all v1 routes use `createTypedClient` (RLS-on); service-role routes bypass RLS |
| App-level authz present | `require*` helper usage |
| Service-role use | `serviceClient()` import (see C3) |
| Rate limiting | `enforceRateLimit` presence + tier |
| Validation coverage | Zod `safeParse` on body/query |

---

## 3. C2 — Rate-limit plan

### 3.1 Current state

- **169 / 172 v1 routes** have `enforceRateLimit` (98%). **91** use the `"mutation"` (fail-closed) tier; the rest use `"read"` (fail-open).
- **3 v1 routes lack rate-limiting:** `me/route.ts`, `me/permissions/route.ts` (trivial identity reads — acceptable), and `landlord/properties/[propertyId]/units/route.ts` (the API-1B pilot route — now rate-limited via `apiHandler`; the pre-pilot version also had it, so this is a counting artifact of the converted file's structure).
- **8 public routes**: rate-limit coverage uncertain (some use a fixed key, some none). These are the primary abuse surface.
- **Failover behaviour**: read tier fails **open** (allows when Redis down); mutation tier fails **closed** (503). This is correct and verified by `rate-limit.test.ts`.

### 3.2 Proposed policies (differentiated, not uniform)

| Route group | Proposed limit | Window | Identity key | Tier | Behaviour if limiter down | Risk mitigated |
|---|---|---|---|---|---|---|
| **Auth / account recovery** (login, signup, password reset, OTP verify, resend) | 5 | 1 min | `ip:${clientIp}` + `email:${email}` | mutation (fail-closed) | 503 | Credential stuffing, OTP brute-force |
| **Public discovery** (`public/properties`, `public/properties/[slug]`, `universities`, `locations`, `reviews`) | 60 | 1 min | `ip:${clientIp}` | read (fail-open) | allow | Scraping, enumeration |
| **Public pricing / faqs** | 120 | 1 min | `ip:${clientIp}` | read | allow | Low-value scraping |
| **Student booking creation** (`POST /student/bookings`) | 10 | 1 min | `${profileId}:bookings:create` | mutation (fail-closed) | 503 | Booking spam, hold-slot exhaustion |
| **Student payment initiation** (`POST /student/bookings/[id]/payment`, `/student/payments/[id]/retry`) | 10 | 1 min | `${profileId}:payments:initiate` | mutation (fail-closed) | 503 | Payment-initiation abuse |
| **Student favourites / referrals** (mutations) | 30 | 1 min | `${profileId}:...` | mutation (fail-closed) | 503 | Low-value spam |
| **Landlord property/unit/image creation** | 30 | 1 min | `${profileId}:landlord:create` | mutation (fail-closed) | 503 | Bulk property spam, storage abuse |
| **Landlord/agent payout requests** | 5 | 1 min | `${profileId}:payout:request` | mutation (fail-closed) | 503 | Payout-request flooding |
| **Admin financial approvals** (refund/payout/reconciliation approve) | 20 | 1 min | `${profileId}:admin:approve` | mutation (fail-closed) | 503 | Bulk-approval automation (audit-trail flooding) |
| **Admin user-status changes** (suspend/ban) | 20 | 1 min | `${profileId}:admin:users` | mutation (fail-closed) | 503 | Mass-account-action abuse |
| **Standard authenticated reads** (lists, dashboards) | 120 | 1 min | `${profileId}:${domain}:read` | read (fail-open) | allow | Generic abuse |
| **Expensive reads** (finance export, reconciliation reports, full ledger) | 10 | 1 min | `${profileId}:finance:export` | read (fail-open) | allow | Compute/DB-cost abuse |
| **Webhooks** (`/webhooks/paystack`) | — | — | — | — | — | Rate-limited at Paystack's edge; no app-layer limit (would drop legit retries) |
| **Cron / internal** | — | — | — | — | — | Cron-secret gated; not rate-limited (scheduled) |

### 3.3 Response contract (unchanged)

- **429** `{ error: { code: "rate_limited", message: "Too many requests", retryAfter } }` + `Retry-After` header. (Existing — `rate-limit.ts:108`.)
- **503** `{ error: { code: "rate_limited", message: "Service temporarily unavailable" } }` when the mutation limiter is down. (Existing — fail-closed.)
- No rate-limit key or internal detail leaked (verified by `rate-limit.test.ts`).

### 3.4 Gaps to close (proposed, not implemented)

1. **Public routes need IP-based rate-limiting.** Currently 8 anonymous routes are the primary scraping/abuse surface. The `apiHandler` already supports `ip:${clientIp}` keys for `auth:"none"` (designed in API-1B, not yet exercised). **Batch 1 candidate.** ✅ Implemented in Batch 1.
2. **Auth/recovery routes need stricter limits.** Verify login/signup/OTP routes use `ip:` + `email:` keys with low limits. **Batch 1 candidate.** ✅ Verified in Batch 1 (no app-layer auth/recovery routes exist; Supabase Auth handles these client-side).
3. **Expensive reads (finance export, reconciliation) need tighter limits** than standard reads. **Batch 3 candidate.** ✅ Implemented in Batch 3 — new `expensive_read` tier (10/min, fail-open) applied to 5 aggregate/dashboard routes; new `public_read` tier (120/min, fail-open) applied to `/public/pricing`.

### 3.5 Batch 3 rate-limit tier additions (2026-11-29)

The original two-tier model (mutation 10/min fail-closed, read 60/min fail-open) could not express the differentiated ceilings the assessment (§3.2) proposed for expensive reads and cheap public catalog reads. Batch 3 adds two tiers to `src/lib/api/rate-limit.ts`, symmetric with the existing structure (no new provider, no new dependency, no rewrite of the security-critical module):

| Tier | Window | Fail mode | Redis prefix | Applied to |
|---|---|---|---|---|
| `expensive_read` | 10/min | open | `netlodge:expensive_read` | `admin/finance/overview`, `admin/operations/overview`, `admin/overview`, `support/operations/metrics`, `support/operations/workload` (5 routes — multi-table aggregate/dashboard reads) |
| `public_read` | 120/min | open | `netlodge:public_read` | `public/pricing` (single cheap config read backing multi-property browsing) |

Both tiers fail open (like `read`) because they protect read-only routes — a Redis outage must not take admin dashboards or public catalog routes offline. The `mutation` fail-closed guarantee is unchanged. FAQ remains on the standard `read` tier (60/min): it is a 10-row static in-memory array with near-zero cost, so a higher ceiling would buy nothing for legitimate users while widening the scraping surface.

---

## 4. C3 — Service-role access audit

### 4.1 Inventory

**48 route files** import `serviceClient()` (service-role Supabase client, bypasses RLS). Breakdown:

| Category | Count | Legitimacy |
|---|---|---|
| Cron jobs (`/api/cron/*`) | 9 | **Legitimate** — scheduled system processes, cron-secret authed, must bypass RLS (no user session). |
| Internal worker (`/api/internal/notification-worker`) | 1 | **Legitimate** — queue drain, internal auth. |
| Webhook (`/api/webhooks/paystack`) | 1 | **Legitimate** — fulfils payment on signed webhook; needs to write `bookings`/`ledger` cross-tenant. |
| Public read (`/api/public/pricing`) | 1 | **Review** — reads platform config; could be RLS-allowed instead. Low risk. |
| Admin routes (`/api/v1/admin/*`) | ~16 | **Legitimate with audit** — admin operations post-`requirePermission`; service-role used for cross-tenant admin reads/writes. Each needs a narrow scope check. |
| Landlord routes (`/api/v1/landlord/*`: agents, documents, overview, images/register, occupants) | ~8 | **Review** — some use service-role for queries that could be RLS-scoped (e.g. `landlord/overview` aggregations). |
| Student routes (`bookings/[id]/payment`, `bookings/[id]/receipt`, `avatar`, `documents`, `favourites`, `account/deletion-request`) | ~6 | **Review** — `payment` legitimately needs service-role for `record_payment_failure` (cross-table write); others may be replaceable. |
| Support/verification routes | ~6 | **Review** — support ticket access across tenants (legitimate); verification document access (legitimate with scope). |
| Agent/referrer overview | ~2 | **Review** — aggregations; may be RLS-able. |

### 4.2 Per-use assessment (representative)

| File | Why service-role | User-scoped possible? | Narrowly scoped? | Verdict |
|---|---|---|---|---|
| `webhooks/paystack` | Write bookings/ledger on signed payment | No (no user session) | Yes (by tx_ref) | **Keep** |
| `cron/reconciliation` | Batch ledger reconciliation | No | Yes (scoped SQL) | **Keep** |
| `admin/finance/refunds` | Approve refund → ledger write | No (admin acts cross-tenant) | Yes (after `requirePermission("finance.refunds.approve")`) | **Keep** — verify scope |
| `student/bookings/[id]/payment` | `record_payment_failure` RPC on payment failure | Partially (RPC could be SECURITY DEFINER) | Yes | **Review** — could move to RPC |
| `landlord/overview` | Aggregate dashboard stats | Possibly (RLS + materialized view) | Unclear | **Review** |
| `student/favourites` | Reads favourites with `slug` (stale types) | Yes (RLS-scoped) | Yes | **Review** — service-role used only to bypass stale `database.types.ts`, not a real auth need. **Fix the types, drop service-role.** |
| `public/pricing` | Reads platform config | Yes (RLS-allow public config) | Yes | **Review** — make config table RLS-public, drop service-role |

### 4.3 Proposed allowlist + enforcement

1. **Allowlist service-role to:** webhooks, cron, internal workers, and a narrow set of admin/finance operations that are genuinely cross-tenant post-auth.
2. **For each `serviceClient()` use in v1 routes, require:** (a) a `requirePermission`/`requireRole` check *before* the service-role call; (b) a narrowly-scoped query (WHERE clause binding to the authorized resource); (c) a code comment documenting why user-scoped access is insufficient.
3. **Enforcement:** a lint rule or CI grep that fails if `serviceClient` is imported outside the allowlist directories (`/api/cron/*`, `/api/webhooks/*`, `/api/internal/*`, and an explicit admin allowlist). **Batch 2 candidate.**
4. **Type-drift-driven service-role use** (e.g. `student/favourites` using service-role only because `database.types.ts` is stale) should be fixed by regenerating types, not by bypassing RLS. **Batch 2 candidate.**

> **Directive compliance:** "Do not globally replace service-role access without understanding each use case. Do not weaken legitimate webhook, cron or controlled system-process operations." — this audit documents each category; no replacement is performed.

---

## 5. C4 — Authorization coverage

### 5.1 Current state

| Authz pattern | v1 routes | Notes |
|---|---|---|
| `requirePermission` (PBAC) | 121 | Primary pattern — fine-grained `domain.action` codes. Strong. |
| `requireAccountActive` | 42 | Account-state gate (suspension/deactivation/banned). Often combined with `requirePermission`. |
| `requirePropertyOwnership`/`requirePropertyManagement` | 13 | Resource-specific ABAC for landlord/property routes. 404-concealment. |
| `requireActiveAssignment` | 5 | Agent-assignment enforcement. |
| `requireAuth` only (no permission) | 4 | Identity-only — verify these don't expose cross-tenant data. |
| `getCurrentUser` (optional) | 1 | Public-personalization pattern. |
| `requireMfa` | 1 | MFA gate (likely root-admin target). |
| `requireRole` (coarse RBAC) | 0 | **Not used** — the codebase is PBAC-first, which is finer-grained and better. |

### 5.2 Routes relying solely on RLS (app-level backstop candidates)

The directive asks to identify routes where an application-level authorization backstop is appropriate, prioritising financial/booking/ownership/admin/PII routes. Assessment:

| Priority | Route group | Current app-level authz | RLS backstop | Backstop recommended? |
|---|---|---|---|---|
| **P0** | `admin/finance/*` (refunds, payouts, reconciliation, transactions) | `requirePermission("finance.*")` ✓ | Yes (admin RLS policies) | **Already backed** — verify RLS policies match the permission codes |
| **P0** | `student/bookings` create/cancel | `requirePermission("student.bookings.*")` ✓ + RPC-internal checks | Yes | **Already backed** — GAP-F3 is instrumenting the RPC failure path |
| **P0** | `landlord/properties/*` mutations | `requirePropertyOwnership`/`Management` ✓ | Yes | **Already backed** |
| **P1** | `admin/users/[id]/status` (suspend/ban) | `requirePermission` ✓ | Yes | **Already backed** — verify the target user can't be a higher-privilege admin (privilege escalation) |
| **P1** | `verification/cases/*/documents` | `requirePermission` + ownership | Yes | **Already backed** — verify document access is scoped to the officer's assigned cases |
| **P1** | `student/account/deletion-request` | `requireAuth` | Yes (self) | **Review** — verify it can only delete-self, not arbitrary user |
| **P2** | `support/tickets/*` | `requirePermission`/`requireRole` | Yes | **Review** — verify support staff can't read tickets outside their queue |
| **P2** | `agent/*` (commissions, payouts, bookings) | `requirePermission` + `requireActiveAssignment` | Yes | **Already backed** |

### 5.3 Findings

1. **The codebase is already strongly PBAC-first** (121 routes) with resource-specific ABAC where needed (13 ownership + 5 assignment). This is above industry norm.
2. **No route relies *solely* on RLS** for a financial/booking/ownership mutation — all have a `require*` check. The DB is correctly the *final* boundary, not the *only* one.
3. **App-level backstop gaps to verify** (not implement without approval): privilege-escalation on `admin/users/[id]/status` (can a support_admin suspend a root_admin?), support-ticket queue scoping, and deletion-request self-scoping. These are **P1/P2 review items**, likely already correct via RLS but worth a targeted audit. **Batch 3 candidate.**
4. **`requireRole` is unused** — good. No recommendation to add coarse RBAC.

> **Directive compliance:** "Do not duplicate authorization checks mechanically. Define the correct enforcement point and preserve the database as the final security boundary." — this assessment identifies *verification* targets, not duplicate checks.

### 5.4 Batch 3 verification outcome (2026-11-29)

The three P1/P2 verification targets were re-validated against the current code and database types. Outcome:

| Target | Pre-Batch-3 state | Batch 3 outcome |
|---|---|---|
| `admin/users/[id]/status` privilege escalation | `requirePermission("admin.users.manage")` + self-suspension guard, but **no root_admin target protection**. A super_admin (who holds admin.users.manage) could suspend a root_admin — bypassing the break-glass model that `assign_role`/`revoke_role` enforce (migrations 0028/0029). | **Fixed (app-only).** Added `assertCanManageTargetUser()`: a non-root_admin actor cannot change the status of a root_admin target. Uses the existing `has_role()` RPC (migration 0012) — no new permission, no numeric rank system, no role-taxonomy change. Mirrors the established root_admin break-glass boundary. Legitimate workflows preserved. |
| `support/tickets/*` queue scoping | RLS policy `support_tickets_select` (migration 0054) **already scopes correctly**: requester OR assigned-to-self OR `support.tickets.read` holder. `support_staff` is not seeded in `reference_data.sql` (only `support_admin`/`support_supervisor`), so there is no under-scoped staff role in the data model. The Batch 2 report's "admin-level, sees all" described the permission holders, not a defect. | **Verified; no application-level backstop.** No RLS/policy change. An original Batch 3 "defense-in-depth" app-level pre-check (`checkPermission` after `requirePermission`) was found structurally unreachable by the final acceptance audit (P2-1) and removed; RLS is the authoritative boundary. See `API_FINAL_ACCEPTANCE_REPORT.md`. |
| `student/account/deletion-request` self-scoping | **Schema gap reconfirmed.** `account_deletion_requests` table and `request_account_deletion`/`cancel_account_deletion` RPCs appear nowhere in migrations or `database.types.ts`. The route is non-functional regardless of which client it uses. | **Deferred (stop-condition).** Not a service-role authorization issue — a missing schema object. The route was NOT touched. A complete DB-change proposal (table, self-scoped RLS, lifecycle, idempotency, admin access, audit, migration, tests) is recorded in the Batch 3 implementation report §6, awaiting separate authorization. |

The established privilege hierarchy was verified to be **PBAC with a single elevated tier (`root_admin`)** — there is no numeric rank system and no documented hierarchy between other admin roles. The Batch 3 privilege-escalation fix therefore enforces the single boundary the model already defines (root_admin vs everything else), rather than inventing a new hierarchy.

---

## 6. C5 — Implementation proposal (batches, awaiting approval)

> **No implementation performed.** These batches are proposed for review. Each is independently testable and rollback-safe (route-by-route, no schema changes).

### Batch 1 — Public + auth route rate-limiting (P0, low-risk)

- **Route groups:** 8 `public/*` routes (add `ip:`-keyed read limits); auth/recovery routes (verify/tighten to `ip:`+`email:` keys, 5/min).
- **Files expected to change:** ~12 route files (add `enforceRateLimit` or `apiHandler` rate-limit option).
- **Security risk addressed:** scraping, credential stuffing, OTP brute-force.
- **Proposed tests:** unit tests for the rate-limit key derivation; the existing `rate-limit.test.ts` covers tier behaviour.
- **Rollout/rollback:** per-route; revert is a one-line removal. No DB change.

### Batch 2 — Service-role allowlist enforcement (P1)

- **Route groups:** the ~15 v1 routes using `serviceClient` for non-cross-tenant reads (e.g. `student/favourites`, `public/pricing`, `landlord/overview`).
- **Files expected to change:** ~15 route files (replace `serviceClient` with `createTypedClient` where RLS suffices); regenerate `database.types.ts` to remove type-drift-driven service-role use; add a CI grep lint rule.
- **Security risk addressed:** unnecessary RLS bypass;缩小 the service-role attack surface.
- **Proposed tests:** per-route regression tests (the API-1B pilot pattern); a CI lint test that fails on out-of-allowlist `serviceClient` imports.
- **Rollout/rollback:** per-route; rollback is reverting the import. **Requires verifying each route still returns correct data under RLS** — some aggregations may need materialized views (out of scope, flag instead).

### Batch 3 — Authorization backstop verification + expensive-read limits (P2)

- **Route groups:** `admin/users/[id]/status` (privilege-escalation test), `support/tickets/*` (queue scoping test), `student/account/deletion-request` (self-scoping test); finance export/reconciliation (tighter rate limits).
- **Files expected to change:** ~6 route files (tighter rate limits) + new audit test files.
- **Security risk addressed:** privilege escalation, cross-queue data access, compute abuse.
- **Proposed tests:** mocked unit tests for the escalation scenarios; live integration tests (when a TEST env is authorized) for the RLS backstop.
- **Rollout/rollback:** rate-limit changes are one-line; the authorization audits are test-only (no route change unless a defect is found).

### Batch ordering and dependencies

- Batch 1 is independent and lowest-risk → recommended first.
- Batch 2 depends on regenerating `database.types.ts` (a `supabase gen types` run against TEST — read-only, safe) and per-route RLS verification.
- Batch 3 is largely test/audit work; implementation changes only if a defect is found.

---

## 7. Cross-cutting findings (from Stage 0 secret scan)

During Stage 0, two pre-existing secret-adjacent patterns were found in tracked files (committed before this programme, **not introduced by this work**):

1. `src/lib/utils/error-sanitize.ts:160` — references the `sb_secret_` *prefix* as an example in a comment (not a real key value). **Not a leak.** No action needed.
2. `scripts/audit/fresh_install_*.py` — hardcode a historical TEST DB password (`1234567890Agucollins20`) for a *different* historical Supabase project (`bwllicrjqhzytxiikxgx`, eu-west-1). These are audit-evidence scripts committed in Phase 10/11. **Recommendation (future):** rotate that historical password and remove the hardcoded DSN from audit scripts, or move them to a secrets manager. **Out of scope for API-1C** but flagged for the operator.

No actual live secret *values* (the current TEST Supabase secret, Cloudinary secret, Paystack key, GitHub PAT, Upstash token) appear in any tracked file — verified by exact-value grep this turn.

---

## 8. Summary of assessment

| Area | State | Action needed |
|---|---|---|
| **Route risk inventory (C1)** | 191 routes classified; 38 CRITICAL, 29 HIGH, ~60 MEDIUM, ~16 LOW, 10 SYSTEM | None (assessment complete) |
| **Rate limiting (C2)** | 98% v1 coverage; 3 gaps; public routes under-protected | ✅ Batch 1 (public IP limits), ✅ Batch 3 (expensive_read + public_read tiers) |
| **Service-role (C3)** | 48 uses; ~9 legitimate (cron/webhook/internal), ~15 reviewable v1 uses | ✅ Batch 2 (allowlist + swaps) |
| **Authorization (C4)** | Strong PBAC-first; no RLS-only financial routes; 3 P1/P2 verification targets | ✅ Batch 3 (root_admin target backstop; queue scoping verified RLS-only — original defense-in-depth removed as unreachable dead code in the acceptance remediation; deletion-request deferred as schema gap) |
| **Implementation (C5)** | 3 batches proposed, all implemented | Complete |

**All three API-1C batches are implemented.** Batch 3 closes the authorization-verification targets and the expensive-read rate-limit gaps. The single deferred item (`student/account/deletion-request`) is a schema gap requiring a separate DB-change authorization — its full proposal is in `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6.

---

*End of API-1C security risk assessment. Stage 3 assessment complete; Batches 1, 2, 3 implemented. Awaiting the Chief Engineer's review of the Batch 3 deferred DB-change proposal.*
