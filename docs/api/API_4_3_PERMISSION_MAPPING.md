# API-4-3 — Frontend `Action` ↔ Backend Permission-Code Mapping

**Phase:** API-4 (Documentation + OpenAPI)
**Roadmap reference:** `docs/api/API_IMPLEMENTATION_ROADMAP.md` §"Phase API-4", task 3 (lines 148-149)
**Antecedent:** `docs/api/API_DATABASE_DEPENDENCY_MAP.md` §"Mismatches between API blueprint and database", item 4 (line 160)
**Inspection base:** `c3dbbc2a61bd5f6822b37099581e40daee06f3c0` (`origin/feature/api-programme-1a-1b-1c`, post API-4-2 acceptance)
**Status:** Documentation deliverable. Records the **actual** architecture; does not change it.

> **⚠ Frontend permission checks are UX affordances, not security controls.**
> Backend authorization (the SQL `has_permission()` helper, `requirePermission*` in route handlers, ownership/assignment RPCs, and Supabase RLS policies) is the sole authoritative boundary. Nothing in this document moves authority into the frontend. A frontend gate that hides a button is **never** a security control; the corresponding API route re-checks every condition server-side. Every mapping row below is verified against the route handler's actual `requirePermission`/ownership/assignment call plus any additional RPC-enforced conditions.

---

## 1. Purpose and scope

### Purpose
This document closes the open action recorded in `API_DATABASE_DEPENDENCY_MAP.md:160`: *"document the mapping between frontend `Action` type and backend permission codes."* It records, with evidence, how the frontend `Action` vocabulary corresponds (or fails to correspond) to the backend dot-notation permission codes enforced by `requirePermission`, ownership/assignment RPCs, and RLS.

### In scope
- The four permission vocabularies present in the codebase and their relationships.
- The corrected permission-set arithmetic (§5) reconciling the figures in the prior discovery report.
- A complete 56-row `Action` → backend mapping table with UI affordance, API route, enforcement mechanism, additional conditions, status, and evidence (§6).
- Role-name discrepancies between the frontend `UserRole` union and the database `roles` catalogue (§7).
- Ownership, assignment, verification and state conditions layered on top of permission codes (§8).
- Unmapped and legacy actions (§9), open architecture decisions (§10), and recommendations explicitly marked as requiring separate approval (§11).

### Out of scope (explicit exclusions)
- No source-code, test, frontend-behaviour, API-route, response-contract, migration, RLS, grant, role, or RPC changes.
- No new TypeScript permission catalogue.
- No wiring of `can()` into the UI; no deprecation of `Action`, `ManagerPermission`, or `PermissionGroup`.
- No change to `/api/v1/me/permissions`.
- No decision that `support_staff` equals `support_admin`; no decision that `manager` is obsolete or should be seeded.
- No verification of live/deployed database state — only migration files and the bootstrap seed were inspected (see §7 limitation).

### Method
Every mapping row was derived by tracing `Action → actual UI affordance → API route/RPC → backend permission check → additional authorization conditions`, **not** by name-matching. The set arithmetic (§5) is reproducible from `scripts/api43_set_arithmetic.py` and `scripts/api43_gen_tables.py` against the inspection base. Where evidence is missing, the row is marked `unmapped`, `legacy`, or `no direct backend equivalent` rather than guessed.

---

## 2. Authorization authority and trust boundaries

### Trust boundary diagram (textual)

```
Browser (untrusted)
  │  JWT in cookie (Supabase Auth)
  ▼
Next.js edge ── no middleware.ts exists; src/app/(app)/layout.tsx does
  │           auth + role-prefix REDIRECT only (not enforcement)
  ▼
Route handler (src/app/api/v1/**)  ←─ authoritative app-layer check
  │   requireAuth()            → 401 if no session
  │   requireAccountActive()   → 403 if account_status != 'active'
  │   requirePermission(code)  → has_permission() RPC → 403 if denied
  │   requirePropertyOwnership/Management/ActiveAssignment → ownership RPC
  │   requireMfa*()            → defense-in-depth for root_admin
  ▼
SECURITY DEFINER RPCs (migration 0012)  ←─ authoritative DB-layer check
  │   has_permission()  deny > grant > role; requires active account
  │   owns_property() / has_active_assignment() / can_manage_property()
  │   is_account_active() / has_role() / is_verified() / has_verified_mfa()
  ▼
Supabase RLS policies  ←─ authoritative row-level boundary
      CREATE POLICY ... USING (has_permission(auth.uid(), 'code'))
```

### Authority hierarchy (most to least authoritative)
1. **Supabase RLS policies** — row-level; cannot be bypassed by the API layer even with a bug. The final boundary.
2. **SECURITY DEFINER RPCs** (`0012_authorization_helpers.sql`) — `has_permission()` evaluates explicit deny > explicit grant > role grant, and requires `account_status = 'active'`. Used both by route handlers (via `requirePermission`) and directly inside RLS policies.
3. **Route-handler helpers** (`src/lib/auth/authorization.ts`) — typed wrappers that resolve the session and call the RPCs. The app-layer enforcement point.
4. **Frontend `can(role, action)`** (`src/lib/auth/permissions.ts:222`) — **UX only. Currently has zero UI call sites (see §4).** Never authoritative.

### What the frontend may and may not do
- **May:** hide nav items, disable buttons, choose a redirect target, show/hide UI chrome — all for user experience.
- **May not:** be treated as enforcement. Every affordance the frontend shows must be independently re-checked by the route it calls. The role-shell (`src/components/shared/role-shell.tsx:137-159`) explicitly states this in its header comment: *"Server-side authorization (requirePermission + RLS) is the actual security boundary."*

---

## 3. The four permission vocabularies

The codebase contains **four parallel permission vocabularies**. Only one (the backend dot-notation codes) is authoritative. The other three are frontend-only, defined and unit-tested, but **not wired into any UI component** (verified: zero `can()` call sites, zero `Action`/`ManagerPermission`/`PermissionGroup` imports in `src/app` or `src/components` outside their own definitions and tests).

| # | Vocabulary | Count | Syntax | Canonical source | Wired to UI? | Wired to backend? |
|---|---|---|---|---|---|---|
| 1 | `Action` | 56 | colon (`property:create`) | `src/lib/auth/permissions.ts:22-86` | **No** (0 `can()` callers) | No |
| 2 | `ManagerPermission` | 5 | coarse (`manage_inventory`) | `src/lib/types/index.ts:145-150` | **No** (0 consumers) | No |
| 3 | `PermissionGroup` | 19 | colon group (`finance:refund`) | `src/lib/types/index.ts:1036-1055` | **No** (0 consumers) | No |
| 4 | Backend permission codes | 197 | dotted (`landlord.properties.create`) | `public.permissions` table; seeded in `supabase/bootstrap/reference_data.sql` | No (frontend never receives/compares them) | **Yes — authoritative** |

### Vocabulary 1 — `Action` (frontend, colon-separated)
- 56 union members across 7 categories: properties/inventory (9), bookings (5), verification (8 = 1 marketplace-side + 7 officer-side), support (6), finance (13), super-admin (11), marketplace-staff (4). `src/lib/auth/permissions.ts:22-86`.
- `ROLE_ACTIONS: Record<UserRole, Action[]>` (`:201-214`) maps each of 12 `UserRole` values to a static `Action[]`. `operations_admin`/`risk_admin`/`root_admin`/`super_admin` all alias `SUPER_ADMIN_ACTIONS`.
- `can(role, action)` (`:222-226`) is a pure `ROLE_ACTIONS[role].includes(action)` lookup. Doc comment: *"UI affordance check only. The backend MUST enforce the same rules independently."*
- **Current usage: zero UI call sites.** UI gating is performed by ~30 inline role-label checks (`role === 'student'`, `ADMIN_ROLES.includes(...)`, `session.role !== 'landlord'`) plus the `roleNavGroups` switch. See §9.

### Vocabulary 2 — `ManagerPermission` (frontend, coarse)
- 5 values: `manage_inventory`, `manage_bookings`, `manage_availability`, `record_inspections`, `view_assigned_finances`. `src/lib/types/index.ts:145-150`.
- Carried on `ManagerProfile.permissions: ManagerPermission[]` (`types/index.ts:133`). `managerHasPermission(permissions, permission)` (`permissions.ts:228-233`) is a pure `.includes()`.
- **Current usage: zero consumers** outside its own definition. The manager scoping mechanism in practice is the `agent_assignment_scope` enum (`listing_agent`/`property_manager`/`full_authorized_manager`) on the `agent` role — see §7.

### Vocabulary 3 — `PermissionGroup` (frontend, colon group)
- 19 coarse group strings (`marketplace:student`, `verification:review`, `finance:refund`, `admin:manage_users`, …). `src/lib/types/index.ts:1036-1055`.
- Doc comment describes a "two-level model" (group → `Action`), but **no code realises that mapping**. Zero consumers.

### Vocabulary 4 — Backend permission codes (authoritative, dotted)
- 197 distinct codes in the `public.permissions` catalogue (see §5 for the corrected count and §6-appendix for the full table).
- Enforced via `requirePermission(code)` → RPC `has_permission(p_user, p_permission)` (`src/lib/auth/authorization.ts:99-112`; SQL in `supabase/migrations/0012_authorization_helpers.sql:68-110`).
- Also referenced directly inside RLS policies via `has_permission(auth.uid(), 'code')`.
- **No TypeScript-typed catalogue exists.** `requirePermission(permissionCode: string)` takes a plain string; codes are validated only at runtime against the DB. (Open recommendation R1, §11.)

---

## 4. Effective backend permission semantics

### `has_permission()` precedence (authoritative)

Defined in `supabase/migrations/0012_authorization_helpers.sql:65-110`, refined by `0021_fix_has_permission_auth_uid.sql`:

```
has_permission(p_user, p_permission):
  1. if NOT is_account_active(p_user)          → return FALSE   (suspended/deactivated/banned)
  2. if explicit DENY exists (user_permissions.granted = false) → return FALSE   (deny wins)
  3. if explicit GRANT exists (user_permissions.granted = true)  → return TRUE
  4. if role-granted via any ACTIVE user_roles → role_permissions → permissions  → return TRUE
  5. else                                       → return FALSE
```

### The five authorization axes (distinct, not interchangeable)

| Axis | SQL helper | Route helper | Meaning |
|---|---|---|---|
| **Authentication** | `auth.uid()` (Supabase JWT) | `requireAuth()` | Is there a session? (401 if not) |
| **Account status** | `is_account_active()` | `requireAccountActive()` | Is `profiles.account_status = 'active'`? (403 if suspended) |
| **Permission** | `has_permission()` | `requirePermission()` / `requirePermissionAnyOf()` | Does the user hold the code (deny > grant > role)? (403 if not) |
| **Ownership / assignment** | `owns_property()` / `has_active_assignment()` / `can_manage_property()` | `requirePropertyOwnership()` / `requireActiveAssignment()` / `requirePropertyManagement()` | Does the user own or hold an active approved assignment on this specific resource? (404 if not — concealment) |
| **Verification** | `is_verified()` | (inline checks in routes) | Is the role-specific profile `verification_status = 'approved'`? (e.g. payout gate) |
| **MFA** | `has_verified_mfa()` | `requireMfa()` / `requireMfaForRootAdminTarget()` | Defense-in-depth for root_admin operations (enrollment, not current-session AAL2) |

