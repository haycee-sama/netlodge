# Phase 3 — Property operations workflows

Status: **Maintenance, inspection, complaint and team-task backend/API workflows are implemented on the PR branch and have passed the current disposable-local integration suite (18/18). Frontend completeness, deeper lifecycle/attachment acceptance and revocation/expiry negative paths remain under verification.**

## Guardrails

- NetLodge has one operational staff role: `agent`. Do not create a `manager` role or role-wide management grants.
- Every operational record is bound to exactly one `property_id`; unit-specific records also bind to a `unit_id` that must belong to that property.
- Agent access is determined by the current approved assignment plus the exact assignment-scoped capability. A generic active assignment is not sufficient for a workflow mutation.
- Property owners retain oversight. Current co-owners with the appropriate owner permission can manage the operational work. Former owners lose access when ownership ends.
- Students/tenants can create and view their own complaints and maintenance requests, but cannot see staff-only notes, internal assignments, or other tenants' records.
- No workflow may grant booking cancellation, refunds, payout, payment execution, ownership transfer, or verification approval authority.
- Keep audit history append-only for material state transitions. Use transactional RPCs for multi-row transitions and assignment changes.
- Use service-role access only for explicitly justified server-side operations; normal reads and writes should use the caller's authenticated context and RLS.

## TEST baseline discovered

The TEST Supabase project is healthy (PostgreSQL 17.11). Existing public tables include `properties`, `units`, `bookings`, `profiles`, `agent_profiles`, `property_agent_assignments`, and `property_agent_assignment_permissions`. At discovery time there were no dedicated maintenance, inspections, complaints, or team-task tables. The first maintenance foundation migration has since been applied to TEST.

Existing authorization primitives include `owns_property`, `has_active_assignment`, `has_agent_assignment_permission`, and the private current-owner grant predicates. The Agent delegation catalogue already contains these intended capabilities:

- Maintenance: `agent.maintenance.read_assigned`, `create_assigned`, `assign_assigned`, `update_assigned`.
- Inspections: `agent.inspections.read_assigned`, `schedule_assigned`, `perform_assigned`, `verify_assigned`.
- Tenants: `agent.tenants.read_assigned`, `coordinate_assigned`, `complaints.manage_assigned`.
- Team tasks: `agent.team.read_assigned`, `assign_tasks_assigned`.

The current `bookings` SELECT policy permits the student, property owner, active Agent assignment, or an operations-wide reader. Phase 3 must not copy that broad pattern into tenant complaints or maintenance data. New workflow RLS must use explicit workflow capabilities and participant identity.

## Domain model to implement

### Maintenance

- `maintenance_requests`: property, optional unit, creator/tenant, category, priority, title/description, status, requested access window, timestamps.
- `maintenance_attachments`: request-bound storage metadata; object paths must be bound to the request/property and validated on registration.
- `maintenance_work_updates`: append-only status/work log with actor, visibility (tenant-visible vs internal), and timestamp.
- `maintenance_assignments`: assigned Agent/technician, assigned by, due date, accepted/completed timestamps; enforce active Agent assignment and same-property scope.
- Status transitions: submitted → triaged → assigned → in_progress → blocked (optional) → completed → closed. Reopen is an explicit audited transition, not arbitrary status editing.

### Inspections

- `property_inspections`: property, optional unit, inspection type, scheduled window, status, checklist version, created_by, assigned_to, completion and verification metadata.
- `inspection_checklist_items`: versioned template items; do not mutate completed inspection snapshots when templates change.
- `inspection_results`: immutable per-inspection item outcomes, notes and attachment references.
- `inspection_events`: append-only scheduling, reassignment, start, completion, verification and cancellation events.
- The Agent who performs an inspection cannot verify their own completion unless an explicit policy decision later permits it; default is separation of duties. Verification does not mean property verification approval.

### Tenant complaints

- `tenant_complaints`: property, optional unit, booking/tenancy reference where applicable, complainant, category, severity, subject, description, status, timestamps.
- `complaint_messages`: tenant-visible conversation entries; internal staff notes must be stored separately or explicitly visibility-scoped and never returned by tenant endpoints.
- `complaint_assignments`: assigned operational Agent and assignment history.
- Tenant access is limited to their own complaint; property owners and Agents see only records for properties they currently own / are assigned to with `agent.tenants.complaints.manage_assigned`.
- Complaint records must not silently expose other tenant contact details or unrelated booking/payment data.

