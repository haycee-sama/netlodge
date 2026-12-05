-- ===========================================================================
-- NetLodge — Migration 0123: Assign missing admin-domain permissions
-- ===========================================================================
-- super_admin had only 57 of 197 permissions. root_admin had only 45.
-- The bootstrap assigned the "new" permission codes (added in Phase 1+)
-- but never assigned the "original" permission codes that were in the
-- initial catalogue. This caused 403 on 9 admin API routes.
--
-- This migration assigns ALL admin-domain permissions to both super_admin
-- and root_admin:
--   admin.*     (audit, users, roles, platform, finance, system, etc.)
--   finance.*   (transactions, refunds, payouts, commissions, reconciliation)
--   verification.* (students, landlords, agents, properties, documents)
--   support.*   (tickets, users, messages, notifications)
--   operations.* (properties, users, bookings)
--   risk.*      (users, bookings, cases, reports)
--
-- Marketplace-specific permissions (student.*, landlord.*, agent.*) are
-- NOT assigned — admins use their own admin-level read permissions
-- (admin.finance.read_all, operations.properties.read_all, etc.).
-- Worker permissions (worker.*) are NOT assigned — those belong to the
-- service_worker role only.
-- ===========================================================================

-- Assign all admin-domain permissions to super_admin
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'super_admin'
  and (
    p.code like 'admin.%'
    or p.code like 'finance.%'
    or p.code like 'verification.%'
    or p.code like 'support.%'
    or p.code like 'operations.%'
    or p.code like 'risk.%'
  )
on conflict do nothing;

-- Assign the same set to root_admin (break-glass role inherits super_admin)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'root_admin'
  and (
    p.code like 'admin.%'
    or p.code like 'finance.%'
    or p.code like 'verification.%'
    or p.code like 'support.%'
    or p.code like 'operations.%'
    or p.code like 'risk.%'
  )
on conflict do nothing;

-- Also assign admin.compliance.* to operations_admin and risk_admin
-- (these were in the catalogue but never assigned)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('operations_admin', 'risk_admin', 'super_admin', 'root_admin')
  and p.code = 'admin.compliance.read'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('operations_admin', 'super_admin', 'root_admin')
  and p.code = 'admin.compliance.manage'
on conflict do nothing;

-- Assign admin.security.read to roles that need it
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name in ('risk_admin', 'operations_admin', 'super_admin', 'root_admin', 'support_supervisor')
  and p.code = 'admin.security.read'
  and not exists (
    select 1 from public.role_permissions rp
    where rp.role_id = r.id and rp.permission_id = p.id
  );
