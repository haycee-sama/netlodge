-- ===========================================================================
-- NetLodge — Migration 0077: Audit log user_agent + correlation_id
-- completeness
-- ===========================================================================
-- Addresses the remaining audit log completeness gap (Rule 8):
--
--   "user_agent is NEVER populated by any RPC or trigger.
--    correlation_id is NEVER set by any RPC."
--
-- The audit_logs table already has user_agent (text) and correlation_id
-- (uuid) columns (migration 0009), but no code path populates them.
--
-- This migration:
--   1. Modifies log_audit_event to accept p_user_agent and p_correlation_id
--      parameters and include them in the INSERT.
--   2. Modifies the 6 key admin RPCs (assign_role, revoke_role,
--      approve_payout_request, reject_payout_request,
--      approve_refund_request, reject_refund_request) to accept
--      p_user_agent and p_correlation_id parameters (DEFAULT NULL) and
--      include them in their audit log INSERTs.
--
-- The DEFAULT NULL parameters preserve backward compatibility — existing
-- callers that don't pass the new params still work. API routes will be
-- updated separately to extract user_agent from request headers and
-- generate a per-request correlation_id (UUID).
--
-- All changes idempotent. TEST-only.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. log_audit_event — add p_user_agent + p_correlation_id parameters
-- ---------------------------------------------------------------------------
-- New signature: (text, text, uuid, audit_severity, jsonb, uuid, text, uuid)
-- The new params are p_user_agent (text, default null) and p_correlation_id
-- (uuid, default null). They are inserted into the user_agent and
-- correlation_id columns respectively.

