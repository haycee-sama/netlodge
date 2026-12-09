# NetLodge TEST Rebuild Progress — 2026-12-09

## Reset execution
The user explicitly approved an in-place destructive reset of `netlodge-test` (`mmepornkpjfuvsmbzrlg`) on the existing Free-plan project. No paid development branch or replacement project was created.

Completed:
- Dropped and recreated the `public` schema.
- Deleted all 992 pre-reset rows from `auth.users`; current Auth user count is 0.
- Moved `citext` and `btree_gist` into the existing `extensions` schema so they survive the public-schema reset.
- Archived the old 126-row migration ledger at `netlodge_legacy.schema_migrations_20261209`.
- Created a clean `supabase_migrations.schema_migrations` ledger with `0000_reset_baseline`.
- Replayed the repository migration chain `0001` through `0113` (including 0013a/b/c).
- Reconstructed and committed the live-only audit, booking-hold, agent-assignment, and auth/role fixes as migrations 0114–0117.
- Consolidated the old 0118 phone-field correction and 0119 email-confirmation activation behavior into the final implementation in 0117.
- Restored missing student, landlord, agent, and admin permission mappings in 0120–0123.
- Added 0124 to run the formerly optional reference-data bootstrap during this rebuild.
- Added 0125 to harden views, pin trigger-function search paths, remove a duplicate index, and tune auth RLS policy evaluation.

## Current database verification
- Public base tables: 79
- Public views: 4
- Public routines: 113
- Public tables with RLS enabled: 79
- Auth users: 0
- Profiles: 0

Reference catalogues after 0124:
- Roles: 12
- Permissions: 197
- Role-permission mappings: 262
- Financial accounts: 10
- Retention policies: 8
- Platform configuration definitions: 11
- Notification templates: 21

The geographic directory is currently empty: 0 states and 0 universities. The schema is ready, but the Nigerian states/LGAs/cities/universities/campuses dataset still needs to be supplied and seeded before property onboarding or discovery can work.

## Storage boundary
- 13 Storage object records and 6 buckets remain.
- The connected Supabase toolset does not expose the Storage object deletion API.
- Storage metadata was deliberately not deleted directly in SQL because doing so would not reliably remove underlying object-store bytes and could orphan files.
- Storage is therefore **not reset** and still requires cleanup through the supported Storage API.

## Migration provenance
The archived legacy ledger contains 127 rows: the original 126 live migrations plus the one-time reset record. The new active ledger contains 126 rows from `0000_reset_baseline` through `0125_security_invoker_and_policy_tuning`. The repository's original 116 migration files through 0113 are preserved in Git. The live-only changes were reconstructed as canonical source migrations:
- 0114: drop stale `log_audit_event` overload
- 0115: restore `hold.created` audit event in `create_booking`
- 0116: atomic agent assignment accept/reject RPCs
- 0117: role assignment after email verification, corrected `phone_confirmed_at` reference, and account activation on email confirmation
- 0120–0123: restore missing student/landlord/agent/admin permission assignments
- 0124: seed role/permission and platform reference catalogues
- 0125: security-invoker views and RLS policy tuning

The old archived 0114–0116 SQL text was truncated in the migration ledger, so those source files were reconstructed from the preserved migration chain, schema, and design contracts rather than copied as complete original text.

## Security and performance review
Post-0125 Supabase advisor results no longer report:
- SECURITY DEFINER views
- anon-executable SECURITY DEFINER functions
- mutable search paths on the six flagged trigger functions
- auth RLS initplan warnings
- the duplicate payout index

Remaining advisor warnings:
- 64 SECURITY DEFINER RPCs executable by authenticated users. These are not blanket-revoked because many are intended business RPCs; each requires function-by-function authorization review.
- 12 multiple-permissive-policy performance findings. These require careful consolidation without changing intended access.

## Chat SDK replacement
- Added `src/app/api/chat/route.ts` with request validation, IP-based read-tier rate limiting, bounded history, a server-side OpenAI Responses API adapter, timeout handling, and safe fallback responses.
- Updated the widget to use the adapter and limit history to the latest 10 messages.
- Added a privacy reminder not to share passwords, codes, or payment details.
- Removed `z-ai-web-dev-sdk` from `package.json` and `bun.lock`.
- Added `OPENAI_API_KEY` and optional `OPENAI_MODEL` to `.env.example`; the model defaults to `gpt-6-luna`. Configure the API key in Vercel for live AI responses; without it the route safely falls back to /help and /contact.

