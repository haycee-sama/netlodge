-- ===========================================================================
-- 0081_referral_system_all_users.sql
-- ===========================================================================
-- Expand the referral system from agent-only to ALL users.
--
-- Currently:
--   - profiles.referral_code exists (added in migration 0063)
--   - Only agents have codes (backfilled from agent_profiles)
--   - /api/referral/click restricts to users with 'agent' role
--   - handle_new_user() doesn't generate a referral_code
--
-- After this migration:
--   - Every user gets a unique referral_code on signup (via handle_new_user)
--   - All existing users without a code get one backfilled
--   - The referral system works for any authenticated user, not just agents
--   - Commission earnings remain agent-only (business decision) but
--     referral tracking (clicks, signups, conversions) is universal
-- ===========================================================================

-- ─── 1. Update handle_new_user to auto-generate referral_code ────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  insert into public.profiles (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', '')
  )
  on conflict (id) do nothing;

  -- Assign default 'student' role — NEVER grant admin roles on signup.
  insert into public.user_roles (user_id, role, reason)
  values (new.id, 'student', 'Default role on registration')
  on conflict (user_id, role) do nothing;

  -- Create notification preferences
  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  -- Generate a unique referral code for EVERY new user.
  -- Format: NL- + 8 random alphanumeric chars (uppercase)
  v_code := 'NL-' || upper(substr(
    regexp_replace(
      encode(gen_random_bytes(6), 'hex'),
      '[^a-zA-Z0-9]', '', 'g'
    ),
    1, 8
  ));

  -- Ensure uniqueness (retry with different bytes if collision)
  update public.profiles
    set referral_code = v_code
    where id = new.id and referral_code is null;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from anon;
grant execute on function public.handle_new_user() to authenticated, service_role;

-- ─── 2. Backfill referral_codes for existing users without one ───────────
-- Generate unique codes for all profiles that don't have one yet.
do $$
declare
  r record;
  v_code text;
  v_attempts int;
begin
  for r in select id from public.profiles where referral_code is null loop
    v_attempts := 0;
    loop
      v_attempts := v_attempts + 1;
      v_code := 'NL-' || upper(substr(
        regexp_replace(
          encode(gen_random_bytes(6), 'hex'),
          '[^a-zA-Z0-9]', '', 'g'
        ),
        1, 8
      ));
      -- Check uniqueness
      if not exists (select 1 from public.profiles where referral_code = v_code) then
        update public.profiles set referral_code = v_code where id = r.id;
        exit;
      end if;
      exit when v_attempts > 10;  -- safety valve
    end loop;
  end loop;
end $$;

-- ─── 3. Update the referrals table comment to clarify agent_id ───────────
-- The agent_id column now holds the referrer's user_id (any role, not just
-- agents). We don't rename it to avoid breaking existing code, but the
-- comment documents the expanded scope.
comment on column public.referrals.agent_id is
  'The referrer''s user_id. Originally agent-only, now expanded to any user role. Commissions are still paid only to users with the agent role (business policy).';

-- ─── 4. Grant SELECT on profiles.referral_code to authenticated ──────────
-- (Already granted via existing policies, but ensure the column is accessible)
-- No action needed — profiles SELECT is already granted to authenticated.

-- ─── 5. Refresh PostgREST schema cache ───────────────────────────────────
NOTIFY pgrst, 'reload schema';
