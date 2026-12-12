-- Restore the landlord-side permission grants required to approve and manage
-- property-scoped Agent delegation. These permission rows are seeded after the
-- original role-permission mapping, so they must be attached explicitly here.
BEGIN;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'landlord.agents.invite',
  'landlord.agents.authorize',
  'landlord.agents.read_assigned',
  'landlord.agents.revoke'
)
WHERE r.name = 'landlord'
ON CONFLICT DO NOTHING;

DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.permissions p
    WHERE p.code IN (
      'landlord.agents.invite',
      'landlord.agents.authorize',
      'landlord.agents.read_assigned',
      'landlord.agents.revoke'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.role_permissions rp
      JOIN public.roles r ON r.id = rp.role_id
      WHERE r.name = 'landlord' AND rp.permission_id = p.id
    )
  ) THEN
    RAISE EXCEPTION 'Landlord Agent delegation permissions were not granted';
  END IF;
END;
$assert$;

COMMIT;
