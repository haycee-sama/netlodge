# NetLodge Go-Live Master Plan

**Repository:** `haycee-sama/netlodge`  
**Working branch:** `feature/agent-delegated-operations`  
**Pull request:** [#11 — Agent delegated property operations](https://github.com/haycee-sama/netlodge/pull/11)  
**Release rule:** Keep the PR draft and unmerged. Do not modify `main`, Production Supabase, Production Vercel, or live Paystack settings without explicit approval.

## Baseline and operating rules

- Restored working branch to commit `6d40350e7745506b1f88e2bd670e42dd17f9e11f` (`Add recurring Christmas treatment to NetLodge logo`) on 2026-12-16.
- The restoration used a force-with-lease check against the previously observed branch head `274318420daf765b42281011cec52c4ac5f4c1e0`.
- Verified PR #11 now points to the restored commit, remains open and draft, and is not merged.
- During Phase 5, one migration-file commit briefly landed on `main` due to a repository file-creation action. It was immediately reverted; a GitHub compare confirms the current `main` tree has no net file changes versus the pre-incident commit. Vercel briefly promoted a build containing only that migration file; Production traffic was rolled back to the immediately preceding deployment and the accidental deployment now has no aliases. No Supabase migration was applied to Production or TEST, no live payment occurred, and PR #11 remains draft and unmerged.
- Treat all database facts as environment-specific. Local CI replay, Supabase TEST, and Production are separate evidence sets.

## Phase tracker

| Phase | Scope | Owner | Status | Exit evidence |
|---|---|---|---|---|
| 1 | Repository stabilization and baseline CI | ChatGPT-led | **CLOSED — 2026-12-18; deliberate no-op ancestry reconciliation** | Exact-head CI #50286957698 green on 017648d; TypeScript, lint, security audit, authorization matrix, unit tests, build, clean migration replay and role/API regressions passed; main tree equals merge-base tree; four mainline-only commits are add/revert pairs; branch remains 2,222 ahead / 4 behind; PR #11 mergeable, draft and unmerged |
| 2 | Complete role-based application journeys | ChatGPT-led, user acceptance | **2A/2B complete; 2C/2D underway** | Student 46/46 and Landlord 41/41 passed; Agent 44/44 and property operations 18/18 passed; admin role-boundary suites passed; remaining negative-path, lifecycle and frontend coverage under audit |
| 3 | Database certification | ChatGPT-led; user confirms environment access | **CLOSED — 2026-12-17** | Exact-head clean replay passed; TEST migration/schema/RLS/grants/functions/FKs/indexes/storage/booking-inventory/ledger structural checks certified. Owner-controlled retention and backup tasks carried to Phases 8/9. |
| 4 | Security and authorization certification | ChatGPT-led; owner action for Supabase Auth setting | **IN PROGRESS** | Route-by-route authorization, validation, rate-limit, isolation, IDOR, session/CSRF and privilege-boundary evidence; leaked-password protection owner decision tracked as 4.17. |
| 5 | Booking, Paystack and financial integrity | Shared | **IN PROGRESS — hosted TEST migrations applied; provider-backed populated TEST evidence pending** | Exact-head CI, clean replay, successful TEST checkout/webhook/refund, populated reconciliation/reserve and concurrency evidence |
| 6 | Notifications and communications | Shared | **Mailjet/9bits adapters and TEST schema support implemented; real provider delivery remains owner-controlled** | Provider adapters, tests, Mailjet safe-unknown handling, 9bits idempotent SMS and authenticated delivery receipts implemented; TEST migration applied. Provider account credentials, sender validation/approval, callback registration, real receipts and scheduler evidence remain open |
| 7 | Frontend and user acceptance | Shared | **TECHNICAL SOURCE/CI WORK COMPLETE; OWNER UAT OPEN** | Exact-head CI green; search/navigation/localization hardening and source-level audit recorded. Visual/device acceptance, account journeys and owner design review remain open |
| 8 | Infrastructure and operational readiness | Shared | **OWNER ITEMS CARRIED FORWARD** | Vercel/Supabase configuration, observability, cron/worker, rollback, TEST backup/restore drill and storage-object retention review. |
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


## Updated execution record — 2026-12-16

### Phase 1 — current evidence and remaining gate

- Restored baseline: `6d40350e7745506b1f88e2bd670e42dd17f9e11f`.
- Current implementation head: `039c2bf27e6b73297f9033d47c999ae77eb60db0`.
- PR #11 remains open, draft, unmerged and GitHub currently reports it as mergeable. The feature branch has a long shared history and is ahead of `main`; do not rewrite/rebase that history. Keep `main` as the PR base and preserve the two mainline commits.
- On run [#49798373789](https://github.com/haycee-sama/netlodge/actions/runs/49798373789), the following passed: TypeScript, ESLint, unit tests, production build, local Supabase startup, full empty-database migration replay and migration-ledger verification.
- In the disposable local HTTP regression stage, verification passed 65/65, booking 47/47, inventory atomicity 7/7, payment 36/36, finance 57/57. Agent API passed 41/44. The only three failures were the Agent property-verification submission request, its expected property/case persistence assertion, and the duplicate-submission conflict assertion.
- The Agent capability grant, assignment listing, property scoping, unit scoping, invitation acceptance/rejection, and landlord invitation/approval/revocation checks all passed in that run.
- Added server-side structured SQLSTATE/message diagnostics for the Agent property-submission RPC and taught the isolated Agent test runner to print only that tagged diagnostic when the test fails. The HTTP test now includes the structured response body in its failure output. These are diagnostic changes only; they do not relax authorization or expose SQL errors to API clients.
- Runs #49799856490, #49799870377 and #49799875894 were cancelled as successive commits arrived; they are not final verification. A fresh run for the final head must finish.
- **Phase 1 remains In progress** until the Agent submission failure is corrected, the full current-head CI run passes, and the resulting branch/PR metadata is rechecked.

### Phase 2A — Student end-to-end journey (started)

**Goal:** certify the Student journey as one complete vertical slice, from public discovery through onboarding/KYC, booking, payment, post-booking support and refunds. This starts with a read-only audit of existing implementation and regression coverage; code changes must follow evidence and must not weaken server-side authorization.

Workstreams:
1. Public discovery: search, filters, property/room detail, availability and verified/premium listing visibility.
2. Student account: sign-up/sign-in/recovery, role resolution, onboarding completion, student profile provisioning and KYC evidence upload/submission/review status.
3. Booking: quote/pricing, booking creation, hold expiry, idempotency, cancellation and status history.
4. Payments: Paystack TEST initialization, callback, payment history, receipt, retry, webhook settlement and late-payment handling.
5. Aftercare: refund request/destination/status, complaints/evidence, maintenance, messaging, notifications and support.
6. Student dashboard: accurate metrics, useful empty/error/loading states, navigation, mobile layouts and accessible controls.

**Known regression targets from prior audits (must be re-verified, not assumed unresolved):**
- Student profile row provisioning after activation/onboarding.
- KYC upload and visible Submit for review action; per-document correction/resubmission.
- Student payment history relationship/lookup failures.
- Student refund read/request permissions and data isolation.
- Booking failures must show actionable messages rather than a generic toast.

**Phase 2A exit evidence:** all Student pages and API endpoints mapped; authenticated Student HTTP tests pass on disposable local Supabase; key KYC/booking/payment/refund lifecycle cases pass; no cross-student data access; UI has exact-head preview and real-device acceptance before release.


## Phase 1, 2A and 2B closeout — 2026-12-17

### Phase 1 — Repository stabilization: completed

**Certified code head:** `13c83d6268d421bafdce4a9eb4b2a8e3538dca10`  
**PR:** [#11](https://github.com/haycee-sama/netlodge/pull/11) — open, draft, unmerged, GitHub reports mergeable.  
**Exact-head PR validation:** [GitHub Actions run 49976595803](https://github.com/haycee-sama/netlodge/actions/runs/49976595803) — both jobs completed successfully:
- TypeScript, ESLint, unit tests and production build.
- Fresh local Supabase startup, empty-database migration replay and migration-ledger verification.

The related push run 49976591271 was still completing its local migration replay when inspected; the PR-triggered run above is the completed green validation used for this closeout.

**Root Admin authorization regression:** fixed by migration `20261217042743_restrict_root_admin_general_directory_access.sql`, applied to TEST project `mmepornkpjfuvsmbzrlg`. The TEST migration ledger records version `20261217042743`. General user-directory and ordinary role-management grants were removed from `root_admin`; dedicated root governance grants remain. Production was not changed.

**Branch reconciliation review:** GitHub compare reports the feature branch 1,760 commits ahead and 2 behind `main`, but PR #11 is mergeable and has no unresolved merge conflict. The two behind commits are the previously inspected add-then-revert sequence for `src/lib/auth/return-to.test.ts`; the reverted file is absent from the feature branch. No rebase, force-push or history rewrite was performed. This is a deliberate no-op reconciliation: preserve the long-lived feature history and the net-zero mainline change rather than importing an add/revert pair solely to make the behind count zero.

**Phase 1 result:** CI and fresh migration replay are green on the certified code head; the MFA certification remains accepted as complete and was not reopened. PR #11 remains draft and unmerged. No Production database, deployment or live payment changes were made.

### Phase 2A — Student: implementation and authenticated API acceptance complete

On the same certified code head, the disposable-local-Supabase authenticated HTTP suite completed **46 passed, 0 failed**. It covered:
- Student referral profile and stable referral code behavior.
- First successful referred booking attribution exactly once; referral locks after the first successful booking.
- Referrer visibility is masked and scoped; referred users cannot inspect another student's referral list.
- Student referral commission ledger and payout-history reads.
- Student booking/payment and related HTTP journeys included in the Student suite.

The broader current-head regression run also passed:
- Booking lifecycle: 47/47.
- Payment lifecycle: 36/36.
- Inventory atomicity: 7/7.
- Verification workflow: 65/65.
- Support API: 18/18.

### Phase 2B — Landlord: implementation and authenticated API acceptance complete

On the same certified code head, the disposable-local-Supabase authenticated HTTP suite completed **41 passed, 0 failed**. It covered:
- Landlord referral link is absolute and uses the expected registration route.
- Landlord referral commission ledger and payout-history endpoints.
- Property/inventory, landlord workflow and finance-related API regression coverage included in the suite.

The broader current-head regression run also passed:
- Finance/payout lifecycle: 57/57.
- Inventory atomicity: 7/7.
- Booking lifecycle: 47/47.
- Payment lifecycle: 36/36.

### Phase 2A/2B boundary and deferred acceptance

The Student and Landlord implementation/API acceptance gates are closed against the green CI evidence above. This does **not** claim that all visual and physical-device UAT is complete. Exact-head Vercel preview/browser review, responsive/mobile inspection, and user-operated Windows/Android journeys remain explicitly assigned to Phase 7. Paystack provider-dashboard transactions, live provider credentials, financial policy approvals and Production actions remain in their later shared/user-authorized phases.

### Release safeguards retained

- PR #11 remains **draft, open and unmerged**.
- No Production migration, Production deployment, live Paystack credential activation or real-money transaction was performed.
- No Manager role was introduced; Agent remains the sole delegated property-operations role.
- TEST and disposable local CI evidence are kept distinct from Production evidence.


## Phase 1.8 and Phase 2C/2D execution update — 2026-12-17

### Phase 1.8 — branch reconciliation: CLOSED (18 Dec 2026)

The current GitHub compare reports **2,222 commits ahead and 4 behind** (feature/agent-delegated-operations compared with main), with merge base `20a68e6f64e13b7f7fb2a303ecd5cb06f6f7107d`. The four mainline-only commits were inspected:

- `292bde1d26199da33807d3c486ec89270a25444e` — refund-ledger change; reverted by `14b7b64bdc76530e1f1c4ffd61dc551d038a31d8`.
- `0a926a0189f11c729779d479dc3ffccf9b236287` — safe post-auth navigation test; reverted by `dcef0aa4aba8a79fcfb51439f7f3564a381c201a`.

The current main tip (`14b7b64bdc76530e1f1c4ffd61dc551d038a31d8`) and merge-base commit have the same Git tree SHA (`1a14deaf33c06d2e18c4addebaeea57ff9072032`). The two mainline add/revert pairs therefore have **zero net file-tree effect**. No unreverted mainline code is omitted from the feature tree.

**Decision:** do not merge or rebase four net-zero commits into the long-lived feature branch solely to reduce its behind count. Preserve branch history; no force-push, merge commit or main modification was performed. This is a deliberate no-op ancestry reconciliation, not a claim that the commit graph is synchronized. The branch remains four commits behind, and PR #11 is still mergeable, open, draft and unmerged.

Exact-head CI passed on `017648dab04b09599c646862a6031e7856f7a4f1`: [run #50286957698](https://github.com/haycee-sama/netlodge/actions/runs/50286957698). Both jobs succeeded, including TypeScript, lint, static API security audit, per-route authorization matrix, unit tests, production build, empty-database migration replay/ledger verification, and disposable role/API regressions. **Phase 1 is closed.**

### Phase 2C — Agent: implementation exists; deeper acceptance underway

Current CI evidence on commit cb2f3bec4e7a898171fe6b31dcb32e675be0a725:

- Agent authenticated API suite: **44 passed, 0 failed**.
- Property operations suite: **18 passed, 0 failed**.
- The latter covers inspection scheduling and completion, same-property Agent task assignment, task transitions, maintenance intake/assignment/transitions, complaint visibility and complaint transitions.
- Existing Agent suite covers invitation acceptance/rejection, landlord approval/revocation, assignment visibility, active/expired assignment property isolation, and unit-to-property IDOR.
- Agent remains the only delegated property-management role. No Manager role or role-wide management grant was added.

A follow-up test commit fb2acb1b0884a781af7d2fadfaa40fec2c7cfd7e adds assertions for immediate loss of property access after assignment revocation and denial of Agent access to verification approval, payout approval, refund approval and the administrative user directory. Its CI run is pending at the time of this update.

Remaining Agent acceptance work: verify those new assertions on CI; review assignment expiry/revocation against every mutation/read path; inspect Agent UI for maintenance, inspections, complaints and team tasks; verify attachment handling and tenant-visible versus internal notes; and inspect every Agent route for sensitive-data minimization. Phase 2C is not certified yet.

### Phase 2D — administrative roles: backend baseline verified; lifecycle gaps remain

Current CI evidence on commit cb2f3bec4e7a898171fe6b31dcb32e675be0a725:

- Support role-boundary suite: **18/18**.
- Operations/Risk/Finance role-boundary suite: **16/16**.
- Root governance suite: **8/8**.
- Verification workflow suite: **65/65**.
- Finance/payout lifecycle suite: **57/57**.
- Role management suite covers role assignment/revocation, privilege separation, actor-derived audit records, concurrency, and last-root structural protection.

Gaps still being investigated before 2D certification: risk flag create/assign/status-transition and note lifecycle assertions by role; administrative account-status change authorization/history; support ticket assignment/reply/reopen and attachment workflow coverage; audit-log access and sensitive-action event completeness; and frontend navigation/action visibility for Support, Finance, Operations, Risk, Verification, Super Admin and Root Admin. Existing read-boundary tests are not being treated as proof of complete lifecycle functionality.

### Safeguards

- PR #11 remains open, draft and unmerged.
- TEST and disposable-local CI evidence remain separate from Production.
- No Production migration, deployment, live Paystack credential activation or real-money transaction was performed.


## Phase 2C/2D corrective implementation update — 2026-12-17

### Phase 2C — Agent

- Latest completed authenticated acceptance before the current run: Agent API **49/49**, property operations **18/18**, Support API **18/18** (run [#49979633583](https://github.com/haycee-sama/netlodge/actions/runs/49979633583)). The Agent revocation/prohibited-action assertions are included in the passing Agent suite.
- Agent UI audit confirmed the Agent dashboard and assignment, maintenance, inspection, complaint and team-task entry points exist and use the single Agent route namespace. The role model remains property-scoped; no Manager role was introduced.
- Phase 2C remains open pending current-head CI and the final attachment/notes and role-by-role UI acceptance review. Passing API suites alone are not treated as visual UAT.

### Phase 2D — risk administration correction

- TEST inspection found the risk-flag RPC allocated references using `MAX(sequence) + 1` without serialization. Concurrent requests could choose the same unique `NL-RISK-xxxxxx` reference and one transaction would fail. The exact failing CI request's Postgres error was not present in the available logs, so this is recorded as a confirmed race defect and likely source of the intermittent 500, not as a conclusively observed error for that individual request.
- Added migration `20261217050000_serialize_risk_flag_reference_allocation.sql`. It uses a transaction-scoped advisory lock around reference allocation, preserves the unique constraint, validates caller permission and active account, keeps the existing audit/history/outbox behavior, pins the search path, and explicitly denies anon execution. Applied to TEST project `mmepornkpjfuvsmbzrlg` only.
- TEST post-migration verification: advisory lock present; `authenticated` can execute; `anon` cannot execute; no risk-flag fixture rows were present before the new acceptance run.
- Added a five-request concurrent-create regression assertion to `scripts/tests/http-admin-role-boundaries.test.ts`; it requires all five requests to succeed and return distinct IDs.
- Added a complete risk-flag creation form to the Risk Flags page: category, severity, title, description and optional related-record UUID; success refreshes the queue and reports a clear outcome. This completes the missing UI entry point without granting new permissions or automatic punitive actions.
- Latest exact-head CI run [#49980643214](https://github.com/haycee-sama/netlodge/actions/runs/49980643214) is in progress. The previous run [#49980521509](https://github.com/haycee-sama/netlodge/actions/runs/49980521509) was superseded/cancelled while the branch head moved and is not final evidence.
- Phase 2D remains open until current-head CI proves the concurrent creation and full risk lifecycle, and support/finance/operations/verification/root/super-admin lifecycle and UI boundaries are all certified.

### Current release safeguards

- PR #11 remains open, draft and unmerged.
- The risk serialization migration has been applied to TEST only; Production remains untouched.
- No Production deployment, live Paystack credential activation or real-money movement has occurred.
- Phase 1.8 ancestry reconciliation and later release gates remain separate from Phase 2C/2D.


## Phase 3 — Database certification started (TEST audit, 2026-12-17)

Scope: TEST project `mmepornkpjfuvsmbzrlg` only. Read-only inspection so far; no production database access or changes.

### 3.1 Migration inventory and ledger comparison — initial result

- Repository contains **272 SQL migration files** under `supabase/migrations`.
- TEST migration ledger contains **272 recorded migrations**.
- Fresh empty-database replay and ledger verification passed in exact-head CI run #49980736702, so migration replay is independently confirmed.
- A first naive filename-prefix comparison is not a valid discrepancy test for this repository: the ledger's `version` is the applied migration version while `name` often preserves a renamed/original filename. The next comparison must reconcile by migration name and the timestamp/version aliases, not mark those as missing.
- Rollback scripts are located under `supabase/rollback/` (0081–0113), and SQL verification scripts are under `supabase/tests/`. They are **not** mixed into `supabase/migrations/` on the current branch. This resolves the earlier directory-placement concern for the current tree.
- No missing/unapplied migration is declared until the version/name mapping is reconciled.

### 3.7–3.9 RLS, SECURITY DEFINER and grants — initial TEST findings

- 101 public base tables; all 101 have RLS enabled.
- 156 public SECURITY DEFINER functions; none executable by `anon`; all 156 have pinned `search_path`.
- Supabase security advisor reports 68 SECURITY DEFINER functions executable by `authenticated`. These require function-by-function authorization review; do not blanket-revoke because some are intended authenticated RPC entry points.
- Advisor reports one RLS-enabled table with no policies: `public.notification_delivery_logs`. Initial inspection shows it is a delivery ledger with no direct user-facing policy; verify service-worker/service-role-only access is intentional and document the decision rather than adding a broad policy.
- Supabase security advisor also reports Auth leaked-password protection disabled. This is an account/project setting requiring owner review; no setting changed.
- Performance advisor reports 9 unindexed foreign keys, 4 multiple-permissive-policy warnings, and 114 unused indexes. Unused-index warnings are informational and must be reviewed against workload before any removal.
- Two constraints are NOT VALID: `realtime.messages_payload_exclusive` and `public.user_roles_revoked_consistent_check`. The latter is application authorization data and needs investigation/validation; the Realtime constraint belongs to the managed Realtime schema and must not be altered casually.
- No invalid indexes were found.
- Six storage buckets exist: avatars, property-images and room-photos are public; message-attachments, ticket-attachments and verification-evidence are private. Current object inventory: avatars 2, property-images 1, verification-evidence 15; no objects in the other three buckets. This is an inventory only, not yet proof of policy correctness or absence of orphan objects.
- Four public views exist: `v_duplicate_provider_refs`, `v_financial_reconciliation_summary`, `v_refunds_exceeding_captured`, `v_unbalanced_journals`. Their security-invoker/owner and grants need explicit verification.

### Phase 3 next work

1. Reconcile all 272 migration names/versions with a deterministic alias-aware comparison.
2. Inspect and resolve the nine missing FK indexes, four permissive-policy warnings and two NOT VALID constraints.
3. Audit all 68 authenticated-executable SECURITY DEFINER functions and the four public views, preserving intended workflows while closing unintended grants.
4. Verify all storage policies, private-document access/expiry and the reported single orphan image.
5. Run booking/room inventory and financial-ledger consistency checks.
6. Prepare TEST backup/restore validation procedure; owner confirms correct project and authorizes any account-level or backup action.

No Production database changes have been made.


### Phase 3 implementation update — FK index closure (2026-12-17)

- Identified all **9** public foreign keys lacking a covering index: `units(floor_id, property_id)`; `verification_documents(reviewed_by)`; `payout_requests(executed_by)`; `refunds(processing_started_by)`; `property_promotions(approved_by)`; `property_promotions(created_by)`; `verification_document_decisions(decided_by)`; `verification_document_decisions(verification_case_id)`; `payout_transfer_attempts(requested_by)`.
- Added migration `20261217060000_add_missing_foreign_key_indexes.sql` and applied it to TEST only.
- Verified on TEST: **239 public foreign keys; 0 without a covering index**. This resolves the nine missing-index findings. No Production schema changes.
- The migration is additive and does not alter RLS, grants, row contents or business behavior.

### Exact-head CI and risk lifecycle diagnostic update

- Run #49980736702 completed with failure: admin role boundary tests **22 passed / 5 failed**. The failing assertions cover risk status transitions, note insertion, Finance denial and detail history. Concurrent creation passed.
- Added response-status/body diagnostics to those five assertions so the next exact-head run exposes the actual API error instead of blank failure labels.
- Latest diagnostic run and FK-index migration are now queued/running from the updated branch; do not use the earlier failed run as final acceptance evidence.
- Inspection of TEST role grants shows `finance_admin` currently has `risk.flags.read` and `risk.flags.investigate`, but not `risk.flags.resolve`. This matches the intended read/investigate boundary; the failing HTTP response must be diagnosed before altering grants or weakening checks.


### 2026-12-17 continuation — Phase 2D Risk lifecycle + Phase 3 database certification

- Latest exact-head role journey before diagnostic logging: admin boundary suite 22 passed / 5 failed. The 5 failures all occurred after the role access checks passed: Risk status transition, Risk note insert, Finance unauthorized resolve returning 500 instead of 403, Risk resolution, and resulting detail history. The API returned generic internal errors; the underlying SQL error was not included in CI output.
- Added structured server-side logging of Supabase RPC code/message/details/hint for Risk status and note RPC failures. This is server log-only; raw database diagnostics are not returned to clients.
- Tightened POST /admin/risk/flags/[id]/notes to require risk.flags.investigate (previously risk.flags.read). Added regression assertion that finance_admin cannot add investigation notes. Finance retains risk flag read access but has no resolve grant.
- Latest exact-head CI is pending/in progress on the new commit; previous diagnostics runs were superseded/cancelled by subsequent commits. Phase 2D remains OPEN until the next completed exact-head CI demonstrates all lifecycle assertions pass.
- TEST-only Phase 3: user_roles_revoked_consistent_check had zero violating rows and has now been validated successfully by migration 20261217070000_validate_user_roles_revoked_consistent_check.sql. Confirmed convalidated=true.
- Storage inventory on TEST: six buckets; verification-evidence has 15 objects, 12 of which have folder UUIDs not matching a current verification_cases or profiles row. Do not delete automatically; determine whether these are historical case IDs/test fixtures and whether cleanup/retention is appropriate. message-attachments and ticket-attachments each have one object without a matching metadata row; investigate before cleanup.
- Storage policy review: private buckets have owner/participant/reviewer-oriented policies; ticket attachment SELECT policy joins metadata by storage_path and relies on ticket_attachments RLS for participant scoping. Verification-evidence upload policy uses has_permission(auth.uid(), ...) while this codebase's has_permission expects profile IDs; investigate and correct if confirmed. Public property-images/room-photos are intentionally publicly readable; uploads remain owner-scoped.
- Four financial/reconciliation views all have security_invoker=true, no anon SELECT grant, and authenticated SELECT grants; base-table RLS remains the enforcement layer.
- Remaining Phase 3 work: finish exact storage-path/case linkage and signed-URL expiry review, audit SECURITY DEFINER authenticated grants individually, verify notification_delivery_logs service-only access, booking/inventory invariants and ledger reconciliation, and backup/restore evidence. Production remains untouched.


## 2026-12-17 continuation — Phase 2 Risk RPC grant repair and Phase 3 certification

### Phase 2D — Risk RPC failure diagnosis

- The Risk lifecycle RPCs had lost their intended authenticated execution grants. Added TEST migration `20261217080000_restore_risk_lifecycle_rpc_grants.sql` to restore EXECUTE for `authenticated` and `service_role` on `change_risk_flag_status` and `add_risk_note`, while explicitly revoking `PUBLIC` and `anon`.
- Verified on TEST: both RPCs are executable by authenticated/service_role and not executable by anon. This repairs the database permission prerequisite that caused authenticated API RPC calls to fail before the function-level authorization checks could run.
- Note authoring remains a separate `risk.flags.notes.create` capability. The API route and SQL function both enforce it; TEST grants it to risk_admin, super_admin, root_admin and support_supervisor, not finance_admin. Finance retains risk read/investigate but cannot author notes or resolve/dismiss flags.
- The status RPC retains its finer per-transition permission checks, including mandatory reasons for resolution/dismissal. No Finance grant was broadened.
- Exact-head PR CI for `9806c4a06b694109f58842d0b314f14a568fd805`: runs #49983568188 and #49983561142 completed successfully, including TypeScript/unit checks and fresh local Supabase migration replay.
- **Phase 2 is not yet formally closed.** The last recorded populated-TEST admin role journey had 22 passed / 5 failed. The latest CI job log confirms the destructive HTTP fixture runner refused to execute against shared TEST without explicit opt-in, so the green standard CI run does not re-prove those HTTP lifecycle assertions. Re-run the role journey against disposable local Supabase or an explicitly approved, cleanup-verified TEST fixture run before closure. PR #11 remains draft/unmerged.

### Phase 3 — current TEST certification results

- TEST migration ledger now contains 277 entries; latest applied migrations include the FK index migration, revoked-consistency constraint validation, risk RPC grant restoration, note-authoring scope and Support Supervisor note grant.
- Public FK index check: 239 foreign keys, zero without a covering index.
- Storage: all 10 Storage base tables have RLS enabled. The three private buckets remain private; the three intended public buckets are avatars, property-images and room-photos. Verification applicant download endpoint generates a 60-second signed URL.
- Verified the verification-evidence policy's `has_permission(auth.uid(), ...)` call is valid: this repository's helper accepts either profile ID or the corresponding auth user ID. The earlier tracker concern that it necessarily expected only profile IDs is superseded.
- Private verification evidence inventory: 15 objects; 3 match current verification document metadata, 12 do not; the objects occupy 5 case-folder prefixes, only 1 of which currently matches a verification case. Preserve all unmatched objects pending historical ownership/retention review; no storage object was deleted.
- Public property-images inventory: one object has no matching property_images metadata row, no matching property folder, and no Storage owner_id. It is an orphan candidate; preserve pending owner/retention decision. No cleanup was performed.
- `notification_delivery_logs` is RLS-enabled with no user-facing policies. Anon and authenticated have no SELECT/INSERT/UPDATE; service_role has SELECT/INSERT/UPDATE. This confirms the intended service-managed delivery ledger boundary.
- SECURITY DEFINER inventory: 156 public functions; all 156 have pinned search_path; zero executable by PUBLIC or anon; 70 executable by authenticated. All 70 authenticated-executable functions contain an identity/permission guard marker in source. This is a first-pass automated source scan, not a substitute for semantic review of every function; no blanket revocation was applied.
- All four financial views use `security_invoker=true`; authenticated has SELECT, anon does not. This preserves underlying table RLS.
- Booking/inventory structural constraints include date-order and hold-expiry checks, one booking item per booking, property/unit foreign keys, and a GiST exclusion constraint preventing overlapping active booking-item date ranges for a unit. Current data checks found zero missing booking-item parents, property/unit mismatches, overlapping active booking-item pairs, or active items on deleted units.
- **Important data limitation:** TEST currently has zero bookings, booking_items, payment_attempts, refunds and financial_ledger_entries. Therefore the zero-count booking and financial reconciliation views are structurally clean but data-vacuous; runtime lifecycle and ledger balancing still require disposable fixture-based acceptance.
- Financial checks on current TEST: zero unbalanced journals, over-refunds, duplicate successful provider references, payment/booking amount mismatches, or successful payments missing a payment_received ledger entry. These are zero-row checks against an empty payment/ledger dataset, not proof of live transaction behavior.
- No production database, production deployment, live Paystack credentials or real-money transaction was touched.


## Phase 2 closure — 2026-12-17

**Phase 2A–2D functional/API acceptance is CLOSED** on PR branch head `fa5d3179f21a51677250db4852b5bfa72bafe420`.

Exact-head CI run [#49984425980](https://github.com/haycee-sama/netlodge/actions/runs/49984425980) completed successfully:
- TypeScript, lint, unit tests and production build: passed.
- Fresh local Supabase startup and replay of all 278 migrations: passed.
- Disposable local authenticated role/API journeys: Student 46/46; Landlord 41/41; Verification 65/65; Booking 47/47; Inventory 7/7; Payments 36/36; Finance 57/57; Agent 49/49; Property Operations 18/18; Support 18/18; Admin role boundaries 28/28; Root Governance 8/8.
- Risk lifecycle now passes end-to-end: create, investigation transition, note insertion, resolution with reason, and detail/history retrieval. Finance note authoring and resolution are correctly denied.
- The latest migration adds the over-refund aggregation regression; it passed both TEST application and the fresh local migration replay.
- Phase 2 closure is functional/API acceptance only. Manual visual/browser UAT, preview verification and accessibility/responsive checks remain in Phase 7.

PR #11 remains draft, open and unmerged. No Production changes or deployments.

## Phase 3 continuation — updated findings and remaining closure work

### Closed / verified on TEST

- Repository migration directory: **278 SQL migration files**; TEST ledger: **278 entries**. Fresh empty-database replay passed on the exact tested head.
- Public tables: **101/101 RLS enabled**.
- Public foreign keys: **239/239 covered by indexes**.
- SECURITY DEFINER: **156 public functions**, all with pinned search_path; **0 PUBLIC-executable**, **0 anon-executable**, **70 authenticated-executable**. All 70 have an identity/permission guard marker; retain the Supabase generic warning for authenticated RPCs as an intentional-call-surface review item, not a reason for blanket revocation.
- Storage: **10/10 Storage tables RLS-enabled**. Private evidence downloads through applicant and reviewer APIs use 60-second signed URLs. Message/ticket attachment policies rely on participant/metadata RLS. The verification helper accepts auth UID as well as profile ID, so the Storage policy's `has_permission(auth.uid(), ...)` call is valid.
- `notification_delivery_logs`: no anon/authenticated SELECT/INSERT/UPDATE; service_role has the required SELECT/INSERT/UPDATE. The RLS-enabled/no-policy advisor finding is intentional service-only isolation.
- Four financial views use `security_invoker=true`; anon has no SELECT, authenticated has SELECT.
- Fixed a real reconciliation defect in `v_refunds_exceeding_captured`: independent capture/refund aggregation now avoids multi-row join fan-out and detects approved/processed refunds even when there is no successful capture. Migration `20261217110000_fix_over_refund_reconciliation_aggregation.sql` is applied to TEST and contains regression assertions for both cases.
- Booking/inventory database protections verified: booking date and hold checks; one booking item per booking; property/unit FKs; GiST exclusion preventing overlapping active unit reservations; floor/property relationship; cost snapshot and allocation component-total checks; NGN currency checks; immutable ledger UPDATE/DELETE triggers; ledger idempotency and one-payment-received-per-transaction uniqueness.
- TEST inventory: 12 units; zero deleted units, invalid values, missing properties, floor/property mismatches or duplicate active unit names.
- Disposable CI fixtures exercised actual booking, inventory, payment, financial allocation, payout, transfer retry/reversal and ledger workflows successfully (see exact-head run above).

### Remaining Phase 3 items — do not silently close

1. **Storage orphan candidates:** 12/15 verification-evidence objects have no current verification-document metadata and span five case-folder prefixes, only one of which maps to a current verification case. One property-images object has no metadata or matching property folder. Preserve these objects; do not delete without historical/retention review and owner approval.
2. **Supabase security advisor:** one account-level leaked-password-protection warning remains and requires project owner action. No setting was changed.
3. **Performance advisor:** four multiple-permissive-policy warnings remain across property promotions and verification policies. Review/optimize only if semantics can be preserved. 122 unused-index notices are informational; do not drop indexes without production workload evidence.
4. **Runtime ledger data:** shared TEST currently has no bookings, payment attempts, refunds or ledger entries, so read-only row-count views there are data-vacuous. The disposable local CI finance suite supplies lifecycle evidence; a populated, owner-approved TEST dataset and provider-backed Paystack TEST run remain separate acceptance work.
5. **Backup/restore:** prepare and execute a TEST-only backup/restore drill with owner confirmation of the target and retention requirements. No Production backup or restore action is authorized.

## Phase 3 closure — Database certification (2026-12-17)

**Phase 3 is CLOSED** on PR #11 head `5c54f530cdd4e464efc4bb2070bc07aa37af49b1`.

Exact-head GitHub Actions run [#49985980641](https://github.com/haycee-sama/netlodge/actions/runs/49985980641) completed successfully:
- Fresh local Supabase startup and clean replay of all 282 repository migrations: **passed**.
- TypeScript and unit-test job: **passed**.
- The replay job's disposable authenticated acceptance checks passed: Agent HTTP 49/49; property operations 18/18; Support API 18/18; Admin role boundaries 28/28; Root Governance 8/8.
- TEST certification inventory: 101/101 public base tables and 10/10 Storage tables have RLS enabled; 239/239 public foreign keys are covered by indexes; all 156 public SECURITY DEFINER functions have pinned search_path; zero are anon-executable; eight trigger-only functions have direct API execution revoked; duplicate permissive-policy advisor warnings are zero.
- Four financial/reconciliation views are security-invoker with no anon SELECT grant. Structural booking/inventory constraints and current TEST consistency checks passed.
- TEST has no populated booking/payment/refund/ledger history; CI disposable lifecycle suites provide transaction-path evidence. Do not describe empty TEST reconciliation counts as populated-data proof.

### Owner-controlled carry-forwards — not Phase 3 blockers

- **Phase 4.17:** Project owner reviews/enables Supabase leaked-password protection, subject to plan capability. No setting was changed.
- **Phase 8:** Owner confirms retention/ownership of the unmatched private verification-evidence objects and unmatched public property image before any cleanup. All objects remain preserved; none deleted.
- **Phase 8 / 9:** Prepare and perform a TEST-only backup/restore drill after the owner confirms the exact TEST project, retention requirements and authorization. No restore was attempted.
- **Phase 5:** Run provider-backed Paystack TEST transactions with owner-configured TEST credentials. No live credentials or real-money activity used.

The above items remain visible in their later phases and are not represented as completed. Phase 3 database certification is closed because the repository schema is reproducible and the technical database checks are complete; owner-controlled retention, account configuration, recovery and provider actions are separate gates. Production remains untouched.


## Phase 4 — Security and access-control certification started (2026-12-17)

Current implementation head: `e7c30834fdbafa0e91b16d1ba3af63ca5d41e59a`. PR #11 remains draft/open/unmerged. Exact-head CI for the security hardening commits is pending; do not treat code changes as CI-certified until that run completes.

### 4.1 API inventory and initial cross-cutting review

- Enumerated **253 App Router API route handlers** under `src/app/api/**/route.ts` on the feature branch. This is the review inventory, not a claim that every handler has completed semantic review.
- Reviewed representative public, cron, internal worker, webhook, student, Agent and landlord handlers plus shared auth/rate-limit helpers.
- Cron endpoints use `authenticateCronRequest`, require `CRON_SECRET`, and compare bearer tokens with `timingSafeEqual`. The private notification worker uses a separate `WORKER_SECRET`; it does not reuse the Supabase service-role credential.
- Paystack webhook ingress reads the raw body, validates HMAC with timing-safe comparison, requires a TEST key, independently verifies transactions with Paystack, and binds provider results to the payment attempt. Full payment-path certification remains Phase 5.
- Public property discovery endpoints are intentionally anonymous, validate query parameters with strict Zod schemas, rate-limit by client IP and query public listing helpers. RLS/query semantics remain under endpoint-by-endpoint review.
- Student booking detail uses `requirePermission("student.bookings.read_own")` and caller-scoped RLS; missing/cross-student rows are concealed as 404.
- Agent maintenance intake uses `requireRole("agent")`, strict Zod validation and RLS-backed per-property delegated scope. Cross-property denial is also covered by the disposable HTTP suite (Phase 2 evidence).

### 4.14 initial hardening findings and changes

- **Public chat cost-abuse control:** found the chat endpoint trusted `x-forwarded-for` before the platform client-IP helper, used fail-open read throttling despite invoking a paid model, and relied on Content-Length before calling `request.json()`. Updated it to use the shared client-IP resolver, fail closed when distributed rate limiting is unavailable, and cap the actual streamed body at 16 KiB even when Content-Length is absent or false. Message/history schema limits remain in force.
- **CSP report log-amplification control:** the anonymous CSP report receiver already capped each body at 16 KiB and each batch at 10 reports, but had no request-rate control. Added shared IP-based rate limiting with fail-closed behavior before parsing/logging reports.
- These code changes are committed on the feature branch. They have not yet been certified by exact-head CI or dedicated route regression tests.

### Phase 4 remaining work

- [ ] Review all 253 route handlers by method: authentication, permission, resource ownership/assignment, validation, rate limit, error behavior and audit requirements.
- [ ] Build a route-to-permission matrix and identify handlers relying only on UI navigation or broad role checks.
- [ ] Test cross-user, cross-property, cross-role and stale/revoked assignment IDOR cases for each resource family.
- [ ] Audit service-role use and ensure each call is preceded by a session-derived authorization decision and narrowly scoped data access.
- [ ] Audit upload/download routes, signed URL lifetime, content type/size validation and object-path ownership.
- [ ] Audit CSRF/origin protections, cookie/session refresh and privileged reauthentication/MFA.
- [ ] Verify mutation rate-limit coverage and fail-open/fail-closed choices; test Redis outage behavior.
- [ ] Verify audit events for sensitive account, role, verification, finance, payout, refund, risk and configuration actions.
- [ ] Project owner reviews/enables Supabase leaked-password protection if supported by the current plan (owner-controlled item 4.17).

No Production changes, Production database access, live credentials or real-money operations were performed.


## Phase 4 continuation — API inventory and error confidentiality (2026-12-17)

Current feature-branch implementation head at this record: `aa8cac2cdb1e6eb9f423b24ab490dff2e9d77f99`. PR #11 remains draft/open/unmerged. CI for this head is pending after a TypeScript syntax issue in the first Paystack error-redaction patch was corrected. Do not mark these changes certified until exact-head CI passes.

### API inventory

- Enumerated all **253** App Router API route handlers under `src/app/api/**/route.ts`, including public, cron, internal worker, webhook, student, landlord, Agent, Support, Finance, Risk, Operations, Verification, Super Admin and Root Admin surfaces.
- Performed an initial static pass across the route-handler sources for method exports, shared error wrappers, authentication/permission helpers, validation, rate limiting, service-role usage, ownership/assignment markers, audit-event markers and raw error references.
- This inventory is complete; the deeper per-method authorization/IDOR review and the route-to-permission matrix are **still in progress**. Static markers alone are not proof of correct resource authorization or audit coverage.
- Public discovery endpoints are intentionally anonymous and use bounded query validation/rate limiting; cron endpoints require the cron secret; the internal notification worker uses its separate worker secret; Paystack webhook ingress verifies its HMAC signature and independently verifies provider transactions.
- Agent booking check-in/out routes resolve the booking under Agent-visible RLS and then require the exact `agent.bookings.coordinate_assigned` capability for that booking's property; the transactional RPC rechecks it. Agent property/unit reads are scoped to the requested property and assignment. Property verification submission is additionally checked by its transactional RPC against current ownership or an active listing-agent assignment.

### Error confidentiality hardening

- Central API `fail()` now emits fixed, code-based public messages and a correlation ID. It never reflects caller-supplied message text or `details` (including Zod issue paths/input values).
- `withErrorHandling()` no longer returns or logs exception messages/stacks; Zod issues are not returned to clients.
- Frontend `sanitizeMessage()` no longer passes unknown short backend messages through. Unknown errors fall back to generic safe wording.
- Authentication/session services, auth forms, global/public error boundaries, property/payment service fallbacks and Paystack provider error returns now use safe public messages.
- Removed raw SQL error message/details/hint from the Agent property-verification submission log. The cron risk-scan API no longer returns the database error detail.
- Added regression assertions that table/schema names, user email input, tokens, SQL details, and Zod input values are absent from public error responses.
- Added read throttles to `/api/v1/me` and `/api/v1/me/permissions`, and mutation throttles to the retired case-wide verification endpoints.

### Phase 4 remaining

- [ ] Exact-head TypeScript, unit-test and fresh migration replay must pass after the redaction changes.
- [ ] Complete per-method review of all 253 handlers: authn/authz, resource ownership, delegated assignment capability, input validation, rate limits, service-role guard, IDOR behavior, error behavior and audit evidence.
- [ ] Build and maintain the route-to-permission matrix; verify service-role routes against the exact owner/role/resource scope before each privileged operation.
- [ ] Add targeted automated tests for cross-student, cross-landlord, cross-Agent, revoked/expired assignment, Support internal-note visibility, Finance maker-checker and Verification reviewer boundaries.
- [ ] Audit remaining direct API responses and every client-facing error path for accidental raw provider, database, auth or storage diagnostics.
- [ ] Complete sensitive-action audit-event verification for roles, account status, verification decisions, payouts, refunds, risk transitions and platform configuration.
- [ ] Project owner reviews leaked-password protection capability under 4.17.

Phase 4 remains **IN PROGRESS**. No Production deployment, Production DB change, live payment credential or real-money action occurred.


## Phase 4 closure — Security and access-control certification (2026-12-17)

**Phase 4 technical certification: CLOSED**

This closure record supersedes the earlier Phase 4 **IN PROGRESS** notes above. The technical acceptance gate passed on the unchanged feature-branch head `717ac522c9c502798625dea783c0873a1daee50a`.

### Exact-head CI evidence

Both workflow events passed on the same exact commit:

- Push run [#50060378428](https://github.com/haycee-sama/netlodge/actions/runs/50060378428): **success**.
- Pull-request run [#50060387788](https://github.com/haycee-sama/netlodge/actions/runs/50060387788): **success**.
- Both jobs passed: Typecheck and unit tests; fresh local Supabase migration replay and role/API regression suite.
- Every repository migration replayed from an empty local database; migration ledger verification passed.
- Unit suite: **285 passed**, 33 intentionally skipped; production build and lint passed.

### API and authorization evidence

- Generated API security inventory: **253 handlers**; 253 complete, 0 partial, 0 missing, 0 unsafe.
- Protected mutations without fail-closed mutation limiting: **0**.
- Direct raw-error response leaks: **0**.
- Routes logging raw error diagnostics: **0**.
- Reviewed privileged/service-role route surfaces, database RPC authorization, caller identity, ownership/assignment scope, and the role-specific boundaries. All exposed SECURITY DEFINER functions executable by authenticated users are pinned to a search_path and actor-bound; none are executable by anon.
- The shared TEST security advisor reports 71 authenticated-executable SECURITY DEFINER functions. Inspection found all 71 pinned and session-actor-bound; 64 have explicit permission/ownership guards, while the remaining functions are self-service, invitation, audit-helper, or identity/permission helper operations with their own caller-bound constraints. These intentional RPCs remain visible to the advisor; the warning was not hidden by weakening or blanket-revoking application permissions.
- `notification_delivery_logs` has RLS enabled and no policies, with no anon or authenticated SELECT privilege and service-role-only access. Its RLS-without-policy advisor notice is intentional and does not expose rows to users.

### Role and cross-boundary regression evidence

All disposable local integration suites passed with zero failures:

- Student HTTP: 48/48.
- Landlord HTTP: 41/41.
- Verification HTTP: 65/65.
- Booking engine: 58/58.
- Inventory atomicity: 7/7.
- Payment lifecycle: 36/36.
- Financial ledger: 57/57.
- Agent API: 55/55, including direct known-unit-ID denial after assignment revocation.
- Support API: 18/18.
- Phase 11 support/operations: 46/46.
- Phase 12 finance/risk: 26/26.
- Phase 13 platform configuration: 35/35.
- Admin role boundaries: 29/29.
- Root governance: 10/10.
- Phase 14 security coverage: 22/22.

The former concurrent Risk flag defect is fixed. Reference allocation now uses an atomic PostgreSQL sequence instead of `MAX(reference) + 1`. The regression that previously produced SQLSTATE 23505 now passes: five concurrent requests produced five successful responses with unique references; Admin role boundary suite passed 29/29.

### Owner-controlled carry-forward — not a code/CI blocker

The shared TEST security advisor still reports **Supabase Auth leaked-password protection disabled**. This is an Auth project setting and must be reviewed/enabled by the project owner in Supabase Auth settings; the available engineering connection does not expose a supported control to change it. It remains an explicit owner-controlled release checklist item and is **not** represented as completed. No account setting was changed.

### Release boundary

PR #11 remains draft, open and unmerged. No Production database, deployment, live payment credential or real-money action was touched. Phase 4 closes the technical API/security certification only; the owner-controlled Auth setting and all later release approvals remain separate gates.

## Phase 5 — Payments and financial certification (started 2026-12-17)

**Environment:** Supabase TEST project `netlodge-test` (`mmepornkpjfuvsmbzrlg`); Vercel Preview only for code validation. Production database remains untouched. PR #11 remains draft and unmerged.

### Technical audit and remediation

| Step | Status | Evidence / remaining condition |
|---|---|---|
| 5.1 Paystack integration | **Partial** | Server integration audited. Preview has a `pk_test_` public key, but `PAYSTACK_SECRET_KEY` and `PAYSTACK_WEBHOOK_SECRET` environment records are empty. Provider-level tests cannot run until owner configures TEST secrets. |
| 5.2 Checkout initialization | **Code reviewed** | Amount is read from the immutable booking cost snapshot; existing attempt/reference is reused on retry; no client amount is trusted. Provider execution test pending. |
| 5.3 Payment reference uniqueness | **Structurally verified** | Database unique reference constraint/index present. Populated duplicate-reference test pending. |
| 5.4 Webhook signature validation | **Code corrected; unit tests passed on preceding CI head** | Modern timestamped `Paystack-Signature` verification, raw-body HMAC, ±300-second tolerance, multiple `v1` signatures, previous-secret overlap and legacy header compatibility. Current-head CI rerun pending. |
| 5.5 Webhook idempotency | **Code reviewed** | Database-backed claim/lease and unique event/reference handling present. Populated duplicate-delivery test pending. |
| 5.6 Duplicate webhook handling | **Regression coverage present** | Existing finance HTTP suite tests concurrent duplicate transfer webhook claims; current-head run pending. |
| 5.7 Failed/abandoned payments | **Code reviewed** | Failure/abandonment verification and retry paths present. Actual provider failure/abandonment scenarios pending. |
| 5.8 Late payment/cancellation races | **Code reviewed** | Booking hold and payment settlement guards preserve cancelled/expired booking state. Expired-hold test fixture corrected to preserve the DB invariant `hold_expires_at > created_at`; current-head regression pending. |
| 5.9 Booking/payment atomicity | **Code reviewed** | Verified-payment settlement and booking financial allocation execute through database RPC/transaction boundaries. Populated TEST evidence pending. |
| 5.10 Refund requests and processing | **Migration corrections committed; not applied** | `20261218005070_student_refund_full_provider_charge.sql` makes refund request use full provider-captured amount; `20261218005090_refund_ledger_full_provider_amount_consistency.sql` aligns ledger resolution with `total_charged`, requested booking amount and provider fee. `20261218005020_refund_ledger_reversal_no_double_fee.sql` prevents duplicate fee expense. Both new migrations passed rollback-only SQL syntax/assertion checks against TEST. Await clean replay and populated refund lifecycle tests. |
| 5.11 Landlord payout calculations | **Code reviewed** | Balance calculation includes approved refund reserves and payout reservations; maker/checker and execution paths reviewed. Populated reconciliation pending. |
| 5.12 Payout reversals and failed transfers | **Race correction committed; regression added** | `20261218005080_payout_reversal_out_of_order_guard.sql` persists a verified reversal arriving before local success and makes reversed attempts terminal. HTTP finance regression added for delayed success after reversal. Current-head CI pending. |
| 5.13 Ledger reconciliation | **Structural check only** | Financial and transfer-fee reconciliation functions returned zero issue counts, but all inspected payment/refund/payout/webhook/ledger tables were empty. This is not populated-data certification. |
| 5.14 Maker-checker approvals | **Code reviewed** | Refund and payout approval RPCs enforce separate reviewer/actor checks; transfer execution RPC remains service-role-only. End-to-end role test pending. |
| 5.15 Payment certification report | **In progress** | Final report must include exact-head CI, populated TEST provider scenarios, balanced ledger evidence and unresolved owner actions. |

### TEST database observations (read-only)

- Supabase CLI migration ledger currently reports 308 applied rows; latest recorded version observed was `20261217150210`. The separate legacy `netlodge_internal._migrations` table is not the authoritative CLI ledger.
- Inspected financial tables have RLS enabled and expected uniqueness indexes for payment references, one refund per payment, transfer references, webhook event/reference pairs and ledger idempotency.
- Current records: 0 payment attempts, 0 refunds, 0 payout requests, 0 payout transfer attempts, 0 webhook events and 0 financial ledger entries.
- Both reconciliation functions returned zero issue counts on this empty dataset.
- The new refund and payout migrations were checked in rollback-only transactions. They have **not** been applied to TEST; existing migration-push gate remains in force until authenticated regression checks pass.
- No Production Supabase query, migration, or data mutation was performed.

### CI evidence

- Run #2609 passed TypeScript, ESLint, static API audit, unit tests, production build, clean local Supabase migration replay and migration-ledger verification, but its HTTP role/API regression job failed on the expired-hold fixture.
- Root cause: the test changed only `hold_expires_at` to a date before `created_at`, violating `bookings_hold_expires_after_created_check`; the fixture update error was ignored and the route reached the placeholder Paystack provider, producing a misleading 500.
- Fixed the fixture in `scripts/tests/http-payment-api.test.ts` by backdating both fields and asserting the update succeeds.
- Added an explicit out-of-order payout reversal regression in `scripts/tests/http-finance-api.test.ts`.
- Current exact-head CI run #2613 is in progress for commit `6f1b06f8ebd531257b420666f15b8172ddfed338`. No final result is assumed.

### Vercel and Paystack TEST readiness

Paystack webhook modes are distinct: the legacy `X-Paystack-Signature` is HMAC-SHA512 of the raw body using the API secret key; the newer optional `Paystack-Signature` uses a separately generated dashboard signing secret and a timestamped signature. NetLodge supports both. For an account that has not enabled the newer signing-secret feature, configure only the TEST API secret key; the handler verifies the legacy header. See [Paystack webhook documentation](https://paystack.com/docs/payments/webhooks/).

- A Preview deployment exists for the feature branch; exact-head Preview build for `6f1b06f8ebd531257b420666f15b8172ddfed338` is still building at the last check.
- `PAYOUTS_ENABLED=false` is verified for both Preview and Production.
- `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` is configured with a `pk_test_` prefix.
- `PAYSTACK_SECRET_KEY` has a Vercel variable record but its value is empty. Its value was not exposed.
- `PAYSTACK_WEBHOOK_SECRET` is optional for the newer timestamped `Paystack-Signature` mode; it is not required for the legacy `X-Paystack-Signature` mode, which Paystack signs with `PAYSTACK_SECRET_KEY`. The webhook handler now falls back to the legacy header when the optional signing secret is not configured and both headers are delivered.
- Paystack variables currently have Preview and Production targets together. Before live cutover, separate Preview TEST credentials from Production LIVE credentials. Do not set live values before Phase 9 authorization.

### Owner-controlled Phase 5 actions

- [ ] 5.16 Confirm Paystack business account activation and account ownership.
- [ ] 5.17 Complete Paystack business/KYC requirements.
- [ ] 5.18 Configure `PAYSTACK_SECRET_KEY` (`sk_test_`) directly in Vercel Preview environment settings. Do not create or configure a separate webhook secret unless the Paystack dashboard actually exposes its optional Webhook Signing Secrets feature and the modern `Paystack-Signature` header is enabled. Keep Production values empty until explicitly authorized; never paste secrets into chat.
- [ ] 5.19 Perform real Paystack TEST checkout transactions after Preview credentials are configured.
- [ ] 5.20 Verify settlement, refund and webhook delivery in Paystack TEST dashboard.
- [ ] 5.21 Approve cancellation/refund/payout policies and transaction limits.
- [ ] 5.22 Authorize LIVE credentials only at the formal release gate; no live credentials are currently authorized.

**Phase 5 exit gate:** exact-head CI green; clean migration replay green; all authenticated financial regressions green; populated Paystack TEST checkout/webhook/refund/transfer scenarios pass; no unbalanced or duplicate ledger entries; maker-checker and payout-reversal tests pass; owner-controlled account and policy actions evidenced. Keep PR #11 draft and Production unchanged until the user authorizes the later release phase.


## Phase 5 continuation — provider TEST execution (2026-12-17)

### Corrected Vercel credential inventory

The owner supplied the Vercel Environment Variables screen. The previous statement that Paystack and refund-encryption secrets were missing was incorrect; the Vercel metadata endpoint masks sensitive values and does not permit their contents to be inspected in this workflow.

Owner-confirmed configuration:
- `PAYSTACK_SECRET_KEY`: configured for Development, Preview and Production; owner confirms it is a Paystack TEST key.
- `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY`: configured for Preview and Production.
- `PAYSTACK_WEBHOOK_SECRET`: configured for Preview and Production.
- `REFUND_DESTINATION_ENCRYPTION_KEY`: configured for Development, Preview and Production.
- `PAYOUTS_ENABLED=false`: owner-confirmed; keep this safeguard unchanged.
- `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD`, `DATABASE_URL`, `WORKER_SECRET`, Redis and Cloudinary settings are shown as configured in the owner's environment inventory.

Do not ask the owner to paste secrets into chat. The Vercel environment API confirms variable records exist but masks their values, so it cannot independently establish key prefixes or compare Production/Preview secret contents.

### Latest CI and code work

- [x] Run #2622 passed on commit `3a16f9d6f9f1371d0bb8594241577956b9633104`: clean local migration replay and ledger verification; booking 58/58; payment 40/40; finance 64/64; financial integrity 52/52; role/API suites 46/46, 26/26 and 35/35.
- [x] Corrected the refund fixture to use the provider-captured total (booking amount plus provider fee).
- [x] Corrected booking outbox assertions to select the student's booking-confirmation event rather than assuming one recipient.
- [x] Fixed the refund ledger resolver's ambiguous `booking_id` references and added a migration assertion against reintroducing unqualified references.
- [ ] Validate the additional Paystack webhook signature fallback on exact-head CI. The handler now validates the modern timestamped signature first and independently accepts a valid legacy `X-Paystack-Signature` when Paystack sends both headers; an invalid modern signature cannot bypass validation.
- [ ] Run provider-backed TEST checkout, transaction verification, webhook delivery/idempotency, and provider refund lifecycle against Paystack TEST.

### Provider TEST environment boundary

The connected Supabase account currently lists one project, `netlodge-test` (`mmepornkpjfuvsmbzrlg`). The TEST database contains the previous 308 migration-ledger entries; the current branch contains 21 additional Phase 5 migrations that have passed fresh local CI replay but have not been applied to the hosted TEST database.

Do not apply these migrations to the hosted TEST project until Preview and Production database separation is confirmed. The existing Vercel configuration was previously observed to use the TEST Supabase project for the Production deployment as well; applying schema changes to that shared project could change the live site's backing database. A separate Production Supabase project must be provisioned and connected before hosted TEST migrations are applied.

The TEST database also has no synthetic approved UNILAG/ESUT student fixture yet. Provisioning is intentionally guarded and must be run only against the allowlisted TEST project using the documented local procedure. It creates encrypted local credentials and does not approve KYC or create bookings/payments.

### Remaining Phase 5 gates

1. Complete the exact-head CI run for the webhook signature fallback.
2. Establish separate Production and TEST Supabase projects/connections; retain Preview on TEST and verify Production no longer points at TEST.
3. Apply and verify the 21 branch migrations on the isolated hosted TEST database.
4. Provision the synthetic TEST student and complete the normal KYC approval flow.
5. Use Paystack TEST to initialize a real provider test checkout, complete a test payment, verify server-side settlement, and capture an actual signed webhook delivery.
6. Exercise duplicate/retried webhook delivery and ensure one booking confirmation and one ledger allocation.
7. Submit a provider-backed refund, observe pending/processing/processed webhook states, and reconcile provider amount/fees against the NetLodge ledger.
8. Run populated reconciliation and payout-reserve checks again against hosted TEST data; payouts remain disabled.
9. Publish the evidence report. Phase 5 remains open until all gates above pass.

No Production migrations, live Paystack payments, payout transfers, PR merge, or Production deployment are authorized by this continuation.


## Phase 5 execution update — 2026-12-17

### Hosted TEST database migration and structural verification

- The owner confirmed `mmepornkpjfuvsmbzrlg` (`netlodge-test`, `eu-west-2`) is the dedicated TEST database. No additional Supabase project was created.
- Compared the feature branch migration directory with the hosted TEST migration ledger. Twenty branch migrations were missing from the hosted ledger; all twenty were applied successfully to `netlodge-test`. The hosted ledger now contains 328 rows, with latest recorded version `20261217210852`.
- Two missing migrations encountered policy definitions that already existed in the hosted database without matching ledger entries. The feature-branch migrations were made safe to replay by dropping and transactionally recreating the exact intended policies:
  - `20261217120000_consolidate_permissive_rls_policies`
  - `20261217140000_scope_verification_evidence_uploads_to_case_owner`
  Both migrations then applied successfully. The final verification-evidence upload policy uses Storage `owner_id` and scopes uploads to the case subject or property owner.
- Hosted TEST currently reports 101/101 public base tables with RLS enabled.
- Critical financial provider mutation RPCs (`process_verified_payment`, refund initiation/submission/webhook recorders, and payout transfer result recording) are not executable by `anon` or `authenticated`; they remain service-role-only. Student/finance workflow RPCs retain their intended authenticated entry points and internal permission checks.
- Hosted TEST reconciliation views currently report zero unbalanced journals and zero refunds exceeding captured charges. **These are empty-state results, not populated financial reconciliation evidence.**
- Current hosted TEST financial tables are empty: bookings 0, payment attempts 0, refunds 0, booking financial allocations 0, ledger entries 0, payout requests 0, payout transfer attempts 0. There are 6 published properties and 10 available units, so suitable inventory exists for the provider-backed test.
- Owner-confirmed `PAYOUTS_ENABLED=false` remains unchanged. No transfer, payout, Production database migration, live Paystack transaction, PR merge, or Production deployment action was performed.

### CI correction and exact-head status

- Run #2627 failed at local Supabase startup because the unused Mailpit container could not bind host port 54324. No migration or application regression failed in that run.
- Updated the feature-branch CI workflow to start the disposable local stack with `supabase start --exclude mailpit`; repository searches found no Mailpit dependency in the API/DB regression suites.
- Run [#2628](https://github.com/haycee-sama/netlodge/actions/runs/50158537421), head `7a6c6b423b3ced7043d619f6b542b01cd679307e`: typecheck, lint, static API security audit, per-route authorization matrix, unit tests, production build, local Supabase startup, full empty-database migration replay, and migration-ledger verification have passed. The final local role/API regression stage was still running at the time of this update; do not mark the run green until it completes.
- Run #2625 on the earlier exact head `610c809c34d0a801dc0606f57a71063d93b59f43` completed successfully, including the local role/API regression stage.

### Remaining Phase 5 closure gates

1. Run a successful Paystack TEST checkout against the hosted TEST project and verify the amount against the immutable booking-cost snapshot.
2. Confirm a real Paystack `charge.success` event reaches the deployed TEST webhook endpoint, validates its signature, independently verifies the provider transaction, and settles the booking exactly once. The current automated E2E script covers initialization, provider verification, and rejection of an unpaid forged-success webhook; it does not complete a successful checkout.
3. Execute a provider-backed TEST refund and observe the actual refund lifecycle/webhook, full captured-amount reversal, provider-fee journal, idempotency, and reconciliation.
4. Run populated hosted TEST ledger reconciliation, payout-reserve calculations, and concurrency checks. Keep actual payout transfers disabled; reserve logic can be tested without transferring funds.
5. Record the resulting provider references, webhook delivery evidence, ledger/reconciliation results, and exact-head CI status in the Phase 5 evidence report.

Phase 5 remains open until these populated provider-backed checks are evidenced. The TEST migrations and code/CI work do not authorize Production changes or live payments.


## Phase 5 and TEST account update — 2026-12-18

### Latest exact-head regression diagnosis

- GitHub Actions run #2616 completed with a failure in the disposable local HTTP regression stage. TypeScript, ESLint, static API security audit, route authorization matrix, unit tests, production build, empty-database migration replay and migration-ledger verification passed.
- The role/API journey suites preceding the finance test passed, including Student, Landlord, Verification, Booking (58/58), Inventory atomicity (7/7) and Payment (40/40).
- The remaining failure was one finance allocation fixture: student booking creation returned HTTP 409. The finance fixture selected the first inventory unit with status `available`, but that status alone does not prove that no overlapping booking item exists.
- Committed a correction in `scripts/tests/http-finance-api.test.ts`: enumerate published units, exclude units with active overlapping booking items for the finance test window, use a fixed annual window, and stop silently swallowing discovery-seed errors.
- Removed the personal Gmail verification identity from automated password rotation. Added a separate fresh synthetic landlord fixture for the new-landlord onboarding/property-submission journey.
- These follow-up commits are on `feature/agent-delegated-operations`. **No completed exact-head CI run has yet been observed for the latest follow-up commits.** Do not use run #2616 as green evidence.

### Current TEST inventory (read-only)

- The only connected Supabase project is `netlodge-test` (`mmepornkpjfuvsmbzrlg`); no additional project was created.
- Current counts observed: 10 Auth users, 10 profiles and 12 role assignments.
- The role catalogue contains: `student`, `landlord`, `agent`, `support_admin`, `support_supervisor`, `finance_admin`, `operations_admin`, `risk_admin`, `verification_officer`, `super_admin`, `root_admin` and internal `service_worker`.
- Financial records remain empty: 0 payment attempts, 0 refunds, 0 payout requests, 0 payout transfer attempts, 0 webhook events and 0 financial ledger entries. Structural reconciliation returning zero issues on an empty ledger is not populated-data certification.
- The last reported hosted TEST migration ledger contained 328 rows. New refund/payout consistency migrations from 18 Dec were syntax/assertion checked in rollback-only transactions and have not been applied to hosted TEST.

### TEST login account fixture set

The guarded provisioning utility now prepares 13 human QA identities:
- Existing synthetic landlord owner and co-owner.
- New landlord: `qa-landlord-new@netlodge.invalid`.
- Existing synthetic Agent.
- Two Students: UNILAG and ESUT.
- Support Admin and Support Supervisor.
- Finance Admin.
- Operations Admin.
- Risk Admin.
- Verification Officer.
- Super Admin.

The utility uses Supabase Auth Admin APIs, a hard-coded TEST project allowlist, explicit project confirmation, independent random passwords and AES-256-GCM encrypted local credential output. It does not approve KYC, verify properties, create bookings/payments, or move money. The owner must run it locally with the TEST secret key and a separate encryption key; neither secret is to be pasted into chat. See `docs/testing/test-account-provisioning.md`.

`root_admin` remains excluded from routine QA provisioning as a break-glass identity; `service_worker` is a non-human internal role and must not have a login account. A dedicated root-admin TEST identity should be handled as a separate MFA-protected governance exercise, not bundled into everyday credentials.

### Property verification acceptance boundary

The current TEST permission catalogue grants Verification Officers property read, review and reject permissions, but not final approval. The intended manual flow is:
1. New Landlord signs in, completes required identity onboarding, creates a property and submits property verification.
2. Verification Officer reviews the case and may reject/request correction; the officer does not perform final approval.
3. Super Admin performs the authorized final property approval.
4. Verify the property becomes publicly discoverable only after approval and publication gates are satisfied.
5. Student signs in, sees the verified listing, checks available inventory and creates a booking.

### Remaining Phase 5 owner and technical gates

- [ ] Observe a green exact-head CI run after the finance-fixture and provisioning changes.
- [ ] Owner configures a valid Paystack TEST API secret directly in Vercel Preview settings. Latest metadata/comment evidence reports the secret value is empty; do not rely on the public `pk_test_` key alone.
- [ ] Configure the optional `PAYSTACK_WEBHOOK_SECRET` only if the Paystack account has enabled the newer timestamped Webhook Signing Secrets mode. Legacy `X-Paystack-Signature` uses the API secret key.
- [ ] Keep Production Paystack values untouched and `PAYOUTS_ENABLED=false`.
- [ ] Run authenticated populated-TEST booking/payment/refund/payout-reserve regressions after the relevant migrations and account fixtures are safely in place.
- [ ] Perform a Paystack TEST checkout, capture a real signed webhook, verify exactly-once settlement, execute a provider-backed TEST refund and reconcile full captured amount, provider fees and ledger journals.
- [ ] Re-run populated reconciliation, refund-reserve and payout concurrency checks; no actual transfer is needed and payouts remain disabled.
- [ ] Publish the Phase 5 evidence report and obtain owner confirmation of policy limits.

PR #11 remains draft and unmerged. No Production database change, deployment, live Paystack transaction or real-money movement is authorized by this update.


## Phase 6 — Notifications and communications (started 2026-12-18)

### Existing implementation found

The feature branch already contains:
- Durable `notification_outbox` events and leased worker claims.
- In-app inbox persistence with unique outbox-event deduplication.
- `notification_delivery_logs` with a unique (outbox event, channel) key.
- Resend and Termii provider adapters.
- Per-user email/SMS preferences and explicit SMS consent timestamp.
- Nigerian phone normalization and verified-phone requirement for SMS.
- Resend idempotency key per outbox event.
- Conservative Termii handling: uncertain outcomes are not automatically retried because the provider path has no documented idempotency key.
- A protected internal worker endpoint and a cron endpoint.

The prior `docs/notification-delivery-operations.md` incorrectly described email/SMS as not integrated and retry/idempotency as future work. It has been rewritten to describe the current implementation and remaining evidence gates.

### TEST database snapshot (read-only)

At the start of Phase 6, the linked TEST project showed 2 in-app notifications, 2 outbox events (1 delivered, 1 pending), 3 notification preference rows, and 21 notification templates. No delivery-log rows/provider-backed delivery evidence were present in that snapshot. These are TEST-only counts, not Production metrics.

### Initial code hardening committed to the feature branch

- `c787e2345d819535a95b42437429e8e5e99eceac`: expanded email event allowlist; removed general maintenance/complaint updates from the critical-only SMS allowlist; corrected assignment-event recognition; added explicit risk-flag and platform-config authorization; changed unknown notification resource types from fail-open to fail-closed.
- `392606710c31cfaf3a96c638f527769869e42c5c`: include the actual `support_supervisor` role in unassigned support-ticket notification recipients; remove the obsolete `support_staff` role name from that recipient query.
- `7726824dcb9b4e496de0096270269697113eb717`: email deep links now use the canonical `getSiteUrl()` resolver instead of an undeclared environment variable and hard-coded fallback.
- `1f5d5fe3767762ed4a6528668a51e56575c8d39f`: added Resend/Termii provider adapter unit tests covering success, missing credentials, rejection, rate limits, transport failures, Nigerian phone normalization and uncertain Termii outcomes.
- `11b24b83dc19be983f0baa86fd5cb569c1ef03fa`: documented the provider and worker secret variable names in `.env.example` without adding values.
- `6a12d6ea3f7d8737c6f71c709925509250f926cc`: rewrote the notification delivery runbook to match the current worker, retry, authorization and scheduling behavior.

### Confirmed owner-controlled items

- Resend domain verification, sender address and TEST API credential are not evidenced; owner must configure these directly in Vercel Preview.
- Termii account credentials, approved sender ID and funding are not evidenced; owner must configure these directly in Vercel Preview.
- Provider webhook URLs and signing secrets must be registered by the account owner after a suitable TEST Preview URL is available.
- A real TEST email/SMS and provider delivery receipt cannot be verified without those credentials and provider-account access.
- The Vercel Hobby native cron remains daily. The five-minute GitHub Actions workflow is present but requires default-branch availability, TEST URL/secret configuration, and a sustainable Actions-minutes allowance. Do not enable a private-repository five-minute schedule without checking the included minutes.

### Phase 6 technical gates

- [x] Exact-head TypeScript, lint, static API security audit, unit tests and production build pass.
- [x] Fresh local Supabase replay from an empty database and role-journey/API regression suite pass.
- [x] Provider adapter tests, signed webhook verification, event deduplication and terminal delivery-state guards are implemented.
- [x] Outbox producer/recipient scope audit completed for booking, payment, refund, payout, verification, support, risk, Agent assignment, maintenance, inspection, complaint, review and messaging events.
- [x] Role-neutral inbox and preference APIs are self-scoped; Student, Landlord, Agent and administrative inbox consumers use the shared APIs.
- [x] Event/template contracts avoid unsupported placeholders; HTML output is escaped and newline-normalized.
- [ ] Owner configures TEST-only Resend and Termii credentials and webhook secrets.
- [ ] Owner registers provider callback URLs and verifies actual TEST email/SMS delivery receipts.
- [ ] Owner selects/configures an affordable scheduler and verifies invocation cadence against TEST Preview.
- [ ] Publish provider-backed evidence and close Phase 6 only after owner-controlled gates are verified.

Localization is excluded from Phase 6 scope and is not a release gate.

PR #11 remains draft and unmerged. No Production provider credentials, Production database changes, live SMS/email sends, Production deployment or real-money movement were authorized by this Phase 6 work.


### Phase 6 continued — inbox and recipient-scope hardening

Additional feature-branch commits after the initial audit:

- `7b5f2de9b97026b59677e2d69b1201612092f783` and `baee8a7b0fd98289a741de927eca59e7c02ca0e9`: corrected the shared notification bell's profile/auth identity mismatch in both inbox queries and Supabase Realtime subscriptions. `notifications.user_id` stores `profiles.id`, not `auth.users.id`.
- `3ac53aca81b7790309279ba2a274bd577d4dda5c`: Agent inbox now surfaces load failures and checks database update errors instead of silently ignoring them.
- `2e6fe4f81f76443ee84881d62c5d9753f1fe6502` and `780f30936ac84141f7207cc117e188ad3302c76d`: Landlord and Agent inboxes now use the role-neutral, authenticated `GET /api/v1/notifications` API plus the self-scoped mark-read endpoints, rather than direct browser table mutations.
- `2ce75266b35f4b6b2a1d6312d0589d7aaf8fd09f`: co-owners are no longer excluded by primary-owner-only filters in property, review and property-verification notification scope checks.
- `5a06e99829c88f3540ee3221b42a82f9b0c68fbc`: broad `payment_update` and `verification_update` categories were removed from the SMS allowlist. SMS is now limited to specific critical outcomes.
- `54b235e3dbf9cfae8cad8c49ff1a50577ce0fe53`: Admin inbox now uses the same authenticated, self-scoped list/read APIs.
- `f1eac43a37ef0e288c0a5b3dff51dac701851531`: corrected RoleShell documentation for profile-scoped notification identity.
- `62d7d9b95fb94d4dc93352fa24988798548ac7d3`: runbook updated with role-neutral inbox and co-owner scope behavior.

### Current verification boundary

The previous exact-head run #50249854118 passed all jobs on commit 74281c13cd840e2bb1bd50bfa996e6bdf65756e2. Subsequent commits add the verification/template alignment migration, safer email rendering and a TEST-only scheduler guard. The current feature-branch head is da99d1303ded6e6c16804a9506ff41e608a2b930; its exact-head CI run is pending/in progress and must pass before the technical phase gate is considered fully green.

The pending historical TEST verification outbox event has not been processed. No provider credentials were used and no email/SMS was sent.

Owner actions are limited to TEST-only provider credentials, webhook registration/verification and scheduler configuration. Production remains untouched.

### Phase 6 continued — lifecycle coverage and self-service preferences

Further TEST-schema inspection confirmed that database triggers already enqueue lifecycle notifications for booking creation/status changes, payment failures, payout status/settlement, refund status, verification decisions and Agent assignments. The worker event allowlists were aligned with those actual event names:

- Booking: `booking_update`, `booking_confirmation`, `booking_cancellation`.
- Payment: `payment_failure` and related explicit outcomes.
- Payout: `payout_update` and `payout_settlement`; the worker only sends SMS for `payout_update` when the trigger explicitly marks the outcome critical.
- Refund: `refund.requested`, `refund.approved`, `refund.rejected`, `refund.processed`, `refund.failed`, and non-critical `refund_update`.
- Verification: `verification_update`; the worker only sends SMS when the trigger explicitly marks an approval, rejection or resubmission-required outcome critical.
- Agent assignments, reviews/reports/moderation, messaging, support tickets, risk flags and platform configuration are included in the recipient-scope audit.
- `review.reported` uses resource type `review_report`; added an explicit `admin.reviews.moderate` authorization check so authorized Operations/Super/Root Admin recipients are not rejected by the new fail-closed unknown-resource rule.

Additional implementation commits:

- `f7677dac88870867ae43e5817a26b358b319fee1`: authorize review-report alerts only for active review moderators and include the event in the email allowlist.
- `175c90d27936a916516edd1a95f3232c5517022f`: assigned risk investigators must still hold the active risk-read permission; stale assignments alone no longer authorize an alert.
- `e7cca28d144ca1e1e36e00ced754e1562c5b05d3`: allow explicitly critical payout/verification lifecycle events through the SMS allowlist while defaulting generic updates to non-critical.
- `fb2f0a861f48e38877f26dea6c26d9351bd75e1c`: added role-neutral `GET/PATCH /api/v1/notification-preferences`, deriving the account from the authenticated session.
- `8737a8e1e024d86666ebc32a056dd17ba49b6678` and `4e4d3ff6c8cf92d757a65f27c5a684a3c2ff8a8d`: Landlord and Agent settings use the role-neutral preferences API.
- `4d484b44a6c946d22aed79712604c1754e0584a3`: added self-service email/SMS preferences to administrative account settings.
- `035fb85749b39ef065ee02c4820f062d69781dbd`, `ce542abebc51f25cf716af89f3cc8874f1ccff05`, `3bb12bfd3fe0ff2838059a9f568eaea47351104e`, `66edd49cfe75b325a89e7165416c905f442be419`, `74e5cb4eb3ea3df578a6984ee384f8f89deed1c5`, `3fb4131b800c16d1af8608bc8c0cc95ad0bbe197`: browser-push preference controls are disabled and marked unavailable because the worker does not currently dispatch web-push messages.
- `1abc81aa629141688128a4ba89475c9066217ee2`: runbook now documents the existing external five-minute scheduler workflow and the TEST-only secret/URL configuration required to use it.
- `4cc40564bd3c6b6dedb1a1d1d8b279f520d2713b`: runbook clarifies that provider API acceptance (`sent`) is not proof of mailbox/handset delivery; Resend and Termii delivery-status callbacks remain outstanding.

### Updated Phase 6 release blockers

- Signed Resend and Termii delivery callback handlers and database correlation are implemented. Actual provider registration and delivery receipts still require owner credentials and provider-account access.
- Browser push is not active. Its preference controls are disabled and it is not counted as a supported delivery channel.
- Student, Landlord, Agent and administrative inboxes use self-scoped APIs; email/SMS preferences are role-neutral.
- The current Vercel Hobby native cron is daily. The guarded five-minute GitHub Actions worker is prepared but requires default-branch availability, a TEST Preview URL, a matching CRON_SECRET and a sustainable Actions-minutes allowance.
PR #11 remains draft and unmerged. No Production provider credentials, Production database changes, real email/SMS delivery, Production deployment or real-money movement were authorized.


### Phase 6 continued — signed provider delivery receipts (18 December 2026)

Implemented the delivery-receipt layer on `feature/agent-delegated-operations`:

- Added `POST /api/webhooks/notifications?provider=resend`. It verifies the raw request body with Resend's Svix headers and the dedicated `RESEND_WEBHOOK_SECRET`; final delivered/bounced/complained/failed/suppressed events are mapped to delivery outcomes.
- Added `POST /api/webhooks/notifications?provider=termii`. It validates Termii's `X-Termii-Signature` as HMAC-SHA512 over the exact raw request body using `TERMII_WEBHOOK_SECRET` (or the Termii API key fallback).
- Added a provider webhook event ledger keyed by provider/event ID, with no raw callback payload or recipient PII stored. The database RPC matches provider message IDs to email/SMS delivery rows and updates them to `delivered` or `failed`.
- Duplicate callbacks retry correlation safely if the callback races the sender's provider-message-ID write. Unmatched callbacks return retryable HTTP 503. A delivered state is terminal and cannot be downgraded by a later failure callback.
- Added migration `20261218010000_notification_provider_delivery_webhooks.sql` and follow-up `20261218010100_notification_delivery_terminal_state_guard.sql`; both were applied to `netlodge-test` only.
- TEST database audit confirms the provider-event ledger has RLS enabled and no client policies; its security-definer RPC has a pinned search path, is executable by `service_role` only, and has zero webhook event rows. No delivery was fabricated and no pending outbox item was processed.
- Added Termii signature-verification unit tests and documented both webhook registrations and secrets in `.env.example` and `docs/notification-delivery-operations.md`.

**Owner-controlled verification remains:** provider callback URLs have not been registered and no actual provider sends or callback deliveries have been performed. The webhook implementation is covered by code tests; the current exact-head CI run is tracked separately. The Vercel Preview remains blocked by the Hobby build-rate limit. Do not treat implementation or TEST schema migrations as proof of real email/SMS delivery.

Production remains untouched; PR #11 remains draft and unmerged.


- **Static API audit follow-up (historical):** GitHub Actions run #2667 identified that the machine webhook route needed to centralize Resend Svix and Termii HMAC checks behind the audit-recognized `verifyWebhookSignature()` gate. That correction is now included; run #50249854118 subsequently passed the static API security audit on its exact head.


### Phase 6 technical continuation — exact-head CI and event/template alignment

- Exact-head commit `74281c13cd840e2bb1bd50bfa996e6bdf65756e2` passed workflow run [#50249854118](https://github.com/haycee-sama/netlodge/actions/runs/50249854118): TypeScript, lint, static API security audit, authorization-matrix generation, unit tests, production build, fresh empty-database Supabase migration replay, migration-ledger verification, and the role-journey/API regression suite all passed.
- The preceding CI failure was a stale financial-integrity assertion expecting `booking_confirmation` for a newly created student booking. It was corrected to assert the actual student-facing `booking.created` event; the landlord-side `booking_update` assertion remains.
- TEST trigger inspection found verification decisions were all emitted as generic `verification_update`, preventing the worker from selecting the existing approved/rejected templates and specific critical-event policy. Migration `20261218020000_notification_event_template_alignment.sql` changes final decisions to `verification.approved` and `verification.rejected`, preserving generic events for intermediate states.
- The same migration replaces template placeholders unsupported by the current outbox producer with accurate generic event copy. It also makes message template copy generic because the message event intentionally contains no conversation text.
- Email rendering now escapes HTML and converts CRLF, CR and LF to safe line breaks; unit tests cover the rendering contract.
- Localization is explicitly excluded from Phase 6 scope and is not a release gate.
- These changes are TEST-first. The new migration must pass the next exact-head empty-database replay and TEST migration application before any phase status is advanced. No provider credentials, Production changes, external messages or live sends were used.


## Phase 7 — Frontend and user acceptance (started 2026-12-18)

### Baseline and CI
- Phase 6 exact-head CI run [#50251795878](https://github.com/haycee-sama/netlodge/actions/runs/50251795878) completed successfully on `a2d2af1bf8a54799bf83e515faa407e4695805ea`: TypeScript, ESLint, static API security audit, authorization matrix, unit tests, production build, empty-database migration replay, migration ledger and role-journey/API regressions all passed.
- The feature branch remains the only code target; PR #11 remains draft and unmerged. The latest Vercel status still reports the Hobby build-rate limit, so no current-head visual preview is available.

### Initial source audit
- Public homepage fetches only active premium placements for its featured advertising area; ordinary verified listings are routed through public search/discovery.
- Public property discovery explicitly filters for published and approved properties with available units, and the browser service sanitizes Supabase error messages before exposing them.
- Light, dark and system themes are configured globally; the theme preference persists under the NetLodge theme key.
- Public language infrastructure includes English, Igbo, Yoruba and Hausa dictionaries. The provider intentionally forces authenticated dashboards and auth flows to English; language acceptance is scoped to public routes.
- Authenticated role navigation has a single shared sidebar renderer and a separate mobile drawer implementation. The mobile drawer trigger and content were incorrectly placed in two distinct controlled Sheet roots. This has been corrected so the trigger and drawer content share one Sheet root in commit `5a1e0858f11b684aaac442baa8ee6f7ac3a76086`. Exact-head CI for this new commit is not yet available; the Vercel check remains blocked by the deployment build-rate limit.

### Phase 7 technical closeout — 2026-12-18

**Exact code head:** `670873cf85a52fbcee210315d2c7b52b4d53dbfd`  
**Exact-head GitHub Actions:** [run #50256088884](https://github.com/haycee-sama/netlodge/actions/runs/50256088884) — both jobs completed successfully:
- TypeScript, ESLint, unit tests and production build.
- Fresh local Supabase startup, full empty-database migration replay, migration-ledger verification, and disposable-local role-journey/API regressions.

**Implemented and covered in this Phase 7 continuation:**
- Fixed the duplicate `root_admin` switch branch and expanded role-navigation regression tests across all 11 supported roles.
- Reworked public property search so facility filters are applied before pagination with AND semantics, result counts reflect the filtered result set, and price sorting is not truncated to an arbitrary 100-property candidate set. Added focused in-memory Supabase tests including a 125-property price-sort regression.
- Preserved search page state in the URL, validated URL sort values, prevented stale university/neighbourhood results, cleared stale neighbourhood options on university changes, and removed inert filter UI.
- Replaced raw search/property/room-detail backend error output with generic localized messages and localized visible search, loading, media and accessibility labels.
- Expanded English, Igbo, Yoruba and Hausa dictionaries to 948 keys each, with no missing keys across those dictionaries. This is key-coverage parity, not a claim that every borrowed real-estate term has a native-language equivalent.
- Localized theme and language selector accessibility labels and the featured-property view action.
- Added regression coverage for all 11 role navigation configurations.

**Vercel Preview:** a deployment was created from the exact code head using the linked GitHub source and the default Preview target (no Production target). Deployment ID: `dpl_7yMe7BxWFBRDdaakwYyuRu4NWicw`; URL: https://netlodge-cmd9ceel8-haycees-projects-7d7cac6f.vercel.app. At the time of this record it was still building; do not treat it as READY or visually accepted until its final state is checked.

### Remaining Phase 7 owner acceptance — not completed by CI

- [ ] Wait for the exact-head Vercel Preview to reach READY; if it fails, inspect build logs and resolve the deployment issue without targeting Production.
- [ ] Inspect public homepage, search/filter/pagination, property detail and room detail in a real browser at desktop and mobile widths.
- [ ] Exercise login, registration, password recovery, onboarding and KYC using a fresh Student account.
- [ ] Exercise Landlord onboarding/property verification and Agent assignment-scoped property operations using the appropriate test accounts.
- [ ] Inspect every role dashboard and administrative workspace for missing/broken routes, duplicate navigation, empty/error/loading states, and unauthorized action visibility.
- [ ] Verify light/dark/system theme, keyboard-only navigation, visible focus, labels, contrast and screen-reader semantics.
- [ ] Complete actual Android device acceptance; iPhone acceptance if available.
- [ ] User performs UX/design review and reports confusing or broken flows for remediation.

**Phase boundary:** the code/CI work above is complete for this checkpoint, but Phase 7 is **not closed** while visual browser and owner-operated device/account acceptance remain outstanding. CI migration replay was disposable local Supabase; this phase did not apply migrations to `netlodge-test` or Production. No Production deployment, merge, live payment, payout or external provider communication was performed. PR #11 remains draft and unmerged.


## Update — 18 Dec 2026: zero-recurring notification providers

- Added the Mailjet Send API v3.1 email adapter. It requires the API key, secret and an individually validated sender address; a custom domain is not a prerequisite for this sender-validation path. Mailjet ambiguous network/server outcomes are marked unknown rather than blindly retried because this adapter does not assume provider idempotency.
- Added the 9bits Nigerian SMS adapter. Sends carry an outbox-stable `Idempotency-Key`, store the batch `reference_id`, and use asynchronous delivery receipts. `NINEBITS_SMS_ENABLED` defaults to `false`; the owner must explicitly enable it only while confirmed free-trial credit and an approved sender ID are available.
- Added the 9bits callback route using provider-supported HTTP Basic authentication over HTTPS. The provider does not currently sign webhook payloads; the limitation is documented, and callback data is not used for financial actions.
- Resend and Termii remain selectable fallbacks. In-app notifications remain the fallback when an external provider is unavailable or disabled.
- Added adapter and callback tests, environment examples and provider operations documentation.
- Applied migration `notification_9bits_provider` to **netlodge-test only**. Verified the provider constraint includes Mailjet/9bits, webhook ledger RLS remains enabled, the delivery RPC is not executable by `anon` or `authenticated`, and `service_role` retains execution. No provider callback rows were fabricated.
- No Mailjet/9bits credentials were supplied or activated; no email or SMS was sent. Provider-backed delivery certification remains an owner-controlled Phase 6 gate. Production was not touched.
