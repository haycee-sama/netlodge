# API_AUTHORIZATION_GAP_ANALYSIS

**Phase:** API-0
**Date:** 2026-11-26

## Executive summary

NetLodge implements a mature hybrid authorization model: **RBAC** (role-based, via `roles` + `role_permissions`), **PBAC** (permission-based, via `has_permission()` which checks account status + explicit grant/deny + role-granted), **ABAC** (attribute-based, via `is_account_active()`, verification status, transaction-state restrictions), and **relationship-based authorization** (ownership via `owns_property()`, agent assignment via `has_active_assignment()`, booking participation via `can_access_booking()`). The database (RLS + SECURITY DEFINER RPCs) is the authoritative security boundary; the application layer is a thin, typed wrapper.

The model is sound. Identity is always derived from `getUser()` — never from request bodies. The directive's rule "never trust a client-supplied user ID, role, permission, ownership claim, booking status or financial amount" is **enforced**: no route accepts these from the client. The gaps are in **defense-in-depth** (38 routes rely on RLS alone with no application-layer backstop), **consistency** (rate limiting not universal), and **observability** (no structured logging of authz decisions).

## 1. Authentication enforcement

### How it works
- `requireAuth()` → `supabase.auth.getUser()` → throws `AuthError(401)` if no session.
- `self_profile_id()` RPC maps `auth.uid()` → `profiles.id`. Throws `AuthError(401)` if the profile doesn't exist (provisioning failure).
- **Identity is session-derived.** No route reads `user_id`, `profile_id`, `student_id`, `landlord_id`, or `agent_id` from the request body or query string.

### Coverage
- **109 routes** call `requirePermission()` (which internally calls `requireAccountActive()` → `requireAuth()`).
- **38 routes** call `requireAccountActive()` directly (session + active check, no permission check).
- **17 routes** call ownership helpers (`requirePropertyOwnership` / `requirePropertyManagement` / `requireActiveAssignment`), which internally call `requireAccountActive()`.
- **6 routes** call `requireAuth()` only (identity without permission/active check).
- **9 public routes** — no auth.
- **9 cron routes** — CRON_SECRET bearer.
- **2 webhook routes** — Paystack HMAC signature.
- **1 internal route** — worker secret.

**Gap:** The 6 `requireAuth()`-only routes should be reviewed to confirm they don't need an account-active check. If a suspended user can still call them, that's a gap. (Likely these are read-only "current user" routes where suspension is checked downstream via RLS.)

## 2. Role permissions (RBAC)

### How it works
- `roles` table (12 roles provisioned by bootstrap): `student`, `landlord`, `manager`, `agent`, `verification_officer`, `support_staff`, `finance_admin`, `risk_admin`, `super_admin`, `root_admin`, `support_supervisor`, + system roles.
- `user_roles` table maps profiles → roles (many-to-many).
- `has_role(p_user, p_role)` RPC checks role membership.
- `requireRole(roleName)` helper for role-gated routes.

### Coverage
- Role checks are used for coarse-grained access (e.g. `requireRole('verification_officer')` for the verification dashboard).
- Fine-grained permission checks (`requirePermission(code)`) are used for most operations.

## 3. Explicit user permissions (PBAC)

### How it works
- `permissions` table (197 permission codes provisioned by bootstrap).
- `role_permissions` table maps roles → permissions.
- `user_permissions` table grants/denies permissions to specific users (overrides role grants; `is_denied` flag for explicit deny).
- `has_permission(p_user, p_permission)` RPC checks: account active → explicit deny → explicit grant → role-granted. Returns boolean.

### Coverage
- **109 routes** use `requirePermission(code)` or `requirePermissionAnyOf(...code)`.
- Permission codes follow a domain-qualified convention: `student.bookings.read_own`, `admin.finance.refund.approve`, `verification.case.approve`, etc.
- `requirePermissionAnyOf` is used when multiple permissions authorize the same operation (e.g. `admin.roles.assign` OR `admin.roles.assign_root`).

## 4. Account suspension

### How it works
- `is_account_active(p_user)` RPC checks `user_status_history` for the latest status. Returns false if suspended/deactivated/banned.
- `requireAccountActive()` throws `AuthError(403, "Account is not active")`.
- Every permission/ownership helper calls `requireAccountActive()` first — so a suspended user cannot pass any authz check that goes through these helpers.

### Coverage
- All 109 permission-checked routes enforce account-active.
- All 17 ownership-checked routes enforce account-active.
- **Gap:** The 6 `requireAuth()`-only routes do NOT enforce account-active. If a suspended user calls one, they pass. **Action:** audit these 6 routes; add `requireAccountActive()` if they return sensitive data.

