-- Restore landlord permissions required by property, unit, and agent APIs.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'landlord'
  AND p.code IN (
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
ON CONFLICT DO NOTHING;
