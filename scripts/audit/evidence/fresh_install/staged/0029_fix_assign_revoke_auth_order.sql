-- ===========================================================================
-- NetLodge — Migration 0029: Fix assign_role / revoke_role authorization order
-- ===========================================================================
-- Phase 5.6 follow-up. Migration 0028 introduced assign_role() and revoke_role()
-- with the authorization checks ordered as:
--   1. require admin.roles.assign (or admin.roles.revoke)
--   2. if target role is root_admin, additionally require admin.roles.assign_root
--      (or admin.roles.revoke_root)
--
-- That ordering is wrong for the break-glass model: root_admin holds ONLY
-- admin.roles.assign_root / admin.roles.revoke_root (NOT the generic
-- admin.roles.assign / admin.roles.revoke). So step 1 rejects root_admin
-- before step 2 can permit the root-specific path.
--
-- This migration replaces both function bodies with the correct ordering:
--   - If the target role is root_admin:
--       require admin.roles.assign_root (assign) / admin.roles.revoke_root (revoke)
--   - Otherwise:
--       require admin.roles.assign (assign) / admin.roles.revoke (revoke)
--       AND require role.is_assignable_via_api = true
--
-- This preserves all other safeguards (self-assignment, self-revocation,
-- duplicate prevention, last-root protection, audit). It only changes the
-- order and the role-specific branching of the permission check.
-- ===========================================================================

create or replace function public.assign_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_role         public.roles;
  v_existing     uuid;
  v_assignment   uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if not public.is_account_active(p_target_user) then
    raise exception 'Target account not active';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot assign a role to yourself';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization (correct order):
  --   root_admin role → admin.roles.assign_root
  --   other roles     → admin.roles.assign AND role.is_assignable_via_api = true
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Duplicate active assignment pre-check (the unique partial index is the
  -- atomic backstop; this produces a friendlier error for non-concurrent cases).
  select id into v_existing
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_existing is not null then
    raise exception 'Duplicate active assignment';
  end if;

  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.assigned',
    v_actor,
    'user_roles',
    v_assignment,
    'info',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$$;

create or replace function public.revoke_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_role        public.roles;
  v_assignment  uuid;
  v_active_root_count bigint;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot revoke your own role';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization (correct order):
  --   root_admin role → admin.roles.revoke_root
  --   other roles     → admin.roles.revoke
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.revoke_root') then
      raise exception 'Missing permission: admin.roles.revoke_root';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.revoke') then
      raise exception 'Missing permission: admin.roles.revoke';
    end if;
  end if;

  select id into v_assignment
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_assignment is null then
    raise exception 'No active assignment to revoke';
  end if;

  if v_role.name = 'root_admin' then
    select count(*) into v_active_root_count
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.name = 'root_admin' and ur.status = 'active';
    if v_active_root_count <= 1 then
      raise exception 'Cannot remove the last active root_admin (break-glass protection)';
    end if;
  end if;

  update public.user_roles
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor,
      updated_at = now()
  where id = v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.revoked',
    v_actor,
    'user_roles',
    v_assignment,
    'warning',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$$;

-- EXECUTE grants are preserved by CREATE OR REPLACE; re-grant defensively.
grant execute on function public.assign_role(uuid, text, text) to authenticated;
revoke execute on function public.assign_role(uuid, text, text) from anon, public;
grant execute on function public.assign_role(uuid, text, text) to service_role;

grant execute on function public.revoke_role(uuid, text, text) to authenticated;
revoke execute on function public.revoke_role(uuid, text, text) from anon, public;
grant execute on function public.revoke_role(uuid, text, text) to service_role;
