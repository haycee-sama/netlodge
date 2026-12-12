# Agent delegated property operations

**Decision:** NetLodge has one operational staff role: `agent`. There is no separate `manager` role.

An Agent receives baseline access from the Agent role and may receive additional capabilities on an individual, approved property assignment. These grants are not role-wide and do not carry over to another property.

## Authorization model

- `user_roles` answers whether the person is an Agent.
- `property_agent_assignments` answers whether the Agent has an active, approved assignment to a property.
- `property_agent_assignment_permissions` answers which additional operational capabilities the owner delegated for that exact assignment.
- `has_agent_assignment_permission(user, property, code)` is the database authorization predicate for those capabilities.
- The owner who owns the property and has `landlord.agents.authorize` may grant or revoke capabilities.
- A grant is append-only apart from a one-way revocation. Its grantor, assignment and permission cannot be rewritten.
- Assignment start/expiry/revocation and Agent account status are checked every time the helper is evaluated.

The old `assignment_scope` enum is retained for compatibility and historical records. It is no longer sufficient to authorize property or unit mutations. Legacy values such as `property_manager` and `full_authorized_manager` are assignment labels, not user roles, and do not imply an all-access permission bundle.

## Delegatable capabilities

| Capability | Meaning |
| --- | --- |
| `agent.properties.update_assigned` | Edit assigned-property operational/listing details |
| `agent.properties.media.manage_assigned` | Manage media for the assigned property |
| `agent.units.manage_assigned` | Create and update units for the assigned property |
| `agent.maintenance.read_assigned` | Read maintenance work |
| `agent.maintenance.create_assigned` | Create maintenance requests |
| `agent.maintenance.assign_assigned` | Assign maintenance work |
| `agent.maintenance.update_assigned` | Update maintenance work |
| `agent.inspections.read_assigned` | Read inspections |
| `agent.inspections.schedule_assigned` | Schedule inspections |
| `agent.inspections.perform_assigned` | Perform inspections |
| `agent.inspections.verify_assigned` | Verify inspection completion |
| `agent.tenants.read_assigned` | Read tenant coordination details |
| `agent.tenants.coordinate_assigned` | Coordinate tenants |
| `agent.tenants.complaints.manage_assigned` | Manage tenant complaints |
| `agent.bookings.coordinate_assigned` | Coordinate bookings for an assigned property without financial or refund authority |
| `agent.team.read_assigned` | Read Agents assigned to the same property |
| `agent.team.assign_tasks_assigned` | Assign operational tasks to Agents on the same property |
| `agent.operations.reports.read_assigned` | Read operational reports |

These catalogue entries are deliberately not inserted into `role_permissions`. The two pre-existing mutation grants, `agent.properties.update_assigned` and `agent.units.manage_assigned`, are removed from the global Agent role mapping and are now checked through the assignment grant table.

## Explicitly non-delegatable

The grant allowlist excludes all ownership, ownership-transfer, payout, bank-account, refund, payment execution, verification review/approval, platform administration, and global-user-management permissions. No Agent can grant permissions to another Agent; only the property's authorized owner can delegate them.

## Implemented database and application slices

Migrations `20261209110000_agent_property_delegated_permissions.sql`, `20261209111500_agent_assignment_permission_sync_rpc.sql`, `20261209113000_close_legacy_agent_write_paths.sql`, `20261209114500_fix_storage_path_binding_for_owner_uploads.sql`, `20261209120000_harden_agent_permission_grant_history.sql`, and `20261209121500_fix_owner_delegation_cross_user_checks.sql`, `20261209123000_delegate_agent_booking_checkin_checkout.sql`:

1. Adds the assignment-scoped permission grant/revocation table.
2. Enables and forces RLS; exposes only participant reads and owner-authorized grants/revocations.
3. Adds a SECURITY INVOKER helper that checks identity, active account, Agent role, approved assignment dates, and the exact delegated permission.
4. Removes the two broad mutation permissions from the global Agent role mapping.
5. Replaces broad assignment-scope authorization for property and unit writes with exact delegated permissions.
6. Includes structural assertions for RLS and non-role-wide grants.
7. Removes role-wide booking coordination and makes it assignment-delegated.
8. Replaces broad Agent write policies for property/unit facilities and images with exact delegated capabilities.
9. Keeps official property documents owner/verification-officer only and hardens legacy Storage upload policies.
10. Derives grantor and creation time from the authenticated owner session, and permits revocation only to owners with delegation authority.
11. Avoids cross-user role/status probes in owner RLS; the Agent authorization helper checks the Agent’s own current role and account status at use time.

