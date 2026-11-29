# API-1C Batch 3 — Implementation Report

**Programme:** NetLodge API — Stage 3 (API-1C: Security & Rate-Limit Hardening)
**Batch:** 3 of 3 — Authorization backstops & rate-limit hardening (P2)
**Author:** Engineering (automated)
**Date:** 2026-11-29
**Status:** **Implemented, verified, committed and pushed** to `feature/api-programme-1a-1b-1c` as commit `ba5c331fd85454a6aca50951e588658fac3666c3` (2026-11-29). A subsequent remediation commit (`fix(api): resolve final acceptance findings`) corrected two acceptance-audit findings: the support-ticket "defense-in-depth" dead code (P2-1) and stale publication-status text (D-1). See `docs/api/API_FINAL_ACCEPTANCE_REPORT.md`.
**Baseline HEAD:** `2363e383b62407d2fbf630b0e0fad39f84e203b4` (the API-1C Batch 2 commit)

---

## 1. Batch 3 scope (from the assessment)

The API-1C security risk assessment (`API_1C_SECURITY_RISK_ASSESSMENT.md` §5 + §6 Batch 3) defines Batch 3 as: **authorization backstop verification + expensive-read rate limits**. The task directive named five priority areas:

1. Admin user-status privilege-escalation protection.
2. Support-ticket queue scoping.
3. Student account-deletion request self-scoping assessment.
4. Expensive-read rate-limit hardening.
5. Public pricing rate-limit differentiation.

The Stage 1 re-validation (below) confirmed each target against the current code and database types, then resolved them without database migrations, RLS changes, or business-logic changes — exactly the approved Batch 3 scope.

---

## 2. Stage 1 — Target-by-target assessment

A read-only re-validation of all five targets was performed against the repository state at the Batch 2 commit (`2363e38`, then HEAD). The established authorization model was verified before any fix was designed:

### 2.1 Established authorization model (verified)

- **PBAC-first.** `requirePermission(code)` delegates to the `has_permission()` SECURITY DEFINER RPC (migration 0012), which checks account status, explicit deny/grant, and role-granted permissions.
- **Single elevated tier: `root_admin`.** It is the break-glass role. Migrations 0028/0029 protect it: only a `root_admin` can grant or revoke `root_admin` (via the separate `admin.roles.assign_root`/`admin.roles.revoke_root` permissions), with self-assignment/self-revocation forbidden and last-root protection.
- **No numeric rank system exists.** The model's privilege boundary is binary: `root_admin` vs everyone else. There is no documented hierarchy between `super_admin`, `operations_admin`, `risk_admin`, `finance_admin`, etc.
- **`admin.users.manage`** is granted only to `super_admin` (migration 0010) and inherited by `root_admin`. `support_staff` is not seeded in `reference_data.sql` — only `support_admin` and `support_supervisor` exist as seeded support roles.
- **`support.tickets.read`** is granted to `support_admin` (migration 0010) and `support_supervisor` (reference_data.sql). The RLS policy `support_tickets_select` (migration 0054) already scopes: requester OR assigned-to-self OR `support.tickets.read` holder.

### 2.2 Target decisions

| # | Target | Re-validated finding | Decision |
|---|---|---|---|
| 1 | `admin/users/[id]/status` | `requirePermission("admin.users.manage")` + self-suspension guard present, but **no root_admin target protection**. A `super_admin` could suspend a `root_admin`, bypassing the break-glass model. | **FIX (app-only).** Mirror the established root_admin protection: a non-`root_admin` actor cannot change the status of a `root_admin` target. Uses existing `has_role()` RPC — no new permission, no rank system. |
| 2 | `support/tickets/*` | RLS `support_tickets_select` **already scopes correctly**. The route uses `createTypedClient` (Batch 2), so RLS is enforced. The Batch 2 report's "admin-level, sees all" described the permission holders, not a defect. | **VERIFY.** No RLS change. RLS is the authoritative boundary. (An original "defense-in-depth" app-level pre-check was later found unreachable and removed — see §4.) |
| 3 | `student/account/deletion-request` | **Schema gap reconfirmed.** `account_deletion_requests` table + `request_account_deletion`/`cancel_account_deletion` RPCs absent from all migrations and `database.types.ts`. | **DEFER (stop-condition).** Do NOT touch the route or invent the schema. Full DB-change proposal in §6. |
| 4 | Expensive reads | 5 aggregate/dashboard routes run multi-table counts/scans under the shared 60/min read tier. | **FIX (rate-limit only).** New `expensive_read` tier (10/min, fail-open). |
| 5 | `public/pricing` + `public/faqs` | Both at 60/min (Batch 1 simplification). Pricing backs multi-property browsing; FAQ is a 10-row static array. | **FIX (pricing only).** New `public_read` tier (120/min) for pricing. FAQ kept at 60/min (reviewed separately). |

