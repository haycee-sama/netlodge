# NetLodge Phases 4–6 — Security, Database and Paystack Progress

Date: 2026-12-09
Working branch: `feature/agent-delegated-operations`
Pull request: #11
Database target: TEST project `mmepornkpjfuvsmbzrlg` only

## Scope and safety boundary

This work continues after the Agent/property-operations implementation. It does not authorize production database changes, production deployment, PR merge, or live-money movement. Paystack remains TEST-mode only until real provider credentials and end-to-end evidence are deliberately configured.

## Phase 4 — API security audit

### Work started
- Latest-head CI run #468 passed TypeScript, ESLint, unit tests and production build.
- Re-audited Paystack webhook input handling and event processing.
- The webhook now accepts only `charge.success` and `charge.failed` as transaction lifecycle events. Other signed event types are acknowledged as ignored and are not persisted in the financial webhook event ledger.
- Duplicate delivery no longer overwrites the original webhook event's processing result. A five-minute database lease and service-role-only claim RPC now permit safe recovery of abandoned or retryable claims.
- Added a bounded 256 KB webhook body limit.
- Restored the account-deletion request workflow after discovering its route referenced a missing table and missing RPCs. The route now uses the authenticated session client (not service_role), with FORCE RLS and actor-derived RPCs. The workflow records requests for review and does not invent a deletion deadline or delete data.

### Remaining
- Complete route-by-route authorization, active-account, validation, rate-limit, ownership and cross-property isolation audit.
- Execute authenticated HTTP tests against TEST.
- Review service-role usage and ensure each call site independently authorizes its actor.
- Review API contract and generated OpenAPI coverage, including intentionally excluded routes.

## Phase 5 — Database security and integrity

### TEST evidence
- All 87 listed public base tables have RLS enabled.
- FORCE RLS is applied selectively to sensitive audit, finance, maintenance, inspection, complaint, task and delegated-permission tables. This is not to be broadened blindly because trusted workers and service operations have different requirements.
- Among application roles, `postgres` and `service_role` have BYPASSRLS; the custom worker roles inspected do not.
- Supabase security checks currently report:
  - 61 authenticated-executable SECURITY DEFINER functions (including the newly added, explicitly guarded user-facing account-deletion RPCs).
  - Leaked-password protection disabled.
- A live catalog query confirmed the inspected SECURITY DEFINER functions have an explicit `search_path` configuration. This does not prove every function's body is safe.
- The 61-function warning is not a blanket instruction to revoke all authenticated execution. Several functions are user-facing transactional RPCs or RLS helpers and require explicit internal authorization and call-site review before changing grants.
- Added a separate `agent.team.update_assigned` capability. Team-task transitions no longer treat the read-only `agent.team.read_assigned` grant as write authority. The owner delegation API, SQL allowlist, SECURITY INVOKER helper, domain type and lifecycle RPC are aligned.

### Remaining
- Classify every flagged SECURITY DEFINER function as user-facing guarded RPC, internal-only function, trigger function or safe helper.
- Revoke only genuinely unnecessary grants, preserve required RPCs, and test role workflows after every change.
- Inspect function bodies for caller identity derivation, permission checks, parameter spoofing, dynamic SQL and object-level authorization.
- Review storage policies, FK index coverage, grants on schemas/sequences, worker privileges, backups and restore evidence.
- Enable leaked-password protection through the Supabase Auth configuration after verifying the correct TEST project setting; do not claim it is enabled yet.

## Phase 6 — Paystack integration and payment safety

### Changes made
- Late-success-after-cancellation handling independently verifies the transaction with Paystack and checks provider status, exact reference, currency and requested amount against the stored payment attempt before recording the payment as successful for manual refund reconciliation.
- The database `process_verified_payment` RPC now independently rejects non-success provider status and a provider reference that does not exactly match the locked payment attempt. It also compares the attempt amount with the immutable booking cost snapshot. Execution remains service_role-only.
- Webhook claim RPC is atomic, uses a five-minute recovery lease, and is executable by service_role only. Duplicate claim regression test passed under the TEST `service_role` database role; test transaction was rolled back.
- The cancelled booking remains cancelled; this branch does not confirm or resurrect it.
- A late verified payment is marked with reconciliation status `late_payment` and a manual-review note.
- The real Paystack E2E test no longer contains a tautological assertion. It now requires an unpaid transaction's webhook not to be accepted as successful, and checks that neither the booking nor payment attempt is marked successful.