### Team tasks

- `property_team_tasks`: property, optional unit, title, description, priority, status, due date, creator and completion metadata.
- `property_team_task_assignees`: one or more Agents assigned to the task, with assignment history.
- `property_team_task_events`: append-only task state and reassignment events.
- An Agent may assign tasks only to another active Agent with a current approved assignment on the same property, and only when the acting Agent has `agent.team.assign_tasks_assigned`. Agents cannot delegate capabilities or create cross-property assignments.

## Shared invariants

1. Composite foreign keys or equivalent constraints enforce that unit/property pairs match.
2. Every property-scoped row has a non-null property FK; tenant-only rows have a non-null authenticated owner/creator identity.
3. All status and priority values are database-constrained enums/checks with explicit transition functions.
4. State transitions validate current actor, active account, property ownership/assignment, capability and current row state inside the transaction.
5. Use idempotency keys for externally retried create/transition operations where duplicate submissions would be harmful.
6. Add indexes for property, unit, creator, assigned user, status, due date and common queue filters; verify FK index coverage.
7. Enable and force RLS where supported; deny anon access to operational data. Do not add broad `operations.*_read_all` access to Agent roles.
8. Tenant-facing views/endpoints return a safe projection, not raw rows containing internal notes, staff metadata or audit payloads.
9. Audit log events record actor, property, resource, action and correlation ID without copying complaint bodies or sensitive tenant content into logs.
10. Add negative tests for cross-property IDs, former owners, revoked/expired assignments, suspended Agents, unauthorized co-owners, tenant-to-tenant access, internal-note leakage and self-verification.

## Delivery sequence

1. **Phase 2 exit gate:** repair the TEST migration ledger using the supported Supabase CLI migration-repair workflow after exact remote/local effect comparison; run authenticated Next.js HTTP tests; verify production build. Do not manually edit the ledger or run `db push` while the 18 mismatches remain.
2. Maintenance schema, RLS, transition RPCs, API routes and Agent/owner/tenant UI.
3. Inspection schema, immutable checklist snapshots, RLS, scheduling/performance/verification RPCs and UI.
4. Tenant complaints, safe tenant-visible conversation, internal staff notes, assignment and escalation.
5. Property team task assignment, same-property Agent checks, due dates and audit events.
6. End-to-end role matrix, cross-property isolation tests, security advisor review and full CI/build.

## Current blockers / scope

The available connected Supabase operations can inspect and apply SQL migrations, but do not expose the Supabase CLI `migration repair` command. No authenticated Next.js HTTP test runner or repository working-tree/build environment is exposed in this session. Therefore Phase 2 cannot honestly be marked complete here, and no attempt will be made to imitate CLI repair by editing Supabase's internal migration ledger.

No Phase 3 DDL has been applied to TEST. This document is the discovery and implementation contract; migration files should be generated with `supabase migration new` in the repository's real CLI workspace after the Phase 2 exit gate is cleared.

## Phase 3A implementation update — maintenance intake

Committed migrations:
- `20261209124658_phase3a_maintenance_foundation.sql`
- `20261209124809_fix_maintenance_intake_booking_scope.sql`

Both migrations were applied to TEST. The first creates `maintenance_requests` and append-only `maintenance_work_updates`; the second corrects outer-row qualification in the tenant booking/property match. The repository filenames now use the exact versions recorded by TEST, avoiding creation of additional filename/version mismatches.

Verified on TEST:
- Both tables have RLS enabled and FORCE ROW LEVEL SECURITY.
- Authenticated access is limited to SELECT and INSERT; direct UPDATE and DELETE are not granted.
- Request visibility is requester, current property owner, or Agent with `agent.maintenance.read_assigned`.
- Tenant intake requires a real booking whose student, property and booking IDs match the submitted request.
- Agent intake requires `agent.maintenance.create_assigned`; a booking-linked request must match the named tenant and property.
- Work updates can be inserted only by the current actor when they own the property or hold `agent.maintenance.update_assigned`.
- Tenant requesters can read tenant-visible updates only; internal updates are limited to staff with property access.
- Unit/property consistency is enforced by a composite foreign key.