## Implemented application slices

- Removed the separate frontend manager role, ManagerProfile, ManagerPermission, manager navigation and manager dashboard routing.
- Removed assignment-scope selection from the owner-facing assignment form. New assignments use the legacy listing_agent value only as a compatibility label.
- Added owner API GET/PUT /api/v1/landlord/agents/[id]/permissions to inspect and atomically replace delegated capabilities.
- Added the owner-facing permission screen, with separate property, inventory, maintenance, inspection, tenant, booking, team and reporting capabilities.
- Agent assignment responses expose only active delegated capability codes; legacy manager-like scope labels are not shown.
- Agent property PATCH and media POST endpoints require the exact delegated capability.
- Agent booking check-in and check-out endpoints require `agent.bookings.coordinate_assigned`; the transactional RPCs recheck the delegated property permission. Agents cannot cancel bookings or perform financial actions.
- Landlord property endpoints are owner-only; an Agent must use Agent endpoints and explicit delegated capabilities.
- Legacy Supabase Storage property uploads are owner-only and path-bound. Agents use the Cloudinary signing/registration API, which checks the exact delegated media capability. Official property documents remain owner-only.

## Remaining rollout work

1. Implement dedicated Agent API endpoints and user interfaces for maintenance, inspections, tenant complaints and team task assignment. The permission catalogue and owner grant mechanism exist, but these workflows are not all implemented yet.
2. Add real-user TEST integration fixtures to verify owner grants, Agent access to Property A only, denial on Property B, immediate revocation, expired/revoked assignment denial, and denial of financial/ownership/verification operations.
3. Run the full GitHub CI suite (typecheck, lint, unit/integration tests and production build) and fix any regressions.
4. Review all remaining Agent read routes and indirect RPC/service-role paths for property isolation and sensitive tenant data minimization.

Only the TEST Supabase project was migrated. No production database migration or production deployment is implied by this document.


## TEST migration ledger reconciliation — historical issue, now reconciled in source

The earlier read-only comparison found version-prefix differences between the TEST migration ledger and the repository filenames. This was a repository naming mismatch, not missing migration content: each recorded migration name had exactly one matching SQL file.

The latest Phase 1 reconciliation renamed the affected source files to the exact TEST version identifiers while preserving each existing Git blob. The current branch now has 202 standard migration files for 202 TEST ledger entries, including the baseline convention. No migration ledger rows were edited, no migration was re-applied, and no database reset occurred as part of the rename.

The remaining migration acceptance work is a supported CLI local/remote list check and clean-install validation. Matching filenames do not prove historical SQL byte identity, so do not claim the clean-install gate is complete.

### Latest CI

GitHub Actions run **#327** completed successfully for the latest application/database test changes:
- TypeScript typecheck: PASS
- ESLint: PASS
- Vitest unit tests: PASS

The latest Supabase critical-issue check remains at zero. Security Advisor continues to report 54 existing authenticated SECURITY DEFINER warnings and the separate leaked-password-protection warning; these remain tracked for the wider database/RPC hardening phase.


## Retirement of legacy Manager-style assignment scopes

A final scope audit found that the legacy `assignment_scope` enum still contained `property_manager` and `full_authorized_manager`, and the old `has_assignment_with_scope` helper retained a hierarchy that treated those values as elevated assignment scopes. The current UI and API no longer expose a scope selector, but direct RPC callers could still request those legacy values.

Migration `20261209141500_deprecate_legacy_manager_assignment_scopes.sql` now:
- Rejects every new assignment scope except `listing_agent` at the database RPC boundary.
- Removes the unused `has_assignment_with_scope` helper and its legacy scope hierarchy.
- Updates property verification submission to require an active Agent assignment rather than the old scope hierarchy.
- Leaves the old enum labels in place only for historical compatibility; they do not grant management permissions and cannot be used for new assignments. All management capabilities continue to require explicit property-scoped grants.

TEST authenticated verification confirmed that requesting `property_manager` scope fails with SQLSTATE 22023, while an active listing Agent can still submit an assigned draft property for verification (submission only; no approval authority).

The full structural suite now returns **74/74 PASS**, plus the two targeted retention controls PASS. TEST records this migration as version `20261209120618`, while the repository filename is `20261209141500_deprecate_legacy_manager_assignment_scopes.sql`. The Agent rollout therefore has **eighteen** migration-ledger filename/version mismatches to reconcile.


## Current-owner grant required for Agent read access

The ownership-transfer audit identified that assignment-based read helpers and RLS still treated an approved assignment as sufficient even after the original grantor lost ownership. That could preserve read access despite delegated grants becoming ineffective.

