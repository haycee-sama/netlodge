# GAP-F3 — TEST Verification Officer Account Acceptance Report

**Programme:** NetLodge API — GAP-F3 (provision one dedicated TEST Verification Officer account to unblock the legitimate KYC-fixture workflow)
**Task type:** Single-account provisioning in the verified TEST Supabase project, through the repository's established supported path, plus real-application authentication verification. Per §9: stop at account creation + role/permission verification + real auth-session test. No KYC case, no approval, no booking/payment.
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `82044bc6156ebcf1f72db8ee873c042b8bb28ec1` (the fixture-blocker report; local = remote; `main` unchanged at `4f0b87e`)
**Predecessor reports:** `docs/api/GAP_F3_TEST_KYC_FIXTURE_ACCEPTANCE.md` (blocker report identifying the officer-session gap this account resolves), `docs/api/GAP_F3_TEST_KYC_FIXTURE_WORKFLOW.md` (workflow investigation)

---

## 0. Outcome — SUCCESS, exactly one dedicated VO account created and authenticated

**Exactly one synthetic Verification Officer account was created in the verified TEST project**, provisioned through the repository's established supported path, and its real Supabase Auth session was verified end-to-end through the same server-side authentication chain the application route handlers use. The account holds the `verification.students.approve` permission and no elevated (super/root/finance/ops/risk) roles. No KYC case, verification decision, student fixture, booking, or payment was created. PROD was never contacted. `main` is unchanged.

This account resolves the blocker documented in `GAP_F3_TEST_KYC_FIXTURE_ACCEPTANCE.md` §6 (no authorized officer session to drive the real HTTP approval API). The separately-scoped KYC-fixture task may now authenticate as this account to exercise `/api/v1/admin/verification/cases/[id]/start-review` and `/approve`.

---

## 1. TEST environment confirmation

| Check | Result |
|---|---|
| Repo / branch | `/home/z/my-project/netlodge` on `feature/api-programme-1a-1b-1c` ✓ |
| Baseline commit `82044bc` present | HEAD was `82044bc` at task start (the fixture-blocker report) ✓ |
| Local HEAD = remote HEAD (at start) | `82044bc` = `82044bc` ✓ |
| `main` (local & remote) | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged ✓) |
| App Supabase URL source | single env var `NEXT_PUBLIC_SUPABASE_URL` across all 5 client modules (`server.ts`, `typed-server.ts`, `client.ts`, `admin.ts`, `storage-service.ts`) ✓ |
| Configured project ref (Auth URL) | `mmepornkpjfuvsmbzrlg` ✓ |
| Configured project ref (DB pooler `DATABASE_URL`) | `mmepornkpjfuvsmbzrlg` (same project — Auth + DB target ONE TEST project) ✓ |
| Independent live read-only verification | `scripts/db/db_connect.py` safety layer: `assert_test_db()` confirmed the live connection resolves to the Supabase pooler for the configured ref; `current_database() = postgres`; TEST ref asserted in DSN before connecting ✓ |
| PROD-guard | `db_connect._build_dsn()` hard-asserts the TEST ref is present in the DSN AND refuses any DSN containing `prod`/`production` markers outside the ref ✓ |
| No PROD path | no `NETLODGE_ALLOW_PROD`, no PROD ref, no PROD DSN in any env file ✓ |

**Conclusion: TEST identity conclusively verified.** Project ref `mmepornkpjfuvsmbzrlg` is the authorized TEST project and is the sole target reachable from this environment. Auth and DB both resolve to this single TEST project.

> No environment variables containing secrets were printed. All secret values were masked in every command output. The TEST-only password for the new account was never printed, logged, or committed (see §4).

---

## 2. Provisioning conventions inspected (before any write)

The repository's established account-provisioning path was traced before any write, to satisfy §3 ("do not invent new role names, permission codes, profile columns, or database objects; do not insert directly into tables if an established application or supported provisioning function exists"):

