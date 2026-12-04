-- ===========================================================================
-- NetLodge — Migration 0120: Assign missing student role permissions
-- ===========================================================================
-- 4 permissions exist in the catalogue but were never assigned to the student
-- role in the bootstrap reference_data.sql:
--   - student.notifications.read_own  → 403 on GET /api/v1/student/notifications
--   - student.favourites.manage_own   → 403 on GET /api/v1/student/favourites (may work via different check)
--   - student.verification.submit     → 403 on POST student KYC submission
--   - student.verification.read_own   → 403 on GET student KYC status
-- ===========================================================================

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'student'
  and p.code in (
    'student.notifications.read_own',
    'student.favourites.manage_own',
    'student.verification.submit',
    'student.verification.read_own'
  )
on conflict do nothing;
