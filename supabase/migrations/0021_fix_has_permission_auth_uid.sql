-- ===========================================================================
-- NetLodge — Migration 0021: Fix has_permission/is_account_active auth.uid() resolution
-- ===========================================================================
-- Bug: RLS policies call has_permission(auth.uid(), ...) and is_account_active(auth.uid()),
-- but auth.uid() returns the auth.users.id, while these functions expected a profiles.id.
-- Result: has_permission always returned false for RLS policy checks, blocking all
-- permission-gated INSERT/UPDATE/DELETE operations via the authenticated API client.
--
-- Fix: update is_account_active and has_permission to resolve p_user as EITHER a
-- profiles.id (id = p_user) OR an auth.users.id (auth_user_id = p_user). This fixes
-- all 77 affected RLS policies without dropping/recreating them.
--
-- The server-side requirePermission() RPC calls pass the correct profiles.id, so
-- they were unaffected. Only the RLS policies that passed auth.uid() were broken.
-- ===========================================================================

create or replace function public.is_account_active(p_user uuid default auth.uid())
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.profiles
    where (id = p_user or auth_user_id = p_user) and account_status = 'active'
  )
$$;

create or replace function public.has_permission(p_user uuid default auth.uid(),
                                                 p_permission text default null)
returns boolean
language plpgsql
security definer
stable
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_has boolean := false;
  v_denied boolean := false;
begin
  -- Resolve p_user to a profiles.id (handles both profiles.id and auth.users.id)
  select id into v_profile_id from public.profiles
  where id = p_user or auth_user_id = p_user limit 1;
  if v_profile_id is null then
    return false;
  end if;

  if not public.is_account_active(v_profile_id) then
    return false;
  end if;

  -- explicit deny wins
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = v_profile_id and p.code = p_permission and up.granted = false
  ) into v_denied;
  if v_denied then return false; end if;

  -- explicit grant
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = v_profile_id and p.code = p_permission and up.granted = true
  ) into v_has;
  if v_has then return true; end if;

  -- role-granted
  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = v_profile_id
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
      and p.code = p_permission
  ) into v_has;
  return v_has;
end;
$$;

-- Also update has_role to resolve auth.users.id → profiles.id
create or replace function public.has_role(p_user uuid default auth.uid(),
                                           p_role text default null)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where (p.id = p_user or p.auth_user_id = p_user)
      and r.name = p_role
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
  )
$$;

-- is_verified: resolve auth.users.id → profiles.id
create or replace function public.is_verified(p_user uuid, p_type text)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select case p_type
    when 'student'  then exists (
      select 1 from public.student_profiles sp
      join public.profiles p on p.id = sp.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and sp.verification_status = 'approved')
    when 'landlord' then exists (
      select 1 from public.landlord_profiles lp
      join public.profiles p on p.id = lp.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and lp.verification_status = 'approved')
    when 'agent'    then exists (
      select 1 from public.agent_profiles ap
      join public.profiles p on p.id = ap.user_id
      where (p.id = p_user or p.auth_user_id = p_user) and ap.verification_status = 'approved')
    else false end
$$;

-- owns_property: resolve auth.users.id → profiles.id
create or replace function public.owns_property(p_user uuid, p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.property_ownerships po
    join public.profiles p on p.id = po.landlord_user_id
    where (p.id = p_user or p.auth_user_id = p_user) and po.property_id = p_property_id
  )
$$;

-- has_active_assignment: resolve auth.users.id → profiles.id
create or replace function public.has_active_assignment(p_user uuid, p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.property_agent_assignments paa
    join public.profiles p on p.id = paa.agent_user_id
    where (p.id = p_user or p.auth_user_id = p_user)
      and paa.property_id = p_property_id
      and paa.status = 'approved'
      and paa.starts_at <= current_date
      and (paa.expires_at is null or paa.expires_at >= current_date)
  )
$$;

-- can_manage_property: uses owns_property + has_active_assignment (both updated above)
create or replace function public.can_manage_property(p_user uuid, p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select public.owns_property(p_user, p_property_id)
      or public.has_active_assignment(p_user, p_property_id)
$$;
