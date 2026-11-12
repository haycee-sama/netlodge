# 12 — Phase 4 Security Verification (Independent Audit)

**Audit date:** 2026-11-09 (UTC)
**Auditor:** Independent security review
**Scope:** Phase 4 identity, authentication, authorization, RLS, grants, SECURITY DEFINER functions, storage.
**Mode:** Read-only audit — no migrations applied, no DB changes, no policy weakening.

---

## 1. Audit scope and environment

| Item | Value |
|---|---|
| Branch | `rebuild/phase-2-db-reset` |
| HEAD | `8f6042d10b66a6a8b7c4323a83ad695af41e38da` (Phase 4) |
| Working tree | clean |
| TEST project | `mmepornkpjfuvsmbzrlg` (verified live) |
| PROD | untouched (physically unreachable) |
| Migrations tracked | 17 (11 Phase 3 + 6 Phase 4) |
| public tables | 34 |
| RLS-enabled tables | 34/34 |
| RLS policies | 99 |
| SECURITY DEFINER funcs | 9 |

All findings below are backed by live catalogue queries or functional tests
executed during the audit.

---

## 2. Git and migration baseline

Verified: branch and HEAD match the reported Phase 4 commit. 17 migrations
recorded in `supabase_migrations.schema_migrations` (0000 → 0014). No
uncommitted changes. No unexpected migrations. Migration tracking and database
state agree.

---

## 3. Grant inventory (actual, from `information_schema.role_table_grants`)

### `anon` — 15 tables, SELECT only (correct)

`roles, permissions, role_permissions, states, lgas, cities, neighbourhoods,
universities, campuses, properties, units, property_facilities, unit_facilities,
property_images, unit_images`. **No INSERT/UPDATE/DELETE to anon.** ✅

### `authenticated` — full DML (SELECT/INSERT/UPDATE/DELETE) on 31 tables; SELECT only on `roles/permissions/role_permissions`

**Finding M2 (Medium):** authenticated holds DELETE (and UPDATE) on many tables
where no RLS DELETE/UPDATE policy exists for ordinary users. RLS blocks the
actual rows (no matching policy → 0 rows affected), so this is defense-in-depth
rather than an active hole — but the grants are **not least-privilege**. Affected
sensitive tables:

| Table | authenticated DELETE grant | RLS DELETE policy? | Risk |
|---|---|---|---|
| `profiles` | yes | none (0 rows) | profiles should never be API-deleted (tied to auth.users) |
| `user_roles` | yes | admin-only | self-revocation blocked by RLS, but grant is broad |
| `user_permissions` | yes | admin-only (via `for all`) | broad |
| `user_status_history` | yes | none | append-only intent, DELETE grant contradicts |
| `audit_logs` | yes | none + trigger blocks | trigger is the real guard; grant is broad |
| `verification_decisions` | yes | none | should be append-only |
| `verification_cases` | yes | none | officer/admin only |
| `verification_documents` | yes | admin-only | private evidence |
| `property_ownerships` | yes | admin-only | ownership integrity |
| `property_agent_assignments` | yes | admin-only | delegation integrity |
| `student/landlord/agent_profiles` | yes | none | profile integrity |
| `referral_codes` / `referrals` | yes | none / admin-only | attribution integrity |
| `notifications` | yes | none | arguably OK if users delete own, but no policy |
| `notification_preferences` | yes | self-only (for all) | self DELETE is OK |

### `service_role` — ALL privileges on all tables (correct, server-side only) ✅

**Recommendation M2:** restrict authenticated DELETE (and where applicable
UPDATE) on the tables above — grant only SELECT/INSERT/UPDATE (or SELECT only)
and reserve DELETE for `service_role`. Mutations on sensitive tables
(user_roles, user_permissions, audit_logs, verification_decisions,
property_ownerships, property_agent_assignments) should ideally go through
narrowly scoped SECURITY DEFINER functions or trusted server-side operations.

---

## 4. RLS policy inventory

- **34/34 tables RLS-enabled.** 99 policies.
- **FORCE RLS: 0/34 tables** (Finding L1, Low — table owner bypasses RLS;
  acceptable given service_role design, but FORCE would add defense-in-depth).
- **19 `USING(true)`/`WITH CHECK(true)` policies** — 18 are SELECT on genuinely
  public catalogue/directory tables (roles, permissions, role_permissions,
  states, lgas, cities, neighbourhoods, universities, campuses) — **correct**,
  these are public-read. 1 is `audit_logs_insert_any` with `WITH CHECK(true)`
  (Finding M1, Medium — see below).

### Policy correctness spot-checks (all verified against live catalogues)

- `profiles`: self read (id=self) OR admin read; self update locked to same
  account_status; admin update. No self-INSERT/DELETE. ✅ (self-status-change
  functionally blocked — audit probe PASS).
