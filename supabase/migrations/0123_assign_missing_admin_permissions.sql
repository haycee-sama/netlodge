-- Restore admin-domain permissions missing from the bootstrap assignments.
-- Marketplace roles and service-worker permissions remain excluded.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'super_admin'
  AND (
    p.code LIKE 'admin.%'
    OR p.code LIKE 'finance.%'
    OR p.code LIKE 'verification.%'
    OR p.code LIKE 'support.%'
    OR p.code LIKE 'operations.%'
    OR p.code LIKE 'risk.%'
  )
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name = 'root_admin'
  AND (
    p.code LIKE 'admin.%'
    OR p.code LIKE 'finance.%'
    OR p.code LIKE 'verification.%'
    OR p.code LIKE 'support.%'
    OR p.code LIKE 'operations.%'
    OR p.code LIKE 'risk.%'
  )
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('operations_admin', 'risk_admin', 'super_admin', 'root_admin')
  AND p.code = 'admin.compliance.read'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('operations_admin', 'super_admin', 'root_admin')
  AND p.code = 'admin.compliance.manage'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.name IN ('risk_admin', 'operations_admin', 'super_admin', 'root_admin', 'support_supervisor')
  AND p.code = 'admin.security.read'
  AND NOT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
