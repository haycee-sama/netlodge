-- ===========================================================================
-- NetLodge — Migration 0119: Activate account on email confirmation (UPDATE)
-- ===========================================================================
-- The UPDATE branch of handle_auth_user_change() did not set account_status
-- to 'active' when email_confirmed_at transitioned from NULL to a value.
-- This left every user stuck in 'pending_verification' even after confirming
-- their email, causing 403 'Account is not active' on all student API routes.
--
-- Previous attempt (0118) tried to use account_status = CASE ... in the UPDATE
-- SET clause, but referencing old.email_confirmed_at inside SQL DML doesn't
-- work (PL/pgSQL variable substitution doesn't apply to record.field in DML).
--
-- Fix: use a PL/pgSQL IF/ELSE block (where old.field works correctly) to
-- decide whether to activate the account, then run the appropriate UPDATE.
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
    -- Use PL/pgSQL IF (where old.field works) instead of SQL CASE
    -- to decide whether to activate the account.
    if old.email_confirmed_at is null and new.email_confirmed_at is not null then
      -- Email was just confirmed — activate the account
      update public.profiles
        set email = new.email,
            email_verified_at = new.email_confirmed_at,
            phone_verified_at = new.phone_confirmed_at,
            account_status = 'active'::public.account_status,
            updated_at = now()
        where auth_user_id = new.id;
    else
      -- Normal update — sync auth-derived fields only
      update public.profiles
        set email = new.email,
            email_verified_at = new.email_confirmed_at,
            phone_verified_at = new.phone_confirmed_at,
            updated_at = now()
        where auth_user_id = new.id;
    end if;
    return new;
  end if;
  return null;
end;
$$;