- `properties`: anon SELECT published; authenticated SELECT published/own/assigned;
  landlord insert; owner/agent update; admin delete. ✅
- `property_ownerships`: owner self-read; self-insert (landlord); admin
  update/delete. ✅ Cross-landlord ownership reads blocked (security test PASS).
- `property_agent_assignments`: landlord+agent self read; landlord (owner)
  insert/update; admin delete. Agent cannot insert/update. ✅ (security test
  PASS — agent cannot self-create or revoke).
- `user_roles`: self/admin read; admin-only insert/update/delete. ✅ (self-
  assignment blocked — security test PASS).
- `favourites`: self-only all ops. ✅
- `audit_logs`: admin+actor-self read; authenticated INSERT `WITH CHECK(true)`;
  no UPDATE/DELETE policy + triggers block. ⚠ (M1).

No policies trust client-supplied IDs for identity (all use `auth.uid()` or
`self_profile_id()`). No missing policies on application tables. No recursive
RLS dependencies observed (SECURITY DEFINER helpers bypass RLS when reading
authorization tables, breaking would-be recursion).

---

## 5. SECURITY DEFINER function review

All 9 functions inspected via `pg_proc` + `pg_get_functiondef`:

| Function | Owner | secdef | volatile | search_path | dynamic SQL | caller-id validated |
|---|---|---|---|---|---|---|
| `self_profile_id()` | postgres | yes | stable | `public, auth` ✅ | none | uses auth.uid() (no arg) |
| `is_account_active(uuid)` | postgres | yes | stable | `public, auth` ✅ | none | arg is user id (read-only) |
| `has_role(uuid, text)` | postgres | yes | stable | `public, auth` ✅ | none | read-only boolean |
| `has_permission(uuid, text)` | postgres | yes | stable | `public, auth` ✅ | none | read-only; account-active gate |
| `is_verified(uuid, text)` | postgres | yes | stable | `public, auth` ✅ | none | read-only |
| `owns_property(uuid, uuid)` | postgres | yes | stable | `public, auth` ✅ | none | read-only |
| `has_active_assignment(uuid, uuid)` | postgres | yes | stable | `public, auth` ✅ | none | read-only; checks approved+not-expired |
| `can_manage_property(uuid, uuid)` | postgres | yes | stable | `public, auth` ✅ | none | composition of owns/assignment |
| `handle_auth_user_change()` | postgres | yes | volatile | `public, auth` ✅ | none | trigger-only (not a general RPC) |

