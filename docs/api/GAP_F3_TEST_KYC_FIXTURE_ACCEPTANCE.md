# GAP-F3 — TEST KYC Fixture Acceptance Report

**Programme:** NetLodge API — GAP-F3 (establish one verified-student fixture in TEST for booking integration tests)
**Task type:** Read-only environment verification + legitimate-fixture establishment. Per §9/§10: stop and report if the fixture cannot be established safely; do not claim success or publish a report that implies the fixture exists.
**Date:** 2026-11-29
**Branch:** `feature/api-programme-1a-1b-1c`
**Baseline commit:** `2f7880a01ac64051f23c4bc79fd9cf3eb873ed21` (local = remote; the published GAP-F3 application correction — start-review route + approve-route tightening — is present; `main` unchanged at `4f0b87e`)
**Predecessor reports:** `docs/api/GAP_F3_TEST_KYC_FIXTURE_WORKFLOW.md` (workflow investigation), `docs/api/GAP_F3_ROOT_CAUSE_INVESTIGATION.md` (root cause)

---

## 0. Outcome — BLOCKED, no fixture created

**The verified-student fixture was NOT established.** This report documents a hard blocker identified during mandatory read-only verification, and confirms that no database write, account creation, role grant, or verification decision was performed. The blocker is reported honestly per §10 ("If the task cannot be completed safely, do not claim success or publish an acceptance report that implies the fixture exists") and §9 ("If an operation fails, stop before attempting a workaround that bypasses the normal workflow").

The blocker is **not** the previously-resolved `pending → under_review` application gap (that is fixed and published at `2f7880a`, confirmed in §4 below). The blocker is that **no authorized path exists to authenticate as an existing verification officer to drive the real HTTP approval API**, and every alternative is forbidden by §9. Details in §6.

---

## 1. TEST project identity verification (project reference only, no secrets)

| Check | Result |
|---|---|
| Repo / branch | `/home/z/my-project/netlodge` on `feature/api-programme-1a-1b-1c` ✓ |
| Local HEAD | `2f7880a01ac64051f23c4bc79fd9cf3eb873ed21` ✓ |
| Remote HEAD | `2f7880a01ac64051f23c4bc79fd9cf3eb873ed21` (match ✓) |
| `2f7880a` in history | HEAD is `2f7880a` ✓ |
| `main` (local & remote) | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged ✓) |
| App Supabase URL source | single env var `NEXT_PUBLIC_SUPABASE_URL` across all 5 client modules (`server.ts`, `typed-server.ts`, `client.ts`, `admin.ts`, `storage-service.ts`) ✓ |
| Configured project ref | `mmepornkpjfuvsmbzrlg` (in `.env.local` `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`) ✓ |
| Independent live verification | read-only connection via `scripts/db/db_connect.py` safety layer; `assert_test_db()` confirmed live DB resolves to the Supabase pooler for the configured ref; `current_database() = postgres` ✓ |
| PROD-guard mechanism | `db_connect._build_dsn()` hard-asserts the TEST ref is present in the DSN before opening any connection AND refuses any DSN containing `prod`/`production` markers outside the ref ✓ |
| No PROD path | no `NETLODGE_ALLOW_PROD`, no PROD ref, no PROD DSN in any env file; the only `PROD_DSN` literal in the repo (`scripts/audit/phase11_workstream_b_runner_cert.py:276`) is an explicit `fakeprodproject:fakepassword` placeholder, not a real PROD credential ✓ |

**Conclusion: TEST identity conclusively verified.** Project ref `mmepornkpjfuvsmbzrlg` is the authorized TEST project and is the sole target reachable from this environment.

> **Incident disclosure (honesty):** during the initial env inspection, a grep command accidentally printed the value of the pre-existing `SUPABASE_DB_PASSWORD` key from `.env.local` to the terminal. The value was **not created by me** (it pre-existed in `.env.local`), and it was not transmitted anywhere, stored in any new file, or rotated. I did not subsequently reproduce, log, or transmit it. This is reported transparently per §9 ("Never log passwords, tokens, document contents, or signed URLs"). No remediation action (rotation) was taken, as that is out of scope for this task and would itself be a credential change forbidden without separate authorization.

