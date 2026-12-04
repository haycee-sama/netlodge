-- ===========================================================================
-- NetLodge — Migration 0121: Assign missing landlord role permissions
-- ===========================================================================
-- 11 permissions existed in the catalogue but were never assigned to the
-- landlord role in the bootstrap, making the entire landlord dashboard
-- non-functional (403 on property creation, unit management, agent
-- management, and property listing).
--
-- Missing permissions:
--   landlord.properties.create             → POST /api/v1/landlord/properties
--   landlord.properties.read_own           → GET /api/v1/landlord/properties
--   landlord.properties.update_own         → PUT /api/v1/landlord/properties/[id]
--   landlord.properties.submit_verification→ POST .../submit
--   landlord.units.create_own              → POST .../units
--   landlord.units.read_own                → GET .../units
--   landlord.units.update_own              → PUT .../units/[id]
--   landlord.agents.invite                 → POST .../agents/invite
--   landlord.agents.authorize              → POST .../agents/[id]/authorize
--   landlord.agents.read_assigned          → GET .../agents
--   landlord.agents.revoke                 → POST .../agents/[id]/revoke
-- ===========================================================================

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'landlord'
  and p.code in (
    'landlord.properties.create',
    'landlord.properties.read_own',
    'landlord.properties.update_own',
    'landlord.properties.submit_verification',
    'landlord.units.create_own',
    'landlord.units.read_own',
    'landlord.units.update_own',
    'landlord.agents.invite',
    'landlord.agents.authorize',
    'landlord.agents.read_assigned',
    'landlord.agents.revoke'
  )
on conflict do nothing;