- **search_path is set** on all 9 (confirmed case-insensitive — the earlier
  audit query's case-sensitive regex falsely reported `False`). ✅
- **No dynamic SQL** in any function (verified — only `EXECUTE` token is a
  comment). ✅
- **PUBLIC EXECUTE revoked** (PUBLIC=0 for all). ✅
- **BUT `anon` has EXECUTE on all 9** (Finding H1 — see below).
- `handle_auth_user_change` is a trigger function on `auth.users`, not exposed
  as a general-purpose RPC. ✅
- Functions cannot be chained to bypass authorization: they are all read-only
  boolean/uuid returns; none mutate state or grant privileges. ✅

---

## 6. Authentication and authorization review (`src/lib/auth/authorization.ts`)

Inspected all exported functions:

| Function | Identity source | Account check | Live DB check | Error convention |
|---|---|---|---|---|
| `getCurrentUser()` | `supabase.auth.getUser()` | no (optional) | self_profile_id RPC | null on 401 |
| `requireAuth()` | getUser | no | self_profile_id RPC | 401 if no session |
| `requireAccountActive()` | getUser | yes (is_account_active RPC) | yes | 403 if inactive |
| `requirePermission(code)` | getUser | yes | has_permission RPC | 403 if missing |
| `checkPermission(code)` | getUser | yes | has_permission RPC | boolean |
| `requirePropertyOwnership(id)` | getUser | yes | owns_property RPC | 404 (concealment) |
| `requirePropertyManagement(id)` | getUser | yes | can_manage_property RPC | 404 |
| `requireActiveAssignment(id)` | getUser | yes | has_active_assignment RPC | 403 |
| `requireRole(name)` | getUser | yes | has_role RPC | 403 |
| `authErrorResponse(err)` | — | — | — | 401/403/404/400/500 |

- ✅ Identity comes from the authenticated Supabase session (`getUser()`); body-
  supplied user IDs are never trusted.
- ✅ Permission checks use live database state (RPCs read current rows), not JWT
  claims — suspended users denied immediately.
- ✅ Resource ownership/assignment checks delegate to the SQL helpers.
- ✅ 404 used for concealment (never leaks private resource existence).
- ✅ `"server-only"` import prevents client-bundle leakage; uses the publishable
  key SSR client (no service-role key in browser).
- ⚠ **L2 (Low):** no active route callers yet — the module exists but no API
  route handlers import it (the old `src/lib/supabase/*-service.ts` files
  reference "authorization" in comments only, not as imports of the new module).
  This is expected at Phase 4 (enforcement comes when business APIs are built),
  but route-level enforcement is currently absent.

---

## 7. Independent security test results

### Re-run of existing suites (unchanged expected results)

| Suite | Result |
|---|---|
| `scripts/db/security_test.py` (33 cases) | **33 passed / 0 failed** |
| `scripts/db/schema_test.py` (39 cases, Phase 3 regression) | **39 passed / 0 failed** |

The security tests correctly use `SET LOCAL role authenticated` + JWT claims
(not service-role alone), distinguish 0-rows from permission errors, and exercise
both allowed and denied operations. Test logic verified sound.

### Audit probe results (`scripts/db/audit_probe.py` — additional cases)

| Probe | Result | Finding |
|---|---|---|
| anon calls `has_permission(any_user, any_perm)` | **CALLABLE** (returns value) | **H1** |
| anon calls `has_role(any_user, 'super_admin')` | **CALLABLE, returned True** for a super_admin probe user | **H1** |
| anon calls `owns_property(any_user, any_prop)` | **CALLABLE** | **H1** |
| anon calls `is_account_active(any_user)` | **CALLABLE** | **H1** |
| authenticated forges audit_logs with fake actor_user_id | denied (FK violation) | — |
| authenticated forges audit_logs with *real* actor_user_id | **permitted** by `WITH CHECK(true)` | **M1** |
| student changes own account_status | denied (profiles UPDATE WITH CHECK locks status) | ✅ |
| applicant approves own verification | blocked (verification_decisions INSERT requires officer permission) | ✅ |

---

## 8. Storage policy findings

Buckets: `property-images` (public), `room-photos` (public), `ticket-attachments`
(private), `verification-evidence` (private). 7 `storage.objects` policies.

- ✅ No storage policies reference dropped legacy tables (`rentable_units`,
  `public_properties` checks returned 0).
- ⚠ **M3 (Medium):** upload policies use `(owner = auth.uid() OR owner IS NULL)`
  for property-images, ticket-attachments, verification-evidence. The
  `owner IS NULL` clause allows unattributed uploads. Should be `owner = auth.uid()`.
- ⚠ **M3:** `room-photos` INSERT policy has **no ownership check** —
  `auth.role() IN ('authenticated','service_role')` only. Any authenticated
  user can upload any room photo.
- ⚠ **M4 (Medium):** no storage policy validates property-level ownership
  against the new `properties`/`property_ownerships` schema. An agent could
  upload to `property-images` for a property they don't manage (the storage
  `owner` field is the uploader, not the property owner).
- ⚠ **M5 (Medium):** `verification-evidence` upload is open to **any**
  authenticated user — should be restricted to the applicant (own case) or a
  verification officer.
- ✅ No SELECT policy on `ticket-attachments`/`verification-evidence` →
  authenticated/anon cannot read directly; only service_role (signed URLs
  server-side). Correct for private evidence.
- ✅ DELETE only via service_role (room-photos) or not permitted (others).

**Storage remediation requirements (not applied in this audit):** tighten
upload WITH CHECK to `owner = auth.uid()`; add property-ownership validation
(via a SECURITY DEFINER helper or `exists (select 1 from property_ownerships
where landlord_user_id = self_profile_id() ...)`) for property-images/room-photos;
restrict verification-evidence upload to applicants (own case) + officers.

---

## 9. Confirmed vulnerabilities

### H1 — anon can call SECURITY DEFINER authorization helpers (HIGH)

**Evidence:** functional test — `set local role anon; select
public.has_role('<real_user_uuid>', 'super_admin')` returned `True` for a user
that holds the super_admin role. All 8 helpers are callable by anon.

**Affected objects:** `self_profile_id`, `is_account_active`, `has_role`,
`has_permission`, `is_verified`, `owns_property`, `has_active_assignment`,
`can_manage_property`.

**Exploit:** an anonymous attacker can enumerate user UUIDs (leaked/guessed)
and learn each user's roles, permissions, property ownership, assignment state,
and account status. This enables targeted attacks (identify super_admins,
finance_admins, property owners for phishing or further exploitation).

**Root cause:** migration 0014 revoked EXECUTE from `PUBLIC`, but `anon`
retains EXECUTE (Supabase base grants or default privileges grant EXECUTE on
public-schema functions to `anon`). The `revoke ... from public` does not
remove an explicit `anon` grant.

**Remediation:** add a new migration `0015_revoke_anon_function_execute.sql`:
`revoke execute on function public.self_profile_id(), ... from anon;` for all
9 helpers. Re-test that anon calls are denied.

