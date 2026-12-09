-- Separate requester-scoped support ticket reads from staff-wide queue access.
--
-- support.tickets.read is referenced by RLS policies, attachment registration,
-- and ticket RPCs as a staff capability. It was also granted to student,
-- landlord, and agent roles for their own-ticket experience. That made those
-- requesters satisfy the staff-wide branches of the policies. Their own-ticket
-- visibility is already enforced by requester_id/assigned_to predicates, so
-- they receive a distinct read_own permission instead.

BEGIN;

INSERT INTO public.permissions (code, description, category)
VALUES (
  'support.tickets.read_own',
  'Read own support tickets and public replies',
  'support'
)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description,
    category = EXCLUDED.category;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('student', 'landlord', 'agent')
  AND p.code = 'support.tickets.read_own'
ON CONFLICT DO NOTHING;

DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.name IN ('student', 'landlord', 'agent')
  AND p.code = 'support.tickets.read';

DO $$
DECLARE
  v_requester_roles integer;
  v_staff_roles integer;
BEGIN
  SELECT count(*) INTO v_requester_roles
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.name IN ('student', 'landlord', 'agent')
    AND p.code = 'support.tickets.read_own';

  IF v_requester_roles <> 3 THEN
    RAISE EXCEPTION 'Expected read_own grants for student, landlord, and agent; found %', v_requester_roles;
  END IF;

  SELECT count(*) INTO v_staff_roles
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.name IN ('support_admin', 'support_supervisor', 'super_admin', 'root_admin')
    AND p.code = 'support.tickets.read';

  IF v_staff_roles <> 4 THEN
    RAISE EXCEPTION 'Expected staff-wide read grants for support/admin roles; found %', v_staff_roles;
  END IF;
END;
$$;

COMMIT;
