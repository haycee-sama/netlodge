-- Restore agent permissions required by assignment, property, and unit APIs.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'agent'
  AND p.code IN (
    'agent.assignments.read_own',
    'agent.properties.read_assigned',
    'agent.properties.update_assigned',
    'agent.units.manage_assigned',
    'agent.units.read_assigned'
  )
ON CONFLICT DO NOTHING;
