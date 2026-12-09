-- Assign the missing student permissions that were absent from bootstrap data.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'student'
  AND p.code IN (
    'student.notifications.read_own',
    'student.favourites.manage_own',
    'student.verification.submit',
    'student.verification.read_own'
  )
ON CONFLICT DO NOTHING;