## Deployment and remaining readiness
- The Vercel status check succeeded for an earlier migration-only commit. The latest Responses API chat-route commit (`74f95c2`) is still **pending** at Vercel, so its deployment/build is not yet verified.
- No changes have been merged to `main`.
- The live TEST database is rebuilt but not yet application-ready until the geographic directory is seeded, Storage cleanup is handled, the OpenAI environment variables are configured, and targeted integration tests are run.

## Next steps
1. Seed the Nigeria geographic directory and approved university/campus catalogue.
2. Remove the 13 remaining Storage objects through the supported Storage API, then remove/recreate buckets only if required by the final bucket policy.
3. Configure `OPENAI_API_KEY` and `OPENAI_MODEL` in the Vercel project and verify the preview chat endpoint.
4. Review the 64 authenticated SECURITY DEFINER RPC grants function by function and consolidate the 12 permissive-policy overlaps safely.
5. Run targeted signup/verification, role assignment, booking, payment, audit, agent-assignment, and property-discovery tests.


## Database hardening follow-up (migrations 0126–0131)

The rebuild scope is schema repair plus security, correctness, and performance hardening. These forward-only migrations were committed and applied to TEST:

- `0126_consolidate_permissive_rls_policies.sql`: replaced the 12 overlapping public-table permissive policies with explicit write policies and a single read path; added a postgres-only policy for the internal migration ledger.
- `0127_restrict_security_definer_rpc_surface.sql`: revoked authenticated execution from internal-only booking, reconciliation, and identity-probing helpers; retained service-role execution; restricted authenticated reads through `get_active_config_value` to an explicit allowlist.
- `0128_scope_authorization_helpers_to_caller.sql`: scoped permission, ownership, assignment, account-status, and MFA helper evaluations to the caller, with narrowly scoped admin/service-role exceptions.
- `0129_index_uncovered_foreign_keys.sql` and `0130_index_remaining_foreign_keys.sql`: added 23 indexes for all foreign keys identified by the Supabase advisor.
- `0131_harden_messaging_review_and_audit_rpcs.sql`: added participant checks for conversation read-state writes, recipient checks for delivery state, active-account and permission checks for review edits, active-student/property checks and a uniqueness guard for agent conversations, actor-identity enforcement for security events, and non-spoofable retention-run initiator identity.

### Latest advisor verification after 0131

- Multiple permissive public RLS policy groups: **0** (was 12).
- RLS-enabled tables without policies: **0** (the internal migration ledger now has an explicit postgres-only policy).
- Unindexed foreign keys: **0** (was 23).
- SECURITY DEFINER functions executable by `anon`: **0**.
- SECURITY DEFINER functions with unpinned search paths: **0**.
- SECURITY DEFINER functions still executable by `authenticated`: **53**. This is the remaining security-review workstream: many are user-facing RPCs and helper functions required by current application/RLS flows, so they must be reviewed individually for identity binding, authorization, and data exposure rather than blanket-revoked. Eleven high-risk helper/worker endpoints were removed from authenticated execution in 0127; caller-scoped helper checks were added in 0128.
- Unused-index notices: **219**. These are expected to be noisy immediately after a destructive reset with no representative query workload; indexes are not being dropped based on zero usage statistics. Reassess after seed data and realistic traffic/query plans.

Additional verification:
- The allowlisted authenticated config read returns the configured/default booking hold duration.
- An unapproved config key is rejected with SQLSTATE `42501`.
- An unauthenticated conversation read-state call is rejected.
- Unknown-user authorization helper smoke checks return false.
- The active migration ledger currently contains 132 entries and ends at migration 0131.

The database is still not considered production-ready: seed the geographic catalogue, complete the remaining 53 SECURITY DEFINER function review and app regression suite, configure deployment secrets, and resolve Storage object disposition before promotion.


## Authorization and reference-data corrections (migrations 0132–0135)

Further function-by-function review found additional defects that were not visible in the initial linter report:

- `approve_verification_case_atomic` and `reject_verification_case` were SECURITY DEFINER RPCs with no entity-specific authorization check. They now require the matching student/landlord/agent/property approve or reject permission, update the corresponding profile/property verification status, and write the decision/audit records.
- Verification-case RLS is now entity-aware for INSERT, SELECT and UPDATE. The entity type and target user/property are immutable after submission.
- Agent assignment accept/reject now requires an active agent account, agent role, and `agent.assignments.read_own` permission.
- Student and agent conversation creation now requires the appropriate role and messaging permission, active accounts, published properties, and valid counterparties. Partial unique indexes make conversation creation race-safe.
- Ownership transfer now checks the target landlord directly within the authorized RPC, prevents duplicate owner rows, validates transfer shares, and preserves the primary-owner flag on full transfer.

