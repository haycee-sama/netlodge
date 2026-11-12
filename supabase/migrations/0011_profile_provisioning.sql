-- ===========================================================================
-- NetLodge — Migration 0011: Profile Provisioning
-- ===========================================================================
-- Secure, idempotent profile creation when a Supabase Auth user is created.
-- The trigger function is SECURITY DEFINER (owned by postgres) so it can write
-- to public.profiles regardless of the caller. It has a FIXED search_path to
-- prevent search-path injection.
--
-- CRITICAL: the trigger does NOT trust user_metadata for any privileged field.
-- It copies only non-privileged identity fields (email, name) from auth.users.
-- Role assignment, account_status elevation, and verification are NEVER set
-- from user_metadata — they are established by separate authorized processes.
--
-- Lifecycle:
--   - INSERT on auth.users  -> create profiles row (account_status defaults to
--     'pending_verification' until email is confirmed).
--   - UPDATE on auth.users  -> sync email / email_verified_at / phone_verified_at
--     into profiles (so profile reflects auth state). Does NOT touch
--     account_status (suspension is an admin action, not an auth event).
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
    -- sync auth-derived fields only; never touch account_status or roles here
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

-- Trigger on auth.users (Supabase Auth schema). The trigger itself lives on
-- the auth table; the function executes as SECURITY DEFINER (postgres) so it
-- can write to public.profiles.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_auth_user_change();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update on auth.users
  for each row execute function public.handle_auth_user_change();

-- Backfill: ensure every existing auth.users row has a profiles row.
-- (36 existing auth users from the legacy system had no profiles after reset.)
insert into public.profiles (auth_user_id, email, account_status, email_verified_at, phone_verified_at)
select u.id, u.email,
       case when u.email_confirmed_at is not null
            then 'active'::public.account_status
            else 'pending_verification'::public.account_status end,
       u.email_confirmed_at, u.phone_confirmed_at
from auth.users u
where not exists (select 1 from public.profiles p where p.auth_user_id = u.id)
on conflict (auth_user_id) do nothing;