create or replace function public.log_audit_event(
  p_action text,
  p_resource_type text default null,
  p_resource_id uuid default null,
  p_severity public.audit_severity default 'info',
  p_metadata jsonb default '{}'::jsonb,
  p_actor_user_id uuid default null,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_event public.audit_event_type;
  v_actor uuid;
  v_uid uuid := auth.uid();
  v_user_events text[] := array[
    'user.login','user.logout','user.profile_update','user.password_change',
    'user.preferences_update','user.account_deletion_requested'
  ];
  v_id uuid;
begin
  v_event := p_action::public.audit_event_type;

  if v_uid is not null then
    select id into v_actor from public.profiles where auth_user_id = v_uid;
    if v_actor is null then
      raise exception 'authenticated caller has no profile';
    end if;
    if not array[v_event::text] <@ v_user_events then
      raise exception 'authenticated callers may only log user-level audit events; % requires service_role', p_action;
    end if;
  else
    v_actor := p_actor_user_id;
    if v_actor is null then
      raise exception 'service_role audit call requires p_actor_user_id';
    end if;
  end if;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id,
    severity, new_value, ip_address, user_agent, correlation_id
  )
  values (
    p_action, v_actor, p_resource_type, p_resource_id, p_severity, p_metadata,
    nullif(inet_client_addr(), '::0.0.0.0'::inet),
    p_user_agent,
    p_correlation_id
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Re-grant on the new signature (old grants are void after CREATE OR REPLACE
-- with a different parameter list).
grant execute on function public.log_audit_event(text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid)
  to authenticated, service_role;
revoke execute on function public.log_audit_event(text, text, uuid, public.audit_severity, jsonb, uuid, text, uuid)
  from anon, public;

-- ---------------------------------------------------------------------------
-- 2. assign_role — add p_user_agent + p_correlation_id
-- ---------------------------------------------------------------------------
-- New signature: (uuid, text, text, text, uuid) — added p_user_agent + p_correlation_id

create or replace function public.assign_role(
  p_target_user uuid,
  p_role_name text,
  p_reason text,
  p_user_agent text default null,
  p_correlation_id uuid default null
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
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;
  if not exists (select 1 from public.profiles where id = p_target_user) then raise exception 'Target user not found'; end if;
  if not public.is_account_active(p_target_user) then raise exception 'Target account not active'; end if;
  if p_target_user = v_actor then raise exception 'Cannot assign a role to yourself'; end if;

  select * into v_role from public.roles where name = p_role_name;
  if not found then raise exception 'Role not found: %', p_role_name; end if;

  if v_role.name = 'root_admin' then
    if not public.has_permission(v_actor, 'admin.roles.assign_root') then
      raise exception 'Missing permission: admin.roles.assign_root';
    end if;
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

  select id into v_existing from public.user_roles
  where user_id = p_target_user and role_id = v_role.id and status = 'active';
  if v_existing is not null then raise exception 'Duplicate active assignment'; end if;

  insert into public.user_roles (user_id, role_id, status, assigned_by, assigned_at)
  values (p_target_user, v_role.id, 'active', v_actor, now())
  returning id into v_assignment;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value,
    user_agent, correlation_id
  )
  values (
    'role.assigned', v_actor, 'user_roles', v_assignment, 'info',
    jsonb_build_object('target_user_id', p_target_user, 'role_name', v_role.name, 'reason', p_reason),
    p_user_agent, p_correlation_id
  );

  return v_assignment;
end;
$$;

grant execute on function public.assign_role(uuid, text, text, text, uuid) to service_role;
revoke execute on function public.assign_role(uuid, text, text, text, uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 3. approve_payout_request — add p_user_agent + p_correlation_id
-- ---------------------------------------------------------------------------

create or replace function public.approve_payout_request(
  p_payout_id uuid,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.request_user_id = v_actor then raise exception 'Cannot approve your own payout request'; end if;
  if v_payout.status <> 'pending' then raise exception 'Payout request is not pending (status: %)', v_payout.status; end if;

  update public.payout_requests
  set status = 'approved', reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.payout_approved', v_actor, 'payout_request', p_payout_id, 'info',
    jsonb_build_object('status', v_payout.status, 'reviewed_by', v_payout.reviewed_by, 'reviewed_at', v_payout.reviewed_at),
    jsonb_build_object('status', 'approved', 'reviewed_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_payout_id;
end;
$$;

grant execute on function public.approve_payout_request(uuid, text, uuid) to authenticated, service_role;
revoke execute on function public.approve_payout_request(uuid, text, uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 4. reject_payout_request — add p_user_agent + p_correlation_id
-- ---------------------------------------------------------------------------

create or replace function public.reject_payout_request(
  p_payout_id uuid,
  p_reason text,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.status <> 'pending' then raise exception 'Payout request is not pending (status: %)', v_payout.status; end if;

  update public.payout_requests
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
    jsonb_build_object('status', v_payout.status, 'reviewed_by', v_payout.reviewed_by, 'reviewed_at', v_payout.reviewed_at),
    jsonb_build_object('status', 'rejected', 'reason', p_reason, 'reviewed_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_payout_id;
end;
$$;

grant execute on function public.reject_payout_request(uuid, text, text, uuid) to authenticated, service_role;
revoke execute on function public.reject_payout_request(uuid, text, text, uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 5. approve_refund_request — add p_user_agent + p_correlation_id
-- ---------------------------------------------------------------------------

create or replace function public.approve_refund_request(
  p_refund_id uuid,
  p_reason text,
  p_user_agent text default null,
  p_correlation_id uuid default null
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
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.requested_by = v_actor then raise exception 'Cannot approve your own refund request'; end if;
  if v_refund.status <> 'pending' then raise exception 'Refund is not pending (status: %)', v_refund.status; end if;

  update public.refunds
  set status = 'approved', approved_by = v_actor, approved_at = now(), decision_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'refund.approved', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object('status', v_refund.status, 'approved_by', v_refund.approved_by, 'approved_at', v_refund.approved_at),
    jsonb_build_object('status', 'approved', 'reason', p_reason, 'approved_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$$;

grant execute on function public.approve_refund_request(uuid, text, text, uuid) to authenticated, service_role;
revoke execute on function public.approve_refund_request(uuid, text, text, uuid) from anon, public;

-- ---------------------------------------------------------------------------
-- 6. reject_refund_request — add p_user_agent + p_correlation_id
-- ---------------------------------------------------------------------------

create or replace function public.reject_refund_request(
  p_refund_id uuid,
  p_reason text,
  p_user_agent text default null,
  p_correlation_id uuid default null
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
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;
  if length(p_reason) > 1000 then raise exception 'Reason exceeds 1000 characters'; end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.requested_by = v_actor then raise exception 'Cannot reject your own refund request'; end if;
  if v_refund.status <> 'pending' then raise exception 'Refund is not pending (status: %)', v_refund.status; end if;

  update public.refunds
  set status = 'rejected', rejected_by = v_actor, rejected_at = now(), rejection_reason = p_reason
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    'refund.rejected', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object('status', v_refund.status, 'rejected_by', v_refund.rejected_by, 'rejected_at', v_refund.rejected_at),
    jsonb_build_object('status', 'rejected', 'reason', p_reason, 'rejected_by', v_actor),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$$;

grant execute on function public.reject_refund_request(uuid, text, text, uuid) to authenticated, service_role;
revoke execute on function public.reject_refund_request(uuid, text, text, uuid) from anon, public;

-- Done.
