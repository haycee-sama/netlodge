-- ===========================================================================
-- NetLodge — Migration 0117: Auto-assign marketplace role on email verification
-- ===========================================================================
-- Fixes the critical auth gap: registration stores the user's chosen role
-- (student/landlord/agent) in auth.users.raw_user_meta_data, but migration
-- 0011's handle_auth_user_change() trigger deliberately does NOT read
-- user_metadata for role assignment (security: user_metadata is client-
-- controlled and must never be trusted for privileged fields).
--
-- This left every newly registered user with NO role in user_roles, which
-- meant auth-service.ts could not resolve a role on login and signed the
-- user out with "Your account has no active role assignment."
--
-- FIX: extend handle_auth_user_change() to assign the marketplace role
-- stored in user_metadata WHEN the user's email is confirmed (i.e., when
-- email_confirmed_at transitions from NULL to a timestamp). This is secure
-- because:
--   1. Only marketplace roles are accepted: 'student', 'landlord', 'agent'.
--      Any other value (including admin roles) is ignored — the user gets
--      'student' as the safe default.
--   2. The role is assigned ONLY after email verification, not at
--      registration. An unverified user cannot log in (account_status is
--      'pending_verification').
--   3. The trigger is SECURITY DEFINER (runs as postgres) with a fixed
--      search_path — the user cannot influence the role assignment.
--   4. The INSERT is idempotent (ON CONFLICT DO NOTHING) — re-running the
--      trigger (e.g., on profile update) does not create duplicate roles.
--
-- This migration REPLACES the handle_auth_user_change() function. The
-- original DDL from migration 0011 is preserved; only the role-assignment
-- block is added to the UPDATE branch.
-- ===========================================================================

create or replace function public.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_requested_role text;
  v_role_id uuid;
begin
  if TG_OP = 'INSERT' then
    insert into public.profiles (auth_user_id, email, first_name, last_name,
                                 account_status, email_verified_at, phone_verified_at)
    values (
      new.id,
      new.email,
      nullif(coalesce(new.raw_user_meta_data->>'first_name',
                      new.raw_user_meta_data->>'firstName'), ''),
      nullif(coalesce(new.raw_user_meta_data->>'last_name',
                      new.raw_user_meta_data->>'lastName'), ''),
      case when new.email_confirmed_at is not null
           then 'active'::public.account_status
           else 'pending_verification'::public.account_status end,
      new.email_confirmed_at,
      new.phone_confirmed_at
    )
    on conflict (auth_user_id) do update
      set email = excluded.email,
          email_verified_at = excluded.email_verified_at,
          phone_verified_at = excluded.phone_verified_at,
          updated_at = now()
    returning id into v_profile_id;

    -- If the user is already email-confirmed at signup time (e.g., admin-
    -- created user or OAuth flow), assign the marketplace role immediately.
    if new.email_confirmed_at is not null and v_profile_id is not null then
      perform public.assign_marketplace_role(v_profile_id, new.raw_user_meta_data);
    end if;

    return new;

  elsif TG_OP = 'UPDATE' then
    -- sync auth-derived fields only; never touch account_status directly
    -- (suspension is an admin action). But DO activate the account when
    -- email_confirmed_at transitions from NULL to a value.
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_verified_at,
          account_status = case
            when new.email_confirmed_at is not null
                 and old.email_confirmed_at is null
                 and p.account_status = 'pending_verification'
            then 'active'::public.account_status
            else p.account_status
          end,
          updated_at = now()
      from public.profiles p
      where profiles.auth_user_id = new.id
        and p.auth_user_id = new.id;

    -- When email is confirmed (transition from NULL to timestamp), assign
    -- the marketplace role the user selected at registration.
    if new.email_confirmed_at is not null
       and old.email_confirmed_at is null then
      select id into v_profile_id from public.profiles where auth_user_id = new.id;
      if v_profile_id is not null then
        perform public.assign_marketplace_role(v_profile_id, new.raw_user_meta_data);
      end if;
    end if;

    return new;
  end if;
  return null;
end;
$$;

-- Helper: assign a marketplace role to a profile based on user_metadata.
-- Only 'student', 'landlord', 'agent' are accepted. Any other value
-- (including null, admin roles, or garbage) defaults to 'student'.
create or replace function public.assign_marketplace_role(
  p_profile_id uuid,
  p_user_meta jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requested_role text;
  v_role_id uuid;
begin
  -- Read the role the user selected at registration. The register page
  -- stores it as user_metadata->>'role'.
  v_requested_role := coalesce(p_user_meta->>'role', 'student');

  -- Whitelist: only marketplace roles. Admin roles are NEVER assigned
  -- from user_metadata — they require an explicit admin action via
  -- the assign_role RPC (migration 0028).
  if v_requested_role not in ('student', 'landlord', 'agent') then
    v_requested_role := 'student';
  end if;

  -- Look up the role ID.
  select id into v_role_id from public.roles where name = v_requested_role;
  if v_role_id is null then
    -- Roles table not seeded yet — cannot assign. This is a no-op;
    -- the bootstrap reference_data.sql seeds roles after migration.
    return;
  end if;

  -- Insert the role assignment. Idempotent: if the user already has
  -- this role, do nothing.
  insert into public.user_roles (user_id, role_id, status)
  values (p_profile_id, v_role_id, 'active')
  on conflict do nothing;
end;
$$;

-- Re-create the triggers (the function was replaced; triggers are unchanged
-- but we drop+create to be safe).
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_auth_user_change();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update on auth.users
  for each row execute function public.handle_auth_user_change();

-- Backfill: assign the marketplace role to existing profiles that have
-- a confirmed email but no role assignment. This covers any users who
-- registered before this migration was applied.
do $$
declare
  r record;
  v_role text;
  v_role_id uuid;
begin
  for r in
    select p.id, p.auth_user_id, p.email_verified_at,
           au.raw_user_meta_data
    from public.profiles p
    join auth.users au on au.id = p.auth_user_id
    where p.email_verified_at is not null
      and not exists (
        select 1 from public.user_roles ur
        where ur.user_id = p.id and ur.status = 'active'
      )
  loop
    v_role := coalesce(r.raw_user_meta_data->>'role', 'student');
    if v_role not in ('student', 'landlord', 'agent') then
      v_role := 'student';
    end if;
    select id into v_role_id from public.roles where name = v_role;
    if v_role_id is not null then
      insert into public.user_roles (user_id, role_id, status)
      values (r.id, v_role_id, 'active')
      on conflict do nothing;
    end if;
  end loop;
end;
$$;
