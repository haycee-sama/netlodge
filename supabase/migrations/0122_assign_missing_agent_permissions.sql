-- ===========================================================================
-- NetLodge — Migration 0122: Assign missing agent role permissions
-- ===========================================================================
-- 5 permissions existed in the catalogue but were never assigned to the
-- agent role, causing 403 on assignments, properties, and units routes.
--
-- Missing:
--   agent.assignments.read_own        → GET /api/v1/agent/assignments
--   agent.properties.read_assigned    → GET /api/v1/agent/properties
--   agent.properties.update_assigned  → PUT /api/v1/agent/properties/[id]
--   agent.units.manage_assigned       → POST/PUT agent units
--   agent.units.read_assigned         → GET agent units
-- ===========================================================================

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'agent'
  and p.code in (
    'agent.assignments.read_own',
    'agent.properties.read_assigned',
    'agent.properties.update_assigned',
    'agent.units.manage_assigned',
    'agent.units.read_assigned'
  )
on conflict do nothing;