A fresh-install sequencing defect was also found: migrations 0120–0123 attempted to populate role-permission mappings before migration 0124 created the roles and permission catalogues, so those earlier statements were no-ops on a fresh database. Migration 0134 re-applies those grants after seeding and completes the verification-officer permission set. Current mappings include 24 agent permissions, 24 student permissions, and 11 verification-officer permissions. Migration 0137 explicitly removes approval/student-case grants from verification_officer; approvals remain with privileged admin roles while the officer role retains only its baseline read/review/reject scope.

The regression assertion file was updated and rerun successfully after migration 0135. The active migration ledger now contains 136 entries and ends at `0135_harden_verification_case_rls`.


## Final RPC permission pass (migration 0136)

The next review pass aligned SECURITY DEFINER messaging and review RPCs with the same permissions enforced by the HTTP API:
- `submit_review` requires an active student with `student.reviews.submit` and retains booking ownership/status checks.
- `respond_to_review` requires an active landlord with `landlord.reviews.respond` and ownership of the reviewed property.
- `send_message` now derives the participant's role from the conversation and requires `student.messaging.send`, `landlord.messaging.send`, or `agent.messaging.send` as appropriate, in addition to participant/assignment checks.

The regression assertions now verify these grants and checks. They were rerun successfully after migration 0136. The active migration ledger contains 139 entries and ends at `0138_restrict_security_event_ingestion`.


## Least-privilege verification role correction (migration 0137)

A second review of the seed role matrix showed that `verification_officer` was not intended to receive blanket approval rights. Migration 0137 removes those extra grants and preserves the original narrower scope: read/review/reject for agent, landlord and property verification, plus decision-audit and document-request permissions. Student-case access and approval authority remain with privileged admin roles. The RLS policy and SECURITY DEFINER RPCs are entity-specific, so a reject permission cannot be used to approve a case.

The regression assertions were updated to verify that the verification-officer role does not receive approval or student-case grants and were rerun successfully.


## Server-only security-event ingestion (migration 0138)

Repository search found no application-client callers for `log_security_event`; it is an internal ingestion function. Migration 0138 revokes `PUBLIC`, `anon`, and `authenticated` execution and grants it only to `service_role`. User-originated audit events continue through `log_audit_event`, which derives the actor from the authenticated session and restricts user-callable event types. The regression assertion suite was updated and passed after 0138.


## Function-by-function SECURITY DEFINER review (migrations 0139–0141)

The next RPC review pass identified and fixed three authorization/correctness defects, plus one validation defect:

- **0139 — permission revocation semantics:** `has_permission` now ignores direct user-permission rows after `revoked_at` is set. Previously, the helper considered `granted = true` even when that row had been revoked, so revocation could leave a direct grant effective. Explicit denials are also active only while `revoked_at IS NULL`.
- **0139 — admin invitation acceptance:** `accept_admin_invitation` previously called `assign_role` with the invitee as both actor and target, while `assign_role` correctly rejects self-assignment. Acceptance now performs the invitation-specific role insert inside the locked, authenticated invitation workflow, preserves the inviter in `assigned_by`, verifies invitee email, pending status and expiry, and retains the verified-MFA gate for `root_admin`.
- **0139/0140 — invitation input validation:** a NULL expiry interval is rejected. Migration 0140 replaces an over-escaped email regex with a slash-free literal-dot pattern so the SQL string and regex parser agree.
- **0141 — booking hold integrity:** `create_booking` now reads `booking.hold_duration_minutes` inside the database boundary and uses that trusted value. The legacy `p_hold_minutes` argument remains for caller compatibility but is no longer trusted. An idempotency key now requires a bounded key and a 64-character SHA-256 request hash.
- **0141 — payout self-review:** `reject_payout_request` now blocks a requester from rejecting their own payout, matching the existing approval guard.
- **0141 — support ticket transitions:** staff-driven `reopened` transitions now require `support.tickets.update`; requester self-reopen remains limited to their own resolved/closed ticket.

The read-only hardening assertion suite was extended and executed successfully after 0141. It checks the revoked-permission filters, invitation acceptance boundary, invitation input validation, database-controlled booking hold, idempotency hash requirement, payout self-review guard and staff reopen permission.

The active migration ledger now contains **142 entries** and ends at `0141_harden_booking_hold_and_ticket_payout_rpcs`.

