-- ===========================================================================
-- NetLodge — Migration 0118: Fix phone_verified_at field reference in trigger
-- ===========================================================================
-- BUG: Migration 0011's handle_auth_user_change() referenced
--   new.phone_verified_at  (DOES NOT EXIST in auth.users)
--   instead of new.phone_confirmed_at  (the actual column name)
-- This caused EVERY user creation to fail with:
--   "record 'new' has no field 'phone_verified_at'"
--   → Supabase Auth wrapped as "Database error updating user"
--
-- FIX: Replace all new.phone_verified_at → new.phone_confirmed_at
--
-- Note: The UPDATE branch intentionally does NOT modify account_status.
-- The original migration 0011 didn't either. Account activation happens
-- at INSERT time (based on email_confirmed_at). If email is confirmed
-- later (UPDATE), the account_status stays 'pending_verification' — but
-- auth-service.ts only blocks 'suspended' and 'deactivated', so login
-- still works. A future migration can add a proper activation mechanism.
--
-- Role assignment is handled by the separate assign_default_role_on_user_created()
-- trigger which already exists in the database.
-- ===========================================================================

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
    return new;

  elsif TG_OP = 'UPDATE' then
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_confirmed_at,
          updated_at = now()
      where auth_user_id = new.id;
    return new;
  end if;
  return null;
end;
$$;