All five targets resolved within the approved scope. No database migration, RLS policy, role, grant, or business-logic change was required or made.

---

## 3. Stage 2 — Admin user-status privilege-escalation protection

**Target:** `src/app/api/v1/admin/users/[id]/status/route.ts` (PATCH).

**Fix:** Added `assertCanManageTargetUser(actorProfileId, targetUserId)`, called after `requirePermission("admin.users.manage")` and the self-suspension guard, before any state mutation. The helper:

1. Calls the existing `has_role()` SECURITY DEFINER RPC (migration 0012, granted to authenticated + service_role) to read the **target's** `root_admin` status from trusted server-side data.
2. If the target is not `root_admin`, returns `true` — `admin.users.manage` is sufficient.
3. If the target is `root_admin`, calls `has_role()` again for the **actor**. Only a `root_admin` actor may proceed; any other admin (including `super_admin`) is denied with the established `unauthorized` (403) error.

**Why this is model-consistent:** it enforces the single privilege boundary the model already defines (`root_admin` vs everything else), mirroring exactly how `assign_role`/`revoke_role` (migrations 0028/0029) protect `root_admin` from being granted or revoked by a non-`root_admin`. No new permission code, no numeric rank system, no role-taxonomy change, no new RPC.

**Preserved workflows:**
- Any admin (with `admin.users.manage`) acting on a non-`root_admin` target → allowed.
- A `root_admin` acting on a `root_admin` target → allowed.
- A `root_admin` acting on a non-`root_admin` target → allowed.
- A non-`root_admin` acting on a `root_admin` target → **denied (403)**.

**Identity trust:** the actor is always derived from the authenticated session (`requirePermission` resolved `profileId` from `self_profile_id()`); the target's `root_admin` status is read from `user_roles` inside `has_role()`. Client-supplied role/rank/user ids in the request body are never trusted — the backstop fires before the body is parsed.

**Removed a stale import:** `createTypedClient` was imported but unused in this file (a pre-existing leftover); removed to keep lint clean.

---

## 4. Stage 3 — Support-ticket queue scoping

**Targets:** `src/app/api/v1/support/tickets/route.ts` (GET list) and `src/app/api/v1/support/tickets/[id]/route.ts` (GET detail).

**Finding:** The RLS policy `support_tickets_select` (migration 0054) already enforces the intended boundary: a caller sees a ticket row only if they are the requester, the assigned staff member, or a `support.tickets.read` holder. Because both routes use `createTypedClient` (Batch 2 swap), RLS is the authoritative boundary. There is **no under-scoped staff role** in the data model — `support_staff` is not seeded, so every support actor is either `support_admin` (full queue) or `support_supervisor` (full queue + manage_all).

**Original Batch 3 fix (defense-in-depth, no RLS change) — SUPERSEDED.** The original Batch 3 implementation added a non-throwing `checkPermission("support.tickets.read")` call after `requirePermission("support.tickets.read")` and branched on it: callers without the permission would get an explicit `assigned_to = self` (list) or `requester_id = self OR assigned_to = self` (detail) filter appended.

