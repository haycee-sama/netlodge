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


## TEST migration ledger reconciliation — outstanding

A read-only comparison on 2026-12-09 found that the TEST database records the seven delegation migrations under earlier version identifiers, while the current branch filenames use later identifiers. The migration names match, but the version prefixes do not:

| TEST recorded version | TEST migration name | Current repository file |
| --- | --- | --- |
| `20261209095121` | `agent_property_delegated_permissions` | `20261209110000_agent_property_delegated_permissions.sql` |
| `20261209095524` | `agent_assignment_permission_sync_rpc` | `20261209111500_agent_assignment_permission_sync_rpc.sql` |
| `20261209095933` | `close_legacy_agent_write_paths` | `20261209113000_close_legacy_agent_write_paths.sql` |
| `20261209100352` | `fix_storage_path_binding_for_owner_uploads` | `20261209114500_fix_storage_path_binding_for_owner_uploads.sql` |
| `20261209100955` | `harden_agent_permission_grant_history` | `20261209120000_harden_agent_permission_grant_history.sql` |
| `20261209101021` | `fix_owner_delegation_cross_user_checks` | `20261209121500_fix_owner_delegation_cross_user_checks.sql` |
| `20261209101914` | `delegate_agent_booking_checkin_checkout` | `20261209123000_delegate_agent_booking_checkin_checkout.sql` |

The live TEST schema contains the expected delegation table, policies, triggers, SECURITY INVOKER authorization functions and booking RPC checks. The migration ledger does not retain the original SQL text or a content checksum, so matching names and live objects alone do not prove byte-for-byte identity between the SQL originally applied and the current files.

**Do not run `supabase db push` or reapply these seven files until the ledger is reconciled.** The safe next step is to compare each migration's intended effects against the live catalog and source history, then repair the TEST migration ledger with the Supabase migration-repair workflow (or restore repository filenames to the verified applied versions). Do not update migration history with ad hoc SQL. Production must be reconciled independently and has not been checked here.

The current-owner guard migration was subsequently applied to TEST through the Supabase migration tool. TEST recorded it as version `20261209105723` with name `agent_assignment_current_owner_guard`, while the repository file is currently `20261209124500_agent_assignment_current_owner_guard.sql`. This is another version-prefix mismatch; keep the file's later chronological position and reconcile the TEST ledger with the supported migration-repair workflow before a future `db push`.

The ownership-change guard was tightened further to keep its narrow `SECURITY DEFINER` predicate out of the exposed API schema. It now lives in Supabase's non-exposed `private` schema, while `public.has_agent_assignment_permission` remains `SECURITY INVOKER`. The TEST security advisor returned to 54 existing authenticated-`SECURITY DEFINER` warnings after this move.

Additional TEST migration-ledger mappings:
| TEST recorded version | TEST migration name | Current repository file |
| --- | --- | --- |
| `20261209105723` | `agent_assignment_current_owner_guard` | `20261209124500_agent_assignment_current_owner_guard.sql` |
| `20261209105903` | `move_current_owner_guard_to_private_schema` | `20261209130000_move_current_owner_guard_to_private_schema.sql` |

Both new migrations are applied to TEST only. Their version prefixes also need the same supported migration-ledger reconciliation before a future `db push`.


## Current co-owner delegation management

Current property ownership, rather than the historical assignment creator, determines who may inspect and manage delegated capabilities. Any current owner who holds `landlord.agents.authorize` may review and replace the capability set for an active approved assignment.

A grant remains effective only while its own `granted_by` user remains a current owner of the property. If that grantor loses ownership, the grant stops authorizing the Agent immediately. A remaining/current owner can then replace the permission set: stale grants are immutably revoked and requested capabilities are newly granted under the current owner's identity. This prevents old authority from silently surviving a property ownership change.

The current-owner rules are enforced by migration `20261209131500_allow_current_owner_agent_delegation.sql`:
- Current owners can read assignments and grant history through RLS.
- Current owners with `landlord.agents.authorize` can grant and one-way revoke capabilities.
- The SECURITY INVOKER permission predicate calls a narrow helper in the non-exposed `private` schema that verifies the grantor is still an owner.
- The atomic replacement RPC revokes active grants whose grantor is no longer an owner before creating replacement grants.
- The API permission lookup no longer filters assignments by the original `landlord_user_id`; it independently verifies current ownership.

TEST structural assertions G14 and G17-G20 pass after this migration. Real authenticated HTTP tests with multiple co-owners and ownership transfers are still required; these catalog assertions do not simulate actual user sessions.

The current-owner co-owner migration is recorded on TEST as version `20261209111404` with name `allow_current_owner_agent_delegation`, while its repository filename is `20261209131500_allow_current_owner_agent_delegation.sql`. At the time it was recorded, this was the tenth mismatch; the complete current reconciliation map is listed below.


## Reviewed dynamic-SQL exception in the database baseline

