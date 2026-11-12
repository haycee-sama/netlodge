# 15 — API Architecture & Authorization Foundation (Phase 5.0)

**Date:** 2026-11-09 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**
**Status:** Foundation implemented, tested, documented.

---

## 1. Architecture overview

A versioned (`/api/v1/`), resource-organized API built on the existing Next.js 16
+ Supabase SSR stack. The database (RLS + SECURITY DEFINER helpers) is the
authoritative security boundary; the server layer is a thin, typed wrapper that
resolves identity and delegates authorization to the SQL helpers.

**Folder structure (new):**

```
src/lib/api/
  errors.ts          # error codes + status mapping
  response.ts        # ok()/created()/fail()/withErrorHandling() response helpers
  validation.ts      # Zod schemas (uuid, pagination, money-in-kobo, enums)
  service-client.ts  # service-role Supabase client (server-only, never browser)
src/lib/auth/
  authorization.ts   # (extended) requireAuth/requirePermission/requirePropertyManagement/requireStorageUploadAuthorization
src/app/api/v1/
  me/route.ts                       # GET current user + profile
  me/permissions/route.ts           # GET roles + effective permissions
  student/profile/route.ts          # GET own student profile
  landlord/properties/route.ts      # GET own properties
  agent/assignments/route.ts        # GET own assignments
  verification/cases/route.ts       # GET permitted verification cases
  admin/overview/route.ts           # GET admin platform counts
supabase/migrations/0019_trusted_audit_events.sql   # trusted audit writer
```

---

## 2. Authentication & authorization flow

Every protected endpoint follows:

1. `requireAuth()` — resolve the user from the Supabase SSR session
   (`supabase.auth.getUser()`); derive `profileId` via the `self_profile_id()`
   RPC. Never trusts body-supplied user IDs.
2. `requireAccountActive()` — `is_account_active()` RPC gates on
   `account_status='active'` (suspension overrides all roles).
3. `requirePermission(code)` — `has_permission()` RPC (deny > grant > role
   precedence, account-active gate).
4. Resource-level: `requirePropertyOwnership(id)` / `requirePropertyManagement(id)`
   / `requireActiveAssignment(id)` — delegate to `owns_property()` /
   `can_manage_property()` / `has_active_assignment()` (property-specific, checks
   approved + not-expired + not-revoked).
5. Execute via the user-scoped server client (RLS enforces row-level access) or
   the service-role client (trusted server-side only, after steps 1–4).
6. Write a trustworthy audit event via `log_audit_event()` where required.
7. Return a safe response (`ok()` / `fail()`).

**Never trusted:** body user IDs, client role/permission names, client account
status, client ownership claims, `user_metadata` for privileges.

---

## 3. Response contract

**Success:** `{ data: T, meta?: { pagination?, ... } }`
**Error:** `{ error: { code, message, correlationId, details? } }`

Error codes are stable machine-readable strings (`unauthenticated`,
`missing_permission`, `not_found`, `validation_failed`, `rate_limited`, …) mapped
to HTTP status (400/401/403/404/409/422/429/500). 404 never leaks whether a
resource belonging to another user exists. No stack traces or DB details exposed.

---

## 4. Validation (Zod)

- UUIDs, pagination (page≥1, perPage 1–100), enums (property_type, unit_type).
- **Money:** kobo (non-negative integer) at the API/DB boundary. `nairaToKobo` /
  `koboToNaira` are explicit display conversions; naira and kobo are never mixed
  silently. No floating-point financial math.
- Never trusts frontend validation alone.

---

## 5. Database access conventions

- **User-scoped:** `createClient()` from `src/lib/supabase/server.ts` (publishable
  key + cookies → carries JWT → RLS enforces).
- **Trusted service-role:** `serviceClient()` from `src/lib/api/service-client.ts`
  (`server-only`; bypasses RLS). Used ONLY after steps 1–4 authorize the
  operation. Never imported in client code; key never in browser bundles.

---

## 6. Audit event design (resolves M1)

Migration 0019 replaces direct client INSERT with a controlled, validating
SECURITY DEFINER function `log_audit_event(action, resource_type, resource_id,
severity, metadata, actor_user_id)`:

- **Actor derivation:** for authenticated callers, `actor = self_profile_id()`
  (from `auth.uid()`); for service_role callers, `actor = p_actor_user_id`
  (explicit, trusted server-side).
- **Event-type control:** `audit_event_type` enum of allowed actions.
  Authenticated callers may only log user-level events (`user.login`,
  `user.profile_update`, …). Privileged event types (`role.assigned`,
  `verification.approved`, `payment.confirmed`, …) require the service_role path.
