-- NetLodge migration 0137: restore least-privilege verification-officer grants.
-- The baseline role intentionally reviews/rejects agent, landlord and property
-- cases; approval and student-case decisions remain with privileged admins.

BEGIN;

DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND r.name = 'verification_officer'
  AND p.code IN (
    'verification.students.read',
    'verification.students.review',
    'verification.students.approve',
    'verification.students.reject',
    'verification.landlords.approve',
    'verification.agents.approve',
    'verification.properties.approve',
    'verification.documents.read'
  );

COMMIT;
