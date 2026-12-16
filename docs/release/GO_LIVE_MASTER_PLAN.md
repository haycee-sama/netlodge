# NetLodge Go-Live Master Plan

**Repository:** `haycee-sama/netlodge`  
**Working branch:** `feature/agent-delegated-operations`  
**Pull request:** [#11 — Agent delegated property operations](https://github.com/haycee-sama/netlodge/pull/11)  
**Release rule:** Keep the PR draft and unmerged. Do not modify `main`, Production Supabase, Production Vercel, or live Paystack settings without explicit approval.

## Baseline and operating rules

- Restored working branch to commit `6d40350e7745506b1f88e2bd670e42dd17f9e11f` (`Add recurring Christmas treatment to NetLodge logo`) on 2026-12-16.
- The restoration used a force-with-lease check against the previously observed branch head `274318420daf765b42281011cec52c4ac5f4c1e0`.
- Verified PR #11 now points to the restored commit, remains open and draft, and is not merged.
- `main` was not changed. No Production deployment, Production database operation, live payment, or PR merge was performed.
- Treat all database facts as environment-specific. Local CI replay, Supabase TEST, and Production are separate evidence sets.

## Phase tracker

| Phase | Scope | Owner | Status | Exit evidence |
|---|---|---|---|---|
| 1 | Repository stabilization and baseline CI | ChatGPT-led | In progress | Exact-head CI green; root causes fixed; branch/main relationship documented; clean reviewable history |
| 2 | Complete role-based application journeys | ChatGPT-led, user acceptance | Not started | Student, Landlord, Agent, Support, Finance, Operations, Risk, Verification, Super Admin and Root Admin acceptance |
| 3 | Database certification | ChatGPT-led; user confirms environment access | Not started | Migration replay, TEST ledger/schema/RLS/function/grant/storage checks and backup/restore evidence |
| 4 | Security and authorization certification | ChatGPT-led | Not started | Route-by-route authorization, validation, rate-limit, isolation, IDOR and privilege-boundary evidence |
| 5 | Booking, Paystack and financial integrity | Shared | Not started | TEST checkout/webhook/refund/payout/reconciliation and concurrency evidence |
| 6 | Notifications and communications | Shared | Not started | Email/SMS delivery, retry/idempotency, event coverage and recipient-isolation evidence |
| 7 | Frontend and user acceptance | Shared | Not started | Responsive, accessibility, role-by-role and public marketplace acceptance |
| 8 | Infrastructure and operational readiness | Shared | Not started | Vercel/Supabase configuration, observability, cron/worker, rollback and smoke-test evidence |
| 9 | Release approval | User approval required | Not started | Consolidated release report, backup confirmation and explicit merge/release approval |
| 10 | Production release and stabilization | Shared; user authorizes production actions | Not started | Authorized deployment, production smoke tests and post-release monitoring |

## Phase 1 — Repository stabilization

### Verified baseline facts

- Branch head is `6d40350e7745506b1f88e2bd670e42dd17f9e11f`.
- PR #11 is open, draft, and unmerged; its base is `main`.
- The branch and `main` are reported as diverged. At the time of the baseline comparison, the feature branch was 1,672 commits ahead and 2 commits behind. This must be reconciled deliberately; do not merge or rebase blindly.
- The target commit contains 265 SQL files under `supabase/migrations/`, 33 SQL rollback files under `supabase/rollback/`, 3 SQL files under `supabase/tests/`, and 3 legacy migration files. Migration filename/version conventions are mixed (legacy short numeric versions and timestamp versions); fresh replay is the authority for whether the current tree is valid.
- A new GitHub Actions run was triggered for the restored commit: [run #49797789745](https://github.com/haycee-sama/netlodge/actions/runs/49797789745). At initial inspection, TypeScript had passed and lint plus the disposable local Supabase startup were still running. No final result is assumed.

### Work items

- [x] Restore the feature branch to the requested commit using a force-with-lease guard.
- [x] Verify branch head and PR state after restoration.
- [x] Trigger/observe exact-head CI on the restored commit.
- [ ] Record final TypeScript, lint, unit-test, production-build and fresh migration-replay results.
- [ ] Diagnose and fix every failing check without weakening authorization, MFA, RLS, payment, or TEST-environment protections.
- [ ] Inspect and resolve the 1,672-ahead / 2-behind branch relationship against current `main`, preserving the user's requested baseline and the two mainline changes.
- [ ] Verify the exact resulting branch head and rerun full CI after any fixes.
- [ ] Keep PR #11 draft and unmerged until all later release gates pass.

### Phase 1 evidence log

| Date | Evidence | Result |
|---|---|---|
| 2026-12-16 | Branch ref update with expected old SHA | Restored to `6d40350e7745506b1f88e2bd670e42dd17f9e11f` |
| 2026-12-16 | PR #11 metadata after restoration | Open, draft, unmerged; head matches requested commit |
| 2026-12-16 | GitHub Actions run #49797789745 | In progress at initial inspection; final result pending |
| 2026-12-16 | Compare feature branch with `main` | Diverged: 1,672 ahead, 2 behind; reconciliation pending |

## User-controlled approvals and actions

The user retains control of:
- Supplying/confirming which Supabase project is TEST and which is Production.
- Entering credentials and secrets directly into the relevant provider dashboards; never paste service-role, Paystack live, or other production secrets into chat.
- Paystack business verification, live payment activation, sender/domain ownership, billing and provider funding.
- Real-device acceptance and real-money testing.
- Confirming backup/restore readiness and explicitly approving PR merge and Production release.

ChatGPT may inspect and modify repository code, tests, migrations and documentation on the feature branch; run available CI and TEST-only checks; review deployment evidence; and prepare release instructions. It must not represent an unperformed provider-dashboard action or Production check as complete.
