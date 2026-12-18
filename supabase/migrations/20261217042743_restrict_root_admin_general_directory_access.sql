-- Keep root_admin focused on break-glass governance rather than general
-- directory browsing and ordinary role administration.
begin;

do $$
declare
  v_root_admin uuid;
  v_super_admin uuid;
  v_permission_codes text[] := array[
    'admin.users.read_all',
    'admin.roles.assign',
    'admin.roles.revoke'
  ];
begin
  select id into v_root_admin from public.roles where name = 'root_admin';
  select id into v_super_admin from public.roles where name = 'super_admin';

  if v_root_admin is null or v_super_admin is null then
    raise exception 'Required root_admin/super_admin roles are missing';
  end if;

  if exists (
    select 1 from unnest(v_permission_codes) c(code)
    where not exists (select 1 from public.permissions p where p.code = c.code)
  ) then
    raise exception 'One or more root directory-boundary permissions are missing';
  end if;

  delete from public.role_permissions rp
  using public.permissions p
  where rp.permission_id = p.id
    and rp.role_id = v_root_admin
    and p.code = any(v_permission_codes);

  update public.user_permissions up
  set granted = false,
      revoked_at = now(),
      revoked_by = null,
      revocation_reason = 'Revoked by root governance boundary migration.'
  where up.granted = true
    and up.revoked_at is null
    and up.permission_id in (
      select p.id from public.permissions p where p.code = any(v_permission_codes)
    )
    and exists (
      select 1 from public.user_roles ur
      where ur.user_id = up.user_id
        and ur.role_id = v_root_admin
        and ur.status = 'active'
    )
    and not exists (
      select 1 from public.user_roles ur
      where ur.user_id = up.user_id
        and ur.role_id = v_super_admin
        and ur.status = 'active'
    );

  if exists (
    select 1
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    where rp.role_id = v_root_admin
      and p.code = any(v_permission_codes)
  ) then
    raise exception 'root_admin still has general directory/role-management permissions';
  end if;

  if exists (
    select 1
    from public.user_roles ur
    join public.user_permissions up on up.user_id = ur.user_id
    join public.permissions p on p.id = up.permission_id
    where ur.role_id = v_root_admin
      and ur.status = 'active'
      and up.granted = true
      and up.revoked_at is null
      and p.code = any(v_permission_codes)
      and not exists (
        select 1 from public.user_roles sr
        where sr.user_id = ur.user_id
          and sr.role_id = v_super_admin
          and sr.status = 'active'
      )
  ) then
    raise exception 'A root-only account retains a direct grant bypassing the boundary';
  end if;

  if not exists (
    select 1 from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    where rp.role_id = v_root_admin and p.code = 'admin.roles.assign_root'
  ) or not exists (
    select 1 from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    where rp.role_id = v_root_admin and p.code = 'admin.roles.revoke_root'
  ) then
    raise exception 'root_admin lost its dedicated root governance permissions';
  end if;
end;
$$;

commit;
