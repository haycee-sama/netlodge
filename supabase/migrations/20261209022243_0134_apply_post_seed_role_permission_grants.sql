-- NetLodge migration 0134: apply post-seed role grants after reference catalogues exist.
-- Migrations 0120-0123 were originally replayed before 0124 seeded the roles and
-- permissions, so their INSERT...SELECT statements found no rows. Re-run them
-- idempotently now, then complete the verification-officer grant set.

BEGIN;

-- Student role grants.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name = 'student'
  AND p.code IN (
    'student.notifications.read_own',
    'student.favourites.manage_own',
    'student.verification.submit',
    'student.verification.read_own'
  )
ON CONFLICT DO NOTHING;

-- Landlord role grants.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r CROSS JOIN public.permissions p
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

-- Agent role grants.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name = 'agent'
  AND p.code IN (
    'agent.assignments.read_own',
    'agent.properties.read_assigned',
    'agent.properties.update_assigned',
    'agent.units.manage_assigned',
    'agent.units.read_assigned'
  )
ON CONFLICT DO NOTHING;

-- Admin role grants.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name IN ('super_admin', 'root_admin')
  AND (
    p.code LIKE 'admin.%' OR p.code LIKE 'finance.%'
    OR p.code LIKE 'verification.%' OR p.code LIKE 'support.%'
    OR p.code LIKE 'operations.%' OR p.code LIKE 'risk.%'
  )
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name IN ('operations_admin', 'risk_admin', 'super_admin', 'root_admin')
  AND p.code = 'admin.compliance.read'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name IN ('operations_admin', 'super_admin', 'root_admin')
  AND p.code = 'admin.compliance.manage'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name IN ('risk_admin', 'operations_admin', 'super_admin', 'root_admin', 'support_supervisor')
  AND p.code = 'admin.security.read'
ON CONFLICT DO NOTHING;

-- Verification officers are the operational reviewers. Give them explicit,
-- entity-scoped read/approve/reject rights; the RPCs and RLS policies enforce
-- these grants against the case's entity_type.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.name = 'verification_officer'
  AND p.code IN (
    'verification.students.read',
    'verification.students.review',
    'verification.students.approve',
    'verification.students.reject',
    'verification.landlords.read',
    'verification.landlords.review',
    'verification.landlords.approve',
    'verification.landlords.reject',
    'verification.agents.read',
    'verification.agents.review',
    'verification.agents.approve',
    'verification.agents.reject',
    'verification.properties.read',
    'verification.properties.review',
    'verification.properties.approve',
    'verification.properties.reject',
    'verification.documents.read',
    'verification.documents.request',
    'verification.decisions.audit'
  )
ON CONFLICT DO NOTHING;

COMMIT;