**Acceptance-audit finding (P2-1):** that "defense-in-depth" branch was **structurally unreachable dead code**. `requirePermission()` throws `AuthError(403)` when the permission is absent, so by the time the route reached `checkPermission()`, the caller necessarily held `support.tickets.read` and `checkPermission()` could only ever return `true`. The `!canReadAllQueue` branches never executed; the 6 regression tests that asserted the assigned-only filter passed only against mocked behaviour the real code path cannot reach. RLS still scoped correctly (no live vulnerability), but the advertised application-level defense-in-depth did not exist.

**Corrected implementation (applied in the remediation commit):**
- Both routes now call `requirePermission("support.tickets.read")` and do **not** call `checkPermission`. The dead branches and the misleading "defense-in-depth" comments were removed.
- No scope filter is appended to the query: every caller who reaches the query is a full-queue reader by definition (the permission was already proven), and row visibility is left to the RLS policy `support_tickets_select` (migration 0054), which is the authoritative boundary.
- On the detail route, an absent ticket (whether RLS-concealed or genuinely missing) still maps to 404 `not_found` (concealment), preserving the existing contract.
- On the list route, the `unassigned_only` query filter is now unconditionally meaningful (it was previously gated on the unreachable `canReadAllQueue` flag).

**No access was widened and no RLS protection was weakened.** The routes were already correctly secured by RLS; the correction only removes dead application code and an inaccurate claim, and re-points the regression tests at the real contract.

**Future work (documented, not implemented):** a genuine application-level assigned-staff workflow (distinct from full-queue `support.tickets.read` readers) cannot be safely introduced under the existing permission model without a new role/permission, which is out of the no-DB-changes boundary. It is recorded as a separate future task in `API_FINAL_ACCEPTANCE_REPORT.md` §11.

---

## 5. Stage 5 & 6 — Rate-limit hardening

### 5.1 New rate-limit tiers

Two tiers were added to `src/lib/api/rate-limit.ts`, symmetric with the existing `mutation`/`read` structure. No new provider, no new dependency, no rewrite of the security-critical module:

| Tier | Window | Fail mode | Redis prefix |
|---|---|---|---|
| `expensive_read` | 10/min | open | `netlodge:expensive_read` |
| `public_read` | 120/min | open | `netlodge:public_read` |

Both fail open (like `read`) because they protect read-only routes — a Redis outage must not take admin dashboards or public catalog routes offline. The `mutation` fail-closed guarantee is unchanged and re-verified by the regression tests.

### 5.2 Routes moved to `expensive_read` (10/min, fail-open)

| Route | Why expensive |
|---|---|
| `admin/finance/overview` | 5+ aggregate queries: full ledger scan + bookings + payments + 2 counts |
| `admin/operations/overview` | 8 aggregate count queries across properties/users/bookings/units/reviews/support_tickets |
| `admin/overview` | 5 aggregate count queries (2× profiles + 3× verification_cases) |
| `support/operations/metrics` | 3 full-table scans of support_tickets (status, priority, category) + 1000-row sample for averages |
| `support/operations/workload` | Full scan of non-resolved support_tickets + per-assignee client-side aggregation |

The narrower finance list/report routes (`ledger`, `reconciliation`, `transactions`, `commissions`, `payment-exceptions`) remain on the standard `read` tier (60/min) — they are paginated list reads, not multi-table aggregates.

### 5.3 Routes moved to `public_read` (120/min, fail-open)

| Route | Rationale |
|---|---|
| `public/pricing` | Single cheap config read (two cached RPC calls with hardcoded fallback defaults) backing multi-property browsing. 120/min matches assessment §3.2. |

**FAQ reviewed separately and kept at `read` (60/min):** the FAQ payload is a static 10-row in-memory array (near-zero compute/DB cost), so a higher ceiling would buy nothing for legitimate users while widening the scraping surface. Pricing was raised because it backs a distinct multi-property browsing access pattern; FAQ has no such pattern.

### 5.4 Updated Batch 1 test

One Batch 1 assertion (`src/__tests__/app/api/public/rate-limit.test.ts`) hardcoded `tier === "read"` for all 8 public routes. It was made per-route aware: pricing expects `public_read`, the other 7 expect `read`. This is an intentional, documented Batch 3 change.

---

## 6. Stage 4 — Deferred: `student/account/deletion-request` DB-change proposal

