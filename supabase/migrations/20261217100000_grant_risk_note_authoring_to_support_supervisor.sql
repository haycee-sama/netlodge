-- Support supervisors already hold risk.flags.manage_all and may author notes.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.name = 'support_supervisor'
  and p.code = 'risk.flags.notes.create'
on conflict do nothing;