### Remaining
- Add automated route-level tests for invalid signature, unsupported event, duplicate delivery preserving original result, provider verification failure, mismatched reference/currency/amount, late success after cancellation, concurrent duplicate deliveries and retry after transient processing failure.
- Check and handle errors from every payment, webhook, audit and reconciliation write.
- Run the full TEST Paystack flow with valid `sk_test_*` credentials and authenticated synthetic fixtures. Do not use production keys or real-money transactions.
- Verify refund workflow, reconciliation exceptions and payment status transitions end to end.

## Current completion status

Phases 4–6 are **in progress**, not complete. CI run #468 passed on the current PR head. TEST database assertions G60–G62 passed, the webhook claim concurrency/idempotency check passed under `service_role`, and the account-deletion request/cancel flow passed under an authenticated JWT in a rolled-back TEST transaction. Full Next.js authenticated HTTP suites, clean-install validation, Paystack TEST checkout with valid provider credentials, and the leaked-password setting remain outstanding. No production deployment or live-money transaction has occurred.


## Additional Phase 4–5 findings

- Reviewed the cron authenticator: it requires a configured secret and uses a timing-safe comparison. Mutating endpoints use fail-closed rate limiting; read endpoints follow the documented fail-open policy unless explicitly configured otherwise.
- Corrected the admin refund queue GET endpoint to require finance.refunds.read rather than the stronger finance.refunds.approve permission.
- Restored the account deletion request route using the authenticated session client, RLS-protected own-row reads and actor-derived request/cancel RPCs. The workflow is request/review only; no retention period or automatic deletion is assumed.
- The TEST migration ledger and repository now map 207/207 standard migration versions exactly. Rollback and regression SQL files are separate artifacts.


## Paystack TEST-only boundary and provider input hardening

- Checkout initialization, transaction verification, refund, transfer-recipient creation, transfer initiation, bank listing and account resolution now require a `sk_test_*` key. Live keys are rejected before any provider request.
- Paystack network calls use a 15-second timeout. Checkout initialization verifies the returned reference equals the requested reference; transaction verification rejects a provider reference mismatch.
- Refund and transfer amounts must be positive safe integers. In particular, explicitly passing zero to the refund helper no longer silently omits the amount and accidentally requests a full refund.
- Webhook signatures must be exactly 128 hexadecimal characters before timing-safe HMAC comparison.
- Added unit regressions for live-key rejection, invalid amount rejection and malformed HMAC suffixes. These passed in GitHub Actions run #499.


## Final follow-up — webhook write reliability and API least privilege

- The Paystack webhook now checks payment-attempt lookup and link errors; unknown references remain retryable for a short provider/database commit race rather than being permanently rejected.
- Late-success-after-cancellation now calls the locked `process_verified_payment` RPC after independent provider verification. The database owns the financial update, reconciliation status and audit event; the booking remains cancelled. The handler no longer writes payment success and audit state as separate unchecked statements, and it no longer promises an unapproved refund SLA.
- Webhook finalization checks its database write result. Failed processing/finalization leaves an unprocessed error claim that can be retried after the five-minute lease. Payment failure RPC errors are checked and surfaced for retry.
- Commission queue GET now uses `finance.commissions.read` rather than `finance.commissions.approve`. Support workload DB errors now return a structured 500 rather than a false successful empty array.
- Current TEST catalog snapshot: 61/61 authenticated-executable SECURITY DEFINER functions have pinned search_path; 0 are executable by anon; 0 public tables lack RLS; 17 public tables have FORCE RLS. Supabase critical security issue list remains empty.
- GitHub Actions run #488 passed TypeScript, ESLint, unit tests and production build on code head `45540b6`. Follow-up webhook reliability and support-route fixes are being validated by the next CI run.
- A Vercel preview for `45540b6` reached READY: `netlodge-rdsbpcm5i-haycees-projects-7d7cac6f.vercel.app`. It does not include the later webhook retry changes yet; a fresh preview is required after latest-head CI passes.


## Agent dashboard aggregate isolation

- The Agent overview route used `service_role` to count bookings and published reviews after checking only that an Agent had an active assignment. That was broader than the delegated-capability model: a maintenance-only Agent could receive booking/review aggregate counts.
- Fixed the route to call the SECURITY INVOKER `get_effective_agent_assignment_permissions` RPC using the caller's session, then derive independent property scopes before using service_role for aggregate queries:
  - units: units-management, maintenance-read, inspection-read or reporting capability;
  - bookings: booking-coordination or reporting capability;
  - reviews: reporting capability only.
- Extracted the scope derivation into `src/lib/api/agent-overview-scopes.ts` and added unit tests for maintenance-only, booking-only, reporting and cross-property grant isolation.
- This is a source-level authorization correction; authenticated HTTP tests against populated multi-property fixtures remain required before the API audit can be marked complete.