Migration `20261209143000_require_current_owner_grant_for_agent_access.sql` adds a private boolean helper that requires at least one active, non-revoked grant from a current property owner before the Agent can read the assignment or assigned property context. The Agent-side assignment RLS policy no longer grants access merely because the user is the historical `agent_user_id`; former landlords also lose assignment visibility when they no longer own the property. Current owners and authorized admins retain their appropriate views.

The same migration makes property verification submission require the explicit `agent.properties.update_assigned` capability. Agent booking detail now verifies `agent.bookings.coordinate_assigned` for the booking's property before returning the record. Agent property-image reads require `agent.properties.media.manage_assigned`.

Migrations `20261209144500_hide_revoked_agent_grants_from_agent_reads.sql` and `20261209145000_qualify_revocation_column_in_agent_grant_read_policy.sql` restrict Agent-side grant-history reads to current, non-revoked grants. The latter explicitly qualifies the outer table's `revoked_at` column to prevent PostgreSQL from resolving it against the inner assignment row.

Authenticated TEST results:
- After the former owner lost title, their assignment row was hidden from them.
- The Agent could see the assignment only while a current owner had at least one active grant.
- The Agent could read only the two current-owner grants; revoked history was hidden.
- Removing all active current-owner grants made `has_active_assignment` return false; re-granting the required capabilities restored it.
- The Agent's booking-coordination check returned false when only property-update and maintenance-read capabilities were delegated.

The three migrations are recorded on TEST as `20261209121410`, `20261209121638` and `20261209121802` respectively. The Agent rollout now has **eighteen** remote/local migration-version mismatches.


### Latest code CI result

GitHub Actions run **#341** completed successfully on the latest application code:
- TypeScript typecheck: PASS
- ESLint: PASS
- Vitest unit tests: PASS

The database structural suite is separate from GitHub Actions and was executed directly against TEST: **79/79 PASS**, with both targeted retention controls also PASS. Vercel preview remains quota-blocked and deferred to the deployment phase.


## Current-owner approval of pending Agent assignments

The owner/co-owner audit found that the approval RPC still required `landlord_user_id = v_actor`, even though revocation and permission management had been updated to recognize current property ownership. Migration `20261209145500_allow_current_owner_to_approve_agent_assignments.sql` now allows any current owner with `landlord.agents.authorize` to approve a pending assignment for that property. The RPC validates the target account through the private active-Agent predicate and records the actual approving owner in `approved_by` and the audit log.

Authenticated TEST scenario: the original owner created a pending assignment, then transferred the property to the co-owner. The co-owner successfully approved the pending assignment. This confirms current-owner authority is consistent across assignment approval, permission management and revocation.

TEST records the migration as `20261209122456`; the repository filename is `20261209145500_allow_current_owner_to_approve_agent_assignments.sql`. The rollout now has **eighteen** migration-ledger version mismatches.


### Latest database regression run

After the current-owner approval migration, the TEST suite returned **80/80 structural assertions PASS**, with both retention dynamic-SQL controls PASS. The authenticated co-owner approval fixture also confirmed that the current owner became `approved_by` for an assignment originally created by the previous owner.


Agent booking-detail responses were further minimized: they require `agent.bookings.coordinate_assigned` and now return only previous/new status and timestamp from booking status history. Internal status-change reason/source fields are not exposed to Agents.


The latest GitHub Actions run **#349** also completed successfully after the booking-detail response minimization: TypeScript typecheck, ESLint and Vitest unit tests all PASS.


## Current repository / TEST migration reconciliation — 2026-12-09

A fresh comparison of the current TEST migration ledger and this branch found 202 recorded migrations and 202 standard migration files. Every TEST migration name maps to exactly one source file. Sixty-one source filenames had a different version prefix from the already-recorded TEST version; the source files were renamed on this branch to the exact recorded version identifiers without changing their SQL blob contents.

The branch now contains the repository filename mapping for all 202 TEST migrations, including the 15 Agent delegation migrations. The baseline uses Supabase's standard `0000_reset_baseline.sql` convention. No migration ledger rows were manually edited, no migration repair was executed, and no migration was reapplied as part of this filename-only correction. The TEST database schema was not changed by the rename operation.

A fresh verification should still run the supported Supabase CLI local/remote migration list before any future `db push`. Matching version/name pairs do not prove that historical SQL content is byte-for-byte identical to what was originally applied; clean-install validation remains a separate acceptance gate.

The current Agent model remains one `agent` role with property-scoped delegated capabilities. Legacy Manager enum labels are historical compatibility values only and are not permission bundles.
