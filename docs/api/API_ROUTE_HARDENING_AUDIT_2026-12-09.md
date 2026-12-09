# NetLodge API hardening audit — follow-up

**Date:** 2026-12-09  
**Repository:** `haycee-sama/netlodge`  
**Branch:** `rebuild/fresh-supabase-foundation`  
**Database:** TEST project `mmepornkpjfuvsmbzrlg`  
**Status:** Active audit; not a production-readiness sign-off.

## Changes applied in this follow-up

### Authorization and data isolation
- `requireActiveAssignment()` now uses the database's `has_assignment_with_scope()` predicate whenever a minimum scope is required. It no longer reads the most recently updated approved assignment without checking its validity window. Database query errors fail closed with a 500 response; missing/insufficient scope is denied.
- Added unit coverage for listing-agent denial and property-manager scope acceptance.
- Admin user search rejects PostgREST filter grammar characters, returns 400 for invalid filters, and no longer hides query errors behind an empty-success response.
- Landlord property pagination is Zod-validated; query failures now return a structured error.
- Agent unit-list filters reject invalid input and surface query failures instead of returning a false empty list.

### Rate limiting
- Added IP-keyed, fail-closed read throttling for the eight anonymous public API endpoints (property list/detail/units, reviews, locations, universities, pricing and FAQs).
- The shared limiter now supports fail-closed reads for public endpoints while preserving the existing fail-open behavior for authenticated read-tier routes and fail-closed behavior for mutations.
- IP resolution prefers `x-real-ip`, then the first `x-forwarded-for` value; if neither is present, requests share the `unknown` bucket.
- Added a unit test for public read throttling when Upstash is unavailable.

### Cron and background jobs
- Centralized cron secret verification in `src/lib/api/cron-auth.ts`, using `timingSafeEqual`. All remaining cron routes now use the shared verifier. Added unit tests for missing, valid and invalid tokens.
- Removed the unused `information_schema` REST calls and fake placeholder RPC from the security-drift job. It now invokes the database financial reconciliation routine and explicitly reports that it does **not** perform a PostgreSQL catalog/RLS scan.
- Replaced unsupported PostgREST subquery filtering and a full ledger-table read in the reconciliation cron with the database-owned `run_financial_reconciliation()` RPC.
- Replaced direct booking status updates in the retention job with `expire_holds_batch()`, preserving the database booking-expiry lifecycle.
- Deferred notification/outbox deletion because the current retention catalogue has no approved deletion periods. Current policies are archive-only with null retention periods; hard-coded 30/90-day deletes would have bypassed that governance.
- Reworked the deletion-candidate scan to use bounded result sets and to mark scans incomplete when the 5,000-row safety limit is reached. It remains manual-review-only; it does not delete accounts.
- The agent-commission cron was found to be diagnostic-only: it only counts attribution snapshots and does not allocate commissions or execute payouts. It is now labelled honestly and removed from the Vercel schedule until the real processing workflow exists.
- Removed the unused saved-searches cron placeholder because no saved-searches schema/feature or Vercel schedule exists.

### Public reviews
- Added migration `20261209074214_public_review_aggregate_rpc.sql` and applied it to TEST.
- The new `get_public_review_aggregate(uuid)` RPC is SECURITY INVOKER, returns only aggregate values for published reviews, and preserves the public reviews RLS policy.
- The public reviews endpoint no longer loads every rating into application memory; invalid filters and database errors now return structured errors.

### Integration-test tooling and dead code
- Replaced the false-green `test:integration` package script with a real aggregate runner that executes the 22 live TEST runner scripts sequentially.
- Added `scripts/tests/run-all-http-tests.sh`; it refuses to run without `.env.local` and documents that TEST credentials only must be used.
- Updated all 22 runner scripts to derive the repository root from their own location instead of hard-coding `/home/z/my-project/netlodge`.
- The integration suites have **not** been executed in this environment because TEST credentials and representative Auth identities are not provisioned here.

## Live TEST database observations

Read-only catalog checks performed during this audit:

