# 04 — Identity & Centralized Authorization

**Last updated:** 2026-11-09 (UTC, post Phase 4)
**Status:** Implemented, applied to TEST, security-tested (33 tests pass).

---

## 1. Identity lifecycle

Authentication is delegated to **Supabase Auth** (`auth.users`). Application
identity lives in `public.profiles`, linked 1:1 to `auth.users` via
`profiles.auth_user_id` (FK `ON DELETE CASCADE`).

### Profile provisioning (migration 0011)

A `SECURITY DEFINER` trigger `handle_auth_user_change()` on `auth.users`
(idempotent, fixed `search_path = public, auth`) creates a `profiles` row
whenever an Auth user is created:

- Copies only non-privileged fields (`email`, `first_name`, `last_name` from
  `raw_user_meta_data`).
- Sets `account_status` to `'active'` if `email_confirmed_at` is set, else
  `'pending_verification'` — derived from Auth state, **never** from
  user-editable metadata.
- **Never** sets roles, verification status, or `payouts_enabled` from metadata.
- `ON CONFLICT (auth_user_id) DO UPDATE` — idempotent; safe on retry.
- The UPDATE trigger syncs `email` / `email_verified_at` / `phone_verified_at`
  only; it **never** touches `account_status` (suspension is an admin action).

36 existing legacy `auth.users` were backfilled with `profiles` rows on
migration. Verified: 36 profiles exist post-migration.

### Account status vs role assignment vs verification

These are **deliberately separate**:

| Concern | Where | Gate |
|---|---|---|
| Authentication | `auth.users` | Supabase Auth (email/password, JWT) |
| Account status | `profiles.account_status` | `is_account_active()` — suspension overrides all |
| Role assignment | `user_roles` | `has_role()` — active + not expired |
| Permission | `permissions` + `role_permissions` + `user_permissions` | `has_permission()` — deny > grant > role |
| Verification | `student/landlord/agent_profiles.verification_status` | `is_verified()` — separate from role |
| Resource ownership | `property_ownerships` | `owns_property()` |
| Agent delegation | `property_agent_assignments` | `has_active_assignment()` |

A suspended user keeps role rows but `has_permission()` returns false
(`is_account_active` gate). A verified user is not automatically an admin.
Having a role does not mean verified.

---

## 2. Authentication integration

The existing `src/lib/supabase/server.ts` uses `createServerClient`
(`@supabase/ssr`) with the **publishable key** + cookies — the standard Supabase
SSR pattern. The server client carries the user's JWT, so `auth.uid()` resolves
correctly inside RPCs and RLS policies. The service-role key is never exposed to
the browser.

### What is NEVER trusted

- A `user_id` supplied in a request body — identity is derived from
  `supabase.auth.getUser()`.
- A role or permission supplied by the browser.
- Client-side React/Zustand state as authorization evidence.
- `user_metadata` as a source of privileged permissions or roles.
- A hidden dashboard route as proof of access control.

### Permission freshness & session invalidation

JWTs are short-lived (Supabase default). Permissions are **not** baked into JWT
claims — they are resolved server-side per request via `has_permission()` against
live database rows. A suspended user or a user with a revoked permission is
denied on the next request even if an old JWT is still valid, because
`has_permission()` reads the current `account_status` and `user_permissions`/
`user_roles` state. `app_metadata` is used only for non-privileged auth metadata
(e.g. `provider`), not for authorization decisions.

---

## 3. Role & permission model

### Role catalogue (10, seeded in migration 0010)

`student`, `landlord`, `agent`, `support_admin`, `operations_admin`,
`verification_officer`, `finance_admin`, `risk_admin`, `super_admin`,
`root_admin`.

- `root_admin` has `is_assignable_via_api = false` — never granted through
  public registration or a user-facing RPC.
- Administrative roles have `is_administrative = true`.

### Permission resolution (migration 0012 — `has_permission`)

Precedence (in order):
1. **Account active?** — if `account_status != 'active'`, return false.
2. **Explicit DENY** — `user_permissions.granted = false` for this code → false.
3. **Explicit GRANT** — `user_permissions.granted = true` → true.
4. **Role-granted** — any active role whose `role_permissions` includes the code
   → true; else false.

### Role assignment rules (enforced by RLS, migration 0013a)

- Users **cannot** assign roles to themselves — `user_roles` INSERT requires
  `admin.roles.assign` permission.
- Users **cannot** edit another user's role assignments.
- Duplicate active assignments prevented (partial unique index).
- Revocation is auditable (`revoked_at`, `revoked_by`).
- Account suspension overrides role assignment (`has_permission` gate).

### Root administrator bootstrap

`root_admin` is **not** API-assignable. The bootstrap procedure:

1. Connect to the TEST database as `postgres` (out-of-band, server-side only).
2. Insert the `root_admin` role assignment directly:
   `INSERT INTO public.user_roles (user_id, role_id, status, assigned_by)
    SELECT <target_profile_id>, r.id, 'active', <target_profile_id>
    FROM public.roles r WHERE r.name='root_admin';`