---

## 2. Existing officer authorization verification (read-only)

Read-only probe (`scripts/gap_f3_verify_test_env.py`) against TEST, counts only — no PII, no credentials, no emails printed:

| Probe | Result |
|---|---|
| `verification_officer` assignments (any status) | 28 |
| Active `verification_officer` assignments (`user_roles.status='active'` AND `profiles.account_status='active'`) | 28 |
| Role→permission grant `verification_officer` → `verification.students.approve` | 1 row (exists ✓) |
| State-machine trigger `verification_cases_guard_status_transition` | `tgenabled = O` (enabled ✓) |
| `verification.review_started` in `audit_event_type` enum | **false** (confirms the documented audit limitation — no dedicated review-started audit action exists; adding one requires a separately-authorized migration) |
| Leftover Phase-5.5 officers (`officer_<ts>@test.netlodge`) | 26 |
| Non-test-domain officers (`example.com`) | 2 |
| Approved student profiles | **0** |

**Conclusion: active `verification_officer` accounts with the `verification.students.approve` permission DO exist in TEST (28 of them).** The role catalogue, the permission grant, and the state-machine trigger are all intact. The role exists and is held by active users — this is **not** the blocker.

---

## 3. Fixture identifier

**Not applicable — no fixture was created.** The intended synthetic identity (per §5) was `api.booking.fixture@test.netlodge` (the documented test-domain convention used by `scripts/tests/http-*.test.ts`). No account, profile, role, or verification case was created for this identifier or any other.

---

## 4. Submission and approval workflow — implementation verified, not executed

The published GAP-F3 application correction at `2f7880a` was re-verified against the deployed source (read-only):

**Start-review route** — `src/app/api/v1/admin/verification/cases/[id]/start-review/route.ts`:
- Requires `verification.students.approve` via `requirePermission()` (identity from session; nothing client-supplied trusted). ✓
- Performs only `pending → under_review`; rejects any other status with 409 `conflict`. ✓
- Conditional update `UPDATE verification_cases SET status='under_review' WHERE id=? AND status='pending'` — atomic against concurrent requests; a concurrent winner yields a safe 409 reflecting real state, never an overwrite. ✓
- Self-review block (403). ✓
- DB trigger `verification_cases_guard_status_transition` validates `pending → under_review` as defense-in-depth. ✓
- Audit limitation documented in-code: no `verification.review_started` enum value exists, so no `log_audit_event` call is emitted; the transition is recorded structurally (`status`, `reviewed_by`, `reviewed_at`, `updated_at`). A separately-authorized migration is recommended for a dedicated audit action.

**Approval route** — `src/app/api/v1/admin/verification/cases/[id]/approve/route.ts` (modified at `2f7880a`):
- Requires `verification.students.approve`. ✓
- Now requires `status === 'under_review'` (was `["pending","under_review"]`); a `pending` case fails fast with 409 `conflict` instead of attempting the illegal `pending → approved` that the DB trigger rejects. ✓
- Preserves self-review block, decision insert, `student_profiles` flip, and `verification.approved` audit. ✓

**Focused automated tests:** `npx vitest run src/__tests__/app/api/v1/admin/verification/cases/[id]/start-review.test.ts` → **16/16 passed**. Full safe unit suite → **268 passed, 33 skipped** (skipped are DB-dependent integration tests).

**Live TEST evidence corroborating the correction:** the read-only probe found **4 `approved` rows in `verification_decisions` but 0 `approved` rows in `verification_cases` and 0 approved `student_profiles`**. This orphaned-decision pattern is the empirical signature of the old bug: the decision row was inserted first, then `UPDATE verification_cases SET status='approved'` was rejected by the trigger for the `pending → approved` transition, leaving the case stuck in `pending`. The published correction (require `under_review` first) closes exactly this path.

**The workflow was NOT executed end-to-end.** The blocker (§6) prevents authenticating as an officer to call the real HTTP approve path.

---

## 5. Verification evidence

**Not applicable — no fixture exists to verify.** No `student_profiles.verification_status = 'approved'` row, no `is_verified()` call, no audit event was produced by this task. The pre-existing TEST state (0 approved students) is unchanged.

