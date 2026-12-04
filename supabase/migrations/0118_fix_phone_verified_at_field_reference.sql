-- ===========================================================================
-- NetLodge — Migration 0118 v2: Fix phone_verified_at + activate account on UPDATE
-- ===========================================================================
-- Fixes TWO bugs in migration 0011's handle_auth_user_change():
--
-- BUG 1 (critical): new.phone_verified_at doesn't exist in auth.users.
--   auth.users has phone_confirmed_at, NOT phone_verified_at.
--   This caused every user creation to fail with:
--     "record 'new' has no field 'phone_verified_at'"
--   → Supabase Auth wrapped as "Database error updating user"
--
-- BUG 2 (functional): UPDATE branch doesn't activate the account.
--   When email_confirmed_at transitions from NULL to a timestamp (email
--   verification), the UPDATE branch only synced email/phone fields but
--   did NOT set account_status to 'active'. Users stayed in
--   'pending_verification' forever, even after confirming their email.
--
-- This migration fixes both bugs. Role assignment is handled by the
-- separate assign_default_role_on_user_created() trigger (restored below).
-- ===========================================================================

-- Fix the main trigger function
create or replace function public.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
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
          account_status = case when excluded.email_verified_at is not null
                                then 'active'::public.account_status
                                else account_status end,
          updated_at = now()
    returning id into v_profile_id;
    return new;

  elsif TG_OP = 'UPDATE' then
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_confirmed_at,
          account_status = case
            when new.email_confirmed_at is not null
                 and old.email_confirmed_at is null
                 and account_status = 'pending_verification'
            then 'active'::public.account_status
            else account_status
          end,
          updated_at = now()
      where auth_user_id = new.id;
    return new;
  end if;
  return null;
end;
$$;

-- Restore assign_default_role_on_user_created (was set to no-op during debugging)
-- This function is the ORIGINAL that was already in the database before our work.
-- It reads the role from user_metadata, whitelists marketplace roles, and
-- inserts into user_roles. It was created by a prior migration (not 0011).
create or replace function public.assign_default_role_on_user_created()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role_name text;
  v_role_id   uuid;
  v_profile_id uuid;
  v_requested_role text;
begin
  v_requested_role := coalesce(new.raw_user_meta_data->>'role', 'student');

  if v_requested_role not in ('student', 'landlord', 'agent', 'property_manager') then
    v_requested_role := 'student';
  end if;

  select id into v_role_id from public.roles where name = v_requested_role;
  if v_role_id is null then
    select id into v_role_id from public.roles where name = 'student';
    if v_role_id is null then
      return new;
    end if;
  end if;

  select id into v_profile_id from public.profiles where auth_user_id = new.id;
  if v_profile_id is null then
    return new;
  end if;

  if not exists (
    select 1 from public.user_roles
    where user_id = v_profile_id
      and role_id = v_role_id
      and status = 'active'
  ) then
    insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
    values (v_profile_id, v_role_id, 'active', v_profile_id, now());
  end if;

  return new;
end;
$$;