### Scope boundary — account deletion
- The restored student endpoint supports authenticated request, own-request status read and cancellation of a pending request. The table and RPCs do not delete the profile or other user data.
- An admin review/decision API and an approved retention/deletion scheduler are not implemented. The `reviewed_*` and `scheduled_deletion_at` columns are reserved for a future policy-backed workflow; no deletion SLA or automatic deletion is claimed.


## Latest completion snapshot

- GitHub Actions run #499 passed TypeScript, ESLint, unit tests and production build on code head `b5bd285`; subsequent `f87aada` is documentation-only.
- Fully processed webhook duplicates receive 200; in-flight or abandoned claims without `processed_at` receive 503, preserving provider retries until the five-minute claim lease can be reclaimed.
- Latest-head preview remains blocked by Vercel's `api-deployments-free-per-day` 100/day limit. The newest available READY preview is older than the webhook and Agent overview scope fixes.
- TEST migration mapping: 208/208. Structural assertions G60–G65 passed. The TEST catalog has 61/61 authenticated-executable SECURITY DEFINER functions with pinned search paths, zero anon-executable SECURITY DEFINER functions, and zero public base tables without RLS.
- Remaining external gates: authenticated HTTP tests on populated fixtures, clean-install migration replay, Paystack TEST provider credentials/integration, leaked-password protection configuration, and a fresh Vercel preview after quota reset.


## Follow-up verification — migration hygiene, co-owner delegation and database indexes

- Corrected migration-directory hygiene: 33 rollback scripts moved unchanged to `supabase/rollback/`; two SQL verification scripts moved unchanged to `supabase/tests/`. The migration directory now contains only executable versioned migrations.
- Exact TEST/repository reconciliation now reports **211 repository migrations and 211 TEST ledger entries**, with zero unmatched versions or names. The 3 new migrations were renamed to the exact versions returned by Supabase after application.
- Added a CI job, `Fresh local Supabase migration replay`, that starts a local Supabase database and runs `supabase db reset --local` followed by `supabase migration list --local`. The new run is pending; this is not yet a passing clean-install claim.
- Added an index for `account_deletion_requests.reviewed_by`. The TEST database now reports **207/207 public foreign keys indexed**. The remaining six unindexed FKs are in Supabase-managed `auth` and `storage` schemas and were not modified.
- Fixed a real co-owner delegation defect. The insert policy had required the original `landlord_user_id` and used `has_role(target_agent,'agent')`, although `has_role` deliberately prevents authenticated callers from probing another user's roles. The policy now accepts any current owner/co-owner with `landlord.agents.authorize` and validates the target through the private active-Agent predicate.
- Executed rollback-only authenticated SQL tests on TEST:
  - Agent sees only its own profile and its currently approved delegated property; pending and unassigned property rows are not visible.
  - Agent cannot add a capability to its own assignment or revoke its own capability.
  - An authorized current co-owner can add and revoke an Agent capability on the co-owned property.
  - The new co-owner grant/revoke test rolled back, leaving the TEST fixture unchanged.
- Current database inventory: 91/91 public base tables have RLS; 112/112 SECURITY DEFINER functions have pinned search paths; 61 are executable by authenticated, 51 are service/owner-only, and zero are executable by anon. Supabase critical security findings: zero.
- Anonymous table SELECT grants are limited to public reference catalogues, published properties/units/media/reviews and public role/permission catalogue data; their RLS policies were inspected and constrain marketplace content to published rows.
- GitHub Actions run #507 is pending on the latest branch head and includes the new clean local migration replay job. Its result must be inspected before claiming clean-install validation.


## Latest follow-up — API privilege separation and clean-install recovery

### Migration replay findings
- The first local Supabase CLI replay reached the baseline and failed because Supabase CLI pre-creates `supabase_migrations.schema_migrations` without the optional `tags` column. The baseline now inserts only the portable `version`, `name` and `statements` columns.
- The same replay exposed three non-numeric legacy versions (`0013a`, `0013b`, `0013c`) that the CLI skipped. Their original SQL blobs are preserved under `supabase/legacy-migrations/`; executable copies now use numeric versions `001301`, `001302`, `001303` in the correct position before `0014`.
- TEST still has the historical `0013a/b/c` ledger entries. No ledger repair was performed. A controlled repair is required before any linked `db push`; replaying the numeric replacements directly against the existing TEST schema would duplicate policies.
- The clean replay workflow is rerunning on the normalized filenames. Run #522 passed application TypeScript/lint/unit/build but failed the migration job at the baseline; run #525 was superseded before replay. Run #526 is the current clean-replay attempt.