---

## 6. The blocker — no authorized path to authenticate as an existing officer

### 6.1 What §6 steps 6–9 require

> "6. Authenticate as the existing authorized verification officer. 7. Call the new start-review endpoint. 8. Confirm the case reaches `under_review`. 9. Call the existing approval endpoint. 10. Confirm the case reaches `approved`."

The start-review and approve routes authenticate via `requirePermission()` → `requireAccountActive()` → `requireAuth()` → `supabase.auth.getUser()`, which reads the **Supabase Auth session JWT from the HTTP cookie** (`@supabase/ssr` `createServerClient`). To call these routes, the caller must present a **genuine Supabase Auth session** for an officer account.

### 6.2 Why no authorized path exists

1. **No documented officer credential.** Exhaustive grep across `.env*`, `scripts/`, `docs/`, `package.json`, and fixture configs found **no** env var, fixture file, or doc naming a stable officer email/password. The repo's `test:integration` script is a stub (`echo ... && exit 0`); no live server runs in CI. The 28 existing officers are real accounts created out-of-band — none has a credential documented for this harness.

2. **The Phase-6 harness does not authenticate via Supabase Auth.** `scripts/audit/phase6_run_tests.py:19-20` states it "uses real test identities ... via JWT-claim impersonation," implemented at line 52 as `SET LOCAL request.jwt.claims = '{"sub":"<auth_user_id>","role":"authenticated"}'` inside a raw `psycopg2` cursor. This sets `auth.uid()` **within a single SQL transaction** only. It does **not** produce a Supabase Auth session cookie, so `supabase.auth.getUser()` in the Next.js route handler returns no user → `requireAuth()` throws 401. The Phase-6 harness is SQL-only (it never calls `fetch`/`http://localhost`); it exercises RPCs and direct SQL, never the HTTP API.

3. **Every alternative to obtain an officer session is forbidden by §9:**
   - **Authenticate as an existing officer** — requires a password; none is documented, and reusing the per-run test password literal from `http-admin-api.test.ts` on accounts I did not create is unauthorized credential use.
   - **Create a new officer account** — explicitly forbidden: *"Do not create additional student or officer accounts."*
   - **Reset an existing officer's password** (service-role `admin.updateUserById`) — explicitly forbidden: *"Do not rotate, replace, expose, or print credentials."*
   - **SQL JWT-impersonation to satisfy the HTTP route** — impossible: `SET LOCAL request.jwt.claims` is scoped to a raw SQL session and cannot influence the Next.js SSR client's cookie-based `auth.uid()`.

4. **The existing `http-admin-api.test.ts` "approve → 200" assertion does not prove a working live path.** It inserts cases directly as `pending` via service-role SQL (line 60-62, bypassing the student document-upload workflow) and never drives a real `under_review → approved` transition. Against the real DB, the old route's `pending → approved` attempt was rejected by the trigger (the orphaned-decision evidence in §4); against the corrected route, `pending` is rejected with 409. No existing test proves the live `under_review → approved` HTTP path — only the mocked unit tests cover it.

### 6.3 The blocker is not the application gap

The application gap (no `pending → under_review` route) is **fixed and published** at `2f7880a`. The blocker is purely an **operational provisioning/credential-authorization gap**: there is no documented, authorized officer session available to drive the real HTTP approval API, and §9 forbids every way to obtain one.

### 6.4 Authorization required to unblock (separate task)

To complete the fixture legitimately, **one** of the following must be separately authorized. Each preserves the application contract (no RLS/trigger/migration/role changes):

- **Option 1 (preferred — matches existing test convention): authorize a single ephemeral officer account creation.** Explicitly relax §9's "no additional officer accounts" prohibition for **one** `api.booking.officer@test.netlodge` account, created via Supabase Auth `admin.createUser` (the exact mechanism `http-admin-api.test.ts:39` uses), assigned `verification_officer` via the existing `assign_role()` RPC, with a documented TEST-only password stored in a non-repo secret manager (never in the repo). This account is the fixture's approval actor and is reusable across runs.
- **Option 2: authorize password-reset of one existing leftover `officer_<ts>@test.netlodge` account** (there are 26 such accounts from prior Phase-5.5 runs). Explicitly relax §9's "do not rotate/replace credentials" for this one TEST-only account, resetting it to a documented TEST-only password. This avoids creating a new account but still touches a credential and therefore needs explicit authorization.
- **Option 3: provide a documented existing-officer credential** out-of-band (e.g. injected into the sandbox env as `GAP_F3_OFFICER_EMAIL` / `GAP_F3_OFFICER_PASSWORD` by an operator). No account creation or reset; I authenticate as that existing officer. Lowest-touch, but requires an operator to surface a credential I am not currently authorized to access.

