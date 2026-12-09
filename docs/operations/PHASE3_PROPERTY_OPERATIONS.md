# Phase 3 — Property operations workflows

Status: **Discovery and architecture started; no Phase 3 schema migration applied.**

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