**Status: DEFERRED — requires separate authorization.** Per the task stop-conditions, the route was NOT touched, no table/RPC was invented, no migration was created, and no RLS was modified.

### 6.1 Confirmed schema gap

- `account_deletion_requests` table: **absent** from all files in `supabase/migrations/` and from `src/lib/supabase/database.types.ts`.
- `request_account_deletion` RPC: **absent** from all migrations.
- `cancel_account_deletion` RPC: **absent** from all migrations.
- The route (`src/app/api/v1/student/account/deletion-request/route.ts`) references all three via `serviceClient() as any`, so it cannot function regardless of which client it uses. This is a schema gap, not a service-role authorization issue.

### 6.2 Proposed DB change (NOT applied)

**1. Proposed table — `public.account_deletion_requests`:**

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | default `gen_random_uuid()` |
| `user_id` | uuid NOT NULL | FK → `profiles(id)`; the requesting user |
| `reason` | text NOT NULL | min length 10 (enforced at API layer) |
| `status` | text NOT NULL | enum-ish: `pending`, `scheduled`, `cancelled`, `completed`, `failed`; default `pending` |
| `scheduled_deletion_at` | timestamptz NOT NULL | `now() + interval '14 days'` (cooling-off) |
| `cancelled_at` | timestamptz | null unless cancelled |
| `cancelled_reason` | text | null unless cancelled |
| `completed_at` | timestamptz | null unless the deletion job ran |
| `created_at` | timestamptz NOT NULL | default `now()` |
| `updated_at` | timestamptz NOT NULL | default `now()` |

Indexes: `unique (user_id) where status in ('pending','scheduled')` (one active request per user — idempotency), `(status)` (job queue lookup).

**2. User ownership and self-scoped RLS policy:**

```sql
create policy account_deletion_requests_select_self
  on public.account_deletion_requests for select to authenticated
  using (user_id = public.self_profile_id());

create policy account_deletion_requests_insert_self
  on public.account_deletion_requests for insert to authenticated
  with check (user_id = public.self_profile_id());

-- No UPDATE/DELETE for authenticated — lifecycle transitions go through the
-- SECURITY DEFINER RPCs below so the status machine + audit are enforced
-- server-side and cannot be bypassed via direct PostgREST.
```

Admin read access: a separate `account_deletion_requests_select_admin` policy using `has_permission(self_profile_id(), 'admin.users.manage')` (or a new `admin.deletion_requests.read` permission) for compliance/GDPR oversight.

**3. Permitted request lifecycle and status transitions:**

```
pending ──(scheduled_deletion_at reached, cron job)──▶ scheduled ──(deletion runs)──▶ completed
   │                                                       │
   │                                                       └──(error)──▶ failed (retryable)
   │
   └──(user cancels within cooling-off)──▶ cancelled
```

Only `pending` and `scheduled` may be cancelled. `completed` is terminal. `failed` is retryable by the cron job.

**4. Duplicate-request and idempotency controls:**
- The unique partial index `(user_id) where status in ('pending','scheduled')` is the atomic backstop: a second active request for the same user raises 23505.
- The `request_account_deletion` RPC pre-checks for an existing active request and raises a friendly `'already pending'` exception (the route already maps this to a 409 `conflict`).
- Cancellation is idempotent: cancelling when no active request exists raises `'no pending'` (the route maps this to 404).

**5. Administrative access requirements:**
- Admins with `admin.users.manage` (or a new `admin.deletion_requests.read`) may read requests for oversight.
- Admins may NOT create or cancel a request on a user's behalf through this route — only the requesting user may cancel within the cooling-off period. Forced completion (e.g. for legal-hold override) is a separate admin RPC, out of scope for this proposal.

**6. Audit requirements:**
- `request_account_deletion` RPC writes an `audit_logs` row (`action: 'account.deletion_requested'`, `actor_user_id: self`, `resource_type: 'account_deletion_request'`, `resource_id: <new id>`).
- `cancel_account_deletion` RPC writes `action: 'account.deletion_cancelled'`.
- The deletion cron job writes `action: 'account.deletion_completed'` with `severity: 'warning'`.