A route may require **several axes simultaneously** (e.g. `verification:submit` requires ownership AND `landlord.properties.submit_verification`; `admin:manage_roles` for a root_admin target requires `admin.roles.assign`/`assign_root` AND MFA AND the `assign_role` RPC's own checks). These additional conditions are recorded per-row in §6.

### `requirePermissionAnyOf` — coarse gate, fine-grained RPC
`requirePermissionAnyOf(...codes)` (`authorization.ts:123-141`) passes if the user holds **any** listed code; the fine-grained per-target check (e.g. which specific role can be assigned) is then enforced **inside the SECURITY DEFINER RPC**. This pattern is used for `admin:manage_roles` (assign/revoke + `_root` variants) and `support:escalate` (assign/escalate/resolve/close). The mapping table records the full `AnyOf` set plus the RPC.

---

## 5. `/api/v1/me/permissions` response semantics and known divergence

### Response contract (current, unchanged)
`src/app/api/v1/me/permissions/route.ts:16-49`:

```jsonc
{
  "roles": [{ "name": "super_admin", "display_name": "Super Administrator" }],
  "permissions": ["admin.users.read_all", "admin.roles.assign", "..."]
}
```

- Auth: `requireAuth()` only (not `requireAccountActive()`) — pending-verification users can still load the dashboard shell. Mutations remain gated per-route.
- `roles`: the user's active `user_roles` joined to `roles` (`name`, `display_name`).
- `permissions`: the **union of codes** from `role_permissions` for the user's active roles, projected to `permissions.code`. This is the **role-granted** set only.

### Known divergence from effective authorization
The endpoint returns **role-granted codes only**. The authoritative `has_permission()` (§4) additionally evaluates:
1. **Explicit deny** (`user_permissions.granted = false`) — a denied code still appears in the `/me/permissions` list, so the frontend would *show* an affordance the backend will *reject*.
2. **Explicit grant** (`user_permissions.granted = true`) — a code granted directly to a user without a matching role does **not** appear, so the frontend would *hide* an affordance the backend will *allow*.
3. **Account status** — `has_permission()` returns false for suspended accounts; `/me/permissions` returns the list regardless (it uses `requireAuth`, not `requireAccountActive`).

**Impact on the mapping:** because `/me/permissions` is not the source of truth for effective authorization, **and because no frontend code currently consumes it** (verified: zero fetchers outside `src/app/api/` and tests), the divergence is latent. It becomes material only if a future frontend feature consumes `/me/permissions` for gating. This is recorded as open issue O1 (§10) and recommendation R2 (§11), **not fixed here** (contract change is out of scope).

---

## 6. Frontend Action-to-backend mapping

### 6.1 Mapping completeness summary

Of the **56** frontend `Action` values:

| Status | Count | Meaning |
|---|---|---|
| **mapped (verified)** | 20 | UI affordance + API route + backend check traced with evidence |
| **multi-code mapped** | 15 | One Action maps to ≥2 backend codes depending on actor/operation |
| **ownership/assignment-mapped** (no permission code) | 5 | Enforcement is an ownership/assignment RPC, not a `requirePermission` code |
| **no direct backend equivalent** | 16 | No API route exists for the operation; the Action is granted to a role but unimplemented at the backend |

**Total: 56** (20 + 15 + 5 + 16). No row is inferred from naming alone. Every one of the 56 `Action` union members appears in exactly one mapping row (verified programmatically: 1:1, no duplicates, no missing, no typos).

### 6.2 Notation
- **Backend code(s)**: the `requirePermission("...")` argument(s); `(ownership)` / `(assignment)` when the gate is an RPC, not a code.
- **Enforcement**: `app` = route-handler `requirePermission*`; `own-rpc` = ownership/assignment RPC; `rpc` = SECURITY DEFINER RPC inside the route; `rls` = RLS policy; `auth-only` = `requireAuth`/`requireAccountActive` only.
- **Conditions**: account-active, verification, ownership, assignment-scope, state, MFA, SoD (separation of duties), explicit grant/deny.
- **Status**: `mapped` / `multi-code` / `own-rpc` / `no-backend`.
- **Evidence**: `file:line` for the UI affordance, the route, and the check.

### 6.3 Mapping table — Marketplace: properties & inventory

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `property:create` | `landlord.properties.create` | "Add property" dialog | `POST /api/v1/landlord/properties` → `create_property_with_ownership` RPC | app + rpc | account-active; RPC re-derives identity via `self_profile_id()` and re-checks `has_permission`; creates in `draft` status; rate-limited | mapped | UI `src/app/(app)/landlord/properties/page.tsx:81,114`; route `src/app/api/v1/landlord/properties/route.ts:50,52,62` |
| `property:edit_own` | (ownership) | property edit form | `PATCH /api/v1/landlord/properties/[propertyId]` | own-rpc | `requirePropertyManagement` → `can_manage_property`; schema excludes `status` (no self-publish); audit logged | own-rpc | UI `landlord/properties/[propertyId]/page.tsx:247`; route `landlord/properties/[propertyId]/route.ts:41,45` |
| `property:edit_assigned` | (assignment, scope ≥ listing_agent) | manager/agent edit | `PATCH /api/v1/agent/properties/[id]` | own-rpc | `requireActiveAssignment(propertyId, "listing_agent")` → `has_active_assignment` + scope rank; only "listing info" editable | own-rpc | route `agent/properties/[id]/route.ts:38,41` |
| `property:delete` | — | none found | **no DELETE route**; no server action | — | — | no-backend | route `landlord/properties/[propertyId]/route.ts` has GET/PATCH only; `property-service.ts` has no delete |
| `property:view_all` | `operations.properties.read_all` **or** `admin.properties.manage_all` | admin properties page | `GET /api/v1/admin/properties` | app (AnyOf) | RLS `properties_select_published_anon` + admin override | multi-code | route `admin/properties/route.ts:48,50-53` |
| `room:create` | (ownership) landlord; (assignment) agent | unit management UI | `POST /api/v1/landlord/properties/[propertyId]/units`; `POST /api/v1/agent/properties/[id]/units` | own-rpc | landlord: `requirePropertyManagement`; agent: `requireActiveAssignment` | own-rpc | route `landlord/properties/[propertyId]/units/route.ts:29`; `agent/properties/[id]/units/route.ts:18` |
| `room:bulk_edit` | (ownership) — same endpoint as `room:create` | unit management UI | `PATCH /api/v1/landlord/properties/[propertyId]/units/[unitId]` | own-rpc | no separate bulk-edit route; collapsed onto single-unit PATCH | own-rpc | route `landlord/properties/[propertyId]/units/[unitId]/route.ts:48` |
| `room:price_override` | (ownership) — same endpoint | unit management UI | `PATCH .../units/[unitId]` (price is a field) | own-rpc | no separate price-override route | own-rpc | route `landlord/properties/[propertyId]/units/[unitId]/route.ts:48` |
| `floor:manage` | — | none found | **no `/floor` route anywhere** | — | — | no-backend | `find src/app/api/v1 -path "*floor*"` returns nothing |

### 6.4 Mapping table — Marketplace: bookings & availability

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `booking:view_own` | `student.bookings.read_own` | student bookings | `GET /api/v1/student/bookings`, `GET .../[id]` | app | RLS scopes to own bookings | mapped | route `student/bookings/route.ts:25,46` |
| `booking:view_assigned` | `agent.bookings.read_assigned` (agent); `landlord.bookings.read_managed` (landlord) | agent/manager bookings | `GET /api/v1/agent/bookings`; `GET /api/v1/landlord/bookings` | app | RLS `bookings_select_own_or_manager` conceals cross-tenant (404) | multi-code | route `agent/bookings/route.ts:29`; `landlord/bookings/route.ts:27` |
| `booking:view_all` | `operations.bookings.read_all` **or** `admin.properties.manage_all` | admin bookings | `GET /api/v1/admin/bookings` | app (AnyOf) | RLS admin override | multi-code | route `admin/bookings/route.ts:38,40-43` |
| `booking:cancel` | `student.bookings.cancel_own` (student); **no route** (landlord) | student cancel button | `POST /api/v1/student/bookings/[id]/cancel` → `cancel_booking` RPC | app + rpc | state gate: only `pending_payment`/`payment_processing` cancellable; RPC re-verifies ownership; "not your booking"→404, "cannot be cancelled"→409 | multi-code | UI `student/bookings/[id]/page.tsx:126,214`; route `student/bookings/[id]/cancel/route.ts:25,34,46`; landlord has check-in/out only (`landlord/bookings/[id]/page.tsx:110,123`) |
| `availability:manage` | — | read-only availability page | **no mutation route**; page only reads | — | unit status transitions happen server-side via booking RPCs | no-backend | UI `landlord/availability/page.tsx:48,57,78` (read-only) |

### 6.5 Mapping table — Verification

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `verification:submit` | `landlord.properties.submit_verification` + (ownership) | "Submit for verification" button | `POST /api/v1/landlord/properties/[propertyId]/submit`; also `POST /api/v1/verification/cases` | app + own-rpc | dual check: `requirePropertyManagement` AND `requirePermission`; state gate `status==='draft'`→409; transitions `draft→pending_verification`; general case submit uses `requireAccountActive` only (RLS-scoped) | mapped | UI `landlord/properties/[propertyId]/page.tsx:143,190`; route `landlord/properties/[propertyId]/submit/route.ts:21,26,27,43`; `verification/cases/route.ts:56` |
| `verification:review` | `verification.students.read` (list/detail); `verification.students.approve` (start-review); `verification.students.review` (request-correction) | review queue | `GET /api/v1/admin/verification/cases`; `POST .../[id]/start-review`; `POST .../[id]/request-correction` | app | — | multi-code | route `admin/verification/cases/route.ts:19`; `cases/[id]/start-review/route.ts:62`; `request-correction/route.ts:17` |
| `verification:approve` | `verification.students.approve` | approve button | `POST /api/v1/admin/verification/cases/[id]/approve` | app + rpc | self-review prohibition (entity_user_id===profileId→401); state gate `status==='under_review'`→409; non-idempotent decision; service-role updates; **required audit** (fail-loud) | mapped | UI `admin/verification/cases/[id]/page.tsx:76,170`; route `admin/verification/cases/[id]/approve/route.ts:12,17,26,34,69-76` |
| `verification:reject` | `verification.students.approve` (same code as approve) | reject button | `POST /api/v1/admin/verification/cases/[id]/reject` | app + rpc | same self-review + state-gate (`under_review` required); required audit | mapped | UI `admin/verification/cases/[id]/page.tsx:174`; route `admin/verification/cases/[id]/reject/route.ts:12,17,37-42,66-67` |
| `verification:assign` | — | none found | **no assign endpoint** | — | — | no-backend | no `POST .../verification/cases/[id]/assign` route |
| `verification:escalate` | — | none found | **no escalate endpoint** | — | — | no-backend | no `POST .../escalate` route under `admin/verification` |
| `verification:record_inspection` | — | none found | **no inspection-recording endpoint**; `inspection_report` is only an evidence-type enum for document upload | — | — | no-backend | `landlord/documents/route.ts:12`; `verification/cases/[id]/documents/route.ts:15` |
| `verification:view_history` | `verification.students.read` (officer); auth-only (applicant) | decision history panel | `GET /api/v1/admin/verification/cases/[id]`; `GET /api/v1/verification/cases/[id]` | app / auth-only | applicant path: `requireAccountActive` only, RLS-scoped to own cases | mapped | UI `admin/verification/cases/[id]/page.tsx:203`; route `admin/verification/cases/[id]/route.ts:15`; `verification/cases/[id]/route.ts:44,76` |

### 6.6 Mapping table — Support

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `support:view_own` | auth-only (own tickets via RLS); `support.tickets.create` for POST | student/landlord/agent support | `GET /api/v1/student/support/tickets`; `landlord/support/tickets`; `agent/support/tickets` | auth-only / app | RLS scopes to own tickets | mapped | route `student/support/tickets/route.ts:13,52` |
| `support:view_all` | `support.tickets.read` (list/detail); `support.tickets.manage_all` (operations queue/metrics/workload) | admin support tickets | `GET /api/v1/support/tickets`; `GET .../[id]`; `GET /api/v1/support/operations/{queue,metrics,workload}` | app | — | multi-code | route `support/tickets/route.ts:53`; `support/tickets/[id]/route.ts:38`; `support/operations/queue/route.ts:11` |
| `support:assign` | `support.tickets.assign` | assign control | `POST /api/v1/support/tickets/[id]/assign` | app | — | mapped | route `support/tickets/[id]/assign/route.ts:21` |
| `support:reply_as_staff` | `support.tickets.read` (route gate) + `add_ticket_message` RPC (fine-grained) | staff reply composer | `POST /api/v1/support/tickets/[id]/messages` → `add_ticket_message` RPC | app + rpc | body `{body, visibility}`; internal-note authz in RPC (→401); ticket-state gate closed→409 "reopen first"; per-ticket authz in RPC (→401) | multi-code | route `support/tickets/[id]/messages/route.ts:16,21,29,36-38` |
| `support:escalate` | `support.tickets.assign` **or** `support.tickets.escalate` **or** `support.tickets.resolve` **or** `support.tickets.close` | escalations page | `POST /api/v1/support/tickets/[id]/status` (new_status=escalated) → `change_ticket_status` RPC | app (AnyOf) + rpc | RPC enforces per-transition ("not authorized to escalate"→401) | multi-code | route `support/tickets/[id]/status/route.ts:16,24-29,37,44` |
| `support:manage_kb` | — | none found | **no `/kb` route anywhere** | — | — | no-backend | `find src/app/api -path "*kb*"` returns nothing |

### 6.7 Mapping table — Finance & payouts

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `payout:configure_account` | `landlord.finance.payout.request` | landlord/agent bank-details | `POST /api/v1/landlord/finance/payouts` | app | **PAYOUTS_ENABLED/verification gate**: reads `landlord_profiles.payouts_enabled, verification_status`; if disabled→401 naming current status; `request_payout` RPC; "exceeds available balance"→409 | mapped | route `landlord/finance/payouts/route.ts:27,29,39-46,48,54` |
| `payout:view` | `landlord.finance.read_own` (landlord); `agent.payouts.read_own` (agent) | landlord/agent payouts | `GET /api/v1/landlord/finance/payouts`; `GET /api/v1/agent/payouts` | app | — | multi-code | route `landlord/finance/payouts/route.ts:15`; `agent/payouts/route.ts:23` |
| `payout:view_all` | `finance.payout.review` | admin payouts | `GET /api/v1/admin/finance/payouts` | app | — | mapped | UI `admin/finance/payouts/page.tsx:40`; route `admin/finance/payouts/route.ts:30` |
| `payout:approve` | `finance.payout.review` | approve button | `POST /api/v1/admin/finance/payouts/[id]/approve` → `approve_payout_request` RPC | app + rpc | **SoD/maker-checker**: "Cannot approve your own"→401; state gate "not pending"→409; request context for audit | mapped | UI `admin/finance/payouts/page.tsx:53,106`; route `admin/finance/payouts/[id]/approve/route.ts:11,16,20,27,28` |
| `payout:reject` | `finance.payout.review` (same code as approve) | reject button | `POST /api/v1/admin/finance/payouts/[id]/reject` → `reject_payout_request` RPC | app + rpc | reason required (min 1 char); SoD; state gate | mapped | UI `admin/finance/payouts/page.tsx:63,110`; route `admin/finance/payouts/[id]/reject/route.ts:13,18,26,32` |
| `payout:reverse` | — | none found | **no `/reverse` route** on admin payouts | — | — | no-backend | `payout_status` enum has `cancelled` but no route exposes reversal |
| `finance:view_own` | `landlord.finance.read_own` | landlord transactions | `GET /api/v1/landlord/finance/{overview,ledger,export}`; `GET /api/v1/landlord/refunds` | app | — | mapped | route `landlord/finance/overview/route.ts:13`; `ledger/route.ts:13`; `export/route.ts:24`; `landlord/refunds/route.ts:17` |
| `finance:view_assigned` | `agent.commissions.read_own` | agent commissions | `GET /api/v1/agent/commissions` | app | no "view_assigned" code — agent sees own commissions attributed via assignment | mapped | route `agent/commissions/route.ts:24` |
| `finance:view_all` | `admin.finance.read_all` (overview); `finance.transactions.read` (transactions); `finance.ledger.read` (ledger) | admin finance | `GET /api/v1/admin/finance/{overview,transactions,ledger}` | app | — | multi-code | route `admin/finance/overview/route.ts:23`; `transactions/route.ts:25`; `transactions/[id]/route.ts:66`; `ledger/route.ts:24` |
| `finance:refund:approve` | `finance.refunds.approve` | approve button | `POST /api/v1/admin/finance/refunds/[id]/approve` → `approve_refund_request` RPC | app + rpc | **SoD**: "Cannot approve your own"→401; state gate "not pending"→409, "not found"→404; request context for audit | mapped | UI `admin/finance/refunds/page.tsx:51,103`; route `admin/finance/refunds/[id]/approve/route.ts:27,32,42,51,52,53` |
| `finance:refund:reject` | `finance.refunds.approve` (same code as approve) | reject button | `POST /api/v1/admin/finance/refunds/[id]/reject` → `reject_refund_request` RPC | app + rpc | reason min 10 chars; SoD "Cannot reject your own"→401; state gate | mapped | UI `admin/finance/refunds/page.tsx:61,107`; route `admin/finance/refunds/[id]/reject/route.ts:21,26,36,45,46` |
| `finance:reconcile` | `finance.reconciliation.read` (read); `finance.transactions.reconcile` (resolve mutation) | admin reconciliation | `GET /api/v1/admin/finance/reconciliation`; `GET .../payment-exceptions`; `POST .../reconciliation/[id]/resolve` | app | distinct mutation code | multi-code | route `admin/finance/reconciliation/route.ts:20`; `payment-exceptions/route.ts:11`; `reconciliation/[id]/resolve/route.ts:47` |
| `finance:view_audit` | `admin.audit.read` | admin audit logs | `GET /api/v1/admin/audit-logs` | app | — | mapped | UI `admin/audit-logs/`; route `admin/audit-logs/route.ts:18` |

### 6.8 Mapping table — Super admin

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `admin:manage_users` | `admin.users.read_all` (read); `admin.users.manage` (status change) | admin users | `GET /api/v1/admin/users`; `GET .../[id]`; `PATCH .../[id]/status` | app | self-suspension prohibition (target===profileId→400); **privilege-escalation backstop** `assertCanManageTargetUser` (non-root_admin cannot touch root_admin→403, uses `has_role` for actor+target); status history before mutation; **required audit** (fail-loud); service-role update | multi-code | UI `admin/users/page.tsx:41`; route `admin/users/route.ts:20`; `admin/users/[id]/route.ts:15`; `admin/users/[id]/status/route.ts:45-56,59,64,67,73,119-126` |
| `admin:manage_roles` | assign: `admin.roles.assign` **or** `admin.roles.assign_root`; revoke: `admin.roles.revoke` **or** `admin.roles.revoke_root`; read: `admin.users.read_all` | admin roles | `POST /api/v1/admin/users/[id]/roles` → `assign_role` RPC; `DELETE .../roles/[roleId]` → `revoke_role` RPC; `GET /api/v1/admin/roles` | app (AnyOf) + rpc | **MFA for root_admin target** `requireMfaForRootAdminTarget`; RPC: self-assign forbidden, duplicate→409, target must be active, root_admin requires MFA, `is_assignable_via_api=false` enforced; revoke: self-revoke forbidden, **last-active-root_admin break-glass** protection | multi-code | UI `admin/roles/page.tsx:22`; route `admin/users/[id]/roles/route.ts:112,124,151,162,175,184`; `admin/users/[id]/roles/[roleId]/route.ts:33,47,91,93`; `admin/roles/route.ts:22` |
| `admin:manage_staff` | `landlord.agents.invite` (assign/search); `landlord.agents.authorize` (approve); `landlord.agents.revoke` (revoke); `landlord.agents.read_assigned` (list) | landlord staff page | `POST /api/v1/landlord/agents`; `POST .../[id]/approve`; `POST .../[id]/revoke`; `GET .../agents`; `GET .../agents/search` | app + own-rpc | assign: `requirePermission("landlord.agents.invite")` + `owns_property` RPC (landlord must own the property→404); duplicate-active check; assignment created `pending` | multi-code | UI `landlord/staff/page.tsx:149,163,181`; route `landlord/agents/route.ts:14,59,68`; `agents/[id]/approve/route.ts:15`; `agents/[id]/revoke/route.ts:18`; `agents/search/route.ts:18` |
| `admin:manage_settings` | `admin.platform.settings.manage` | admin config | `GET/POST /api/v1/admin/config`; version lifecycle `POST .../config/versions/[id]/{submit,approve,activate,reject}` | app | `create_config_draft` RPC; maker-checker versioning (submit→approve→activate) | mapped | route `admin/config/route.ts:12,116`; `versions/[id]/activate/route.ts:15`; `approve/route.ts:15` |
| `admin:view_audit` | `admin.audit.read` | admin audit logs | `GET /api/v1/admin/audit-logs` | app | (same as `finance:view_audit`) | mapped | route `admin/audit-logs/route.ts:18` |
| `admin:manage_integrations` | — | none found | **no `/integrations` route** | — | — | no-backend | `find src/app/api/v1/admin -path "*integration*"` returns nothing |
| `admin:view_reports` | — | none found | **no `/reports` route** (only `overview`, `operations/overview`, `system-health`) | — | — | no-backend | route `admin/overview/route.ts:18`; `operations/overview/route.ts:31`; `system-health/route.ts:29` |
| `admin:manage_universities` | — | none found | only public `GET /api/v1/public/universities`; **no admin mutation** | — | — | no-backend | no POST/PATCH/DELETE under `admin/` for universities |
| `admin:manage_facilities` | — | none found | only per-property `landlord/properties/[propertyId]/facilities` (`requirePropertyManagement`); **no admin mutation** | — | — | no-backend | no admin-level facility-management route |
| `admin:manage_commissions` | `finance.commissions.approve` (read-only list reuses this code) | admin commissions (read-only) | `GET /api/v1/admin/finance/commissions` | app | **no approve/manage mutation route**; only read exists | no-backend | route `admin/finance/commissions/route.ts:17` |
| `admin:manage_notifications` | — | none found | only student/landlord notification routes; **no admin mutation** | — | — | no-backend | no admin notification-management route |

### 6.9 Mapping table — Marketplace staff

| Frontend Action | Backend code(s) | UI consumer | API route / RPC | Enforcement | Additional conditions | Status | Evidence |
|---|---|---|---|---|---|---|---|
| `staff:manage` | (same as `admin:manage_staff`) `landlord.agents.{invite,authorize,revoke,read_assigned}` | landlord staff page | (same routes as `admin:manage_staff`) | app + own-rpc | (same) | multi-code | see `admin:manage_staff` row |
| `enquiry:manage` | — | none found | **no dedicated endpoint**; enquiries = support tickets with `*_enquiry` categories | — | enforcement via `support.tickets.create` / `agent.messaging.send` | no-backend | enum `student/support/tickets/route.ts:33-34`; `support/tickets/route.ts:18-19` |
| `referral:view` | `referrer.finance.read_own` (referrer finance); auth-only (own referrals via RLS) | landlord/agent/student referrals | `GET /api/v1/landlord/referrals`; `GET /api/v1/agent/referrals`; `GET /api/v1/referrer/finance/overview`; `GET /api/v1/referrer/profile` | app / auth-only | RLS scopes to own referrals | mapped | route `landlord/referrals/route.ts:19`; `agent/referrals/route.ts:16`; `referrer/finance/overview/route.ts:11`; `referrer/profile/route.ts:31` |
| `inspection:record` | — | none found | **no dedicated endpoint** (same as `verification:record_inspection`) | — | — | no-backend | `inspection_report` is only an evidence-type enum |

---

## 7. Role catalogue discrepancies

> **Limitation (read first):** this section is based on **static inspection of migration files and the bootstrap seed** in the inspection worktree. **Deployed/live database state was NOT verified** — no SQL was run against a TEST or PROD database. Findings reflect what the migration files and `supabase/bootstrap/reference_data.sql` would establish if applied in order. Idempotent `ON CONFLICT DO NOTHING` semantics mean later migrations can supersede earlier ones, but no migration renames `support_admin` or inserts a `manager`/`support_staff` row (verified by full grep of `supabase/`).

### 7.1 Role presence matrix

Sources checked: (1) frontend `UserRole` union `src/lib/types/index.ts:15-27`; (2) `ADMIN_ROLES` `types/index.ts:53-62`; (3) `ROLE_ACTIONS` keys `permissions.ts:201-214`; (4) `roleNavGroups` cases `permissions.ts:319-469`; (5) `homeRouteForRole` `permissions.ts:242-268`; (6) bootstrap `INSERT INTO roles` `reference_data.sql`; (7) `0001_identity_and_roles.sql` (creates table only, no rows); (8) `0010` grants LHS; (9) bootstrap `role_permissions` `r.name` clauses; (10) `requireRole(...)` call sites in `src/app/api`; (11) role literals in `CREATE POLICY`/function bodies; (12) aliasing code.

| Role | FE `UserRole` | DB bootstrap row | DB grants (0010+boot) | `requireRole` call sites | Aliased in FE? |
|---|---|---|---|---|---|
| `student` | ✓ | ✓ `reference_data.sql:34` | ✓ | — | — |
| `landlord` | ✓ | ✓ `:35` | ✓ | — | — |
| `agent` | ✓ | ✓ `:36` | ✓ | — | — |
| `manager` | ✓ | **✗ absent** | **✗ absent** | ✗ | **✓ `auth-service.ts:135`** (`property_manager`→`manager`) |
| `verification_officer` | ✓ | ✓ `:39` | ✓ | — | — |
| `support_staff` | ✓ | **✗ absent** | **✗ absent** | ✗ | **✓ `auth-service.ts:134`** (`support_admin`→`support_staff`) |
| `support_supervisor` | ✓ | ✓ `:405` | ✗ (no grants found) | — | — |
| `finance_admin` | ✓ | ✓ `:40` | ✓ | — | — |
| `operations_admin` | ✓ | ✓ `:38` | ✓ | — | — |
| `risk_admin` | ✓ | ✓ `:41` | ✓ | — | — |
| `root_admin` | ✓ | ✓ `:43` | ✗ (grants via `root_admin` `role_permissions` block) | ✓ `admin/users/[id]/status/route.ts:51,54` | — |
| `super_admin` | ✓ | ✓ `:42` | ✓ | — | — |
| **`support_admin`** (DB-only) | **✗ not in `UserRole`** | ✓ `:37` | ✓ `0010:75-77`; `reference_data.sql:256,612` | — | aliased to `support_staff` |
| **`service_worker`** (DB-only) | **✗ not in `UserRole`** | ✓ `:756-763`; `0075:92` | ✓ `reference_data.sql:800` | — | non-human background-worker role |

### 7.2 Discrepancy D1 — `support_staff` (frontend) vs `support_admin` (database)
- The database catalogue, all grants (`0010:75-77`), all `role_permissions` blocks (`reference_data.sql:256,612`), and all RLS/policy references (`0055_phase11_security_fix.sql:52`; `0080_refunds_immutability_and_auth_helpers.sql:170`) use **`support_admin`**.
- The frontend `UserRole` union (`types/index.ts:21`), `ADMIN_ROLES` (`:55`), `ROLE_ACTIONS` (`permissions.ts:207`), `roleNavGroups` (`:410`), and `homeRouteForRole` (`:252`) use **`support_staff`**.
- **The ONLY code that bridges them** is `src/lib/supabase/auth-service.ts:134`: `matchedRole === "support_admin" ? "support_staff" : matchedRole`. The DB stores `support_admin`; the session resolver aliases it to `support_staff` for the frontend.
- **Consequence for the mapping:** a backend guard that calls `requireRole("support_staff")` or `has_role(p_user, "support_staff")` would **always return false** — the SQL `has_role` helper matches `r.name = p_role` literally (`0012:59`). Verified: `requireRole` has **zero** call sites in `src/app/api` (only `requireRole` is defined at `authorization.ts:249`, never called), and the only direct `has_role` RPC call passes `"root_admin"` (`admin/users/[id]/status/route.ts:51,54`). So this discrepancy is currently **latent** — no guard actually passes the wrong string. It becomes a bug if any future guard uses the frontend literal.
- **Decision deferred (per Chief Engineer instruction):** this document does **not** decide that `support_staff` equals `support_admin`. Recorded as open issue O2 (§10).

### 7.3 Discrepancy D2 — `manager` (frontend) has no database role row
- No `INSERT INTO public.roles` with `name='manager'` exists in `reference_data.sql` or any migration. No `r.name = 'manager'` or `name = 'manager'` clause appears in any policy or function body (verified by full scan of role-name literals: the DB knows `student, landlord, agent, service_worker, support_supervisor, support_admin, finance_admin, risk_admin, operations_admin, verification_officer, root_admin, super_admin` — `manager` is absent).
- `manager` appears **only as a substring** of the `agent_assignment_scope` enum values `listing_agent` / `property_manager` / `full_authorized_manager` (defined `0005_agent_assignments.sql:21`), which is a **capability scope on the `agent` role**, not a standalone role.
- `auth-service.ts:135` aliases `property_manager` → `manager` for the frontend. The comment at `auth-service.ts:106-108` states: *"The TS UserRole type uses 'manager' (no property_manager role exists in the catalogue)."*
- `0061_phase1_identity_authz_repairs.sql:34,85`: the `assign_role` RPC's allowed-request list is `(student, landlord, agent, property_manager)` — note `property_manager`, **not** `manager`, confirming the DB-side concept is the assignment scope.
- **Consequence for the mapping:** a user with frontend role `manager` has **no `roles` row** under that name, so `has_permission()` (which resolves via `user_roles` → `role_permissions`) would return false for any role-granted permission unless the user also holds another active role. In practice, "manager" capability is modeled as an `agent` role + a `property_manager`/`full_authorized_manager` assignment scope, enforced via `requireActiveAssignment(propertyId, minScope)` (`authorization.ts:213-244`), **not** via `requirePermission`. See the `property:edit_assigned` and `room:*` (agent) rows in §6.3.
- **Decision deferred:** this document does **not** decide that `manager` is obsolete or should be seeded. Recorded as open issue O3 (§10).

### 7.4 Discrepancy D3 — `support_supervisor` has a DB role row but no grants
- `support_supervisor` has a DB role row (`reference_data.sql:405`) and is in `ADMIN_ROLES` (`types/index.ts:56`), `ROLE_ACTIONS` (aliased to `SUPPORT_STAFF_ACTIONS`, `permissions.ts:210`), `roleNavGroups` (`:411`), and `homeRouteForRole` (`:253`).
- **No `role_permissions` grants** were found for `support_supervisor` in `0010` or the bootstrap `role_permissions` blocks. A user holding only `support_supervisor` would receive **no role-granted permissions** via `has_permission()` (unless explicitly granted via `user_permissions`).
- This is recorded as open issue O4 (§10); not fixed here.

### 7.5 Discrepancy D4 — DB-only roles not in `UserRole`
- `support_admin` — DB role row + grants; not in `UserRole`; aliased to `support_staff` (D1).
- `service_worker` — DB role row (`reference_data.sql:756-763`; `0075:92`, with a matching Postgres `NOLOGIN` role at `0075:44`) + grants; used in `0104_security_events_table.sql:90,193`, `0105_audit_logs_defense_in_depth.sql:32,65,67,69,103,107`, `0107_phase6_fixups.sql:144`; **not in `UserRole`** (non-human background-worker role; correctly excluded).
- `property_manager`, `full_authorized_manager`, `listing_agent` are **not** `roles.name` values — they are `agent_assignment_scope` enum values (D2).

---

## 8. Ownership, assignment and verification conditions

These conditions are **layered on top of** permission codes. A route may pass the permission check and still deny (404 for concealment, or 403/409 for state) based on these axes. Each is recorded in the §6 mapping rows; this section consolidates them.

### 8.1 Ownership (`owns_property`)
- SQL: `0012_authorization_helpers.sql:128-139` — `exists (select 1 from property_ownerships where landlord_user_id = p_user and property_id = p_property_id)`.
- Route helper: `requirePropertyOwnership(propertyId)` (`authorization.ts:167-182`) → 404 (concealment) if not owned.
- Used by: `property:edit_own`, `room:*` (landlord), `verification:submit` (combined with permission), `admin:manage_staff` assign path.

### 8.2 Active assignment + scope (`has_active_assignment` + scope rank)
- SQL: `0012:143-158` — `status='approved' AND starts_at <= current_date AND (expires_at IS NULL OR expires_at >= current_date)`.
- Scope hierarchy: `listing_agent (1) < property_manager (2) < full_authorized_manager (3)` (`authorization.ts:211,237`).
- Route helper: `requireActiveAssignment(propertyId, minScope?)` (`authorization.ts:213-244`) → 403 if no assignment; 403 if scope rank < minScope.
- Used by: `property:edit_assigned` (minScope `listing_agent`), `room:*` (agent; unit mutation requires scope ≥ `property_manager`), `availability` reads.
- `can_manage_property()` (`0012:161-170`) = `owns_property OR has_active_assignment` — used by `requirePropertyManagement` (`authorization.ts:188-201`).

### 8.3 Verification status
- SQL: `is_verified(p_user, p_type)` (`0012:113-125`) — role-specific profile `verification_status = 'approved'`.
- Used as a **gate** (not a permission code): `payout:configure_account` reads `landlord_profiles.payouts_enabled, verification_status` (`landlord/finance/payouts/route.ts:39-46`); if disabled, 401 with a message naming the current verification status.
- `PAYOUTS_ENABLED` env flag is checked in crons (`api/cron/process-agent-commissions/route.ts:26-30`; `api/cron/security-drift/route.ts:101-103`) and surfaced in `admin/system-health/route.ts:116`.

### 8.4 Resource state
- `booking:cancel`: only `pending_payment`/`payment_processing` (`student/bookings/[id]/cancel/route.ts:4-5`); RPC `cancel_booking` re-verifies.
- `verification:submit`: `status==='draft'` required (`landlord/properties/[propertyId]/submit/route.ts:43`).
- `verification:approve`/`reject`: `status==='under_review'` required (GAP-F3; `approve/route.ts:34`; `reject/route.ts:37-42`) — a `pending` case must first be moved via start-review.
- `payout:approve`/`reject`: `not pending` → 409.
- `finance:refund:approve`/`reject`: `not pending` → 409; `not found` → 404.
- `support:reply_as_staff`: ticket `closed` → 409 "reopen first".

### 8.5 MFA (defense-in-depth for root_admin)
- SQL: `has_verified_mfa(p_user)` (migration 0072) — checks `auth.mfa_factors` for verified factors (enrollment, not current-session AAL2).
- Route helper: `requireMfa()` (`authorization.ts:278-288`); `requireMfaForRootAdminTarget(roleName)` (`:296-305`) — calls `requireMfa()` only when target role is `root_admin`.
- Used by: `admin:manage_roles` assign path (`admin/users/[id]/roles/route.ts:151`). The `assign_role` RPC **also** enforces MFA at the DB layer (`route.ts:184`) — defense-in-depth.

### 8.6 Separation of duties (maker-checker)
- `payout:approve`/`reject`: `approve_payout_request`/`reject_payout_request` RPCs raise "Cannot approve/reject your own" → 401.
- `finance:refund:approve`/`reject`: `approve_refund_request`/`reject_refund_request` RPCs raise "Cannot approve/reject your own" → 401.
- `verification:approve`/`reject`: self-review prohibition (`entity_user_id === profileId` → 401).
- `admin:manage_users` (status change): self-suspension prohibition (`target === profileId` → 400); privilege-escalation backstop (`assertCanManageTargetUser`: non-root_admin cannot touch root_admin → 403).
- `admin:manage_roles` (revoke): **last-active-root_admin break-glass** protection (`revoke_role` RPC → "last active root_admin" error).

### 8.7 Explicit grant/deny (`user_permissions`)
- `has_permission()` evaluates `user_permissions` rows (deny > grant > role) **before** role grants (`0012:84-96`).
- This axis is **invisible to `/me/permissions`** (§5 divergence) and to the frontend. It is enforced solely at the DB/RPC layer.
- No API route currently surfaces explicit grant/deny state to the user; admin management of `user_permissions` is via the read-only `admin/permissions` and `admin/roles/[roleId]/permissions` routes (no mutation endpoint — deliberately, per `roles/[roleId]/permissions/route.ts:5-7`).

### 8.8 Required audit logging (fail-loud)
- `verification:approve`/`reject`: `log_audit_event` result checked; failure aborts (`approve/route.ts:69-76`; `reject/route.ts:66-67`).
- `admin:manage_users` (status change): `log_audit_event` result checked (`status/route.ts:119-126`).
- This is an **operational** condition (not authorization per se), but it means these operations cannot succeed silently if audit is broken — relevant to understanding the full enforcement path.

---

## 9. Unmapped and legacy actions

### 9.1 Actions with NO backend route (12)
These `Action` values are granted to one or more roles in `ROLE_ACTIONS` but have **no corresponding API route or server action** — the operation is unimplemented at the backend. The frontend `can()` would return true, but there is nothing to call.

| Action | Granted to | Why no backend |
|---|---|---|
| `property:delete` | landlord | no DELETE route on `landlord/properties/[propertyId]`; no server action |
| `floor:manage` | landlord, manager | no `/floor` route anywhere |
| `availability:manage` | landlord, manager | only read-only availability page; no mutation endpoint |
| `verification:assign` | verification_officer | no assign endpoint for verification cases |
| `verification:escalate` | verification_officer, super_admin | no escalate endpoint |
| `verification:record_inspection` | verification_officer, manager | no inspection-recording endpoint (only document upload) |
| `support:manage_kb` | support_staff | no `/kb` route |
| `payout:reverse` | finance_admin | no `/reverse` route on admin payouts |
| `admin:manage_integrations` | super_admin | no `/integrations` route |
| `admin:view_reports` | super_admin | no `/reports` route |
| `admin:manage_universities` | super_admin | only public GET; no admin mutation |
| `admin:manage_facilities` | super_admin | only per-property facility tags; no admin mutation |
| `admin:manage_commissions` | super_admin | only GET list (reuses `finance.commissions.approve`); no approve/manage mutation |
| `admin:manage_notifications` | super_admin | only student/landlord notification routes; no admin mutation |
| `enquiry:manage` | agent | no dedicated endpoint (enquiries = support tickets) |
| `inspection:record` | manager | no dedicated endpoint (same as `verification:record_inspection`) |

(Count is 16 rows; some Actions like `admin:manage_commissions` have a partial read path but no mutation — counted as `no-backend` for the management action.)


### 9.1b Orphan Action — in the union but granted to no role

`finance:view_assigned` is a member of the `Action` union (`src/lib/auth/permissions.ts:64`) but is **not present in any `ROLE_ACTIONS` array** (verified: it appears only at its union definition, never in `LANDLORD_ACTIONS`, `MANAGER_ACTIONS`, `AGENT_ACTIONS`, `STUDENT_ACTIONS`, `VERIFICATION_OFFICER_ACTIONS`, `SUPPORT_STAFF_ACTIONS`, `FINANCE_ADMIN_ACTIONS`, or `SUPER_ADMIN_ACTIONS`). Therefore `can(role, "finance:view_assigned")` returns false for **every** role. The §6.7 mapping row records its *intended* backend correspondence (`agent.commissions.read_own`) for completeness, but as defined today this Action is unreachable from the UI. Recorded as open issue O9.

### 9.2 Actions where the frontend `can()` model is bypassed (legacy role-label gating)
`can(role, action)` has **zero UI call sites**. Actual UI gating uses ~30 inline role-label checks. Authorization-relevant sites (not pure layout):

| Site | Condition | What it gates |
|---|---|---|
| `src/components/public/saved-button.tsx:46,70` | `session.role !== "student"` | save blocked for non-students |
| `src/app/(public)/properties/[slug]/property-detail-page.tsx:453,487,508,528` | `session.role !== "student"` / `isStudent` | booking affordance |
| `src/app/(public)/rooms/[id]/room-detail-page.tsx:112,118,332,361` | `isStudent` | "Book" button disabled; alt CTA for non-students |
| `src/components/shared/messaging-page.tsx:194,322,338,501-503` | `role === "student"/"landlord"/"agent"` | composer visibility, property picker, sender attribution |
| `src/components/shared/role-shell.tsx:149-152` | `ADMIN_ROLES.includes(role)` (both shell + session) | admin cross-preview (authorization decision deferred to RLS) |

These are **UX** checks; the backend re-checks every one. They are recorded here for completeness and as the substrate for any future `can()` adoption (recommendation R3, §11 — **not actioned here**).

### 9.3 Legacy `AuditLogAction` (separate vocabulary, not mapped)
`src/lib/types/index.ts` contains an `AuditLogAction` string union used for audit-log display/filtering. It is a **fifth vocabulary** (audit-event names), not a permission model, and is not mapped in this document. Mentioned only to prevent confusion with the four permission vocabularies in §3.

---

## 10. Open architecture decisions

These are **unresolved** and require Chief Engineer decision. This document records them; it does not decide them.

| ID | Open issue | Evidence | Impact if unresolved |
|---|---|---|---|
| O1 | `/me/permissions` diverges from `has_permission()` (returns role-granted only; misses explicit grant/deny + account status) | §5 | Latent (no frontend consumer today); becomes a real over-/under-show if a future feature consumes it |
| O2 | `support_staff` (frontend) vs `support_admin` (DB) — no decision that they are equal | §7.2 | Any future `requireRole("support_staff")` or `has_role("support_staff")` would always return false; currently latent |
| O3 | `manager` has no DB role row — no decision that it is obsolete or should be seeded | §7.3 | `has_permission` returns false for role-granted codes for a `manager`-only user; manager capability modeled via assignment scope instead |
| O4 | `support_supervisor` has a DB role row but no `role_permissions` grants found | §7.4 | A `support_supervisor`-only user gets no role-granted permissions |
| O5 | 12 `Action` values have no backend route (§9.1) — are they forward-looking, deprecated, or gaps to fill? | §9.1 | `can()` returns true for unreachable operations |
| O6 | 117 catalogue codes have no found `has_permission()` RLS evidence and are not app-enforced (§5) — reserved, RLS-enforced via a path the parser missed, or abandoned? | §5 | Cannot classify without deeper RLS audit or live-DB inspection |
| O7 | 3-code delta between the 194-code Phase-10 catalogue note and the 197 codes the parser finds | §5 | Catalogue completeness needs reconciliation against deployed DB |
| O8 | No typed TS backend permission-code catalogue — `requirePermission(string)` is untyped | `authorization.ts:99` | Typos fail closed at runtime, not compile time |
| O9 | `finance:view_assigned` is in the `Action` union but granted to no role in any `ROLE_ACTIONS` array | `permissions.ts:64` (union only) | `can()` returns false for every role; the Action is unreachable from the UI |

---

## 11. Recommendations (require separate approval)

Each recommendation is **explicitly out of scope for API-4-3** and is recorded for the Chief Engineer to approve (or reject) in a future phase. None is implemented by this document.

- **R1 — Typed backend permission-code union (future hardening, API-2 territory).** Generate a TypeScript `PermissionCode` union from the `permissions` table (or a checked-in mirror) so `requirePermission(code: PermissionCode)` is compile-time checked. *Does not change runtime behaviour; eliminates the typo class of bugs (O8).* Requires a codegen/sync step approved separately.
- **R2 — Align `/me/permissions` with effective authorization (contract change, separate phase).** Either (a) return effective permissions via a new SECURITY DEFINER RPC that evaluates `has_permission` for the catalogue, or (b) document the divergence prominently and keep the endpoint as-is. *Resolves O1; changes the response contract — must be approved as a breaking change.*
- **R3 — Adopt `can()` in the UI, OR formally deprecate the `Action` model (frontend decision, separate phase).** Today `can()` is dead and UI uses role-label checks. Either wire `can()` consistently (improves consistency, enables per-Action gating) or deprecate `Action`/`ManagerPermission`/`PermissionGroup` and document the role-label pattern as canonical. *Resolves the §9.2 split; a frontend behaviour change — not actioned here.*
- **R4 — Resolve the role-name discrepancies (D1, D2, D4) at the source of truth.** Decide whether `support_staff`/`support_admin` should be unified (and where), whether `manager` should be seeded or removed, and whether `support_supervisor` should receive grants. *Resolves O2/O3/O4; touches `UserRole`, the DB catalogue, and `auth-service.ts` aliasing — must be approved as a coordinated change.*
- **R5 — Triage the 12 no-backend Actions (O5).** For each, decide: implement the route, remove the Action from `ROLE_ACTIONS`, or mark it explicitly as forward-looking. *Resolves O5; a product/scoping decision.*
- **R6 — Audit the 117 no-evidence catalogue codes (O6) against deployed DB or deeper RLS inspection.** Classify each as RLS-enforced, reserved, or abandoned. *Resolves O6; requires TEST-environment DB access (out of scope for this read-only doc task).*
- **R7 — Reconcile the 194-vs-197 catalogue count (O7)** against the deployed `permissions` table. *Resolves O7; requires TEST-environment DB access.*

---

## Appendix A — Reproducible permission-set arithmetic

> Generated by `scripts/api43_set_arithmetic.py` and `scripts/api43_gen_tables.py` against inspection base `c3dbbc2`. Re-running these scripts reproduces the figures below.

<!-- BEGIN ARITHMETIC -->
### Set membership (distinct permission codes)

| Set | Definition | Count |
|---|---|---|
| **API** | distinct codes passed to `requirePermission`/`requirePermissionAnyOf` in `src/app/api` | **69** |
| **MIG** | distinct codes granted to a role in `supabase/migrations/0010_seed_roles_permissions.sql` | 55 |
| **BOOT** | distinct codes granted via `INSERT INTO role_permissions` in `supabase/bootstrap/reference_data.sql` | 139 |
| **CATALOGUE** | distinct codes inserted into `public.permissions` across all of `supabase/` | 197 |
| **grants = MIG ∪ BOOT** | codes granted to ≥1 role anywhere | 188 |

### Intersections, unions and gaps

| Quantity | Value |
|---|---|
| \|MIG ∩ BOOT\| (codes granted in BOTH) | 6 |
| \|API ∩ MIG\| | 27 |
| \|API ∩ BOOT\| | 47 |
| \|API ∩ grants\| (API codes that ARE granted somewhere) | 69 |
| \|API \ grants\| (API codes granted NOWHERE — dead-enforced) | **0** |
| \|grants \ CATALOGUE\| (granted but not in catalogue — should be 0) | 0 |
| \|CATALOGUE \ API\| (catalogue codes NOT app-enforced via `requirePermission`) | 128 |
&nbsp;&nbsp;of which with `has_permission()` evidence in RLS/policies | 11 |
&nbsp;&nbsp;of which with NO found `has_permission()` evidence (unverified) | 117 |

> The prior discovery report stated “64 distinct API codes; 55 in MIG + 37 in BOOT → all 64 granted.” That framing was wrong on two counts: (1) the API set is **69**, not 64 (a per-line scan missed 5 codes that appear in multi-line `requirePermissionAnyOf(...)` calls); (2) MIG and BOOT are **not disjoint** — only **6** codes are granted in both, and the union is **188**, not 55+37. All 69 API codes are granted somewhere; there are **0** dead-enforced codes.
<!-- END ARITHMETIC -->

## Appendix B — Backend permission catalogue (197 codes)

> Generated by `scripts/api43_gen_tables.py`. "App-enforced" = appears in a `requirePermission*` call site. "RLS/`has_permission` evidence" = appears as a `has_permission('code')` argument inside a `CREATE POLICY` or `CREATE FUNCTION` block in `supabase/migrations/`. "Classification": `application-enforced` (app only), `database-enforced (RLS/RPC)` (RLS only), `both`, or `unresolved` (neither found — see O6).

<!-- BEGIN CATALOGUE -->
### Backend permission catalogue (197 codes)

> The reproducible parser finds **197** distinct codes inserted into `public.permissions` across `supabase/` (bootstrap + migrations). The Phase-10 catalogue note cited 194; the 3-code delta is under investigation and flagged as an open question (see §10). The table below lists the 197 codes found.

| # | Code | Category | Granted to role(s) | App-enforced? | RLS/`has_permission` evidence | Classification |
|---|---|---|---|---|---|---|
| 1 | `admin.administrators.manage` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 2 | `admin.analytics.read_all` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 3 | `admin.audit.read` | admin | service_worker, super_admin | yes | _(none found)_ | application-enforced |
| 4 | `admin.compliance.manage` | _(uncategorized) | operations_admin, root_admin, super_admin | no | `supabase/migrations/0110_run_retention_authz.sql:45` | database-enforced (RLS/RPC) |
| 5 | `admin.compliance.read` | _(uncategorized) | operations_admin, risk_admin, root_admin, super_admin, support_supervisor | no | `supabase/migrations/0106_retention_framework.sql:148`; `supabase/migrations/0106_retention_framework.sql:159` | database-enforced (RLS/RPC) |
| 6 | `admin.finance.configuration.manage` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 7 | `admin.finance.operations.authorize` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 8 | `admin.finance.read_all` | admin | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 9 | `admin.permissions.manage` | admin | root_admin, super_admin | no | `supabase/migrations/0083_user_permissions_hardening.sql:109` | database-enforced (RLS/RPC) |
| 10 | `admin.platform.features.manage` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 11 | `admin.platform.policies.manage` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 12 | `admin.platform.settings.manage` | admin | super_admin | yes | _(none found)_ | application-enforced |
| 13 | `admin.properties.manage_all` | admin | root_admin, super_admin | yes | _(none found)_ | application-enforced |
| 14 | `admin.reports.read_all` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 15 | `admin.reviews.moderate` | admin | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 16 | `admin.roles.assign` | admin | super_admin | yes | _(none found)_ | application-enforced |
| 17 | `admin.roles.assign_root` | admin | root_admin | yes | _(none found)_ | application-enforced |
| 18 | `admin.roles.revoke` | admin | super_admin | yes | _(none found)_ | application-enforced |
| 19 | `admin.roles.revoke_root` | admin | root_admin | yes | _(none found)_ | application-enforced |
| 20 | `admin.security.read` | _(uncategorized) | operations_admin, risk_admin, root_admin, super_admin, support_supervisor | no | `supabase/migrations/0104_security_events_table.sql:158`; `supabase/migrations/0104_security_events_table.sql:258` | database-enforced (RLS/RPC) |
| 21 | `admin.system.configuration.manage` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 22 | `admin.system.health.read` | admin | root_admin, super_admin | yes | _(none found)_ | application-enforced |
| 23 | `admin.system.logs.read` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 24 | `admin.units.manage_all` | admin | root_admin, super_admin | no | _(none found)_ | unresolved |
| 25 | `admin.users.manage` | admin | super_admin | yes | _(none found)_ | application-enforced |
| 26 | `admin.users.read_all` | admin | super_admin | yes | _(none found)_ | application-enforced |
| 27 | `agent.assignments.read_own` | agent | agent | yes | _(none found)_ | application-enforced |
| 28 | `agent.bookings.coordinate_assigned` | agent | agent | no | _(none found)_ | unresolved |
| 29 | `agent.bookings.read_assigned` | agent | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 30 | `agent.commissions.read_own` | agent | agent | yes | _(none found)_ | application-enforced |
| 31 | `agent.messaging.read` | agent | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 32 | `agent.messaging.send` | agent | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 33 | `agent.notifications.read_own` | agent | agent | no | _(none found)_ | unresolved |
| 34 | `agent.payouts.read_own` | agent | agent | yes | _(none found)_ | application-enforced |
| 35 | `agent.properties.read_assigned` | agent | agent | yes | _(none found)_ | application-enforced |
| 36 | `agent.properties.submit` | agent | agent | no | _(none found)_ | unresolved |
| 37 | `agent.properties.update_assigned` | agent | agent | no | _(none found)_ | unresolved |
| 38 | `agent.referrals.read_own` | agent | agent | no | _(none found)_ | unresolved |
| 39 | `agent.referrals.share` | agent | agent | no | _(none found)_ | unresolved |
| 40 | `agent.students.read_relevant` | agent | agent | no | _(none found)_ | unresolved |
| 41 | `agent.support.create` | agent | agent | no | _(none found)_ | unresolved |
| 42 | `agent.units.manage_assigned` | agent | agent | no | _(none found)_ | unresolved |
| 43 | `agent.units.read_assigned` | agent | agent | no | _(none found)_ | unresolved |
| 44 | `agent.verification.read_own` | agent | agent | no | _(none found)_ | unresolved |
| 45 | `agent.verification.submit` | agent | agent | no | _(none found)_ | unresolved |
| 46 | `faqs.read_public` | marketplace | agent, landlord, student | no | _(none found)_ | unresolved |
| 47 | `finance.commissions.approve` | finance | finance_admin | yes | _(none found)_ | application-enforced |
| 48 | `finance.commissions.read` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 49 | `finance.commissions.review` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 50 | `finance.dashboard.read` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 51 | `finance.ledger.read` | finance | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 52 | `finance.payout.review` | finance | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 53 | `finance.payouts.approve` | finance | finance_admin | no | _(none found)_ | unresolved |
| 54 | `finance.payouts.prepare` | finance | finance_admin | no | _(none found)_ | unresolved |
| 55 | `finance.payouts.read` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 56 | `finance.reconciliation.read` | finance | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 57 | `finance.refunds.approve` | finance | finance_admin | yes | _(none found)_ | application-enforced |
| 58 | `finance.refunds.initiate` | finance | finance_admin | no | _(none found)_ | unresolved |
| 59 | `finance.refunds.read` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 60 | `finance.refunds.review` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 61 | `finance.reports.export` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 62 | `finance.reports.read` | finance | finance_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 63 | `finance.settings.manage_authorized` | finance | finance_admin | no | _(none found)_ | unresolved |
| 64 | `finance.transactions.read` | finance | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 65 | `finance.transactions.reconcile` | finance | finance_admin | yes | _(none found)_ | application-enforced |
| 66 | `landlord.agents.authorize` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 67 | `landlord.agents.invite` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 68 | `landlord.agents.read_assigned` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 69 | `landlord.agents.revoke` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 70 | `landlord.bookings.checkin` | landlord | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 71 | `landlord.bookings.checkout` | landlord | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 72 | `landlord.bookings.manage_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 73 | `landlord.bookings.read_managed` | landlord | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 74 | `landlord.finance.payout.request` | landlord | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 75 | `landlord.finance.read_own` | landlord | finance_admin, landlord, super_admin | yes | _(none found)_ | application-enforced |
| 76 | `landlord.messaging.read` | landlord | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 77 | `landlord.messaging.send` | landlord | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 78 | `landlord.notifications.read_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 79 | `landlord.occupancy.manage_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 80 | `landlord.payouts.read_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 81 | `landlord.pricing.manage_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 82 | `landlord.properties.archive_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 83 | `landlord.properties.create` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 84 | `landlord.properties.read_own` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 85 | `landlord.properties.submit_verification` | landlord | landlord | yes | _(none found)_ | application-enforced |
| 86 | `landlord.properties.update_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 87 | `landlord.reviews.read_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 88 | `landlord.reviews.respond` | landlord | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 89 | `landlord.support.create` | landlord | landlord | no | _(none found)_ | unresolved |
| 90 | `landlord.units.create_own` | landlord | landlord | no | `supabase/migrations/0023_fix_rls_self_profile_id.sql:164`; `supabase/migrations/0013b_location_property_rls.sql:102`; … | database-enforced (RLS/RPC) |
| 91 | `landlord.units.manage_availability` | landlord | landlord | no | _(none found)_ | unresolved |
| 92 | `landlord.units.read_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 93 | `landlord.units.update_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 94 | `landlord.verification.read_own` | landlord | landlord | no | _(none found)_ | unresolved |
| 95 | `landlord.verification.submit` | landlord | landlord | no | _(none found)_ | unresolved |
| 96 | `locations.read_public` | marketplace | landlord, student | no | _(none found)_ | unresolved |
| 97 | `operations.analytics.read` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 98 | `operations.bookings.investigate` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 99 | `operations.bookings.read_all` | operations | operations_admin, root_admin, super_admin | yes | _(none found)_ | application-enforced |
| 100 | `operations.properties.moderate` | operations | operations_admin | no | `supabase/migrations/0023_fix_rls_self_profile_id.sql:83`; `supabase/migrations/0023_fix_rls_self_profile_id.sql:84`; … | database-enforced (RLS/RPC) |
| 101 | `operations.properties.read_all` | operations | operations_admin, super_admin | yes | _(none found)_ | application-enforced |
| 102 | `operations.properties.suspend` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 103 | `operations.reports.read` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 104 | `operations.support.escalate` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 105 | `operations.units.read_all` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 106 | `operations.users.flag` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 107 | `operations.users.read_basic` | operations | operations_admin | no | _(none found)_ | unresolved |
| 108 | `operations.users.suspend_authorized` | operations | operations_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 109 | `pricing.read_public` | marketplace | student | no | _(none found)_ | unresolved |
| 110 | `profile.read_own` | identity | agent, landlord, student | no | _(none found)_ | unresolved |
| 111 | `profile.update_own` | identity | agent, landlord, student | no | _(none found)_ | unresolved |
| 112 | `properties.read_public` | marketplace | agent, landlord, student | no | _(none found)_ | unresolved |
| 113 | `referrer.finance.payout.request` | identity | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 114 | `referrer.finance.read_own` | identity | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 115 | `reviews.read_public` | marketplace | student | no | _(none found)_ | unresolved |
| 116 | `risk.bank_changes.review` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 117 | `risk.bookings.investigate` | risk | risk_admin | no | _(none found)_ | unresolved |
| 118 | `risk.cases.create` | risk | risk_admin | no | _(none found)_ | unresolved |
| 119 | `risk.cases.escalate` | risk | risk_admin | no | _(none found)_ | unresolved |
| 120 | `risk.cases.update` | risk | risk_admin | no | _(none found)_ | unresolved |
| 121 | `risk.flags.investigate` | risk | finance_admin, risk_admin, super_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 122 | `risk.flags.manage_all` | risk | finance_admin, risk_admin, super_admin, support_supervisor | no | `supabase/migrations/0057_phase12_risk_administration.sql:210`; `supabase/migrations/0057_phase12_risk_administration.sql:313`; … | database-enforced (RLS/RPC) |
| 123 | `risk.flags.read` | risk | finance_admin, risk_admin, super_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 124 | `risk.flags.resolve` | risk | finance_admin, risk_admin, super_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 125 | `risk.payments.investigate` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 126 | `risk.properties.investigate` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 127 | `risk.referrals.investigate` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 128 | `risk.reports.read` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 129 | `risk.users.flag` | risk | risk_admin | no | _(none found)_ | unresolved |
| 130 | `risk.users.read_flagged` | risk | risk_admin, root_admin, super_admin | no | _(none found)_ | unresolved |
| 131 | `risk.users.restrict_authorized` | risk | risk_admin | no | _(none found)_ | unresolved |
| 132 | `student.bookings.cancel_own` | student | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 133 | `student.bookings.create` | student | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 134 | `student.bookings.read_own` | student | agent, landlord, student | yes | _(none found)_ | application-enforced |
| 135 | `student.favourites.manage_own` | student | student | no | _(none found)_ | unresolved |
| 136 | `student.messaging.read` | student | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 137 | `student.messaging.send` | student | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 138 | `student.notifications.read_own` | student | student | yes | _(none found)_ | application-enforced |
| 139 | `student.payments.create` | student | student | no | _(none found)_ | unresolved |
| 140 | `student.payments.read_own` | student | student | no | _(none found)_ | unresolved |
| 141 | `student.referrals.read_own` | student | student | no | _(none found)_ | unresolved |
| 142 | `student.referrals.share` | student | student | no | _(none found)_ | unresolved |
| 143 | `student.refunds.request_own` | student | student | no | _(none found)_ | unresolved |
| 144 | `student.reviews.read` | student | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 145 | `student.reviews.report` | student | student | yes | _(none found)_ | application-enforced |
| 146 | `student.reviews.submit` | student | agent, landlord, operations_admin, student, super_admin | yes | _(none found)_ | application-enforced |
| 147 | `student.reviews.update_own` | student | student | yes | _(none found)_ | application-enforced |
| 148 | `student.verification.read_own` | student | student | no | _(none found)_ | unresolved |
| 149 | `student.verification.resubmit` | student | student | no | _(none found)_ | unresolved |
| 150 | `student.verification.submit` | student | student | no | _(none found)_ | unresolved |
| 151 | `support.bookings.read_relevant` | support | support_admin | no | _(none found)_ | unresolved |
| 152 | `support.messages.create` | support | support_admin | no | _(none found)_ | unresolved |
| 153 | `support.notifications.send_approved` | support | support_admin | no | _(none found)_ | unresolved |
| 154 | `support.payments.read_status` | support | support_admin | no | _(none found)_ | unresolved |
| 155 | `support.refunds.read_status` | support | support_admin | no | _(none found)_ | unresolved |
| 156 | `support.tickets.assign` | support | super_admin, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 157 | `support.tickets.close` | support | super_admin, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 158 | `support.tickets.create` | support | agent, landlord, student, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 159 | `support.tickets.escalate` | support | super_admin, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 160 | `support.tickets.internal_notes` | support | super_admin, support_admin, support_supervisor | no | `supabase/migrations/0055_phase11_security_fix.sql:74`; `supabase/migrations/0054_phase11_support_operations.sql:559` | database-enforced (RLS/RPC) |
| 161 | `support.tickets.manage_all` | support | super_admin, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 162 | `support.tickets.read` | support | agent, landlord, student, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 163 | `support.tickets.resolve` | support | super_admin, support_admin, support_supervisor | yes | _(none found)_ | application-enforced |
| 164 | `support.tickets.update` | support | support_admin | no | _(none found)_ | unresolved |
| 165 | `support.users.read_basic` | support | support_admin, support_supervisor | no | _(none found)_ | unresolved |
| 166 | `support.users.read_status` | support | support_admin | no | _(none found)_ | unresolved |
| 167 | `support.users.search` | support | support_admin | no | _(none found)_ | unresolved |
| 168 | `units.read_public` | marketplace | agent, landlord, student | no | _(none found)_ | unresolved |
| 169 | `universities.read_public` | marketplace | landlord, student | no | _(none found)_ | unresolved |
| 170 | `verification.agents.approve` | verification | verification_officer | no | `supabase/migrations/0013a_identity_catalogue_rls.sql:120`; `supabase/migrations/0023_fix_rls_self_profile_id.sql:7` | database-enforced (RLS/RPC) |
| 171 | `verification.agents.read` | verification | root_admin, super_admin, verification_officer | no | _(none found)_ | unresolved |
| 172 | `verification.agents.reject` | verification | verification_officer | no | _(none found)_ | unresolved |
| 173 | `verification.agents.review` | verification | verification_officer | no | _(none found)_ | unresolved |
| 174 | `verification.decisions.audit` | verification | root_admin, super_admin, verification_officer | no | _(none found)_ | unresolved |
| 175 | `verification.documents.read` | verification | verification_officer | yes | _(none found)_ | application-enforced |
| 176 | `verification.documents.request` | verification | verification_officer | no | _(none found)_ | unresolved |
| 177 | `verification.landlords.approve` | verification | verification_officer | no | `supabase/migrations/0013a_identity_catalogue_rls.sql:106`; `supabase/migrations/0013c_assignment_verification_audit_rls.sql:44`; … | database-enforced (RLS/RPC) |
| 178 | `verification.landlords.read` | verification | root_admin, super_admin, verification_officer | no | _(none found)_ | unresolved |
| 179 | `verification.landlords.reject` | verification | verification_officer | no | _(none found)_ | unresolved |
| 180 | `verification.landlords.review` | verification | verification_officer | no | _(none found)_ | unresolved |
| 181 | `verification.properties.approve` | verification | verification_officer | no | `supabase/migrations/0013c_assignment_verification_audit_rls.sql:45`; `supabase/migrations/0013c_assignment_verification_audit_rls.sql:48`; … | database-enforced (RLS/RPC) |
| 182 | `verification.properties.read` | verification | root_admin, super_admin, verification_officer | no | _(none found)_ | unresolved |
| 183 | `verification.properties.reject` | verification | verification_officer | no | _(none found)_ | unresolved |
| 184 | `verification.properties.review` | verification | verification_officer | no | _(none found)_ | unresolved |
| 185 | `verification.students.approve` | verification | verification_officer | yes | _(none found)_ | application-enforced |
| 186 | `verification.students.read` | verification | verification_officer | yes | _(none found)_ | application-enforced |
| 187 | `verification.students.reject` | verification | verification_officer | no | _(none found)_ | unresolved |
| 188 | `verification.students.review` | verification | verification_officer | yes | _(none found)_ | application-enforced |
| 189 | `worker.commissions.process` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 190 | `worker.config.activate` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 191 | `worker.deletions.process` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 192 | `worker.notifications.process` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 193 | `worker.reconciliation.run` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 194 | `worker.retention.process` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 195 | `worker.risk.scan` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 196 | `worker.saved_searches.process` | worker | _(none)_ | no | _(none found)_ | unresolved |
| 197 | `worker.security.drift_scan` | worker | _(none)_ | no | _(none found)_ | unresolved |
<!-- END CATALOGUE -->

## Appendix C — App-enforced permission codes (69) with call-site evidence

> Generated by `scripts/api43_gen_tables.py`. Each code is enforced by ≥1 `requirePermission`/`requirePermissionAnyOf` call in `src/app/api`.

<!-- BEGIN API-CODES -->
### App-enforced permission codes (69) with call-site evidence

| # | Code | Granted role(s) | `requirePermission` call site(s) |
|---|---|---|---|
| 1 | `admin.audit.read` | service_worker, super_admin | `src/app/api/v1/admin/audit-logs/route.ts:18` |
| 2 | `admin.finance.read_all` | finance_admin, landlord, super_admin | `src/app/api/v1/admin/finance/overview/route.ts:23` |
| 3 | `admin.platform.settings.manage` | super_admin | `src/app/api/v1/admin/config/route.ts:12`; `src/app/api/v1/admin/config/route.ts:116`; `src/app/api/v1/admin/config/versions/[id]/route.ts:15`; … |
| 4 | `admin.properties.manage_all` | root_admin, super_admin | `src/app/api/v1/admin/bookings/route.ts:40`; `src/app/api/v1/admin/properties/route.ts:50` |
| 5 | `admin.reviews.moderate` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/admin/review-reports/route.ts:11`; `src/app/api/v1/admin/review-reports/[id]/resolve/route.ts:21`; `src/app/api/v1/admin/reviews/[id]/route.ts:16`; … |
| 6 | `admin.roles.assign` | super_admin | `src/app/api/v1/admin/users/[id]/roles/route.ts:124` |
| 7 | `admin.roles.assign_root` | root_admin | `src/app/api/v1/admin/users/[id]/roles/route.ts:124` |
| 8 | `admin.roles.revoke` | super_admin | `src/app/api/v1/admin/users/[id]/roles/[roleId]/route.ts:47` |
| 9 | `admin.roles.revoke_root` | root_admin | `src/app/api/v1/admin/users/[id]/roles/[roleId]/route.ts:47` |
| 10 | `admin.system.health.read` | root_admin, super_admin | `src/app/api/v1/admin/system-health/route.ts:29` |
| 11 | `admin.users.manage` | super_admin | `src/app/api/v1/admin/users/[id]/status/route.ts:64` |
| 12 | `admin.users.read_all` | super_admin | `src/app/api/v1/admin/roles/route.ts:22`; `src/app/api/v1/admin/roles/[roleId]/route.ts:31`; `src/app/api/v1/admin/roles/[roleId]/permissions/route.ts:28`; … |
| 13 | `agent.assignments.read_own` | agent | `src/app/api/v1/agent/overview/route.ts:11`; `src/app/api/v1/agent/assignments/route.ts:17` |
| 14 | `agent.bookings.read_assigned` | agent, landlord, student | `src/app/api/v1/agent/bookings/route.ts:29`; `src/app/api/v1/agent/bookings/[id]/route.ts:29` |
| 15 | `agent.commissions.read_own` | agent | `src/app/api/v1/agent/commissions/route.ts:24` |
| 16 | `agent.messaging.read` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/agent/conversations/route.ts:18`; `src/app/api/v1/agent/conversations/[id]/messages/route.ts:16` |
| 17 | `agent.messaging.send` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/agent/conversations/route.ts:38`; `src/app/api/v1/agent/conversations/[id]/messages/route.ts:33` |
| 18 | `agent.payouts.read_own` | agent | `src/app/api/v1/agent/payouts/route.ts:23` |
| 19 | `agent.properties.read_assigned` | agent | `src/app/api/v1/agent/properties/route.ts:20` |
| 20 | `finance.commissions.approve` | finance_admin | `src/app/api/v1/admin/finance/commissions/route.ts:17` |
| 21 | `finance.ledger.read` | finance_admin, landlord, super_admin | `src/app/api/v1/admin/finance/ledger/route.ts:24` |
| 22 | `finance.payout.review` | finance_admin, landlord, super_admin | `src/app/api/v1/admin/finance/payouts/route.ts:30`; `src/app/api/v1/admin/finance/payouts/[id]/reject/route.ts:18`; `src/app/api/v1/admin/finance/payouts/[id]/approve/route.ts:16` |
| 23 | `finance.reconciliation.read` | finance_admin, landlord, super_admin | `src/app/api/v1/admin/finance/reconciliation/route.ts:20`; `src/app/api/v1/admin/finance/payment-exceptions/route.ts:11` |
| 24 | `finance.refunds.approve` | finance_admin | `src/app/api/v1/admin/finance/refunds/route.ts:19`; `src/app/api/v1/admin/finance/refunds/[id]/reject/route.ts:26`; `src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts:32` |
| 25 | `finance.transactions.read` | finance_admin, landlord, super_admin | `src/app/api/v1/admin/finance/transactions/route.ts:25`; `src/app/api/v1/admin/finance/transactions/[id]/route.ts:66` |
| 26 | `finance.transactions.reconcile` | finance_admin | `src/app/api/v1/admin/finance/reconciliation/[id]/resolve/route.ts:47` |
| 27 | `landlord.agents.authorize` | landlord | `src/app/api/v1/landlord/agents/[id]/approve/route.ts:15` |
| 28 | `landlord.agents.invite` | landlord | `src/app/api/v1/landlord/agents/route.ts:59`; `src/app/api/v1/landlord/agents/search/route.ts:18`; `src/app/api/v1/landlord/agents/search/route.ts:31` |
| 29 | `landlord.agents.read_assigned` | landlord | `src/app/api/v1/landlord/agents/route.ts:14` |
| 30 | `landlord.agents.revoke` | landlord | `src/app/api/v1/landlord/agents/[id]/revoke/route.ts:18` |
| 31 | `landlord.bookings.checkin` | agent, landlord, student | `src/app/api/v1/landlord/bookings/[id]/check-in/route.ts:25` |
| 32 | `landlord.bookings.checkout` | agent, landlord, student | `src/app/api/v1/landlord/bookings/[id]/check-out/route.ts:25` |
| 33 | `landlord.bookings.read_managed` | agent, landlord, student | `src/app/api/v1/landlord/bookings/route.ts:27`; `src/app/api/v1/landlord/bookings/[id]/route.ts:26` |
| 34 | `landlord.finance.payout.request` | finance_admin, landlord, super_admin | `src/app/api/v1/landlord/finance/payouts/route.ts:29` |
| 35 | `landlord.finance.read_own` | finance_admin, landlord, super_admin | `src/app/api/v1/landlord/refunds/route.ts:17`; `src/app/api/v1/landlord/finance/ledger/route.ts:13`; `src/app/api/v1/landlord/finance/overview/route.ts:13`; … |
| 36 | `landlord.messaging.read` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/landlord/conversations/route.ts:11`; `src/app/api/v1/landlord/conversations/[id]/messages/route.ts:16` |
| 37 | `landlord.messaging.send` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/landlord/conversations/[id]/messages/route.ts:33` |
| 38 | `landlord.properties.create` | landlord | `src/app/api/v1/landlord/properties/route.ts:52` |
| 39 | `landlord.properties.read_own` | landlord | `src/app/api/v1/landlord/overview/route.ts:11` |
| 40 | `landlord.properties.submit_verification` | landlord | `src/app/api/v1/landlord/properties/[propertyId]/submit/route.ts:27` |
| 41 | `landlord.reviews.respond` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/landlord/reviews/route.ts:11`; `src/app/api/v1/landlord/reviews/[id]/respond/route.ts:18` |
| 42 | `operations.bookings.read_all` | operations_admin, root_admin, super_admin | `src/app/api/v1/admin/bookings/route.ts:40` |
| 43 | `operations.properties.read_all` | operations_admin, super_admin | `src/app/api/v1/admin/operations/overview/route.ts:31`; `src/app/api/v1/admin/properties/route.ts:50` |
| 44 | `referrer.finance.payout.request` | agent, landlord, student | `src/app/api/v1/referrer/finance/payouts/route.ts:35` |
| 45 | `referrer.finance.read_own` | agent, landlord, student | `src/app/api/v1/referrer/finance/ledger/route.ts:11`; `src/app/api/v1/referrer/finance/overview/route.ts:11`; `src/app/api/v1/referrer/finance/payouts/route.ts:15` |
| 46 | `risk.flags.investigate` | finance_admin, risk_admin, super_admin, support_supervisor | `src/app/api/v1/admin/risk/flags/route.ts:66`; `src/app/api/v1/admin/risk/flags/[id]/status/route.ts:22` |
| 47 | `risk.flags.read` | finance_admin, risk_admin, super_admin, support_supervisor | `src/app/api/v1/admin/risk/flags/route.ts:13`; `src/app/api/v1/admin/risk/flags/route.ts:66`; `src/app/api/v1/admin/risk/flags/[id]/route.ts:16`; … |
| 48 | `risk.flags.resolve` | finance_admin, risk_admin, super_admin, support_supervisor | `src/app/api/v1/admin/risk/flags/[id]/status/route.ts:22` |
| 49 | `student.bookings.cancel_own` | agent, landlord, student | `src/app/api/v1/student/bookings/[id]/cancel/route.ts:34` |
| 50 | `student.bookings.create` | agent, landlord, student | `src/app/api/v1/student/payments/[id]/retry/route.ts:19`; `src/app/api/v1/student/bookings/route.ts:153`; `src/app/api/v1/student/bookings/[id]/payment/route.ts:48` |
| 51 | `student.bookings.read_own` | agent, landlord, student | `src/app/api/v1/student/payments/route.ts:25`; `src/app/api/v1/student/bookings/route.ts:46`; `src/app/api/v1/student/bookings/[id]/route.ts:25`; … |
| 52 | `student.messaging.read` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/student/conversations/route.ts:17`; `src/app/api/v1/student/conversations/[id]/messages/route.ts:17`; `src/app/api/v1/student/conversations/[id]/read/route.ts:15` |
| 53 | `student.messaging.send` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/student/conversations/route.ts:111`; `src/app/api/v1/student/conversations/[id]/messages/route.ts:60`; `src/app/api/v1/student/conversations/[id]/attachments/upload-auth/route.ts:64` |
| 54 | `student.notifications.read_own` | student | `src/app/api/v1/student/notifications/route.ts:49`; `src/app/api/v1/student/notifications/[id]/read/route.ts:23`; `src/app/api/v1/student/notifications/read-all/route.ts:15` |
| 55 | `student.reviews.read` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/student/reviews/route.ts:14` |
| 56 | `student.reviews.report` | student | `src/app/api/v1/student/reviews/[id]/report/route.ts:18` |
| 57 | `student.reviews.submit` | agent, landlord, operations_admin, student, super_admin | `src/app/api/v1/student/reviews/route.ts:39`; `src/app/api/v1/student/reviews/eligible/route.ts:11`; `src/app/api/v1/student/reviews/images/upload-auth/route.ts:48` |
| 58 | `student.reviews.update_own` | student | `src/app/api/v1/student/reviews/[id]/route.ts:27` |
| 59 | `support.tickets.assign` | super_admin, support_admin, support_supervisor | `src/app/api/v1/support/tickets/[id]/status/route.ts:24`; `src/app/api/v1/support/tickets/[id]/assign/route.ts:21` |
| 60 | `support.tickets.close` | super_admin, support_admin, support_supervisor | `src/app/api/v1/support/tickets/[id]/status/route.ts:24` |
| 61 | `support.tickets.create` | agent, landlord, student, support_admin, support_supervisor | `src/app/api/v1/landlord/support/tickets/route.ts:52`; `src/app/api/v1/student/support/tickets/route.ts:52`; `src/app/api/v1/agent/support/tickets/route.ts:52` |
| 62 | `support.tickets.escalate` | super_admin, support_admin, support_supervisor | `src/app/api/v1/support/tickets/[id]/status/route.ts:24` |
| 63 | `support.tickets.manage_all` | super_admin, support_admin, support_supervisor | `src/app/api/v1/support/operations/metrics/route.ts:11`; `src/app/api/v1/support/operations/workload/route.ts:11`; `src/app/api/v1/support/operations/queue/route.ts:11` |
| 64 | `support.tickets.read` | agent, landlord, student, support_admin, support_supervisor | `src/app/api/v1/support/tickets/route.ts:53`; `src/app/api/v1/support/tickets/[id]/route.ts:38`; `src/app/api/v1/support/tickets/[id]/messages/route.ts:21`; … |
| 65 | `support.tickets.resolve` | super_admin, support_admin, support_supervisor | `src/app/api/v1/support/tickets/[id]/status/route.ts:24` |
| 66 | `verification.documents.read` | verification_officer | `src/app/api/v1/admin/verification/cases/[id]/documents/[documentId]/route.ts:17` |
| 67 | `verification.students.approve` | verification_officer | `src/app/api/v1/admin/verification/cases/[id]/reject/route.ts:17`; `src/app/api/v1/admin/verification/cases/[id]/start-review/route.ts:62`; `src/app/api/v1/admin/verification/cases/[id]/approve/route.ts:17` |
| 68 | `verification.students.read` | verification_officer | `src/app/api/v1/admin/verification/cases/route.ts:19`; `src/app/api/v1/admin/verification/cases/[id]/route.ts:15` |
| 69 | `verification.students.review` | verification_officer | `src/app/api/v1/admin/verification/cases/[id]/request-correction/route.ts:17` |
<!-- END API-CODES -->

---

## Document control

- **Inspection base:** `c3dbbc2a61bd5f6822b37099581e40daee06f3c0`
- **Authoring worktree:** disposable branch `api-4-3-docs` (removed after commit); original checkout `feature/api-programme-1a-1b-1c` @ `82044bc` (with 881 uncommitted mods + 2 GAP-F3 untracked files) preserved untouched.
- **Reproducibility:** `python3 scripts/api43_set_arithmetic.py` and `python3 scripts/api43_gen_tables.py` regenerate Appendices A–C.
- **Scope:** documentation only. No source, test, frontend, API-route, response-contract, migration, RLS, grant, role, or RPC changes. No PROD access. No API-4-4 work.
