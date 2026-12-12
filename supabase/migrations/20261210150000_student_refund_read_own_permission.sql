-- Register and assign the two Student refund capabilities used by the API.
-- The request permission is already present in the bootstrap catalogue, but
-- this migration makes both capabilities deterministic on existing installs.
INSERT INTO public.permissions (code, description, category)
VALUES
  ('student.refunds.read_own', 'Read refund requests submitted by the authenticated student', 'student'),
  ('student.refunds.request_own', 'Request a refund for the authenticated student own booking', 'student')
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description,
    category = EXCLUDED.category;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p
  ON p.code IN ('student.refunds.read_own', 'student.refunds.request_own')
WHERE r.name = 'student'
ON CONFLICT (role_id, permission_id) DO NOTHING;

DO $$
BEGIN
  IF (
    SELECT count(*)
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'student'
      AND p.code IN ('student.refunds.read_own', 'student.refunds.request_own')
  ) <> 2 THEN
    RAISE EXCEPTION 'Student refund permissions were not assigned';
  END IF;
END;
$$;