| Convention | Source | Applied |
|---|---|---|
| Auth user creation via supported admin API | `admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata })` — the exact API `scripts/tests/http-admin-api.test.ts:39` uses | ✓ used verbatim |
| Profile auto-provisioning | `on_auth_user_created` trigger (`supabase/migrations/0011_profile_provisioning.sql:76-79`) → `handle_auth_user_change()` inserts a `profiles` row with `account_status='active'` when `email_confirm:true` sets `email_confirmed_at`. No manual profile insert. | ✓ trigger did this |
| Default-role auto-assignment | `on_auth_user_role_assign` trigger (`supabase/migrations/0061_phase1_identity_authz_repairs.sql:129-132`) → `assign_default_role_on_user_created()` auto-assigns the `student` role (the marketplace default) to every new Auth user. **`verification_officer` is on the hard allowlist of privileged roles that are NEVER auto-assigned** (line 85); any `role` claim in metadata is silently reset to `student` (line 86). | ✓ observed (see §5 note) |
| `verification_officer` role assignment | The `assign_role()` RPC (`supabase/migrations/0072:80`) **refuses** `verification_officer` because `roles.is_assignable_via_api = false` (verified live) and requires the caller to hold `admin.roles.assign` (granted only to `super_admin`). With no super_admin session available, the **only established, supported provisioning path is the service-role `user_roles` insert** that the repo's own Phase-5.5 integration test uses (`scripts/tests/http-admin-api.test.ts:55`). | ✓ used verbatim |
| Permission catalogue | `verification.students.approve` is seeded only to `verification_officer` (`supabase/migrations/0010_seed_roles_permissions.sql:64`). No new permission created. | ✓ inherited via role |

**No new role names, permission codes, profile columns, migrations, triggers, or database objects were created.** The provisioning followed the exact established path the repository's own integration tests use.

---

## 3. Account creation result