3. Record the bootstrap in `audit_logs` with actor, reason, and timestamp.

This is a break-glass procedure performed only by a platform owner with database
access. It is never exposed through a public RPC or user-facing endpoint. No
root-admin email/password/UUID is hardcoded.

---

## 4. Central authorization model (RBAC + PBAC + ABAC + ReBAC)

| Model | Question | Implemented by |
|---|---|---|
| RBAC | What can the role do? | `roles` + `role_permissions` + `has_role()` |
| PBAC | What specific action is allowed? | `permissions` + `has_permission()` |
| ABAC | Under what conditions? | `account_status`, `verification_status`, assignment status/validity, resource state |
| ReBAC | What is the relationship? | `owns_property()`, `has_active_assignment()`, `can_manage_property()` |

Authorization decisions account for: authenticated identity → account status →
required permission → active role or explicit grant → resource ownership/approved
relationship → resource-specific state → assignment scope/validity → verification
condition.

### Property ownership (ReBAC)

A landlord may own multiple properties (`property_ownerships`). Merely having the
`landlord` role grants access to **no** property. `owns_property(user, property)`
checks the actual ownership row. A landlord cannot read another landlord's
ownership rows, change another landlord's property, or alter another's ownership
records — enforced by RLS (migration 0013b).

### Agent assignments (ReBAC + ABAC)

`has_active_assignment(user, property)` checks: `status='approved'` AND
`starts_at <= today` AND `(expires_at IS NULL OR expires_at >= today)`. Revoked
(`status='revoked'`) and expired assignments return false. An agent assigned to
Property A has **no** access to Property B (the assignment row doesn't exist for
B). An agent's role alone grants no property access. An agent cannot create,
approve, or revoke their own assignment (RLS: INSERT/UPDATE requires
`landlord_user_id = self AND owns_property(self, property)`).

### Verification (ABAC)

`is_verified(user, type)` checks the role-specific profile's
`verification_status = 'approved'`. Having a role does not imply verification.
Endpoints that require verification (e.g. publish a property) will call
`is_verified` in addition to ownership/permission checks.

---

## 5. PostgreSQL grants & RLS (migrations 0013a/b/c + 0014)

### RLS coverage

**RLS enabled on all 34 application tables.** 99 least-privilege policies. No
`USING(true)`/`WITH CHECK(true)` on protected data.

| Table group | anon | authenticated |
|---|---|---|
| `profiles` | denied | self read; self/admin update |
| `roles`, `permissions`, `role_permissions` | SELECT (catalogue) | SELECT; admin write |
| `user_roles`, `user_permissions`, `user_status_history` | denied | self/admin read; admin write (no self-assignment) |
| `student/landlord/agent_profiles` | denied | self + verification officer + admin read; self update (limited) |
| `states/lgas/cities/neighbourhoods/universities/campuses` | SELECT | SELECT; admin write |
| `properties` | SELECT published | SELECT published/own/assigned; landlord insert; owner/agent update; admin delete |
| `property_ownerships` | denied | owner read; self insert; admin update/delete |
| `units` | SELECT via published property | SELECT via published/own/assigned; owner/agent insert/update; admin delete |
| `property/unit_facilities`, `property/unit_images` | SELECT via published | owner/agent manage |
| `property_documents` | **denied** (private) | owner/agent + verification officer + admin |
| `property_agent_assignments` | denied | landlord + agent self read; landlord (owner) insert/update; admin delete |
| `verification_cases` | denied | self read; self insert; officer update |
| `verification_documents` | **denied** (private) | uploader + case-owner + officer + admin read; self insert |
| `verification_decisions` | denied | officer + admin read; officer insert (no update/delete) |
| `favourites` | denied | self only (all ops) |
| `referral_codes`, `referrals` | denied | self read; self insert code; admin attribution |
| `audit_logs` | denied | admin + actor-self read; authenticated insert; no update/delete (triggers) |
| `notifications`, `notification_preferences` | denied | self only |

### Grants (migration 0014)