Important limitation: the connected SQL tool does not provide an authenticated HTTP session. No live API route, tenant/Agent UI, authenticated HTTP test, workflow transition RPC, assignment/technician model, or attachment registration has been delivered yet. Maintenance status is currently immutable to authenticated clients by design until audited transition RPCs are implemented. No Phase 2 completion claim is made.

- Added G34–G40 to `supabase/migrations/phase3_security_tests.sql`; all seven maintenance structural/security assertions passed against TEST (forced RLS, no anon grants, no direct UPDATE/DELETE, booking/property-bound tenant intake, exact Agent capabilities, composite unit/property FK, and tenant/internal timeline separation).
- GitHub Actions run #357 passed TypeScript, ESLint and unit tests on the prior Phase 3A documentation/migration commit. Run #359, triggered by the added G34–G40 assertions, was still in progress at the latest check.

## Phase 3A.2 — maintenance assignment and lifecycle

Applied to TEST as migration version `20261209130847`, with repository migration file `20261209130847_phase3a_maintenance_assignment_transitions.sql`.

Added:
- `maintenance_assignments`: append-only assignment history with one active assignee per request.
- `assign_maintenance_request`: owner or Agent with `agent.maintenance.assign_assigned` can assign only an Agent with a current approved assignment on the same property. Reassignment closes the previous active assignment and writes a staff-only timeline event.
- `transition_maintenance_request`: row-locks the request, checks owner or `agent.maintenance.update_assigned`, validates the allowed state graph, updates status and writes a timeline event atomically.
- Both RPCs are SECURITY DEFINER with pinned search_path; EXECUTE is revoked from PUBLIC/anon and granted only to authenticated. Explicit auth/profile and property capability checks occur inside each RPC.
- Assignment history table has FORCE RLS; authenticated users can SELECT only, and only owners / Agents with maintenance read capability can read it. No direct INSERT/UPDATE/DELETE is granted.

State graph is explicit: submitted → triaged/cancelled; triaged → cancelled or assigned only through the assignment RPC; assigned → in_progress/triaged/cancelled; in_progress → blocked/completed; blocked → in_progress/cancelled; completed → closed/in_progress (audited reopen). Closed and cancelled are terminal.

Verification:
- G41–G47 were added to the security suite. G41–G46 passed on first run; G47's case-sensitive source-text assertion was corrected to case-insensitive matching and then passed.
- Structural verification confirms the TEST ledger version, pinned function search_path, restricted execute grants, forced RLS, and no direct authenticated assignment-history mutation.
- The existing synthetic Agent assignment fixtures do not currently have effective delegated maintenance grants, so a positive end-to-end authorized Agent assignment/transition scenario has not yet been demonstrated. The connected SQL tool is not an authenticated HTTP client. This is not a substitute for Phase 2's required authenticated HTTP tests.

No maintenance API route or updated frontend workflow has been shipped yet. Those remain the next delivery layer; inspection, complaints and team-task schema work is not started.

- Full maintenance structural suite rerun after Phase 3A.2: G34–G47 all PASS (14/14).
- GitHub Actions run #366 passed TypeScript, ESLint and unit tests on the security assertion changes.
- Added `GET/POST /api/v1/student/maintenance`: list own requests and create a request using a booking ID. The server derives tenant, property and unit from the authenticated booking lookup; clients cannot submit a property, unit or requester ID.
- Updated the student maintenance screen to use the dedicated maintenance endpoint and categories rather than creating generic support tickets with a `[MAINTENANCE]` subject prefix.
- The new API/UI changes are committed but have not yet completed their own CI run or authenticated HTTP verification. The page currently lists requests but a dedicated request-detail/timeline view is still pending.

## Phase 3A.3 — maintenance API and first role surfaces

Added API endpoints on the existing Agent-only / owner role model:

