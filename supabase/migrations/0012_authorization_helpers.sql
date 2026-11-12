-- ===========================================================================
-- NetLodge — Migration 0012: Centralized Authorization Helpers
-- ===========================================================================
-- SECURITY DEFINER functions used by RLS policies and server-side code.
-- All are read-only boolean checks; none mutate state or grant privileges.
--
-- Safety measures per function:
--   - SECURITY DEFINER (owned by postgres) so they can read authorization
--     tables even when the calling role is restricted by RLS.
--   - Fixed `SET search_path = public, auth` to prevent search-path injection.
--   - Read-only (RETURNS boolean); no side effects.
--   - The user_id defaults to auth.uid() so callers checking their own
--     permissions need not supply an ID; admin contexts may pass an explicit ID.
--
-- These functions answer "is this user allowed to perform this operation on
-- this resource RIGHT NOW?" — they do NOT grant anything. Actual row access is
-- still governed by RLS policies on each table.
-- ===========================================================================

-- self_profile_id(): map auth.uid() -> profiles.id for RLS convenience --------
create or replace function public.self_profile_id()
returns uuid
language sql
security definer
stable
set search_path = public, auth
as $$
  select id from public.profiles where auth_user_id = auth.uid()
$$;

-- is_account_active(): account_status = 'active' (suspension gate) ----------
create or replace function public.is_account_active(p_user uuid default auth.uid())
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user and account_status = 'active'
  )
$$;

-- has_role(): user holds an ACTIVE (non-expired, non-revoked) role assignment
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
    where ur.user_id = p_user
      and r.name = p_role
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
  )
$$;

-- has_permission(): role-granted OR explicit user grant, minus explicit denies
-- Precedence: explicit DENY (granted=false) > explicit GRANT > role grant.
-- Account must be active for any permission to resolve true.
create or replace function public.has_permission(p_user uuid default auth.uid(),
                                                 p_permission text default null)
returns boolean
language plpgsql
security definer
stable
set search_path = public, auth
as $$
declare
  v_has boolean := false;
  v_denied boolean := false;
begin
  if not public.is_account_active(p_user) then
    return false;
  end if;
  -- explicit deny wins
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = p_user and p.code = p_permission and up.granted = false
  ) into v_denied;
  if v_denied then return false; end if;
  -- explicit grant
  select exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = p_user and p.code = p_permission and up.granted = true
  ) into v_has;
  if v_has then return true; end if;
  -- role-granted (via any active role)
  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = p_user
      and ur.status = 'active'
      and (ur.expires_at is null or ur.expires_at > now())
      and p.code = p_permission
  ) into v_has;
  return v_has;
end;
$$;

-- is_verified(): the role-specific profile's verification_status = 'approved'
create or replace function public.is_verified(p_user uuid, p_type text)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select case p_type
    when 'student'  then exists (select 1 from public.student_profiles  where user_id = p_user and verification_status = 'approved')
    when 'landlord' then exists (select 1 from public.landlord_profiles where user_id = p_user and verification_status = 'approved')
    when 'agent'    then exists (select 1 from public.agent_profiles    where user_id = p_user and verification_status = 'approved')
    else false end
$$;

-- owns_property(): user is an owner of the property -------------------------
create or replace function public.owns_property(p_user uuid, p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.property_ownerships
    where landlord_user_id = p_user and property_id = p_property_id
  )
$$;

-- has_active_assignment(): agent has an approved, non-expired, non-revoked
-- assignment to the property. (Scope is checked separately by the caller.)
create or replace function public.has_active_assignment(p_user uuid, p_property_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, auth
as $$
  select exists (
    select 1 from public.property_agent_assignments
    where agent_user_id = p_user
      and property_id = p_property_id
      and status = 'approved'
      and starts_at <= current_date
      and (expires_at is null or expires_at >= current_date)
  )
$$;

-- can_manage_property(): owns OR has active assignment (landlord or agent) --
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

-- Grant EXECUTE to authenticated (the role used by signed-in users via the
-- Supabase API). anon is NOT granted these (anonymous users have no uid).
grant execute on function
  public.self_profile_id() to authenticated;
grant execute on function
  public.is_account_active(uuid) to authenticated;
grant execute on function
  public.has_role(uuid, text) to authenticated;
grant execute on function
  public.has_permission(uuid, text) to authenticated;
grant execute on function
  public.is_verified(uuid, text) to authenticated;
grant execute on function
  public.owns_property(uuid, uuid) to authenticated;
grant execute on function
  public.has_active_assignment(uuid, uuid) to authenticated;
grant execute on function
  public.can_manage_property(uuid, uuid) to authenticated;
-- service_role bypasses RLS and uses these server-side too.
grant execute on function
  public.self_profile_id(),
  public.is_account_active(uuid),
  public.has_role(uuid, text),
  public.has_permission(uuid, text),
  public.is_verified(uuid, text),
  public.owns_property(uuid, uuid),
  public.has_active_assignment(uuid, uuid),
  public.can_manage_property(uuid, uuid)
  to service_role;