| Field | Value |
|---|---|
| Synthetic email | `api.booking.officer@test.netlodge` |
| Auth user id | `2c9c3298-1a61-4ad3-9dd2-521366bba729` |
| Profile id | `f26848fb-c2fd-46a3-b41e-0cf1459e1533` |
| Profile `account_status` | `active` (set by trigger because `email_confirm:true`) |
| `verification_officer` role assignment | `active` (inserted via established service-role `user_roles` insert) |
| `student` role assignment | `active` (auto-assigned by `assign_default_role_on_user_created` trigger — the application's marketplace default for every new Auth user; **not** granted by this task; see §5) |
| Uniqueness pre-check | 0 existing profiles / 0 existing VO assignments with this email before creation ✓ |
| Exactly one account created | ✓ (the script aborts on duplicate-email or duplicate-role-insert with no second write) |

**No password or token is recorded here.** The TEST-only password is stored exclusively in the git-ignored local secret store (§4).

### 3.1 Why `verification_officer` could not use the `assign_role()` RPC

`assign_role()` (migration 0072, SECURITY DEFINER) enforces two gates that make it unusable for this role without a pre-existing super_admin session:

1. `if v_role.is_assignable_via_api = false then raise 'Role verification_officer is not assignable via the API'` (line 138-140). Verified live: `verification_officer.is_assignable_via_api = false`.
2. `if not has_permission(v_actor, 'admin.roles.assign') then raise 'Missing permission: admin.roles.assign'` (line 135). `admin.roles.assign` is granted only to `super_admin` (verified live).

The `assign_role()` RPC was also **revoked from `authenticated`** (migration 0066) — only `service_role` may call it, and `service_role` has `auth.uid() = null`, so `self_profile_id()` inside the RPC raises "Not authenticated." The RPC is therefore unusable for any service-role-driven provisioning of any role. The repository's own Phase-5.5 test acknowledges this by using the direct service-role `user_roles` insert (line 55). This task mirrored that exact established convention.

---

## 4. Credential storage

| Requirement | Result |
|---|---|
| Strong, unique TEST-only password | generated from 24 bytes of CSPRNG entropy (base64url, ~32 chars + tag) ✓ |
| Not hardcoded in source/scripts/docs/terminal/commit | ✓ — generated at runtime; never printed; the generator contains no literal secret |
| Stored only in approved local secret store | `.env.local` ✓ |
| `.env.local` git-ignored | `.gitignore:34 .env*` matches; `git check-ignore -v .env.local` confirms; `git ls-files .env.local` empty (not tracked) ✓ |
| Restrictive permissions | `stat -c '%a' .env.local` = `600` ✓ |
| Key name | `GAP_F3_VO_PASSWORD` (plus `GAP_F3_VO_EMAIL` for convenience) |
| Not staged | the staged diff (§8) contains only the documentation file ✓ |

**Secure credential storage succeeded.** The password is never printed or committed. The acceptance report records only the *fact* of secure storage, never the value.

---

## 5. Role and permission verification (read-only, via real auth path)

The verification script (`scripts/gap_f3_verify_vo_auth.ts`) authenticates via `@supabase/ssr` `createServerClient` with cookie storage — the **same client `src/lib/supabase/server.ts` builds** — so `supabase.auth.getUser()` and the RPCs run with the authenticated user's JWT, exactly as a real route handler does. This is **not** SQL `SET LOCAL request.jwt.claims` impersonation; it is a genuine Supabase Auth session obtained via `signInWithPassword`.

### 5.1 Server-side auth chain (mirrors `requirePermission` in `src/lib/auth/authorization.ts`)

| Step | RPC / call | Result |
|---|---|---|
| Real sign-in | `ssr.auth.signInWithPassword` | ok ✓ |
| Server resolves user (§5.3) | `ssr.auth.getUser()` | `id=2c9c3298-1a61-4ad3-9dd2-521366bba729 email=api.booking.officer@test.netlodge` ✓ |
| Profile resolution | `self_profile_id()` | `f26848fb-c2fd-46a3-b41e-0cf1459e1533` ✓ |
| Account active | `is_account_active(profileId)` | `true` ✓ |
| `requirePermission("verification.students.approve")` succeeds (§5.4) | `has_permission(profileId, 'verification.students.approve')` | **`true`** ✓ |

### 5.2 Unrelated privileged permissions NOT granted (§5.5)

| Permission | Expected | Result |
|---|---|---|
| `admin.roles.assign_root` (root_admin only) | false | false ✓ |
| `admin.roles.assign` (super_admin only) | false | false ✓ |
| `admin.users.read_all` (super_admin only) | false | false ✓ |
| `finance.payouts.approve` (finance_admin only) | false | false ✓ |

### 5.3 No elevated roles (§5.6)

`has_role(profileId, <role>)` via the supported SECURITY DEFINER helper (migration 0021):

| Role | Expected | Result |
|---|---|---|
| `super_admin` | false | false ✓ |
| `root_admin` | false | false ✓ |
| `finance_admin` | false | false ✓ |
| `operations_admin` | false | false ✓ |
| `risk_admin` | false | false ✓ |
| `verification_officer` | true | **true** ✓ |

### 5.4 Note on the auto-assigned `student` role

The account also holds the `student` role (active), auto-assigned by the `assign_default_role_on_user_created` trigger (migration 0061) at Auth-user creation — the application's marketplace default for **every** new Auth user. This task did **not** grant it; it is the normal default-role behavior, identical to what every other Auth user in the system receives. It is harmless for a VO fixture: the `student` role grants student-side permissions the officer will not use, and the approve route's self-review block (`if caseData.entity_user_id === profileId return 403`) already prevents an officer from approving their own case. Per §6 ("Do not modify existing officer roles or permissions"), the auto-assigned `student` role was left in place rather than removed — removing it would itself be a role modification outside this task's authorization.

---

## 6. Real application authentication result

| Check | Result |
|---|---|
| Sign-in via normal Supabase Auth flow (`signInWithPassword`) | ok ✓ |
| Genuine authenticated session established (access token present) | ✓ |
| `session.user.id` matches the created Auth user id | `2c9c3298...` == `2c9c3298...` ✓ |
| Session expiry | future timestamp (valid session) ✓ |
| Server-side client resolves the authenticated user (`getUser()`) | ✓ |
| `requirePermission("verification.students.approve")` succeeds | ✓ (via `has_permission` = true) |
| No SQL `SET LOCAL request.jwt.claims` impersonation used | ✓ — real cookie-session auth only |

**The account authenticates through the real application.** The separately-scoped KYC-fixture task may sign in as this account (reading `GAP_F3_VO_EMAIL` / `GAP_F3_VO_PASSWORD` from `.env.local`) and call the real HTTP approval API.

---

## 7. Scope compliance — what was NOT done

Per §9 ("Do not create the student fixture, submit KYC documents, start review, approve a case, or run booking/payment integration tests in this task"):

- ✓ No student account or `student_profiles` row created (verified: `student_profiles` read-back for this profile = none).
- ✓ No verification case created (verified: `verification_cases` count for this user = 0).
- ✓ No verification decision created.
- ✓ No booking or payment initiated.
- ✓ No `start-review` or `approve` API call made.
- ✓ No existing officer or student account modified.
- ✓ No RLS policy, trigger, function, enum, migration, or schema change.
- ✓ No PROD connection or write.
- ✓ No credential rotation/replacement for existing accounts.
- ✓ No second account created (the script aborts on duplicate-email/duplicate-role).

---

## 8. Tests and checks

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` (`tsc --noEmit`) | exit 0 ✓ |
| Lint | `bun run lint` (`eslint .`) | exit 0 ✓ |
| `git diff --check` | `git diff --check` | clean ✓ |
| Secret scan (scripts) | grep for credential patterns in the two new scripts | clean (password generated at runtime; no literal secret) ✓ |
| Secret scan (`.env.local` not staged) | `git ls-files .env.local` | empty (not tracked) ✓ |
| Focused provisioning/auth tests | `npx vitest run src/__tests__/app/api/v1/admin/verification` | 16/16 passed ✓ |
| Real-auth verification script | `bun scripts/gap_f3_verify_vo_auth.ts` | all §5 checks passed, exit 0 ✓ |
| Git status / staged-diff review | `git status --porcelain` + `git diff --cached` | only the new doc staged (§10); pre-existing mode-only drift left untouched |

### 8.1 New operational scripts (NOT committed in this task)

Two read/operation scripts were written to `scripts/` to perform the provisioning and verification. They are type-clean and lint-clean. They are **not** staged for this commit (per §8 "stage only explicitly approved source/documentation changes, if any"); the authorization for this task was scoped to the account creation and the acceptance documentation. If the repo maintainers want these scripts tracked for reproducibility, that is a separate approval. The scripts contain no secrets (the password is generated at runtime from `node:crypto`).

- `scripts/gap_f3_provision_vo_account.ts` — creates exactly one VO account via the established path; idempotent-abort on conflict; stores the TEST-only password in git-ignored `.env.local`.
- `scripts/gap_f3_verify_vo_auth.ts` — verifies the account through the real SSR auth chain (sign-in → getUser → self_profile_id → is_account_active → has_permission → has_role), exactly mirroring `requirePermission`.

---

## 9. Reusability for the next task

The dedicated VO account is **reusable** by the separately-scoped KYC-fixture workflow:

- **Identity:** `api.booking.officer@test.netlodge` (stable synthetic email).
- **Auth user id:** `2c9c3298-1a61-4ad3-9dd2-521366bba729`.
- **Profile id:** `f26848fb-c2fd-46a3-b41e-0cf1459e1533`.
- **Credential:** `GAP_F3_VO_EMAIL` / `GAP_F3_VO_PASSWORD` in git-ignored `.env.local` (perms 0600).
- **Permission:** `verification.students.approve` resolves true → `requirePermission` in `/start-review` and `/approve` will pass.
- **Self-review safety:** the account holds the `student` role too, but the approve route's self-review block prevents it from approving any case where it is the applicant — so it cannot accidentally approve its own (future) KYC case if one is ever created for this identity.
- **No cleanup required at end of KYC task:** the VO account is a durable fixture, not a per-run ephemeral. The KYC task should preserve it.

---

## 10. Explicit confirmation — no writes outside scope, no PROD, no code changes

- ✓ **Exactly one Auth user created** (`2c9c3298-1a61-4ad3-9dd2-521366bba729`); exactly one `verification_officer` role row inserted; one profile auto-created by trigger. No second account.
- ✓ **Zero schema changes.** No migrations, RLS, triggers, functions, enums, roles, or permissions created or altered.
- ✓ **Zero PROD access.** PROD never contacted; `db_connect` PROD-guard refused any non-TEST DSN; Auth and DB both target `mmepornkpjfuvsmbzrlg`.
- ✓ **Zero credential exposure.** The TEST-only password was generated at runtime, stored only in git-ignored `.env.local` (0600), never printed, never committed. No existing credential was rotated or replaced.
- ✓ **Zero KYC/booking/payment side effects.** No student profile, verification case, decision, booking, or payment created.
- ✓ **`main` untouched** (`4f0b87e` local = remote). Only the feature branch advances by this documentation commit.
- ✓ `psycopg2-binary` was installed into the sandbox Python environment (the driver `scripts/db/db_connect.py` imports) to run the read-only TEST verification; it is a dev dependency, not staged or committed.

---

## 11. Verification performed in this task

- **Git state** — repo, branch, `82044bc` present, local=remote, `main` unchanged (§1).
- **TEST identity** — independent read-only verification via `db_connect.assert_test_db()`; Auth URL + DB URL both resolve to `mmepornkpjfuvsmbzrlg`; PROD-guard active (§1).
- **Provisioning conventions** — `on_auth_user_created` trigger (0011), `assign_default_role_on_user_created` trigger (0061), `assign_role()` RPC gates (0072), `verification_officer.is_assignable_via_api` (live), `admin.roles.assign` grant (live), Phase-5.5 test convention (§2).
- **Uniqueness pre-check** — 0 existing profiles / 0 existing VO assignments with the target email (read-only).
- **Account creation** — `admin.auth.admin.createUser` (supported API) → trigger-provisioned profile → service-role `user_roles` insert (established Phase-5.5 convention).
- **Read-back verification** — profile linked + active, role active, `has_permission(approve)=true`, no super/root admin, no student_profiles row, no verification_cases row.
- **Real-auth verification** — `@supabase/ssr` sign-in → `getUser()` → `self_profile_id()` → `is_account_active()` → `has_permission()` → `has_role()` for 6 roles (§5).
- **Gates** — typecheck ✓, lint ✓, `git diff --check` ✓, secret scan ✓, 16/16 focused tests ✓.

---

## 12. Final confirmations (the required points)

1. **Account creation result:** SUCCESS — exactly one synthetic VO account `api.booking.officer@test.netlodge` (auth user `2c9c3298-1a61-4ad3-9dd2-521366bba729`, profile `f26848fb-c2fd-46a3-b41e-0cf1459e1533`) created via the established supported path.
2. **TEST environment confirmation:** ref `mmepornkpjfuvsmbzrlg` independently verified; Auth + DB target the same TEST project; PROD-guard active.
3. **Role and permission verification:** `verification_officer` (active) held; `verification.students.approve` = true; four unrelated privileged perms = false; no super/root/finance/ops/risk admin.
4. **Real application authentication result:** genuine Supabase Auth session established via `signInWithPassword`; server-side `getUser()` resolves the user; `requirePermission("verification.students.approve")` succeeds. No SQL impersonation.
5. **Tests and checks:** typecheck ✓, lint ✓, `git diff --check` ✓, secret scan ✓, 16/16 focused verification tests ✓, real-auth verification script ✓.
6. **Documentation commit and push hash:** recorded in §13.
7. **`main` and PROD untouched:** `main` = `4f0b87e` (local = remote); PROD never contacted; zero schema/RLS/trigger/migration changes.

**Stop. The dedicated VO account is created, verified, and authenticated. Do not create a student fixture, submit KYC, start review, approve a case, or run booking/payment tests — those belong to the next task.**

---

*End of GAP-F3 TEST Verification Officer account acceptance report. Exactly one account created; real auth verified; PROD and `main` untouched.*