- `GET /api/v1/student/maintenance` and `POST /api/v1/student/maintenance`: student request list and intake. POST accepts a booking ID and issue details only. The route fetches the booking under the caller's RLS session and derives property/unit from that booking; it does not accept requester, property or unit IDs from the client.
- `GET /api/v1/agent/maintenance`: Agent queue. RLS filters each row to properties where the caller has `agent.maintenance.read_assigned`.
- `POST /api/v1/agent/maintenance/[id]/transition`: Agent lifecycle transitions through the transactional RPC.
- `POST /api/v1/agent/maintenance/[id]/assign`: Agent reassignment through the transactional RPC; database checks the actor's assignment capability.
- `GET /api/v1/landlord/maintenance`: current-owner queue, filtered by ownership RLS.
- `POST /api/v1/landlord/maintenance/[id]/assign` and `.../transition`: owner operations through the same database RPCs.

The student maintenance screen now uses dedicated maintenance records and category selection instead of creating generic support tickets. It still needs a detail/timeline view. No owner/Agent maintenance queue UI has been built yet.

A security review found and corrected an assignment gap before closing this slice: an owner could previously assign a task to an Agent who had an active property assignment but lacked maintenance capabilities. The current `assign_maintenance_request` RPC requires the target Agent to hold both `agent.maintenance.read_assigned` and `agent.maintenance.update_assigned` on the same property, while the assigning actor must be the owner or hold `agent.maintenance.assign_assigned`. The corrective migration was applied to TEST and recorded as `20261209131853_require_maintenance_capabilities_for_assignee`; the repository filename matches that exact version.

The maintenance DB structural/security assertions G34–G47 passed on TEST before this corrective change; G46 was then updated and rerun after the change and passed. GitHub Actions run #382 was queued for the latest API + database assertion changes at the time this update was written. Authenticated HTTP integration tests remain outstanding; do not treat static/structural tests as proof of route behavior.

- A second review caught that `public.has_agent_assignment_permission` intentionally permits checking only the current caller. Calling it with a different target Agent would always deny legitimate assignment. Corrected this with an explicit target check inside the SECURITY DEFINER RPC using `private.agent_profile_is_active_agent` plus current-owner grant validation via `private.agent_assignment_is_current`. No self-only public helper is used for the target identity.
- Corrective TEST migration: `20261209132153_validate_target_agent_maintenance_grants.sql`; filename matches the TEST ledger.
- Updated G46 to assert the private target-Agent validation and absence of the self-only helper call. G46 passed after the correction. RPC EXECUTE grants and pinned search_path were rechecked and remain restricted.
- GitHub Actions run #386 passed TypeScript, ESLint and unit tests on commit `01b85294395061a9bb271836f757c6b14946762d`.


## Phase 3A.4 — owner and Agent maintenance workspace

Committed on the Agent delegation PR branch:
- Added `/landlord/maintenance` and `/agent/maintenance` pages using one shared maintenance workspace.
- Added role-specific navigation entries for both pages.
- The workspace reads from the existing owner/Agent queue APIs, expands each request into its work timeline, and submits status/work updates through the existing transactional transition endpoints.
- Queue API projections now include the related `maintenance_work_updates`; RLS remains responsible for filtering records and internal/tenant-visible updates.
- The workspace exposes tenant-visible vs internal visibility explicitly and does not use a service-role client.
- This slice does not yet include owner assignment UI, attachment upload, student-side timeline expansion, or authenticated HTTP workflow tests.
- The branch commit that introduced this workspace is followed by navigation commit `f6ae09c9e6160cde5fb65764e81f7f0dc6399045`. GitHub Actions PR run #390 was pending at the latest check; no typecheck/lint/build pass is claimed for this slice.
- TEST only; no migration was required for this UI/API projection change. No production deployment.

- Follow-up commit `4fe23a1f4b92d0d94e6fff10f4050bef26e4a38e` adds an expandable student request timeline. The student API query already runs under the authenticated requester and its RLS policy returns tenant-visible updates only; the UI additionally renders only `tenant_visible` entries.


## Phase 3A.5 / 3B — attachment, inspection, complaint and team-task delivery

The following section supersedes earlier statements in this document that owner/Agent maintenance UI, student timelines, or inspection/complaint/task schema work had not started.