- **Revoked ALL** broad default grants from `anon`/`authenticated` on every
  public table (RLS alone doesn't remove privileges — Supabase guidance).
- **anon**: SELECT only on 15 public-read tables (catalogue, directory, published
  properties/units/images/facilities). No INSERT/UPDATE/DELETE.
- **authenticated**: SELECT/INSERT/UPDATE/DELETE on application tables (RLS
  governs rows). Catalogue: SELECT only.
- **service_role**: ALL (bypasses RLS; server-side only — never in browser).
- **EXECUTE** on the 8 helper functions: granted to `authenticated` +
  `service_role`; revoked from `PUBLIC` (so anon cannot call them).

### SECURITY DEFINER functions (migration 0012)

All 8 helpers are `SECURITY DEFINER`, `STABLE`, read-only, with fixed
`SET search_path = public, auth`:

`self_profile_id()`, `is_account_active(uuid)`, `has_role(uuid, text)`,
`has_permission(uuid, text)`, `is_verified(uuid, text)`, `owns_property(uuid, uuid)`,
`has_active_assignment(uuid, uuid)`, `can_manage_property(uuid, uuid)`.

Plus `handle_auth_user_change()` (trigger, migration 0011).

Safety: no dynamic SQL (verified — the only `EXECUTE` token is in a comment);
no caller-controlled object resolution; all read-only; `EXECUTE` revoked from
`PUBLIC`; fixed search_path prevents search-path injection. Plus the Phase 3
`set_updated_at`, `prevent_update`, `prevent_delete` trigger functions.

---

## 6. Storage security

The 4 existing Supabase Storage buckets (`property-images`, `room-photos`,
`ticket-attachments`, `verification-evidence`) are retained. Database RLS does
not automatically secure Storage objects. Storage object-level policies
(upload/download path validation, cross-user prevention, private-evidence access)
will be re-aligned to the new ownership model in a later phase. Until then:

- `verification-evidence` and `ticket-attachments` buckets are **private** (not
  public) — anonymous listing/download is denied by bucket visibility.
- `property-images` and `room-photos` are public-read (marketplace photos) but
  upload/delete must be authorized server-side.

**Remaining work (documented):** re-create storage policies against the new
`profiles`/`properties`/`property_ownerships` ownership model so uploads are
path-scoped to the authenticated user and cross-user overwrites are prevented.
This is deferred to the storage-focused phase and tracked in
`10-remaining-risks.md`.

---

## 7. Centralized application authorization layer

`src/lib/auth/authorization.ts` — a typed server-side module (imported with
`"server-only"`) providing:

| Operation | Behavior |
|---|---|
| `getCurrentUser()` | Resolve user + profileId, or null (no throw). |
| `requireAuth()` | Return `{user, profileId}` or throw `AuthError(401)`. |
| `requireAccountActive()` | Require `account_status='active'`; else `AuthError(403)`. |
| `requirePermission(code)` | Delegate to `has_permission()` RPC; else `AuthError(403)`. |
| `checkPermission(code)` | Non-throwing boolean check. |
| `requirePropertyOwnership(id)` | Delegate to `owns_property()`; 404 if not owner (concealment). |
| `requirePropertyManagement(id)` | Delegate to `can_manage_property()`. |
| `requireActiveAssignment(id)` | Delegate to `has_active_assignment()`; 403 if not assigned. |
| `requireRole(name)` | Delegate to `has_role()`. |
| `authErrorResponse(err)` | Map `AuthError` to a Response with correct status (401/403/404/400/500). |

The module uses the existing Supabase SSR server client (`src/lib/supabase/server.ts`)
which carries the user's JWT — so RLS and the helper RPCs enforce the real
boundaries. The frontend may later use resolved permissions for navigation, but
the database and server remain authoritative.

---

## 8. Security test results

`scripts/db/security_test.py` — **33 passed, 0 failed.** Tests RLS by simulating
identities via `SET LOCAL role authenticated; SET LOCAL request.jwt.claims`
(not via service-role alone). Coverage:

- **Anonymous**: reads published properties; denied draft properties, profiles,
  user_roles, property_documents (permission denied).
- **Student**: reads own profile (1 of N); reads own user_roles; cannot
  self-assign landlord role.
- **Landlord A**: reads own Property A; can read published Prop B listing
  (marketplace) but cannot UPDATE it; reads own ownerships; cannot read
  landlordB's ownerships; cannot insert ownership on Prop B.
- **Agent A (KEY ACCEPTANCE)**: reads assigned Property A; can read published
  Prop B listing but **cannot UPDATE Prop B, cannot read its ownerships or
  documents, cannot self-create an assignment, cannot revoke own assignment**.
- **Suspended user**: `has_permission()` returns false (account gate); cannot
  UPDATE any property.
- **Privilege escalation**: student cannot read audit_logs, cannot insert into
  the roles catalogue, cannot self-grant an admin permission, cannot read
  others' verification documents.
- **Agent B**: reads assigned Property B; cannot UPDATE Property A; cannot read
  its ownerships.
- **Draft property & expired assignment**: agent cannot read a draft property
  they don't own; cannot UPDATE a property with an expired assignment.

Phase 3 regression (`schema_test.py`): **39 passed, 0 failed** (updated for the
0011 trigger + 17-migration count).

---

## 9. Security error conventions

| Status | Meaning |
|---|---|
| 401 | Unauthenticated — no valid session. |
| 403 | Authenticated but unauthorized, or account not active. |
| 404 | Resource not found or intentionally concealed (never leaks existence). |
| 400 | Invalid request. |
| 500 | Unexpected server failure. |

Private resource existence is never leaked through error messages — a 404 is
returned whether the resource doesn't exist or the user simply lacks access.

---

## 10. Outstanding questions / decisions

- **Storage policies** re-alignment is deferred (see §6 + `10-remaining-risks.md`).
- **`app_metadata` custom claims** are not currently populated; the server
  resolves permissions live per request, so this is not a security gap, but
  custom claims could be added later for performance if needed.
- **Co-ownership share sum validation** remains a deferred trigger (Phase 3
  carry-over).