The Supabase advisor still reports **52 authenticated-executable SECURITY DEFINER warnings**. These changes harden function behavior but do not remove the warnings indiscriminately: some functions are intentional authenticated RPCs, and helper functions are needed by RLS. The remaining work is to finish classifying each endpoint's caller/dependency contract, remove authenticated execution only from truly internal or unused endpoints, and add seeded identity-level integration tests. The TEST rebuild has no Auth users or representative business rows, so the current static regression suite does not prove end-to-end authorization behavior.


## Additional RPC and storage-RLS review (migrations 0142–0144)

A further pass found and fixed these issues:

- **0142 — ticket attachment ownership:** `register_ticket_attachment` now verifies that the supplied path exists in the private `ticket-attachments` bucket and that the Storage object owner matches the caller's authenticated user. This prevents a ticket participant from registering another user's object path and making that file visible to the ticket's participants.
- **0142 — storage RLS helper mismatch:** the `storage.objects` read policy previously called `is_ticket_participant`, but that helper is intentionally not executable by `authenticated`. The policy now queries `public.ticket_attachments`; its existing participant-scoped RLS policy controls which metadata rows the caller can see. The internal helper remains unexposed.
- **0142 — support role mapping:** `support_admin` now has the ticket-read capability implied by its existing `manage_all` role, and `support_supervisor` has the ticket-update capability needed for staff reopen transitions.
- **0143 — security disposition separation:** added `admin.security.disposition`, granted only to `risk_admin`, `root_admin`, and `super_admin`. Recording an analyst disposition no longer relies on the read-only `admin.security.read` permission. The RPC also checks active account status, validates that the original event exists, and bounds the note.
- **0143 — verification submission:** requires an active account and locks the draft case row during submission to prevent concurrent duplicate submissions.
- **0143 — support requester context:** `create_ticket` now verifies that the caller actually holds the selected student/landlord/agent role before recording it as the ticket's requester context.
- **0144 — payout RPC validation:** validates party type, positive amount, bank-reference length (200), and notes length (500) inside the database function, not only in the API route. The bank reference remains free-form because the current product UI explicitly asks users to enter a bank reference for finance review.

The expanded `scripts/audit/db_hardening_assertions.sql` suite passed after 0144. The migration ledger now contains **145 entries** and ends at `0144_validate_payout_rpc_inputs`.

The advisor still reports **52 authenticated-executable SECURITY DEFINER warnings**. The warning count is not expected to fall simply because function bodies are safer: the next pass is to verify API and RLS dependency contracts and revoke direct authenticated execution only where a function is genuinely unused or internal. No blanket revokes have been applied.


## Invitation and verification resubmission follow-up (migration 0145)

The next review pass found two additional workflow issues:

- **Root invitation revocation:** `revoke_admin_invitation` previously required only `admin.roles.assign`, even for a pending `root_admin` invitation. It now requires `admin.roles.assign_root` for root-admin invitations and the ordinary assignment permission for other roles.
- **Verification resubmission:** `resubmit_verification_case` previously did not lock the case row and did not repeat the document-presence check used by first submission. It now locks the row and requires at least one uploaded verification document before returning the case to pending.

The regression assertion suite passed after migration 0145. The TEST migration ledger now contains **146 entries** and ends at `0145_harden_invitation_revocation_and_verification_resubmission`.

Remaining 52 advisor warnings still need a final dependency-by-dependency decision. Functions such as RLS helpers and user-facing business RPCs remain intentionally callable by authenticated users; the warning itself is not proof of an exploit. The audit is checking the actual authorization boundary, API call sites, and RLS dependencies before any further grants are changed.


## Individual RPC review matrix

The 52 advisor warning signatures have now been individually inventoried and classified in [SECURITY_DEFINER_RPC_REVIEW_2026-12-09.md](SECURITY_DEFINER_RPC_REVIEW_2026-12-09.md). The report separates intentional authenticated RPCs and RLS helpers from functions hardened in migrations 0139–0145. It records why each signature remains exposed or what change was applied. The 52 warnings remain open in the advisor until a separate decision is made for each exposed API surface; the goal is safe access, not an artificial zero-warning count.


## Reducing unnecessary SECURITY DEFINER exposure (migrations 0146–0149)

The next pass found five warning signatures that did not need elevated execution:

