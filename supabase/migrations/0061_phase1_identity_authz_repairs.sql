-- ===========================================================================
-- NetLodge — Migration 0061: Phase 1 Identity & Authorization Repairs
-- ===========================================================================
-- Addresses three confirmed Phase 0 defects with live-DB evidence:
--
--   P0-2  No user_roles row is created at registration.
--         handle_auth_user_change (0011) creates public.profiles only.
--         389 of 751 live profiles have NO user_roles row.
--         Effect: role-resolution queries return null; every user is
--         silently treated as "student" regardless of chosen role.
--
--   P0-3  Email confirmation (Supabase Auth UPDATE event) does not
--         activate a pending account. handle_auth_user_change UPDATE
--         branch explicitly refuses to touch account_status. Real
--         students stay pending_verification forever. The 748 "active"
--         profiles in TEST are integration-test users created via
--         auth.admin.createUser({ email_confirm: true }) which sets
--         email_confirmed_at at INSERT time (a different code path).
--
--   P0-14 approve_verification_case_atomic is granted to authenticated,
--         lacks an internal has_permission('verification.students.approve')
--         check, and lacks a self-approval (v_case.entity_user_id = v_actor)
--         block. The RPC is currently UNUSED by any application route
--         (the admin approve route uses direct service-role SQL with
--         proper checks). Option A: revoke from authenticated. Safe
--         because the RPC is unused.
--
-- Design decisions:
--   * New trigger assign_default_role_on_user_created runs AFTER
--     handle_auth_user_change so the profiles row exists when we look
--     up profile_id. Trigger is SECURITY DEFINER (owned by postgres)
--     with fixed search_path to prevent search-path injection.
--   * Role assignment is allowlisted to marketplace roles only
--     (student, landlord, agent, property_manager). Privileged roles
--     (root_admin, super_admin, finance_admin, verification_officer,
--     support_staff, support_supervisor, risk_admin, operations_admin)
--     are NEVER auto-assigned from raw_user_meta_data. They must be
--     inserted by an authorized admin via the admin.users.roles API.
--   * Idempotent: only inserts if no active row exists for
--     (user_id, role_id). Safe for Supabase Auth retry / re-insert.
--   * Account activation: handle_auth_user_change UPDATE branch is
--     modified to flip pending_verification -> active when ALL of:
--       (a) new.email_confirmed_at is non-null (email just confirmed)
--       (b) the user has at least one active user_roles row
--       (c) the current account_status is pending_verification
--     Suspended/deactivated accounts are NEVER auto-reactivated.
--     KYC verification_status is NEVER touched (independent concern).
--   * approve_verification_case_atomic: revoke EXECUTE from
--     authenticated. The function body is unchanged (in case a future
--     server-side caller needs it via service_role). The admin route
--     /api/v1/admin/verification/cases/[id]/approve uses direct
--     service-role SQL and is unaffected.
--
-- Compatibility: this migration is reversible. To roll back:
--   drop trigger on_auth_user_role_assign on auth.users;
--   drop function assign_default_role_on_user_created();
--   -- restore the original handle_auth_user_change from migration 0011
--   grant execute on approve_verification_case_atomic(uuid, text) to authenticated;
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- P0-2: Auto-assign non-privileged role at registration
-- ---------------------------------------------------------------------------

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
  -- Read the role the user chose at signup. Default to 'student'.
  v_requested_role := coalesce(new.raw_user_meta_data->>'role', 'student');

  -- HARD ALLOWLIST: only marketplace roles may be auto-assigned.
  -- Privileged roles (root_admin, super_admin, finance_admin,
  -- verification_officer, support_staff, support_supervisor, risk_admin,
  -- operations_admin) are NEVER assigned from public metadata. Any
  -- attempt to claim them via raw_user_meta_data is silently ignored.
  if v_requested_role not in ('student', 'landlord', 'agent', 'property_manager') then
    v_requested_role := 'student';
  end if;

  -- Resolve role_id from the roles catalogue.
  select id into v_role_id from public.roles where name = v_requested_role;
  if v_role_id is null then
    -- Unknown role name — fall back to student if it exists.
    select id into v_role_id from public.roles where name = 'student';
    if v_role_id is null then
      -- roles catalogue not seeded — cannot provision. Fail safe (no row).
      return new;
    end if;
  end if;

  -- Resolve the profile id for this auth user. handle_auth_user_change
  -- (which runs BEFORE this trigger in the same INSERT) created it.
  select id into v_profile_id from public.profiles where auth_user_id = new.id;
  if v_profile_id is null then
    -- Profile not yet created — provisioning incomplete. Fail safe.
    return new;
  end if;

  -- Idempotent: only insert if no ACTIVE row exists for this
  -- (user_id, role_id). Safe across Supabase Auth retries / re-inserts.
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

