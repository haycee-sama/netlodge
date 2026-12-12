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

  -- Explicit user-level grants outrank role grants in has_permission().
  -- Revoke any existing direct GRANT of root-only capabilities from users
  -- who hold super_admin but do not also hold root_admin. Mark these grants
  -- as revoked (not active DENYs), so a future properly authorized root_admin
  -- elevation is not accidentally blocked by stale per-user overrides.
  update public.user_permissions up
  set granted = false,
      revoked_at = now(),
      revoked_by = null,
      revocation_reason = 'Revoked by governance boundary migration: root-only permission reserved for root_admin.'
  where up.granted = true
    and up.revoked_at is null
    and up.permission_id in (
      select p.id from public.permissions p
      where p.code = any(v_root_only_permissions)
    )
    and exists (
      select 1
      from public.user_roles ur
      join public.roles sr on sr.id = ur.role_id and sr.name = 'super_admin'
      where ur.user_id = up.user_id and ur.status = 'active'
    )
    and not exists (
      select 1
      from public.user_roles rr
      join public.roles r on r.id = rr.role_id and r.name = 'root_admin'
      where rr.user_id = up.user_id and rr.status = 'active'
    );

  -- Assert no non-root super_admin holder has an active explicit root-only GRANT.
  if exists (
    select 1
    from public.user_roles ur
    join public.roles sr on sr.id = ur.role_id and sr.name = 'super_admin'
    join public.user_permissions up on up.user_id = ur.user_id
    join public.permissions p on p.id = up.permission_id
    where ur.status = 'active'
      and up.granted = true
      and up.revoked_at is null
      and p.code = any(v_root_only_permissions)
      and not exists (
        select 1
        from public.user_roles rr
        join public.roles r on r.id = rr.role_id and r.name = 'root_admin'
        where rr.user_id = ur.user_id
          and rr.status = 'active'
      )
  ) then
    raise exception 'A super_admin holder still has an active explicit root-only GRANT';
  end if;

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