The broad structural suite originally flagged `public.run_retention_dry_run` as the sole SECURITY DEFINER function containing dynamic SQL. Review of migrations 0106/0107/0110 and the live TEST catalog confirms that this is the retention framework's count-only dry-run. Its `retention_policies` configuration table has RLS enabled; INSERT and UPDATE policies are restricted to `service_role`; authenticated callers need `admin.compliance.manage`; and the function validates the qualified table-name shape and rejects semicolons/comment tokens in the predicate. The framework does not execute deletion or archival.

This is recorded as a narrowly reviewed exception, not as a blanket claim that dynamic SQL is safe. The regression suite now fails if any additional SECURITY DEFINER function uses dynamic SQL or if the retention policy write restrictions/validation disappear. Before enabling real retention execution or allowing any other actor to configure predicates, replace raw predicate fragments with a structured, allowlisted condition model.


## Latest structural regression run

The full structural SQL suite was rerun against TEST after the current-owner migration and reviewed dynamic-SQL exception update: **67/67 assertions PASS**. This includes the baseline access-control assertions, Agent delegated capability checks, co-owner visibility and grant replacement, private helper exposure, and the retention dynamic-SQL exception controls. These are database catalog/policy/function-definition checks, not authenticated HTTP integration tests.


The effective-permission projection migration `20261209133000_effective_agent_permission_projection.sql` is recorded on TEST as version `20261209111907` with name `effective_agent_permission_projection`. At the time it was recorded, this was the eleventh mismatch; the complete current reconciliation map is listed below. It provides a SECURITY INVOKER projection that filters out grants whose grantor is no longer a current property owner, so owner and Agent APIs do not display stale grants as effective capabilities.


After adding the effective-permission projection and its regression assertions, the full TEST structural suite now returns **69/69 PASS**. The latest critical Supabase issue check reports zero critical findings. Authenticated HTTP integration tests and migration-ledger repair remain outstanding.


## Continued Agent API audit — nested unit resource isolation

The landlord unit-facilities routes previously authorized ownership of the parent property but queried `unit_facilities` using only the supplied `unit_id`. Although the authenticated Supabase client and RLS remained in place, the handler did not independently bind the nested unit identifier to the route's property identifier.

The route now validates both UUIDs and verifies `units.id = unit_id AND units.property_id = property_id` before GET, POST or DELETE. The nested unit-image PATCH/DELETE routes now perform the same parent-child verification (and validate all three route UUIDs) before touching image metadata or Cloudinary. This makes cross-property identifier tampering fail closed at the API boundary instead of relying only on downstream RLS.

Other audited Agent routes consistently use the user-scoped typed Supabase client, permission/assignment guards, per-user rate limits and Zod validation for mutations and IDs. The landlord Agent listing intentionally uses a service client only after deriving the owned property ID set through the caller-scoped client; the service query is restricted to those IDs. Its continued use is tracked for a separate least-privilege review.

CI now includes an ESLint step alongside typecheck and unit tests. The latest commits are awaiting a new Actions run; do not treat the earlier passing run as verification of these newest changes.

## Deferred infrastructure blocker

Vercel preview deployment is explicitly non-blocking for this phase. The account's daily deployment quota prevented preview creation; this will carry forward to the deployment/production-readiness phase. It does not justify merging unverified code, and it does not prevent local/static/API/database verification from continuing.


### Latest-head CI result

GitHub Actions run **#321** for commit `858952a76df6a6a5749e109a1cc6f823e201349f` completed successfully:
- TypeScript typecheck: PASS
- ESLint: PASS
- Vitest unit tests: PASS

The Vercel status check remains failed only because the account reached its daily preview deployment quota. This is tracked as a deferred deployment-phase task, not a source-code CI failure.


## Authenticated TEST database scenarios — RPC defects found and fixed

Synthetic TEST-only Auth/profile fixtures were created for an owner, a co-owner and an Agent. They have `.invalid` email addresses and no usable sign-in credentials; the scenarios were executed as the PostgreSQL `authenticated` role with the corresponding JWT subject/role claims, exercising the real RLS and authorization functions rather than only inspecting catalog definitions.

The scenarios exposed two further defects:

1. `replace_agent_assignment_permissions` used `SELECT ... FOR UPDATE` on `property_agent_assignments`. The authenticated role intentionally has no UPDATE privilege on assignment rows, so a legitimate owner received SQLSTATE 42501. Migration `20261209134500_fix_agent_permission_rpc_lock_without_assignment_update.sql` replaces that row lock with a transaction-scoped advisory lock keyed by assignment ID. It retains SECURITY INVOKER and does not grant UPDATE on assignments.
2. Both assignment RPCs used public `has_role(target_agent)` and `is_account_active(target_agent)` helpers. Those helpers intentionally prevent authenticated users from probing other users' role/account state, so they returned false for an otherwise active Agent. Migration `20261209140000_fix_agent_target_validation_in_assignment_rpcs.sql` adds a narrow private helper that returns only the combined active-Agent predicate and updates both RPCs to use it. It is not exposed through PostgREST and is not executable by anon.