### Maintenance assignment and evidence
- Added owner assignment controls to the maintenance workspace. Candidate Agents are limited to current approved assignments on the same property whose effective current-owner grants include both `agent.maintenance.read_assigned` and `agent.maintenance.update_assigned`. The database RPC independently rechecks all conditions.
- Added private Cloudinary upload/retrieval endpoints for student, owner and Agent maintenance attachments. Upload paths are generated server-side under `netlodge/maintenance/{requestId}/{profileId}/...`; callers cannot choose a storage path.
- Uploads are limited to 10 MB, images/PDF/plain text, and 10 attachments per request. The Cloudinary asset is deleted if the authenticated metadata insert fails. Download links are time-limited signed URLs and metadata is RLS-filtered.
- Student and owner/Agent maintenance workspaces now list and upload private evidence.

### Phase 3B schema applied to TEST
Migration `20261209152524_phase3b_inspections_complaints_team_tasks.sql` was applied to TEST. It creates:
- `property_inspections` and append-only `inspection_checklist_items`.
- `tenant_complaints` and append-only `tenant_complaint_updates`.
- `property_team_tasks`.

All five tables have RLS enabled and FORCE RLS. Authenticated users receive SELECT/INSERT only; direct UPDATE/DELETE is not granted. Agent reads and mutations use the existing property-scoped capability catalogue. Inspection assignment targets must hold current inspection read and perform grants; team-task targets must hold current team-read grants from a current property owner.

Transactional lifecycle RPCs:
- `transition_property_inspection` — owner or Agent with `agent.inspections.perform_assigned`.
- `transition_tenant_complaint` — owner or Agent with `agent.tenants.complaints.manage_assigned`, appending visibility-scoped timeline entries.
- `transition_property_team_task` — owner or the assigned Agent with current `agent.team.read_assigned`.

### Phase 3B API and UI
- Added student complaint GET/POST intake, bound to the caller's real booking.
- Added owner/Agent complaint queues and complaint transition endpoints.
- Added owner/Agent inspection list/schedule and lifecycle endpoints.
- Added owner/Agent team-task list/create and lifecycle endpoints.
- Added shared owner/Agent operations workspaces and pages for inspections, complaints and team tasks.
- Added student complaint submission and response-history page.
- Fixed an Agent property-list date filter that previously selected future assignments instead of current assignments; it now excludes future-starting and expired assignments.

### TEST structural verification
- G48–G51 passed for Phase 3B RLS, no direct mutations, inspection delegated capabilities and complaint visibility.
- G52 passed for the three pinned, authenticated-only lifecycle RPCs.
- G53 passed for maintenance attachment RLS, property scope and immutability.
- These are catalog/policy assertions only. They do not replace authenticated HTTP tests or a positive multi-user Agent workflow test.

### Remaining completion gates
- Run the latest CI through typecheck, lint, unit tests and the newly added production build step.
- Complete authenticated HTTP integration tests for tenant, owner/co-owner, assigned/unassigned Agent, former owner, cross-property ID tampering, revocation, expiry, inactive accounts and attachment upload/read isolation.
- Add positive TEST fixtures with current owner grants for maintenance, inspection and team-task flows; do not use the old fixture with missing maintenance grants.
- Add checklist-item HTTP/UI controls and team-task timeline/audit history; current schema supports checklist insertion but there is not yet a complete checklist editor.
- Review and close remaining service-role, RPC and SECURITY DEFINER findings. Latest Supabase security advisor currently reports 59 authenticated SECURITY DEFINER warnings and leaked-password protection disabled. The count includes the new transactional workflow RPCs; do not blanket-revoke required RPC execution without moving their authorization boundary safely.
- Reconcile the existing TEST migration-ledger filename/version mismatches with supported Supabase CLI `migration repair`. The connected Supabase tools can apply SQL migrations but do not expose the CLI repair operation. No manual ledger edits or ordinary `db push` will be used to bypass this.
- Production build must pass before the PR can leave draft. No production database changes or production deployment have been made.

