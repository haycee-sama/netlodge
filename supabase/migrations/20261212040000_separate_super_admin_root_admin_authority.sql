-- ============================================================================
-- NetLodge — Separate super_admin from root_admin governance authority
-- ============================================================================
-- Super admins retain broad operational administration. The root_admin role
-- remains the break-glass authority for root-role assignment/revocation,
-- permission-catalogue governance and system-level configuration/log access.
-- This narrows super_admin only; it does not grant new privileges to anyone.
-- ============================================================================

begin;

do $$
declare
  v_super_admin uuid;
  v_root_admin uuid;
  v_permission text;
  v_root_only_permissions text[] := array[
    'admin.roles.assign_root',
    'admin.roles.revoke_root',
    'admin.permissions.manage',
    'admin.system.configuration.manage',
    'admin.system.logs.read'
  ];
begin
  select id into v_super_admin from public.roles where name = 'super_admin';
  select id into v_root_admin from public.roles where name = 'root_admin';

  if v_super_admin is null or v_root_admin is null then
    raise exception 'Required super_admin/root_admin roles are missing';
  end if;

  foreach v_permission in array v_root_only_permissions loop
    if not exists (select 1 from public.permissions where code = v_permission) then
      raise exception 'Required root-only permission is missing: %', v_permission;
    end if;
  end loop;

  -- Remove exceptional governance powers from ordinary super admins.
  delete from public.role_permissions rp
  using public.permissions p
  where rp.permission_id = p.id
    and rp.role_id = v_super_admin
    and p.code = any(v_root_only_permissions);

  -- Assert root_admin still retains every root-only capability.
  if exists (
    select 1
    from public.permissions p
    where p.code = any(v_root_only_permissions)
      and not exists (
        select 1 from public.role_permissions rp
        where rp.role_id = v_root_admin and rp.permission_id = p.id
      )
  ) then
    raise exception 'root_admin is missing one or more root-only permissions';
  end if;

  -- Assert super_admin no longer has any root-only capability.
  if exists (
    select 1
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    where rp.role_id = v_super_admin
      and p.code = any(v_root_only_permissions)
  ) then
    raise exception 'super_admin still holds a root-only permission';
  end if;
end;
$$;

commit;