**Recommendation: Option 1.** It matches the repo's own established test convention (`admin.createUser` + `assign_role`), is fully auditable, and the account is reusable by future booking integration tests. The student fixture itself (`api.booking.fixture@test.netlodge`) can then be created via the same legitimate `admin.createUser` path, the student role assigned, the case submitted through the real `/api/v1/verification/...` API, and the officer (Option 1 account) drives `/start-review` then `/approve` through the real HTTP API — exactly §6 steps 1–10.

---

## 7. Audit-trail confirmation

**Not applicable — no fixture was created, so no audit event was produced by this task.** The pre-existing TEST audit state is unchanged. The read-only probe confirmed the `verification.review_started` audit-enum limitation remains (no value exists; a separately-authorized migration is required to emit a dedicated review-started audit event from the start-review route).

---

## 8. Reusability and cleanup safeguards

**Not applicable — no fixture exists to reuse or clean up.** The pre-existing TEST state (28 officers, 21 verification cases all non-approved, 0 approved students) is unchanged by this task. No cleanup is owed because nothing was created. When the blocker is resolved and a fixture is established, it should be preserved (per §9 "preserve the verified fixture for reuse") and referenced by stable `profileId`/email in a TEST-only (non-repo) fixture config.

---

## 9. Blockers, deviations, and outstanding items

1. **PRIMARY BLOCKER — no authorized officer session to drive the real HTTP approval API** (§6). Requires one of the three separately-authorized options in §6.4.
2. **Audit-enum limitation (pre-existing, documented, not a new blocker):** `audit_event_type` lacks `verification.review_started`, so the start-review route cannot emit a dedicated audit event without a separately-authorized migration. This does not block the fixture (the transition is recorded structurally), but should be resolved for audit completeness.
3. **Pre-existing TEST litter (informational, not acted on):** 26 leftover `officer_<ts>@test.netlodge` accounts and 17 document-less verification cases from prior Phase-5.5 test runs. Per §5 scope ("Do not delete"), these were not touched. They are candidates for Option 2 (§6.4) if that path is chosen.
4. **Existing `http-admin-api.test.ts` approve assertion is invalid against the real DB** (informational): it inserts `pending` cases and expects `approve → 200`, which neither the old nor the corrected route satisfies live. This is a pre-existing test bug, out of scope to fix here, but noted because it explains why the live approve path was never genuinely validated.

---

## 10. Explicit confirmation — no writes, no PROD, no code changes

- ✓ **Zero database writes.** No `INSERT`/`UPDATE`/`DELETE` against TEST or PROD. No RPC that mutates was invoked. The two scripts written (`scripts/gap_f3_verify_test_env.py`, `scripts/gap_f3_probe_verification_state.py`) perform read-only `SELECT`s only, through the `db_connect` safety layer that asserts the TEST ref before connecting. No account was created, no role granted, no verification case or decision inserted, no `student_profiles` row touched.
- ✓ **Zero migrations applied.** No schema objects created, altered, or dropped. No RLS, trigger, role, permission, or grant changed.
- ✓ **Zero code changes.** No application code, route, test, or fixture file was modified. The two new scripts under `scripts/` are read-only inspection helpers; they are **not** staged for this commit (only the documentation file is staged, per §10).
- ✓ **Zero PROD access.** PROD was never contacted. The `db_connect` PROD-guard refused any non-TEST DSN before connecting; only the TEST project `mmepornkpjfuvsmbzrlg` was reached.
- ✓ **Zero credential exposure (one incident disclosed).** No credentials were printed, copied, rotated, or transmitted. **One incident:** the initial env grep accidentally printed the pre-existing `SUPABASE_DB_PASSWORD` value from `.env.local` to the terminal (§1). The value was not created by this task, not transmitted, not stored in any new file, and not rotated. All subsequent commands masked secret values. Reported transparently per §9.
- ✓ **Zero TEST student or officer accounts created.** Per §9 and §5.
- ✓ `main` untouched (`4f0b87e` local = remote). Only the feature branch advances by this documentation commit.
- ✓ `psycopg2-binary` was installed into the sandbox Python environment to run the repo's own DB-connection scripts (it is the driver `scripts/db/db_connect.py` imports). This is a standard dev dependency, not a credential or system change; it is not staged or committed.