**7. Required migration and regression tests:**
- Migration file: `supabase/migrations/01XX_account_deletion_requests.sql` (DDL + RPCs + RLS + grants + audit-log inserts). EXECUTE on the RPCs granted to `authenticated` only; revoked from `anon`/`public`; `service_role` retained.
- After the migration, regenerate `src/lib/supabase/database.types.ts` against TEST (read-only) so the route can drop `as any`.
- Route change: swap `serviceClient() as any` → `createTypedClient()` (the self-scoped RLS now suffices). Add inline justification comments.
- Regression tests: (a) user can create a request for themselves; (b) user cannot create a request for another user (RLS insert check); (c) duplicate active request → 409; (d) user can read only their own requests; (e) user can cancel their own pending request; (f) cancellation of a non-existent/already-cancelled request → 404; (g) admin with `admin.users.manage` can read all requests; (h) audit rows written on request + cancel.

**Authorization required:** creating a migration + RLS policy is outside the Batch 3 "no database changes" boundary. This proposal is recorded for separate approval.

---

## 7. Test results (Stage 8)

| Gate | Command | Result |
|---|---|---|
| New Batch 3 regression tests | `vitest run …/batch3-security-hardening.test.ts` | **18 passed, 0 failed** |
| Updated Batch 1 public rate-limit test | `vitest run …/public/rate-limit.test.ts` | **21 passed, 0 failed** (1 assertion made per-route aware) |
| Full unit suite | `bun run test:unit` | **246 passed, 33 skipped, 0 failed** (was 226 post-Batch-2 → +20 post-remediation: 18 original Batch 3 tests, with 2 unreachable assigned-only tests removed and 4 real-contract tests added in the P2-1 remediation) |
| Type check | `bun run typecheck` (`tsc --noEmit`) | **0 errors** |
| Lint | `bun run lint` (`eslint .`) | **0 errors** |
| Whitespace/conflict check | `git diff --check` | **clean** |

### 7.1 Regression tests added (18, in `batch3-security-hardening.test.ts`)

Following the Batch 2 pilot mock pattern (mock `createTypedClient`, `serviceClient`, auth helpers, rate-limit; assert response shapes):

- **Admin privilege-escalation backstop (7):**
  - Ordinary admin acting on an ordinary user → 200 (allowed, status updated).
  - Non-root admin attempting to suspend a `root_admin` → 403, and the profile UPDATE never runs.
  - `root_admin` acting on a `root_admin` target → 200 (allowed).
  - Unauthorized actor (no `admin.users.manage`) → 403 via `requirePermission`, `serviceClient` never reached.
  - Self-suspension → 400.
  - Client-supplied spoofed `role` field in the body is ignored — the 403 fires before body parse.
  - Invalid uuid → 400 before any auth or DB work.
- **Support-ticket authorization contract (8, post-remediation):**
  - List: authorized reader (`support.tickets.read`) reaches the queue with no requester/assigned scope filter (RLS scopes rows).
  - List: unauthorized caller rejected by `requirePermission` (403) before any DB work.
  - List: `unassigned_only` filter is meaningful for every authorized caller.
  - Detail: authorized reader can view a ticket with no scope filter.
  - Detail: unauthorized caller rejected by `requirePermission` (403) before any DB work.
  - Detail: absent ticket (RLS-concealed or missing) → 404 `not_found`.
  - Detail: invalid uuid → 400 before any auth or DB work.
  - List: invalid status query is ignored (existing contract preserved).
- **Rate-limit tier behavior (4 + 1):**
  - `expensive_read` fails OPEN (null) when backend unavailable.
  - `public_read` fails OPEN (null) when backend unavailable.
  - `mutation` still fails CLOSED (503) when backend unavailable (unchanged).
  - `read` still fails OPEN (null) when backend unavailable (unchanged).
  - `LimitTier` type union includes both new tiers (compile-time contract).

### 7.2 Skipped tests

- **33 pre-existing skipped tests** (unchanged) — live-env integration stubs (Paystack, Upstash, live Supabase), documented in `API_PHASE_1A_KNOWN_GAPS.md`. None skipped by Batch 3.

