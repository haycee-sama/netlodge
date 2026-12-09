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
| `agent.team.read_assigned` | Read Agents assigned to the same property |
| `agent.team.assign_tasks_assigned` | Assign operational tasks to Agents on the same property |
| `agent.operations.reports.read_assigned` | Read operational reports |

These catalogue entries are deliberately not inserted into `role_permissions`. The two pre-existing mutation grants, `agent.properties.update_assigned` and `agent.units.manage_assigned`, are removed from the global Agent role mapping and are now checked through the assignment grant table.

## Explicitly non-delegatable

The grant allowlist excludes all ownership, ownership-transfer, payout, bank-account, refund, payment execution, verification review/approval, platform administration, and global-user-management permissions. No Agent can grant permissions to another Agent; only the property's authorized owner can delegate them.

## Implemented in the first database slice

Migration `20261209110000_agent_property_delegated_permissions.sql`:

1. Adds the assignment-scoped permission grant/revocation table.
2. Enables and forces RLS; exposes only participant reads and owner-authorized grants/revocations.
3. Adds a SECURITY INVOKER helper that checks identity, active account, Agent role, approved assignment dates, and the exact delegated permission.
4. Removes the two broad mutation permissions from the global Agent role mapping.
5. Replaces broad assignment-scope authorization for property and unit writes with exact delegated permissions.
6. Includes structural assertions for RLS and non-role-wide grants.

## Rollout sequence still required

The migration is only the database foundation, not the complete product rollout. Before enabling the capability controls in the UI:

1. Update server authorization helpers and every affected property, unit, image/storage, maintenance, inspection, tenant and agent-task route to require the exact delegated capability.
2. Add owner-facing assignment controls to grant and revoke capabilities per property.
3. Remove the frontend-only `manager` UserRole, ManagerProfile/ManagerPermission types, manager action map and manager navigation/dashboard route. Existing users must be migrated or redirected safely; do not silently convert old manager accounts to Agents.
4. Add cross-property, revoked/expired assignment, capability-denial, owner-only grant/revoke and forbidden-finance/verification integration tests.
5. Regenerate Supabase TypeScript types and run typecheck, lint, unit tests, database assertions and live TEST HTTP suites.

No production database migration or production deployment is implied by this document.
