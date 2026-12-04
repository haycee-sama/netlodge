-- ===========================================================================
-- NetLodge — Migration 0117 v2: Auto-assign marketplace role on email verification
-- ===========================================================================
-- Fixes the critical auth gap: registration stores the user's chosen role
-- (student/landlord/agent) in auth.users.raw_user_meta_data, but migration
-- 0011's handle_auth_user_change() trigger deliberately does NOT read
-- user_metadata for role assignment.
--
-- This migration replaces handle_auth_user_change() with a version that:
--   1. On INSERT: creates profile (same as before) + assigns marketplace role
--      if email is already confirmed.
--   2. On UPDATE: syncs email/phone fields (same as before) + activates
--      account when email_confirmed_at transitions from NULL to a value
--      + assigns marketplace role at that point.
--
-- Security:
--   - Only marketplace roles accepted: student, landlord, agent
--   - Role assigned AFTER email verification
--   - SECURITY DEFINER with fixed search_path
--   - Idempotent (ON CONFLICT DO NOTHING)
--   - Admin roles require explicit assign_role RPC (migration 0028)
-- ===========================================================================

-- Helper: assign a marketplace role to a profile based on user_metadata.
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
  v_requested_role := coalesce(p_user_meta->>'role', 'student');
  if v_requested_role not in ('student', 'landlord', 'agent') then
    v_requested_role := 'student';
  end if;
  select id into v_role_id from public.roles where name = v_requested_role;
  if v_role_id is not null then
    insert into public.user_roles (user_id, role_id, status)
    values (p_profile_id, v_role_id, 'active')
    on conflict do nothing;
  end if;
end;
$$;

-- Replace the trigger function (v2 — fixes self-join bug in UPDATE branch)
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
          updated_at = now()
    returning id into v_profile_id;

    -- If email is already confirmed at signup, assign the role now.
    if new.email_confirmed_at is not null and v_profile_id is not null then
      perform public.assign_marketplace_role(v_profile_id, new.raw_user_meta_data);
    end if;

    return new;

  elsif TG_OP = 'UPDATE' then
    -- Sync auth-derived fields. Activate account when email is confirmed.
    -- NO self-join — use the target table's columns directly.
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_verified_at,
          account_status = case
            when new.email_confirmed_at is not null
                 and old.email_confirmed_at is null
                 and account_status = 'pending_verification'
            then 'active'::public.account_status
            else account_status
          end,
          updated_at = now()
      where auth_user_id = new.id;

    -- When email transitions from unconfirmed to confirmed, assign role.
    if new.email_confirmed_at is not null and old.email_confirmed_at is null then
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

-- Triggers (drop + recreate to pick up the new function)
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_auth_user_change();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update on auth.users
  for each row execute function public.handle_auth_user_change();

-- Backfill: assign marketplace role to existing confirmed users with no role.
do $$
declare
  r record;
  v_role text;
  v_role_id uuid;
begin
  for r in
    select p.id, au.raw_user_meta_data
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