- Public tables without RLS: **0**.
- Public tables with FORCE RLS: **5**.
- Public views: **4**, all configured with `security_invoker=true`.
- SECURITY DEFINER functions executable by anon: **0**.
- Authenticated-executable SECURITY DEFINER signatures still requiring function-by-function review: **47**.
- Current role catalogue: **12 roles**.
- The database had no representative Auth users at the time of the earlier reset verification; role-level HTTP tests therefore still need controlled fixtures.

The public review aggregate migration is additive. No destructive reset, branch creation, production merge or production deployment was performed.

## Remaining findings — do not mark complete yet

1. **Route-by-route coverage is still in progress.** The current branch was at 192 route handlers before removal of the unused saved-searches placeholder; the expected count is now 191. The 26 November API inventory/dependency documents are historical snapshots and are not a substitute for a current generated route inventory.
2. **Authenticated read throttling remains fail-open** when Upstash is unavailable. Public anonymous reads now fail closed, and mutations already fail closed. Decide whether authenticated reads should also fail closed or use a local fallback.
3. **The financial reconciliation RPC does not currently include bookings missing a financial allocation.** The invalid PostgREST subquery was removed rather than retained as a false check. Add an explicit SQL-level allocation-integrity check before claiming that particular condition is monitored.
4. **The security-drift cron does not inspect `pg_catalog` or RLS configuration.** It says so explicitly in its response. Keep Supabase advisor checks and the DB hardening assertion suite as the authoritative RLS/schema checks unless a narrow, read-only catalog RPC is introduced.
5. **The retention worker does not perform data retention deletion.** It expires booking holds only; notification and outbox cleanup remains deferred until explicit retention policies are approved.
6. **Commission processing is not implemented.** The old cron route was a count-only diagnostic and is no longer scheduled. Commission allocation, ledger posting and payout eligibility still need a separately tested workflow.
7. **Service-role call sites still need a complete audit.** In particular, verify every use of `serviceClient()` has a preceding session/permission/resource check or is an intentionally public, narrow read. Public pricing currently reads only two allowlisted configuration keys server-side and should remain narrowly constrained.
8. **Live role isolation tests remain outstanding.** Seed separate student, landlord, agent, support, verification and admin-subrole identities; exercise cross-tenant IDOR attempts, assignment expiry/revocation, RLS, attachments, financial records and inactive-account denial.
9. **SECURITY DEFINER review remains outstanding.** Do not blanket-revoke the remaining 47 authenticated-executable signatures. Verify caller identity, authorization, search path, row ownership and data returned for each function.
10. **Public IP rate limits depend on Upstash.** If neither trusted IP header is present, callers share one bucket. Confirm the deployed proxy's IP-header behavior and test the 429/503 paths against TEST.

## Validation still required

- Latest GitHub Actions run for the current branch must pass typecheck, lint and unit tests.
- Run `bun run test:integration` against the TEST project only after `.env.local` contains TEST Supabase, Paystack TEST and Upstash credentials and the runner fixtures are verified safe.
- Run the DB hardening assertions after the public review aggregate migration.
- Run a production build and preview deployment checks only after the above validations; do not merge to `main` or promote to production yet.

## Continued audit pass — worker boundary and audit tooling

