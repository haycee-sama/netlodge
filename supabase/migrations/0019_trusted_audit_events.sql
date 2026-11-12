-- ===========================================================================
-- NetLodge — Migration 0019: Trusted Audit Event Writer (resolves M1)
-- ===========================================================================
-- Phase 4.3 audit finding M1: the audit_logs INSERT policy allowed any
-- authenticated user to insert self-attributed audit entries with privileged-
-- looking action strings (verification.approved, role.assigned,
-- payment.confirmed) — audit pollution.
--
-- This migration replaces direct client INSERT with a controlled, validating
-- SECURITY DEFINER function:
--   - Actor identity is derived from the authenticated session (auth.uid()),
--     NOT from a caller-supplied value, for authenticated callers.
--   - Service-role callers (server-side trusted code, auth.uid() IS NULL) may
--     specify an explicit actor (the admin/system performing the action).
--   - Action must be a valid audit_event_type enum value.
--   - Authenticated callers may only log USER-level events (login, profile
--     update, etc.). Privileged event types (role.assigned, verification.*,
--     payment.*) require the service_role path.
--   - Historical records remain immutable (prevent_update/prevent_delete
--     triggers + no UPDATE/DELETE RLS policy).
--
-- The direct authenticated INSERT policy is dropped; all audit writes now go
-- through this function (authenticated user events) or service_role (trusted
-- privileged events).
-- ===========================================================================

create type public.audit_event_type as enum (
  -- user-level (authenticated callers may log these)
  'user.login', 'user.logout', 'user.profile_update', 'user.password_change',
  'user.preferences_update', 'user.account_deletion_requested',
  -- privileged (service_role only)
  'role.assigned', 'role.revoked',
  'account.suspended', 'account.reinstated', 'account.banned',
  'verification.submitted', 'verification.approved', 'verification.rejected',
  'property.created', 'property.updated', 'property.published', 'property.suspended',
  'ownership.created', 'ownership.transferred',
  'assignment.created', 'assignment.approved', 'assignment.revoked',
  'payment.initiated', 'payment.confirmed', 'payment.failed',
  'refund.requested', 'refund.approved', 'refund.processed',
  'payout.requested', 'payout.approved', 'payout.processed',
  'permission.granted', 'permission.revoked'
);

create or replace function public.log_audit_event(
  p_action text,
  p_resource_type text default null,
  p_resource_id uuid default null,
  p_severity public.audit_severity default 'info',
  p_metadata jsonb default '{}'::jsonb,
  p_actor_user_id uuid default null  -- used only by service_role callers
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
  -- validate action is a known event type
  v_event := p_action::public.audit_event_type;

  if v_uid is not null then
    -- authenticated caller: actor = self, only user-level events allowed
    select id into v_actor from public.profiles where auth_user_id = v_uid;
    if v_actor is null then
      raise exception 'authenticated caller has no profile';
    end if;
    if not array[v_event::text] <@ v_user_events then
      raise exception 'authenticated callers may only log user-level audit events; % requires service_role', p_action;
    end if;
  else
    -- service_role caller (trusted server-side): actor must be supplied
    v_actor := p_actor_user_id;
    if v_actor is null then
      raise exception 'service_role audit call requires p_actor_user_id';
    end if;
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id,
    severity, new_value, ip_address)
  values (p_action, v_actor, p_resource_type, p_resource_id, p_severity, p_metadata,
    nullif(inet_client_addr(), '::0.0.0.0'::inet))
  returning id into v_id;

  return v_id;
end;
$$;

-- Drop the direct authenticated INSERT policy — all writes go through the function now.
drop policy if exists audit_logs_insert_self on public.audit_logs;
-- (audit_logs_select_admin remains for read access; UPDATE/DELETE blocked by triggers + no policy)

-- Grant EXECUTE to authenticated (for user-level events) and service_role (trusted).
grant execute on function public.log_audit_event(text, text, uuid, public.audit_severity, jsonb, uuid)
  to authenticated, service_role;
revoke execute on function public.log_audit_event(text, text, uuid, public.audit_severity, jsonb, uuid)
  from anon, public;
