-- Register the read permission used by the Student refund list API.
-- The request permission already exists and is assigned in reference_data.sql.
INSERT INTO public.permissions (code, description, category)
VALUES (
  'student.refunds.read_own',
  'Read refund requests submitted by the authenticated student',
  'student'
)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description,
    category = EXCLUDED.category;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'student.refunds.read_own'
WHERE r.name = 'student'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Keep the permission assignment explicit and fail the migration if the
-- expected Student role or permission catalogue row is absent.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.name = 'student'
      AND p.code = 'student.refunds.read_own'
  ) THEN
    RAISE EXCEPTION 'Student refund read permission was not assigned';
  END IF;
END;
$$;