- **Private worker authentication hardened:** the internal notification worker now uses a dedicated `WORKER_SECRET` only. It no longer accepts the Supabase database service credential as a fallback HTTP secret. Comparison uses `timingSafeEqual` after a byte-length check. Added unit tests for missing, valid, invalid and service-key-as-worker-secret cases.
- **Worker failure handling improved:** the internal worker now checks stalled-event recovery errors, notification-preference lookup errors, suppression completion errors and all three queue-health query errors instead of returning false success/zero counts. Email subject newlines are removed and the HTML body is escaped and bounded before sending.
- **Audit script portability fixed:** `scripts/audit/api0_endpoint_inventory.py` no longer assumes the original developer's absolute `/home/z/my-project/netlodge` path; it resolves the repository root relative to the script.
- **Dead/duplicated worker logic identified, not yet removed:** `/api/internal/notification-worker` and `/api/cron/notification-worker` each contain their own outbox claim/delivery implementation. Their behavior has drifted: the internal worker includes optional email delivery, while the scheduled cron copy does not. Consolidate into one server-only worker service before deleting either route; first confirm whether the internal endpoint is used by operators or integrations.
- **Inventory artifact is stale:** `scripts/audit/api0_endpoint_inventory.json` still lists the removed `/api/cron/saved-searches` route and reports 9 cron handlers. The live route expectation is 191 total with 8 cron handlers. Regenerate the JSON/Markdown inventory from the now-portable script before relying on per-route counts or classifications.
- **Rate-limit residual:** authenticated read routes still fail open if Upstash is unavailable. This remains a documented availability/security trade-off; it needs an explicit product decision or a local fallback before calling throttling complete. Public routes are fail-closed, but the IP resolver trusts proxy headers and must be validated against the actual Vercel ingress configuration to prevent spoofed or collapsed client buckets.
- **Service-role boundary:** the selected cron/worker routes reviewed here authenticate with a cron/worker secret before using `serviceClient()`. The full repository-wide call-site inventory is still required; this sample is not a blanket approval of every service-role use.
- **CI / preview:** commit `0fcbd3b6b921708f65013d8bbb59a53fbd9c1589` has GitHub Actions run `48257313259` in progress at the time of this update. The Vercel check currently reports `build-rate-limit` failure; no successful preview build is claimed.

No destructive database operation, production merge, production deployment, or database migration was performed in this pass.

## Verification submission consistency finding

A focused review of `POST /api/v1/landlord/verification-cases` found that the route ignored errors from its active-case lookup. With no database uniqueness constraint, two concurrent requests could both observe no active case and create duplicates. The route now fails closed when the lookup errors and maps unique-constraint conflicts to HTTP conflict.

- Applied TEST migration `20261209080627_enforce_single_active_verification_case`.
- Added partial unique indexes for one active non-property verification case per `(entity_type, entity_user_id)`, and one active property verification case per `entity_property_id`. Closed/historical cases are unaffected.
- Verified both indexes exist in TEST and confirmed there were no pre-existing duplicate active cases before applying the migration.
- Committed the matching migration file at `supabase/migrations/20261209080627_enforce_single_active_verification_case.sql`.

Additional route-level observations still requiring follow-up:
- The landlord and agent property-submission routes update property status and create the verification case in separate statements, with compensating status rollback if case creation fails. This is safer than returning false success, but it is not a single database transaction; prefer a transactional RPC when the submission workflow is next refactored. The current rollback is conditional on the property still being `pending_verification`.
- The landlord verification-case POST still performs the case insert and `landlord_profiles.verification_status` update as separate statements. The profile-status update result is not yet checked; make this transactional or handle the failure explicitly.
- The student avatar route uses service-role Storage upload only after session/account validation, mutation throttling, and server-generated `{profileId}/{uuid}.{ext}` paths. It does not yet verify file magic bytes, so MIME/header spoofing remains a validation hardening item.
- The student `notifications/read-all` route is owner-scoped and mutation-throttled, but uses the `student.notifications.read_own` permission for an update. Review whether a dedicated mark-read/manage-own permission is warranted; the current row scope is still constrained to the caller.

These are tracked as open findings, not represented as fixed.

## Payment initiation consistency finding

The student payment-initiation route already validates the booking UUID, requires the student's booking-create permission, applies mutation throttling, and delegates booking ownership/state/amount validation to `create_payment_attempt`. The amount is sourced from the immutable server-side cost snapshot, not the request body. One service-role write after Paystack initialization had its result ignored; the route could return a checkout URL even when the local payment-attempt state was not persisted. It now checks the update result and returns a retryable error rather than claiming success. Failure-recording errors are also observed without exposing provider/database details to the caller.

The scheduled `/api/cron/notification-worker` copy received the same recovery, preference-lookup and suppression-completion error checks as the internal worker. The DB hardening assertion script now also asserts the two active-verification uniqueness indexes and checks for duplicate active cases; the expanded script was executed successfully against TEST after migration 0152.

The current GitHub Actions run for the audit commit was pending at the time of the last check. Vercel continues to report a build-rate-limit failure, so preview-build validation remains blocked independently of source-level checks.