Observed authenticated TEST results:
- Owner successfully replaced delegated permissions for an approved active Agent.
- Agent permission checks returned true for the exact delegated capabilities.
- Current co-owner successfully replaced permissions.
- After removing the original grantor from property ownership, the former grant stopped authorizing the Agent; the former owner could not replace permissions.
- The remaining current owner successfully re-granted the required capabilities; Agent authorization then returned true.
- Current owner successfully created a new Agent assignment through the assignment RPC using an active Agent account.
- Authenticated role still has no UPDATE privilege on `property_agent_assignments`.

The full structural suite now returns **72/72 PASS**, plus both targeted retention controls PASS. These authenticated SQL scenarios are database/RLS tests, not end-to-end HTTP tests through Next.js.

TEST recorded the two latest migrations as versions `20261209115341` and `20261209115551`, while the repository filenames are `20261209134500` and `20261209140000`. At that point the rollout had thirteen mismatches; the complete current total is eighteen, and all require the supported CLI repair process after confirming the remote schema effects. Do not use `db push` or edit the migration ledger manually.

The synthetic TEST fixtures are intentionally retained for continued authorization testing; they are not production users or production data.


### Complete TEST migration-ledger reconciliation map

The following remote versions were recorded by the Supabase migration tool when the SQL was applied. The corresponding local filenames are the canonical repository migration names. The schema changes have been applied and structurally verified, but the remote version entries still need supported CLI repair.

| Remote recorded version | Local migration filename |
|---|---|
| `20261209095121` | `20261209110000_agent_property_delegated_permissions.sql` |
| `20261209095524` | `20261209111500_agent_assignment_permission_sync_rpc.sql` |
| `20261209095933` | `20261209113000_close_legacy_agent_write_paths.sql` |
| `20261209100352` | `20261209114500_fix_storage_path_binding_for_owner_uploads.sql` |
| `20261209100955` | `20261209120000_harden_agent_permission_grant_history.sql` |
| `20261209101021` | `20261209121500_fix_owner_delegation_cross_user_checks.sql` |
| `20261209101914` | `20261209123000_delegate_agent_booking_checkin_checkout.sql` |
| `20261209105723` | `20261209124500_agent_assignment_current_owner_guard.sql` |
| `20261209105903` | `20261209130000_move_current_owner_guard_to_private_schema.sql` |
| `20261209111404` | `20261209131500_allow_current_owner_agent_delegation.sql` |
| `20261209111907` | `20261209133000_effective_agent_permission_projection.sql` |
| `20261209115341` | `20261209134500_fix_agent_permission_rpc_lock_without_assignment_update.sql` |
| `20261209115551` | `20261209140000_fix_agent_target_validation_in_assignment_rpcs.sql` |
| `20261209120618` | `20261209141500_deprecate_legacy_manager_assignment_scopes.sql` |
| `20261209121410` | `20261209143000_require_current_owner_grant_for_agent_access.sql` |
| `20261209121638` | `20261209144500_hide_revoked_agent_grants_from_agent_reads.sql` |
| `20261209121802` | `20261209145000_qualify_revocation_column_in_agent_grant_read_policy.sql` |
| `20261209122456` | `20261209145500_allow_current_owner_to_approve_agent_assignments.sql` |

Reconciliation must be performed in a checked-out copy of this branch after verifying the local/remote migration list. For each pair, mark the remote recorded version reverted and the matching local filename timestamp applied using `supabase migration repair`. Do this only after verifying the corresponding schema effect is already present. Do not run the repository's ordinary apply-all migration script against this already-migrated database; it would see the different local timestamps as missing migrations and attempt to re-execute them.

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

A fresh comparison of the current TEST migration ledger and this branch found 201 recorded migrations and 201 standard migration files. Every TEST migration name maps to exactly one source file. Sixty-one source filenames had a different version prefix from the already-recorded TEST version; the source files were renamed on this branch to the exact recorded version identifiers without changing their SQL blob contents.

The branch now contains the repository filename mapping for all 201 TEST migrations, including the 15 Agent delegation migrations. The baseline uses Supabase's standard `0000_reset_baseline.sql` convention. No migration ledger rows were manually edited, no migration repair was executed, and no migration was reapplied as part of this filename-only correction. The TEST database schema was not changed by the rename operation.

A fresh verification should still run the supported Supabase CLI local/remote migration list before any future `db push`. Matching version/name pairs do not prove that historical SQL content is byte-for-byte identical to what was originally applied; clean-install validation remains a separate acceptance gate.

The current Agent model remains one `agent` role with property-scoped delegated capabilities. Legacy Manager enum labels are historical compatibility values only and are not permission bundles.