- Added TEST migration `20261209153942_enforce_maintenance_attachment_limit.sql`. A private SECURITY DEFINER trigger helper locks the parent maintenance request and enforces the ten-file cap atomically under concurrent uploads. G54 passed; the helper has a pinned search_path and no authenticated/anon EXECUTE grant.

- Added TEST migration `20261209154428_phase3b_team_task_timeline.sql`: append-only task status/work history. The lifecycle RPC now requires a message and appends the previous status, new status, actor and message atomically. Authenticated clients have SELECT only on the timeline table. G55 passed.
- Added owner/Agent inspection checklist GET/POST APIs and checklist editor controls; checklist inserts remain bound to the inspection's property and `agent.inspections.perform_assigned` through RLS.


## Latest verification — 2026-12-09 15:52 UTC
- TEST migrations now align to the exact TEST ledger versions for the new Phase 3 workflows: `20261209152524`, `20261209153238`, `20261209153942`, `20261209154428`, and `20261209154941`.
- The TEST Supabase performance advisor no longer reports any unindexed foreign keys after adding 14 covering indexes for Phase 3 operational tables. It still reports unused indexes; these are informational on a low-activity TEST database and must not be removed blindly.
- Consolidated structural assertions G48–G55 all PASS.
- GitHub Actions run **#440** on the latest application/database branch state passed TypeScript, ESLint, **191 unit tests** (33 skipped), and the standalone production build (106 static pages generated).
- This is still not a production-readiness sign-off: authenticated HTTP integration tests, migration-ledger repair for the 18 pre-existing mismatches, full SECURITY DEFINER/service-role review, and leaked-password protection remain open.


## Latest Phase 2/3 security correction — 2026-12-09

A fresh live TEST policy review found three tautological property comparisons in the Phase 3 insert policies: target Agent assignment checks for inspections and team tasks, and booking/property binding for tenant complaints. The maintenance intake policy also did not bind an optional unit to a unit included in the referenced booking.

TEST migration `20261209165738_phase3_property_scope_integrity_fix` corrected these checks:
- Inspection assignees must have current inspection-read and inspection-perform grants on the exact inspection property.
- Team-task assignees must have a current team-read grant on the exact task property.
- Tenant complaints must match the requester's booking property and, when supplied, a unit on that booking.
- Maintenance requests with a booking must use a unit included in that booking.

Structural regression assertions G56–G59 were added to `supabase/migrations/phase3_security_tests.sql`; all four passed against TEST after the migration.

The Agent maintenance collection now also supports POST intake for an Agent with `agent.maintenance.create_assigned`. The endpoint derives requester/creator identity from the authenticated session, does not accept a booking ID, validates all input and relies on RLS for exact property/unit scope.

The Agent HTTP fixture was updated to use the single `listing_agent` assignment label and to grant capabilities through the owner permission API rather than assuming legacy Manager-style scope grants. A dedicated TEST-only Phase 3 HTTP suite and runner were added at `scripts/tests/http-phase3-operations.test.ts` and `scripts/tests/run-phase3-operations-tests.sh`.

The new HTTP suites have not yet been executed in an environment with TEST `.env.local` credentials and a running Next.js server. Do not treat the four structural assertions as a substitute for those live HTTP tests.


## Updated implementation and CI evidence — 2026-12-17

The current PR branch contains Agent API routes for maintenance intake/queue/assignment/transitions, inspection scheduling/transitions, tenant complaint queue/transitions, and property team-task creation/transitions. The CI property-operations integration suite passed **18/18**, covering same-property assignment, cross-property denial, lifecycle transitions and complaint isolation. The broader Agent API suite passed **44/44**, covering authentication, invitation acceptance/rejection, owner approval/revocation, property/unit boundaries and expiry behavior.

A follow-up Agent regression commit adds explicit post-revocation access denial and Agent denial against verification approval, payout approval, refund approval and the administrative user directory. That follow-up run is pending; do not count those new assertions as passed until its CI finishes.

The remaining Phase 2C work is not just schema/API existence: verify all relevant frontend screens, attachment upload/download and signed URL scope, tenant-visible versus internal operational notes, read-path data minimization, and immediate revocation/expiry behavior across all operations. Keep the Agent role as the only delegated property-management role.
