-- ===========================================================================
-- NetLodge — Migration 0072: Phase 2 — MFA, refund maker-checker RPCs,
-- agent scope enforcement, support_supervisor fix
-- ===========================================================================
-- Addresses 4 critical/partial defects from the RBAC blueprint audit:
--
--   1. Root admin MFA not enforced (Critical defect #3):
--      The blueprint requires root_admin to be "authenticated with strong
--      MFA." No DB CHECK or server-side gate existed. This migration:
--        a. Creates has_verified_mfa(p_user) SQL helper that checks
--           auth.mfa_factors for verified factors.
--        b. Modifies assign_role RPC to require has_verified_mfa on the
--           target user before assigning root_admin.
--      Server-side AAL enforcement is added separately in authorization.ts.
--
--   2. Refund maker-checker only at API layer (Critical defect #6):
--      The /approve and /reject routes blocked self-approval in TypeScript
--      but there was no SECURITY DEFINER RPC enforcing it at the DB layer.
--      A service-role bypass or direct DB write could circumvent. This
--      creates approve_refund_request and reject_refund_request RPCs
--      matching the payout pattern (0037).
--
--   3. Agent assignment_scope not enforced (Partial — Rule 4):
--      The assignment_scope enum (listing_agent / property_manager /
--      full_authorized_manager) existed but no policy/RPC checked it.
--      All approved agents got full manage rights regardless of scope.
--      This creates has_assignment_with_scope() helper and modifies
--      units INSERT/UPDATE RLS policies to require property_manager+
--      scope for agents (landlords bypass via owns_property).
--
--   4. support_supervisor is_assignable_via_api=true (Spec deviation):
--      Added in 0060 with is_assignable_via_api=true, violating the
--      blueprint's discipline that all administrative roles should be
--      API-non-assignable. Fixed to false.
--
-- All changes idempotent. TEST-only. No production resources touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. has_verified_mfa(p_user) — checks auth.mfa_factors for verified factors
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER so it can read from the auth schema (auth.mfa_factors is
-- not accessible to authenticated role directly). Runs as postgres.
-- Resolves p_user to auth_user_id (accepts either profiles.id or
-- auth.users.id, matching the has_permission convention from 0021).

create or replace function public.has_verified_mfa(
  p_user uuid default auth.uid()
) returns boolean
language sql
security definer
set search_path = public, auth
stable
as $$
  select exists(
    select 1
    from auth.mfa_factors mf
    where mf.user_id = (
      -- Resolve p_user to auth_user_id: try profiles.id first, fall back
      -- to treating p_user as auth.users.id directly.
      select coalesce(
        (select p.auth_user_id from public.profiles p where p.id = p_user),
        p_user
      )
    )
    and mf.status = 'verified'
  );
$$;

grant execute on function public.has_verified_mfa(uuid) to authenticated;
grant execute on function public.has_verified_mfa(uuid) to service_role;
revoke execute on function public.has_verified_mfa(uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 2. assign_role — CREATE OR REPLACE with MFA gate for root_admin
-- ---------------------------------------------------------------------------
-- Same signature as 0029 (uuid, text, text) → existing grants preserved.
-- Adds: if v_role.name = 'root_admin', require has_verified_mfa(p_target_user).

create or replace function public.assign_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor        uuid;
  v_role         public.roles;
  v_existing     uuid;
  v_assignment   uuid;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_account_active(v_actor) then
    raise exception 'Account not active';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then
    raise exception 'Target user not found';
  end if;
  if not public.is_account_active(p_target_user) then
    raise exception 'Target account not active';
  end if;
  if p_target_user = v_actor then
    raise exception 'Cannot assign a role to yourself';
  end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then
    raise exception 'Role not found: %', p_role_name;
  end if;

  -- Authorization (correct order):
  --   root_admin role → admin.roles.assign_root
  --   other roles     → admin.roles.assign AND role.is_assignable_via_api = true
  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
    -- MFA enforcement (Phase 2): root_admin target must have verified MFA.
    if not public.has_verified_mfa(p_target_user) then
      raise exception 'Target user must have verified MFA before root_admin can be assigned';
    end if;
  else
    if not public.has_permission(v_actor, 'admin.roles.assign') then
      raise exception 'Missing permission: admin.roles.assign';
    end if;
    if v_role.is_assignable_via_api = false then
      raise exception 'Role % is not assignable via the API', p_role_name;
    end if;
  end if;

  -- Duplicate active assignment pre-check (the unique partial index is the
  -- atomic backstop; this produces a friendlier error for non-concurrent cases).
  select id into v_existing
  from public.user_roles
  where user_id = p_target_user
    and role_id = v_role.id
    and status = 'active';
  if v_existing is not null then
    raise exception 'Duplicate active assignment';
  end if;

  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'role.assigned',
    v_actor,
    'user_roles',
    v_assignment,
    'info',
    jsonb_build_object(
      'target_user_id', p_target_user,
      'role_name',      v_role.name,
      'reason',         p_reason
    )
  );

  return v_assignment;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. approve_refund_request — SECURITY DEFINER RPC (maker-checker at DB layer)
-- ---------------------------------------------------------------------------
-- Mirrors approve_payout_request from 0037. Enforces:
--   a. Actor has finance.refunds.approve permission.
--   b. Refund exists and is pending.
--   c. Maker-checker: requested_by ≠ actor.
--   d. Reason is required and ≤ 1000 chars.
--   e. Atomic UPDATE + audit insert.

create or replace function public.approve_refund_request(
  p_refund_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  -- Maker-checker: requester cannot approve their own request.
  if v_refund.requested_by = v_actor then
    raise exception 'Cannot approve your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'approved',
      approved_by = v_actor,
      approved_at = now(),
      decision_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.approved',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object('reason', p_reason)
  );

  return p_refund_id;
end;
$$;

grant execute on function public.approve_refund_request(uuid, text) to authenticated;
grant execute on function public.approve_refund_request(uuid, text) to service_role;
revoke execute on function public.approve_refund_request(uuid, text) from anon, public;

-- ---------------------------------------------------------------------------
-- 4. reject_refund_request — SECURITY DEFINER RPC (maker-checker at DB layer)
-- ---------------------------------------------------------------------------

create or replace function public.reject_refund_request(
  p_refund_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_refund  public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Reason is required';
  end if;
  if length(p_reason) > 1000 then
    raise exception 'Reason exceeds 1000 characters';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  -- Maker-checker: requester cannot reject their own request.
  if v_refund.requested_by = v_actor then
    raise exception 'Cannot reject your own refund request';
  end if;

  if v_refund.status <> 'pending' then
    raise exception 'Refund is not pending (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'rejected',
      rejected_by = v_actor,
      rejected_at = now(),
      rejection_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.rejected',
    v_actor,
    'refund',
    p_refund_id,
    'warning',
    jsonb_build_object('reason', p_reason)
  );

  return p_refund_id;
end;
$$;

grant execute on function public.reject_refund_request(uuid, text) to authenticated;
grant execute on function public.reject_refund_request(uuid, text) to service_role;
revoke execute on function public.reject_refund_request(uuid, text) from anon, public;

-- ---------------------------------------------------------------------------
-- 5. has_assignment_with_scope — agent scope-aware assignment check
-- ---------------------------------------------------------------------------
-- Extends has_active_assignment with a minimum-scope requirement.
-- Scope hierarchy: listing_agent < property_manager < full_authorized_manager.
-- Used to gate unit management (property_manager+) separately from listing
-- content management (listing_agent+).

create or replace function public.has_assignment_with_scope(
  p_user uuid,
  p_property_id uuid,
  p_required_scope public.assignment_scope
) returns boolean
language sql
security definer
set search_path = public, auth
stable
as $$
  select exists(
    select 1
    from public.property_agent_assignments pa
    where pa.agent_user_id = p_user
      and pa.property_id = p_property_id
      and pa.status = 'approved'
      and pa.starts_at <= current_date
      and (pa.expires_at is null or pa.expires_at >= current_date)
      and case p_required_scope
        when 'listing_agent' then
          pa.scope in ('listing_agent', 'property_manager', 'full_authorized_manager')
        when 'property_manager' then
          pa.scope in ('property_manager', 'full_authorized_manager')
        when 'full_authorized_manager' then
          pa.scope = 'full_authorized_manager'
      end
  );
$$;

grant execute on function public.has_assignment_with_scope(uuid, uuid, public.assignment_scope) to authenticated;
grant execute on function public.has_assignment_with_scope(uuid, uuid, public.assignment_scope) to service_role;
revoke execute on function public.has_assignment_with_scope(uuid, uuid, public.assignment_scope) from anon, public;

-- ---------------------------------------------------------------------------
-- 6. Modify units INSERT/UPDATE RLS policies to enforce scope
-- ---------------------------------------------------------------------------
-- Before: can_manage_property(self, property_id)
--   = owns_property OR has_active_assignment (any scope)
-- After:  owns_property(self, property_id)
--         OR has_assignment_with_scope(self, property_id, 'property_manager')
--
-- This means:
--   - Landlords can still insert/update units (owns_property).
--   - Agents with listing_agent scope CANNOT insert/update units.
--   - Agents with property_manager or full_authorized_manager scope CAN.
--
-- SELECT and DELETE policies are unchanged (all approved agents can read;
-- DELETE remains admin-only).

drop policy if exists units_insert_owner_or_agent on public.units;
create policy units_insert_owner_or_agent on public.units
  for insert to authenticated
  with check (
    (public.owns_property(public.self_profile_id(), property_id)
     or public.has_assignment_with_scope(public.self_profile_id(), property_id, 'property_manager'))
    and public.has_permission(auth.uid(), 'landlord.units.create_own')
  );

drop policy if exists units_update_owner_or_agent on public.units;
create policy units_update_owner_or_agent on public.units
  for update to authenticated
  using (
    public.owns_property(public.self_profile_id(), property_id)
    or public.has_assignment_with_scope(public.self_profile_id(), property_id, 'property_manager')
  )
  with check (
    public.owns_property(public.self_profile_id(), property_id)
    or public.has_assignment_with_scope(public.self_profile_id(), property_id, 'property_manager')
  );

-- ---------------------------------------------------------------------------
-- 7. Fix support_supervisor is_assignable_via_api → false
-- ---------------------------------------------------------------------------
-- Added in 0060 with is_assignable_via_api=true, violating the blueprint's
-- discipline that all administrative roles should be API-non-assignable.
-- support_supervisor is an administrative role (is_administrative=true)
-- and must only be assignable via the admin role-assignment RPC (which
-- checks admin.roles.assign), not via the public registration allowlist.

update public.roles
set is_assignable_via_api = false
where name = 'support_supervisor';

-- Done.