## 5. Verification status

### How it works
- `verification_cases` table tracks verification state per entity (landlord, property, agent).
- Verification status is an attribute checked by RLS policies and RPCs (e.g. `process_verified_payment` may require landlord verification; `approve_payout_request` requires verification gate).
- No standalone `requireVerified()` helper — verification is enforced at the operation level inside RPCs and RLS.

### Coverage
- Verification is enforced where it matters (payouts, property publishing) via RPC preconditions.
- **No gap** — verification is not a blanket authz check; it's a per-operation precondition, which is correct.

## 6. Resource ownership

### How it works
- `owns_property(p_user, p_property_id)` RPC — returns true if the user is the landlord owner.
- `can_manage_property(p_user, p_property_id)` RPC — returns true if owner OR has active agent assignment.
- `requirePropertyOwnership(propertyId)` — throws `AuthError(404)` if not owner (conceals existence).
- `requirePropertyManagement(propertyId)` — throws `AuthError(404)` if not owner/agent.

### Coverage
- Landlord property/unit/image/facility routes call `requirePropertyOwnership` or `requirePropertyManagement`.
- Agent property routes call `requireActiveAssignment` (with optional scope check).
- **404 concealment:** ownership failures return 404, not 403, to avoid leaking resource existence. This is correct.

## 7. Active landlord-approved agent assignments

### How it works
- `property_agent_assignments` table: `agent_user_id`, `property_id`, `status` (pending/approved/revoked/expired), `scope` (listing_agent/property_manager/full_authorized_manager), `valid_from`, `valid_until`.
- `has_active_assignment(p_user, p_property_id)` RPC checks: status=approved AND within validity period.
- `requireActiveAssignment(propertyId, minScope?)` helper — checks assignment + optional scope hierarchy (listing_agent < property_manager < full_authorized_manager).

### Coverage
- Agent routes (`/api/v1/agent/properties/*`, `/api/v1/agent/bookings/*`) call `requireActiveAssignment`.
- Landlord approves/revokes via `/api/v1/landlord/agents/[id]/approve` and `/revoke`.

### Business rule preserved
"Agent access requires an active, approved, property-specific assignment" — enforced by `has_active_assignment()` (status=approved + validity period + property-specific).

## 8. Booking ownership and participation

### How it works
- `can_access_booking(p_user_id, p_booking_id)` RPC (SECURITY DEFINER) — returns true if the user is the booking student, OR the property landlord, OR an assigned agent, OR an authorized admin.
- `can_access_conversation(p_user_id, p_conversation_id)` — similar for messaging.
- `can_access_financial_record(p_user_id, p_record_id)` — similar for finance.

### Coverage
- Booking detail routes call `can_access_booking` (via RLS or explicit RPC).
- Conversation routes call `can_access_conversation`.
- **No client-supplied booking ID is trusted** — the RPC verifies the relationship server-side.

## 9. Administrative privileges

### How it works
- Admin permissions: `admin.users.read`, `admin.users.manage`, `admin.roles.assign`, `admin.config.manage`, `admin.audit.read`, etc.
- `requirePermissionAnyOf` for multi-permission operations.
- **MFA enforcement:** `requireMfa()` + `requireMfaForRootAdminTarget(roleName)` — root_admin operations require MFA. The `assign_role` RPC refuses to assign root_admin without MFA (DB-level).
- **Separation of duties:** approve/reject RPCs (`approve_refund_request`, `approve_payout_request`, `approve_config_version`) enforce that the approver is different from the requester.

### Coverage
- 51 admin routes all use `requirePermission` or `requirePermissionAnyOf`.
- High-risk operations (refund/payout/config approval) additionally use SECURITY DEFINER RPCs with separation-of-duties checks.

## 10. Transaction-state restrictions

### How it works
- RPCs enforce state transitions: `cancel_booking()` checks booking is in a cancellable state; `process_verified_payment()` checks the hold is valid and unit is available; `approve_refund_request()` checks the refund is in pending state.
- The `booking_items` GiST exclusion constraint prevents overlapping active bookings for the same unit.
- `expire_hold()` / `expire_holds_batch()` transition expired holds to cancelled.

### Coverage
- All state-changing operations go through RPCs that enforce valid transitions.
- **No client-supplied status is trusted** — the RPC derives the new state from the operation + current state.

## 11. API paths that rely only on frontend restrictions

**Finding: NONE.** Every API route enforces authz server-side. The frontend `permissions.ts` file explicitly documents: "The frontend uses these helpers to decide which UI affordances to *show*. The backend MUST enforce the same rules independently — the frontend never grants privileges."