---

## 8. Exact files changed

### Modified (8, content only — no mode-only drift staged)

| File | Change |
|---|---|
| `src/app/api/v1/admin/users/[id]/status/route.ts` | **Stage 2:** add `assertCanManageTargetUser()` root_admin target backstop; remove stale `createTypedClient` import |
| `src/app/api/v1/support/tickets/route.ts` | **Stage 3 (original):** added `checkPermission`-based assigned-only scope filter. **Remediation:** removed as unreachable dead code; route now requires `support.tickets.read` via `requirePermission` and applies no scope filter (RLS scopes rows). |
| `src/app/api/v1/support/tickets/[id]/route.ts` | **Stage 3 (original):** added requester-or-assigned scope filter. **Remediation:** removed as unreachable dead code; route now requires `support.tickets.read` via `requirePermission` and applies no scope filter (RLS scopes rows; absent ticket → 404). |
| `src/lib/api/rate-limit.ts` | **Stage 5/6:** add `expensive_read` (10/min) and `public_read` (120/min) tiers, both fail-open; update dispatcher + catch block + JSDoc |
| `src/app/api/v1/admin/finance/overview/route.ts` | **Stage 5:** switch to `expensive_read` tier |
| `src/app/api/v1/admin/operations/overview/route.ts` | **Stage 5:** switch to `expensive_read` tier |
| `src/app/api/v1/admin/overview/route.ts` | **Stage 5:** switch to `expensive_read` tier |
| `src/app/api/v1/support/operations/metrics/route.ts` | **Stage 5:** switch to `expensive_read` tier |
| `src/app/api/v1/support/operations/workload/route.ts` | **Stage 5:** switch to `expensive_read` tier |
| `src/app/api/public/pricing/route.ts` | **Stage 6:** switch to `public_read` tier (120/min) |
| `src/app/api/public/faqs/route.ts` | **Stage 6:** add rationale comment (stays at `read` 60/min) |
| `src/__tests__/app/api/public/rate-limit.test.ts` | Make per-route tier assertion (pricing → `public_read`) |

### New (2)

| File | Purpose |
|---|---|
| `src/__tests__/app/api/batch3-security-hardening.test.ts` | 20 regression tests covering all Batch 3 changes (18 original; the P2-1 remediation removed 2 unreachable assigned-only tests and added 4 real-contract tests) |
| `docs/api/API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` | This document |

### Documentation updated (2)

| File | Change |
|---|---|
| `docs/api/API_1C_SECURITY_RISK_ASSESSMENT.md` | §3.4/§3.5 (rate-limit tiers), §5.4 (Batch 3 verification outcome), §8 (summary) |
| `docs/api/API_PROGRAMME_STATUS.md` | Header, §1, §5, §7, §8, §10 updated for Batch 3 |

### Explicitly NOT changed

- `src/app/api/v1/student/account/deletion-request/route.ts` — deferred (schema gap). Untouched.
- No `supabase/migrations/` files (0 content changes; pre-existing mode-only drift untouched).
- No `scripts/` content changes.
- No payment/booking/ledger service files (`payment-service.ts`, `property-service.ts`, etc. untouched).
- No DB schema, RLS, function, role, grant, or trigger changes.
- `main` unchanged.
- `rate-limit.ts`'s `mutation` fail-closed guarantee unchanged (re-verified by tests).

---

## 9. Security risks addressed

| Risk (from assessment) | Addressed? |
|---|---|
| Privilege escalation: non-root admin suspending a `root_admin` | ✅ Fixed — `assertCanManageTargetUser()` mirrors `assign_role`/`revoke_role` break-glass model |
| Support-ticket queue scoping regression risk | ✅ Verified RLS (`support_tickets_select`, migration 0054) scopes correctly; no application-level backstop (an earlier defense-in-depth attempt was unreachable dead code, removed in the remediation commit). RLS is the authoritative boundary. |
| Compute/DB-cost abuse on expensive aggregate/dashboard reads | ✅ 5 routes moved to `expensive_read` (10/min, fail-open) |
| Over-restrictive 60/min on `/public/pricing` (multi-property browsing) | ✅ Moved to `public_read` (120/min) |
| FAQ over-limit (raised indiscriminately) | ✅ Reviewed separately — kept at 60/min (static array, near-zero cost) |