- **0146 — `get_active_config_value`:** read-only and authenticated already has SELECT access with RLS restricting config versions to active rows; the explicit non-secret key allowlist remains. Converted to `SECURITY INVOKER`.
- **0147 — `is_account_active`:** the authenticated caller can read their own profile, and administrators with `admin.users.read_all` can read other profiles. Removed the broader property-management cross-profile lookup and converted to `SECURITY INVOKER`.
- **0148 — `can_manage_property`:** wrapper only delegates to the scoped ownership and assignment helpers; it does not need its own elevated execution. Converted to `SECURITY INVOKER`.
- **0149 — `has_active_assignment` and `has_assignment_with_scope`:** assignment-table SELECT RLS already exposes only the caller's own agent/landlord assignment rows. Converted both to `SECURITY INVOKER`.

The regression suite now verifies that these five functions are not SECURITY DEFINER, retain authenticated EXECUTE where needed by RLS/app code, and that config/account-status reads run under the authenticated database role. The suite passed.

The migration ledger now contains **150 entries** and ends at `0149_make_assignment_helpers_security_invoker`. The advisor warning count has dropped from **52 to 47**. The remaining 47 signatures are still under review; they are not being blanket-revoked because many need definer rights for atomic writes, private table access, or RLS helper behavior.


## Build status

Latest branch commit checked: `6ec407e6149b21294123a6b5668e7bd7b71082cc`. GitHub reports the Vercel check as **pending**, and the corresponding Vercel deployment is **queued**. No successful build is being claimed yet, and nothing has been merged to `main`.


## API role hardening update — 2026-12-09

- Current repository tree contains 192 API route handlers across student, landlord, agent, admin, support, verification, referrer-capability, current-user, public, cron, internal, webhook and chat surfaces.
- Added API CI on the rebuild branch: TypeScript typecheck and Vitest unit tests passed on commit `d88bea0c329c29db25c4bc9667cfda67b6c15a99` (run `48247812842`).
- Added/expanded role integration suites for support requesters/staff, verification officers and admin subroles. These live HTTP scripts have not yet been executed against TEST.
- Fixed role-scoped authorization, response correlation headers, agent assignment windows, support queue filtering, list-query validation, dashboard query error handling, and financial reconciliation scans.
- Corrected landlord dashboard booking totals to count all owned-property bookings rather than only the latest ten.
- **Critical support RLS issue fixed:** student, landlord and agent previously inherited staff-wide `support.tickets.read`, which was used by ticket RLS policies and privileged ticket RPCs. Migration `20261209065407_separate_requester_and_staff_ticket_read_permissions` is applied to TEST and committed under `supabase/migrations/20261209065407_separate_requester_and_staff_ticket_read_permissions.sql`. Requester roles now receive `support.tickets.read_own`; staff-wide read remains with support/admin roles. Ticket RLS continues to scope requesters by requester/assignment identity, and internal messages remain protected by `support.tickets.internal_notes`.
- Updated `scripts/audit/db_hardening_assertions.sql`; it passed against TEST after migration 0150.
- Supabase security advisor remains at 47 authenticated SECURITY DEFINER warnings; this migration introduced no additional warning.
- No production release, merge to main, or latest-commit Vercel deployment has been confirmed.


## API route hardening follow-up (2026-12-09)

The continuing route audit and fixes are tracked in `docs/api/API_ROUTE_HARDENING_AUDIT_2026-12-09.md`. Additional TEST database migration `20261209074214_public_review_aggregate_rpc.sql` (migration 0151) was applied and committed. It adds a narrowly scoped SECURITY INVOKER aggregate for published reviews; it does not bypass review RLS.

Current read-only database observations:
- Public tables without RLS: 0.
- Four public views use `security_invoker=true`.
- SECURITY DEFINER functions executable by anon: 0.
- Authenticated-executable SECURITY DEFINER signatures: 47, still requiring function-by-function review.
- Retention catalogue entries currently have `action=archive` and no approved retention period. The retention cron therefore no longer deletes notifications/outbox data using hard-coded ages; it only expires eligible booking holds through `expire_holds_batch()`.

API changes in this follow-up:
- Scope-specific agent assignment checks now use `has_assignment_with_scope()`.
- Public anonymous GET routes now have fail-closed IP-based read throttling.
- Cron routes share constant-time secret verification.
- Several list endpoints now reject invalid filters and surface DB errors.
- Invalid PostgREST subquery filters and dead catalog-query code were removed from cron scans.
- The unused saved-searches cron placeholder was removed; the commission cron is diagnostic-only and no longer scheduled.
- The live HTTP runners are portable and `bun run test:integration` now invokes the aggregate runner. It remains unexecuted until TEST credentials and fixtures are provisioned.

No production merge or deployment was performed. Do not promote until the latest CI run, DB hardening assertions, full role/tenant HTTP suites, service-role call-site review and remaining SECURITY DEFINER review pass.