No API path was found that relies on frontend restrictions alone. This is a strong positive finding.

## 12. Identified gaps

### GAP-1: 38 RLS-only routes have no application-layer authz backstop (MEDIUM)
**Risk:** If an RLS policy is misconfigured (e.g. a policy accidentally allows cross-tenant reads), these routes expose data with no defense-in-depth.
**Examples:** `/api/v1/me`, `/api/v1/student/overview`, `/api/v1/landlord/verification-status`, `/api/v1/referrer/*`.
**Recommendation:** For sensitive read routes, add an explicit `requirePermission` or `requireAccountActive` call even when RLS would enforce it. The DB is the authoritative boundary, but a application-layer check provides defense-in-depth and clearer error messages.

### GAP-2: 6 `requireAuth()`-only routes skip account-active check (LOW-MEDIUM)
**Risk:** A suspended/deactivated user can still call these routes.
**Recommendation:** Audit the 6 routes; add `requireAccountActive()` unless the route is intentionally accessible to suspended users (e.g. an account-status endpoint).

### GAP-3: Rate limiting not universal (MEDIUM)
**Risk:** 187 of 191 routes do not call `enforceRateLimit`. A malicious authenticated user could abuse unthrottled endpoints.
**Recommendation:** Make `enforceRateLimit` mandatory via a shared `apiHandler` wrapper (see Architecture Proposal). Default: mutation tier for POST/PATCH/PUT/DELETE, read tier for GET.

### GAP-4: No structured logging of authz decisions (LOW)
**Risk:** Authz denials are returned to the client but not logged server-side. Investigating a "why was user X denied?" requires DB query, not log search.
**Recommendation:** Add structured logging (pino) in `withErrorHandling` for 401/403/404 responses, including `correlationId`, `profileId`, `permissionCode`, `route`.

### GAP-5: No Next.js middleware for edge-level auth (LOW)
**Risk:** A new route that forgets `requireAuth()` is an open endpoint. There's no edge-level gate.
**Recommendation:** Add a Next.js middleware that redirects unauthenticated requests for `/(app)/` pages and returns 401 for unauthenticated `/api/v1/` requests (except public routes). This is defense-in-depth, not a replacement for per-route checks.

### GAP-6: `serviceClient()` admin client usage not centrally audited (LOW)
**Risk:** The service-role client bypasses RLS. If a route uses it without independent authorization, it's an open endpoint.
**Recommendation:** Grep all `serviceClient()` / `createAdminClient()` call sites; create a documented allowlist. Confirm each call site independently authorizes.

### GAP-7: `security-drift` cron has dead code (LOW)
**Risk:** Misleading; the `information_schema` query via PostgREST doesn't work.
**Recommendation:** Remove dead code or replace with a SECURITY DEFINER RPC that returns drift data.

## 13. What is NOT a gap (positive findings)

- **No client-supplied identity trusted.** Identity always from `getUser()`.
- **No client-supplied ownership trusted.** Always verified via RPC.
- **No client-supplied booking status trusted.** State transitions in RPCs.
- **No client-supplied financial amount trusted.** Cost computed by `calculate_booking_cost()`.
- **404 concealment** for unauthorized resources (no existence leak).
- **Stable error codes** with correlation IDs.
- **MFA enforced** for root_admin (DB + app layer).
- **Separation of duties** for sensitive approvals (DB-level in RPCs).
- **Paystack webhook** re-verifies server-side (no trust in webhook payload alone).
- **Ledger immutability** enforced by trigger (no API can delete).

## 14. Authorization architecture summary

```
Request → withErrorHandling wrapper
  → requireAuth()                    [identity: getUser() → self_profile_id()]
    → requireAccountActive()         [ABAC: is_account_active()]
      → requirePermission(code)      [PBAC+RBAC: has_permission()]
        OR requirePropertyOwnership  [relationship: owns_property()]
        OR requireActiveAssignment   [relationship: has_active_assignment() + scope]
        OR requireRole(name)         [RBAC: has_role()]
        OR requireMfa()              [ABAC: has_verified_mfa()]
  → enforceRateLimit()               [throttling]
  → Zod validation                   [input safety]
  → createTypedClient()              [RLS-enforced DB access]
    OR serviceClient()               [admin, independently authorized]
    → RPC (SECURITY DEFINER)         [atomic, server-side authz + state checks]
  → ok(data) / fail(code)            [consistent response]
```

The database is the authoritative boundary. The application layer is a thin, typed, defense-in-depth wrapper. This is the correct architecture.

---

*Cross-reference: `API_ARCHITECTURE_PROPOSAL.md` for the recommended `apiHandler` wrapper that closes GAP-3 and GAP-5.*