---

## 10. Remaining risks and deferred items

1. **`student/account/deletion-request`** — schema gap (table + RPCs missing). Deferred. Full DB-change proposal in §6 above. The route remains non-functional and untouched.
2. **`public/pricing` service-role use** — still uses `serviceClient()` to read config via `get_active_config_value` RPC. Dropping service-role requires an anon-read RLS policy on the config tables (migration 0059 grants execute to authenticated only). Out of Batch 3 scope (no DB changes).
3. **`student/avatar` service-role use** — kept on service-role out of caution (Batch 2 deferral). Unchanged.
4. **Live rate-limit behaviour** — the unit tests verify tier wiring and fail-open/fail-closed branches with the backend unavailable. The actual 10/min and 120/min ceilings require a live Upstash instance (`scripts/tests/rate-limit.test.ts`), not run in this sandbox per the programme safety rule.
5. **`database.types.ts` is hand-edited, not regenerated** — unchanged in Batch 3. A full `supabase gen types` regeneration against TEST remains a recommended separate follow-up.

---

## 11. Safety and change-control compliance

| Rule | Compliant? |
|---|---|
| No DB migrations / schema / RLS / function / role / grant / trigger changes | ✅ |
| No DB writes for diagnostics | ✅ |
| No PROD access/changes | ✅ |
| No authentication redesign | ✅ |
| No new role hierarchy or numeric rank system invented | ✅ (uses the established root_admin boundary) |
| No unrelated frontend changes | ✅ |
| No API-2 validation programme work | ✅ |
| No API-1B expansion (no route converted to `apiHandler`) | ✅ |
| No payment/booking/ledger business-logic changes | ✅ |
| No new rate-limiting provider or infrastructure dependency | ✅ (two new tiers in the existing module) |
| `rate-limit.ts` mutation fail-closed guarantee preserved | ✅ (re-verified by tests) |
| No secrets or `.env` files in the diff | ✅ (verified by grep) |
| `main` not modified, not pushed | ✅ |
| Existing response contracts preserved | ✅ (all changes additive; regression tests confirm — 20 after the P2-1 remediation) |
| No second authorization system introduced | ✅ (RLS is the authoritative boundary for support-ticket visibility; no unreachable app-level backstop remains) |
| Deferred item documented, not silently worked around | ✅ (deletion-request schema gap + full DB proposal in §6) |

---

## 12. Publication status

**Committed and pushed.** Batch 3 was committed as `ba5c331fd85454a6aca50951e588658fac3666c3` on 2026-11-29 (message `feat(api): complete API-1C security hardening`) and pushed to `origin/feature/api-programme-1a-1b-1c`. Local and remote HEAD match at `ba5c331`. `main` (`4f0b87e`) was not modified.

A subsequent remediation commit (`fix(api): resolve final acceptance findings`) corrected two findings from the final acceptance audit (`API_FINAL_ACCEPTANCE_REPORT.md`): the P2-1 support-ticket dead-code/over-claim and the stale "pending commit/push" text that previously appeared in this section. The remediation removed the unreachable `checkPermission` branches from both support-ticket routes, rewrote the support-ticket regression tests to assert the real authorization contract (20 tests, all green), and corrected this document and `API_PROGRAMME_STATUS.md`.

Commit message (Batch 3): `feat(api): complete API-1C security hardening`
Push target: `origin/feature/api-programme-1a-1b-1c` (no force-push, no merge into `main`).

---

*End of API-1C Batch 3 implementation report. Batch 3 is implemented, verified, committed (`ba5c331`), and pushed. The P2-1 support-ticket dead-code finding from the final acceptance audit was corrected in a follow-up remediation commit. The single deferred item (`student/account/deletion-request`) awaits separate DB-change authorization. API-1C is otherwise complete.*