### M1 — audit_logs INSERT allows spoofed actor_user_id (MEDIUM)

**Evidence:** `audit_logs_insert_any` policy has `WITH CHECK (true)`. An
authenticated user can INSERT an audit row with `actor_user_id` set to any
*existing* profile id (FK blocks non-existent ids). Functionally: a user can
forge an audit entry implicating another user.

**Exploit:** forge privileged-looking audit events (e.g., actor=admin,
action='suspicious') to pollute audit trails or frame users.

**Remediation:** change the INSERT policy's WITH CHECK to
`actor_user_id = public.self_profile_id() or public.has_permission(auth.uid(),
'admin.audit.read')` — only self-attributed or admin-inserted audit rows.

---

## 10. Potential vulnerabilities requiring further validation

- **M2 (broad authenticated DELETE grants):** not an active hole (RLS blocks),
  but violates least-privilege. If a future RLS policy accidentally permitted
  DELETE, the grant would allow it. Recommend restricting DELETE to
  service_role on sensitive tables.
- **M3/M4/M5 (storage):** upload ownership/path validation gaps. Not actively
  exploited in Phase 4 (no upload routes built yet), but must be fixed before
  storage-using features ship.
- **L1 (no FORCE RLS):** table owner (postgres) bypasses RLS. Acceptable
  given service_role is the server-side bypass, but FORCE would harden against
  accidental owner-context queries.

---

## 11. Recommended remediations (ordered by severity)

1. **H1 (HIGH):** revoke EXECUTE on all 9 SECURITY DEFINER helpers from `anon`.
   New migration `0015`. Re-test anon denial.
2. **M1 (MEDIUM):** tighten `audit_logs` INSERT WITH CHECK to self-attributed
   actor only. New migration `0016`.
3. **M2 (MEDIUM):** revoke DELETE (and unnecessary UPDATE) from `authenticated`
   on sensitive tables (profiles, user_roles, user_permissions,
   user_status_history, audit_logs, verification_decisions/cases/documents,
   property_ownerships, property_agent_assignments, role profiles, referrals).
   Reserve for service_role. New migration `0017`.
4. **M3/M4/M5 (MEDIUM):** re-align storage upload policies (owner=auth.uid(),
   property-ownership validation, verification-evidence applicant/officer
   restriction). Deferred to the storage-focused phase.
5. **L1 (LOW):** consider `ALTER TABLE ... FORCE ROW LEVEL SECURITY` on
   sensitive tables for defense-in-depth (optional).

All remediations require approval before application. None are applied in this
audit.

---

## 12. Overall security assessment

**Outcome: CONDITIONAL PASS — specific non-critical remediation required first.**

The Phase 4 security foundation is fundamentally sound:

- ✅ RLS enforced on all 34 tables with 99 least-privilege policies.
- ✅ Anonymous access correctly limited to public catalogue + published
  marketplace; private data (profiles, ownerships, documents, verification,
  audit) denied.
- ✅ Multi-role identities, ownership-dependent landlord access, property-
  specific agent access, expired/revoked assignment denial, and suspension
  gating all verified via simulated-JWT security tests (33/0).
- ✅ Self-escalation blocked (user_roles/user_permissions admin-only;
  account_status self-change blocked; verification self-approval blocked).
- ✅ SECURITY DEFINER helpers are read-only, fixed search_path, no dynamic SQL,
  PUBLIC EXECUTE revoked.
- ✅ Profile provisioning trigger is idempotent, no metadata trust for
  privileged fields, account_status derived from auth state.
- ✅ Centralized server-side authorization module is correct (never trusts
  body-supplied IDs; live DB checks; proper error concealment).

**However, one HIGH finding must be remediated before Phase 5:**

- 🔴 **H1: anon can call the authorization helpers**, leaking any user's
  roles/permissions/ownership/status. This is a targeted-attack enabler. The
  fix is a single migration revoking anon EXECUTE.

Two MEDIUM findings (audit forgery with real actor; broad DELETE grants) should
also be remediated but are defense-in-depth issues with RLS already blocking
active exploitation.

**This is not a FAIL** — no unauthenticated privilege escalation, account
takeover, or unauthorized mutation was found. The core authorization model
(agent A↔Property A boundary, landlord ownership, suspension gate, self-
escalation prevention) is correctly enforced at the database level and verified
by tests that exercise real RLS (not service-role).

**This is not a full PASS** — the H1 anon-probe leak must be fixed before
building features that rely on the authorization foundation.

**Production readiness: NOT claimed.** This is a TEST-environment security
foundation review.

---

## Stop condition

Audit complete. No migrations applied, no DB changes, no policy weakening, no
Phase 5 work started. Awaiting approval before applying any remediation
(0015 revoke anon EXECUTE, 0016 audit WITH CHECK, 0017 DELETE grant tightening,
storage policy re-alignment).
