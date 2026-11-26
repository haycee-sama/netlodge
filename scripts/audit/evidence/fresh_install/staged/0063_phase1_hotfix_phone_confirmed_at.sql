-- ===========================================================================
-- NetLodge — Migration 0063: Phase 1 Hotfix — handle_auth_user_change UPDATE branch
-- ===========================================================================
-- CRITICAL FIX: migration 0061 introduced a typo in the UPDATE branch of
-- handle_auth_user_change(). The function referenced `new.phone_verified_at`
-- (matching the profiles column name) but auth.users has `phone_confirmed_at`
-- (not `phone_verified_at`). The error:
--
--   record "new" has no field "phone_verified_at"
--
-- fires whenever auth.users is UPDATEd (which Supabase GoTrue does as part
-- of the standard signup flow — INSERT then UPDATE to set metadata). This
-- caused ALL new user registrations to fail with HTTP 500
-- "Database error updating user", rolling back the entire transaction
-- (including the INSERT). The 100 orphan auth.users without profiles
-- (visible in the TEST DB) were created BEFORE 0061 was applied.
--
-- The INSERT branch was unaffected because it correctly uses
-- `new.phone_confirmed_at`. Only the UPDATE branch had the typo.
--
-- This migration replaces the function with the corrected version. The
-- only change is `new.phone_verified_at` → `new.phone_confirmed_at` in
-- the UPDATE branch. All other logic (activation conditions, status
-- preservation, etc.) is unchanged from 0061.
-- ===========================================================================

create or replace function public.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid;
  v_has_active_role boolean := false;
  v_current_status public.account_status;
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
    -- Resolve the profile id for this auth user.
    select id into v_profile_id from public.profiles where auth_user_id = new.id;
    if v_profile_id is null then
      return new;
    end if;

    -- Check whether the user has at least one ACTIVE role assignment.
    select exists (
      select 1 from public.user_roles
      where user_id = v_profile_id
        and status = 'active'
    ) into v_has_active_role;

    -- Read the current account_status so we only transition pending -> active.
    select account_status into v_current_status
    from public.profiles where id = v_profile_id;

    -- Sync auth-derived fields AND conditionally activate.
    -- FIX: auth.users has `phone_confirmed_at`, NOT `phone_verified_at`.
    -- The INSERT branch above already used the correct name; the UPDATE
    -- branch previously had a typo (new.phone_verified_at) that caused
    -- every UPDATE on auth.users to fail.
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_confirmed_at,
          account_status = case
            when new.email_confirmed_at is not null
                 and v_has_active_role
                 and v_current_status = 'pending_verification'::public.account_status
              then 'active'::public.account_status
            else public.profiles.account_status
          end,
          updated_at = now()
      where auth_user_id = new.id;

    return new;
  end if;
  return null;
end;
$$;

-- Trigger definitions unchanged: on_auth_user_created and on_auth_user_updated
-- both call handle_auth_user_change(). The function body is replaced above.