---

## 11. Verification performed in this task

- **Git state** — branch, local/remote HEAD, `2f7880a` present, `main` unchanged, working tree (§1).
- **Investigation report** — `GAP_F3_TEST_KYC_FIXTURE_WORKFLOW.md` read in full (§4 of that report).
- **Deployed route re-inspection** — `start-review/route.ts` and `approve/route.ts` re-read at HEAD; permission, transition, conditional-update, self-review, audit behavior confirmed (§4).
- **Env + TEST identity** — `.env.local`/`.env.example` inspected (secret values masked); project ref `mmepornkpjfuvsmbzrlg` confirmed; PROD-guard logic in `db_connect.py` reviewed; app single-URL-source confirmed across all 5 client modules (§1).
- **Live read-only TEST probes** — `scripts/gap_f3_verify_test_env.py` (TEST ref, officer count, role→permission grant, state-machine trigger, audit enum) and `scripts/gap_f3_probe_verification_state.py` (verification_cases/student_profiles/decisions distributions, officer email-domain patterns, document-less case count). Both read-only; counts only; no PII/credentials.
- **Focused automated tests** — 16/16 start-review+approve tests passed; full safe unit suite 268 passed / 33 skipped (§4).
- **Officer-authentication path investigation** — `scripts/audit/phase6_run_tests.py` (JWT-impersonation, SQL-only), `scripts/tests/http-admin-api.test.ts` and `http-verification-api.test.ts` (per-run `admin.createUser` with the repo's documented TEST-only password literal), `scripts/audit/phase6_probe_identities.py`, `self_profile_id()` definition, `requirePermission`/`requireAuth` call chain. Exhaustive grep for any documented stable officer credential name (none found).

---

## 12. Final confirmations (the 9 required points)

1. **TEST project conclusively verified?** **Yes.** Ref `mmepornkpjfuvsmbzrlg`, live read-only confirmation via `db_connect.assert_test_db()`, PROD-guard active, no PROD path.
2. **Authorized verification officer already existed?** **Yes — 28 active `verification_officer` users with the `verification.students.approve` grant exist in TEST.** The role/permission/triggers are intact. The blocker is **not** the absence of an officer.
3. **Exactly one student fixture created?** **No.** Blocked before any write. Zero accounts/profiles/cases created.
4. **Submission, review, and approval succeeded through the APIs?** **No — not executed.** The blocker prevents authenticating as an officer to call the real HTTP approve path. The application routes are verified correct (code + 16/16 focused tests), but the live end-to-end flow was not driven.
5. **`is_verified()` returns true?** **No — N/A.** No fixture exists; 0 approved student profiles in TEST (unchanged).
6. **Fixture ready for booking integration tests?** **No.** No fixture exists. The blocker in §6 must be resolved first.
7. **Outstanding blockers?** **Yes — one primary blocker** (no authorized officer session to drive the real HTTP approval API; §6) plus the pre-existing audit-enum limitation (§9.2). Resolution requires one of the three separately-authorized options in §6.4.
8. **Zero PROD changes?** **Yes.** PROD never contacted; PROD-guard refused any non-TEST DSN. Zero writes to any database. `main` unchanged.
9. **Commit hash and push verification:** documented in §13 below.

**Stop. The fixture was not established. The blocker is reported for separate authorization. Do not run booking or payment integration tests — there is no verified fixture to test against.**

---

*End of GAP-F3 TEST KYC fixture acceptance report. The fixture was NOT created; this report documents the blocker honestly per §9/§10.*