### Additional API and financial authorization fixes
- Admin account-status changes now use `admin_change_user_status`, a session-authorized SECURITY DEFINER RPC that derives the actor from `auth.uid()`, locks the target profile, validates `admin.users.manage`, prevents self-status changes, and atomically updates the profile, appends status history and writes the audit event. The API no longer performs three separate service-role writes.
- TEST transaction tests passed for both branches: a non-admin caller was denied with no status/history side effects; a temporary root-admin fixture successfully deactivated a target and produced exactly one history and one `account.deactivated` audit row. Both tests rolled back.
- Fixed payout authority separation: finance_admin now has `finance.payouts.read` only; root_admin/super_admin hold `finance.payouts.approve`. Payout list API/RLS use the read permission; approve/reject routes and their SECURITY DEFINER RPCs require the approval permission. The combined legacy `finance.payout.review` has no remaining role grants and is marked deprecated.
- A rollback-only TEST permission test proved finance_admin's old `finance.payout.review` grant cannot approve a payout, while its read permission remains available.
- Admin finance ledger query validation/database failures now return explicit errors instead of a successful empty result.
- Inspected high-risk service-role paths for payout/refund approvals, transaction detail, verification document signing, user-status changes, deletion scans and reconciliation. The sensitive read/mutation routes have explicit permission/session/cron gates before service-role operations.

### Additional Paystack webhook protections
- Webhook ingress now requires a TEST secret key; live or missing keys fail closed.
- Missing or invalid signatures return 401 so legitimate deliveries are not silently acknowledged if a signature is stripped or a secret is misconfigured. Invalid signed JSON returns 400.
- Added route unit tests for live/missing key, missing/invalid signature, oversized payload and unsupported signed event; these run in the normal unit suite.
- Existing claim lease, retryable duplicate, provider verification and amount/reference binding behavior remains in place.

### Latest TEST database checks
- Public schema CREATE is revoked from anon, authenticated and service_role; required schema USAGE remains.
- Public FK coverage: 207/207 indexed.
- Public base tables: 91/91 RLS enabled.
- SECURITY DEFINER functions: 113 total; 62 authenticated-executable, 51 service/owner-only; zero anon-executable; all 113 have pinned search_path.
- Supabase critical security findings: zero.
- No production schema, production Auth setting, production deployment or live-money operation was changed.

### Remaining gates
- Wait for run #526 and fix any further clean-replay failures until the local database can apply every migration.
- Resolve the three TEST legacy ledger aliases through an explicit, reviewed migration-repair plan before any linked push.
- Authenticated Next.js HTTP integration suites still require a populated TEST fixture and local TEST runtime.
- Full Paystack TEST provider checkout/webhook/refund integration still requires valid TEST provider credentials.
- Supabase leaked-password protection is still disabled; the connected Supabase management actions do not expose this Auth configuration setting.
- A current Vercel preview is still constrained by the daily free deployment quota; no production deployment is in scope.


## Verification update — full clean replay and administrator break-glass guard

- GitHub Actions **run #539 passed in full** on the current application branch: TypeScript, ESLint, unit tests, production build, fresh local Supabase database start, full migration replay and local migration-ledger verification.
- The fresh replay includes all 216 executable migration files, including the numeric 001301–001303 replacements and the latest account-status protection migration.
- TEST currently has 216 ledger rows. 213 version/name pairs match directly; the remaining three are the historical 0013a/b/c ledger aliases documented in supabase/legacy-migrations/README.md. The original aliases were not deleted or rewritten in the remote ledger.
- Added a break-glass guard to the atomic account-status RPC: only root_admin can change the status of a root_admin or super_admin account. A super_admin remains able to manage ordinary accounts but cannot suspend/deactivate another root/super administrator.
- Rollback-only TEST SQL checks passed: super_admin changing a root_admin was denied with no profile/history side effects; root_admin changing a super_admin succeeded and wrote one history row and one audit event. Both transactions rolled back.
- Current TEST database inventory: 91/91 public base tables RLS-enabled; 113/113 SECURITY DEFINER functions have pinned search_path; 62 authenticated-executable, 51 service/owner-only, zero anon-executable; 207/207 public foreign keys indexed; zero API-role CREATE grants on public schema; 17 FORCE RLS tables; zero critical Supabase security findings.
- Supabase warning-level advisor results are limited to the disabled leaked-password protection setting and the generic authenticated-SECURITY-DEFINER warning for 62 intentionally exposed, caller-bound RPCs. All 62 derive caller identity from auth.uid()/self_profile_id(); their individual permission, active-account, ownership or self-scope checks are retained. No blanket revocation was applied.
- No production database, Auth configuration, deployment or live Paystack transaction was changed.