- **Direct INSERT blocked:** the `audit_logs_insert_self` RLS policy was dropped;
  all writes go through `log_audit_event` (authenticated user events) or
  service_role (trusted privileged events). Historical records remain immutable
  (prevent_update/prevent_delete triggers + no UPDATE/DELETE policy).

**Verified:** authenticated cannot log `verification.approved`/`role.assigned`/
`payment.confirmed`; service_role can with explicit actor; direct INSERT denied.

---

## 7. Storage authorization design (resolves M3 path-binding)

`requireStorageUploadAuthorization(propertyId, bucket)` in `authorization.ts`
validates that the current user can manage the **specific property** whose id
appears in the object path — via `can_manage_property(profileId, propertyId)`.
An agent assigned to Property A is denied upload authorization for Property B.
Call this server-side before generating a Supabase Storage upload URL.

The storage RLS policies (0018) enforce `owner=auth.uid()` + manager/applicant/
officer validation; the server-side helper enforces the **specific property-id
binding**. Both layers required.

---

## 8. Implemented endpoints (representative vertical slice)

| Method | Path | Authorization | Purpose |
|---|---|---|---|
| GET | `/api/v1/me` | requireAuth | current user + profile |
| GET | `/api/v1/me/permissions` | requireAccountActive | active roles + effective permission codes |
| GET | `/api/v1/student/profile` | requireAccountActive | own student profile (RLS self) |
| GET | `/api/v1/landlord/properties` | requirePermission(`landlord.properties.read_own`) | own properties (ownership RLS) |
| GET | `/api/v1/agent/assignments` | requirePermission(`agent.assignments.read_own`) | own assignments (RLS self) |
| GET | `/api/v1/verification/cases` | requirePermission(`verification.students.read`) | permitted cases (officer all / applicant own) |
| GET | `/api/v1/admin/overview` | requirePermission(`admin.users.read_all`) | platform counts (RLS admin) |

All enforce resource-level authorization via RLS + helpers. No body-supplied
user IDs trusted. No service_role shortcut.

---

## 9. Test coverage

| Suite | Result | Scope |
|---|---|---|
| `schema_test.py` | 39 / 0 | Phase 3 schema regression (+22-migration count) |
| `security_test.py` | 33 / 0 | Phase 4 RLS (agent/landlord/suspended/escalation) |
| `audit_probe.py` | 6 / 0 | anon EXECUTE denied, audit forgery, self-status |
| `remediation_test.py` | 23 / 0 | H1/M1/M2/M3-M5 remediation (updated for trusted audit) |
| `post_remediation_audit.py` | 36 / 0 | all 9 functions × 3 roles + M1 trusted-audit + storage |
| `api_authorization_test.py` | 13 / 0 | **new** — trusted audit writer, storage path-binding, API RLS boundaries |
| **Total** | **150 / 0** | |

Typecheck (`tsc --noEmit`): clean. Lint: 5 pre-existing errors in legacy frontend
components (not in new API files); not introduced by Phase 5.0.

---

## 10. Security review findings

- ✅ No IDOR — every resource-scoped endpoint derives identity from the session
  and checks ownership/assignment via the SQL helpers.
- ✅ No service_role shortcut — service-role client used only after
  authorization; never in browser code.
- ✅ No mass assignment — routes select explicit columns; no body→row passthrough.
- ✅ Audit integrity — trusted writer validates event types + derives actor.
- ✅ Storage path-binding — server-side `requireStorageUploadAuthorization`
  validates the specific property.
- ✅ No SQL injection — all queries use parameterized Supabase client / RPC.
- 🟡 Rate limiting — not yet implemented (deferred; Vercel/Upstash layer). No
  sensitive mutation is replayable without re-auth, but rate limits should be
  added before production.
- 🟡 Idempotency keys — not yet implemented for mutations (no mutation endpoints
  in this slice; deferred to booking/payment phase).

---

## 11. Known limitations / deferred

- **No dashboard APIs** — only representative read endpoints; full role APIs in
  Phase 5.1.
- **No mutation endpoints** — create/update/delete not implemented (deferred).
- **Rate limiting** — deferred to infra layer.
- **Idempotency** — deferred to transactional mutation phase.
- **`database.types.ts` stale** — regenerating requires Supabase CLI; routes use
  untyped client (works, but typed client is a future improvement).
- **Legacy frontend lint errors** — pre-existing in public components; not in
  scope for Phase 5.0 (API-focused).
- **Public website data layer** (`property-server.ts`) — still queries old table
  names; migration to new schema is Milestone 1C (documented in
  `10-remaining-risks.md`).

---

## 12. Financial boundaries preserved

`PAYOUTS_ENABLED` remains disabled. No payment processing, payouts, SMS, or
email. 5.5% service fee and 10% finding-fee rules unchanged. Test credentials
only.