-- Trigger runs AFTER INSERT on auth.users, AFTER handle_auth_user_change
-- (which is also AFTER INSERT). Trigger order is alphabetical by name
-- when no explicit ordering is set, so we name it to run second:
--   on_auth_user_created           (handle_auth_user_change — creates profile)
--   on_auth_user_role_assign       (this trigger — creates user_roles row)
drop trigger if exists on_auth_user_role_assign on auth.users;
create trigger on_auth_user_role_assign
  after insert on auth.users
  for each row execute function public.assign_default_role_on_user_created();

-- Grants: trigger runs as SECURITY DEFINER (postgres). No execute grant
-- needed for anon/authenticated (they don't call it directly — it's a
-- trigger). Service role inherits postgres.
-- (No explicit grant or revoke needed.)

-- ---------------------------------------------------------------------------
-- P0-3: Activate eligible pending accounts on email confirmation
-- ---------------------------------------------------------------------------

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
      -- No profile row — nothing to sync. (Should not happen because
      -- on_auth_user_created creates it, but defensive.)
      return new;
    end if;

    -- Check whether the user has at least one ACTIVE role assignment.
    -- This is the gate that prevents auto-activation of accounts
    -- created by attackers who somehow get an email confirmation link
    -- but have no role (e.g. a profile created via a direct auth.users
    -- insert without going through the registration trigger).
    select exists (
      select 1 from public.user_roles
      where user_id = v_profile_id
        and status = 'active'
    ) into v_has_active_role;

    -- Read the current account_status so we only transition pending ->
    -- active. Suspended/deactivated accounts are NEVER auto-reactivated
    -- by email confirmation; an admin must explicitly unsuspend.
    select account_status into v_current_status
    from public.profiles where id = v_profile_id;

    -- Sync auth-derived fields AND conditionally activate.
    update public.profiles
      set email = new.email,
          email_verified_at = new.email_confirmed_at,
          phone_verified_at = new.phone_verified_at,
          account_status = case
            -- Only activate when ALL conditions hold:
            --   1. Email was just confirmed (or is already confirmed)
            --   2. User has at least one active role
            --   3. Current status is pending_verification
            --   4. Account is NOT suspended/deactivated (covered by #3)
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
-- No need to drop/recreate triggers (they reference the function by name).

-- ---------------------------------------------------------------------------
-- P0-14: Revoke execute on approve_verification_case_atomic from authenticated
-- ---------------------------------------------------------------------------

-- The RPC approve_verification_case_atomic(uuid, text) was granted to
-- authenticated (every logged-in user) but its body lacks an internal
-- has_permission('verification.students.approve') check and a self-approval
-- block. A student could call it directly via PostgREST
-- (POST /rest/v1/rpc/approve_verification_case_atomic) to approve their
-- own verification case.
--
-- The RPC is currently UNUSED by any application route. The admin
-- verification-approve route (/api/v1/admin/verification/cases/[id]/approve)
-- uses direct service-role SQL with proper requirePermission checks.
--
-- Revoke from authenticated to close the hole. service_role retains
-- execute (it bypasses grants anyway, but explicit grant documents intent).

revoke execute on function public.approve_verification_case_atomic(uuid, text) from authenticated;
-- Re-grant to service_role for documentation (service_role already has it
-- via the original grant; this is a no-op but makes intent explicit).
grant execute on function public.approve_verification_case_atomic(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Verification: post-migration sanity (intentionally no-op queries; the
-- migration runner is expected to run its own verification afterwards).
-- ---------------------------------------------------------------------------

-- Done.
