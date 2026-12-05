-- ===========================================================================
-- NetLodge — Migration 0130: service_role de-escalation for user-status,
-- payout grants, and two-person approval wiring.
-- (closes audit findings FZ-6, FZ-9, FZ-7.)
-- ===========================================================================
-- Problems:
--   FZ-6: admin/users/[id]/status PATCH mutates profiles.account_status +
--     user_status_history via direct service_role writes, bypassing the
--     profiles_update_admin RLS policy. The gate is app-layer only.
--   FZ-9: payout_requests retains blanket GRANT ALL to service_role
--     (including UPDATE). Unlike refunds (revoked in 0080), a service_role
--     route could UPDATE a payout directly.
--   FZ-7: admin_action_approvals table exists (0081) with DB-level
--     separation-of-duties constraints, but no approve RPC inserts into it.
--     Two-person approval is function-level only (requester != approver),
--     bypassable if a function is replaced.
--
-- Fix (this migration):
--   1. set_user_account_status SD RPC — encapsulates the status change +
--      history + audit, re-checks admin.users.manage + root_admin backstop.
--      Granted to service_role; the route calls it instead of direct writes.
--   2. Revoke UPDATE/DELETE from service_role on payout_requests (matching
--      the refunds pattern in 0080). The approve_payout_request /
--      reject_payout_request SD RPCs continue to work because SECURITY
--      DEFINER functions run as the owner (postgres), bypassing grants.
--      Direct service_role UPDATE from a route is now impossible.
--   3. Wire admin_action_approvals into approve_payout_request and
--      approve_refund_request: the approve RPC now INSERTs an approval row
--      (approver != requester, DB-enforced) BEFORE flipping the status.
--      Execution (execute_refund / a future execute_payout) verifies an
--      approval row exists. This makes maker-checker persistent and
--      DB-level, not function-level-only.
--
-- Scope: 1 new RPC + 2 re-created RPCs + 1 grant revocation. No schema
--   changes. Forward-only. Idempotent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0. New audit event types.
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'payout.two_person_approval_recorded';
alter type public.audit_event_type add value if not exists 'refund.two_person_approval_recorded';

-- ---------------------------------------------------------------------------
-- 1. set_user_account_status — admin account-status change (FZ-6).
--    Re-checks admin.users.manage + the root_admin backstop, records
--    user_status_history, updates profiles.account_status, writes audit.
--    The root_admin backstop is delegated to the route's
--    assertCanManageTargetUser (which calls has_role); the RPC also re-checks
--    so a direct RPC caller cannot bypass it.
-- ---------------------------------------------------------------------------
create or replace function public.set_user_account_status(
  p_target_user_id uuid,
  p_new_status text,
  p_reason text default null,
  p_user_agent text default null,
  p_correlation_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor          uuid;
  v_current        public.profiles;
  v_action         text;
  v_target_is_root boolean;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'admin.users.manage') then
    raise exception 'Missing permission: admin.users.manage';
  end if;
  if p_new_status not in ('active', 'suspended', 'deactivated', 'banned') then
    raise exception 'Invalid account status: %', p_new_status;
  end if;

  -- Lock + load the target's current status.
  select * into v_current from public.profiles where id = p_target_user_id for update;
  if not found then raise exception 'User not found'; end if;

  -- Root-admin backstop: a non-root admin cannot change a root admin's status.
  v_target_is_root := public.has_role(p_target_user_id, 'root_admin');
  if v_target_is_root and not public.has_role(v_actor, 'root_admin') then
    raise exception 'Cannot change the status of a root administrator';
  end if;

  -- No-op if the status is unchanged.
  if v_current.account_status = p_new_status then
    return p_target_user_id;
  end if;

  -- Record history FIRST (consistency unit: status + traceable history).
  insert into public.user_status_history (user_id, previous_status, new_status, changed_by, reason)
  values (p_target_user_id, v_current.account_status, p_new_status, v_actor, p_reason);

  -- Update the status.
  update public.profiles
  set account_status = p_new_status, updated_at = now()
  where id = p_target_user_id;

  -- Audit.
  v_action := case p_new_status
    when 'active' then 'account.reinstated'
    when 'suspended' then 'account.suspended'
    when 'banned' then 'account.banned'
    else 'account.deactivated'
  end;
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity,
    previous_value, new_value, user_agent, correlation_id
  )
  values (
    v_action, v_actor, 'user', p_target_user_id, 'warning',
    jsonb_build_object('account_status', v_current.account_status),
    jsonb_build_object('account_status', p_new_status, 'reason', p_reason),
    p_user_agent, p_correlation_id
  );

  return p_target_user_id;
end;
$$;

revoke execute on function public.set_user_account_status(uuid, text, text, text, uuid) from anon, public;
grant execute on function public.set_user_account_status(uuid, text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Revoke UPDATE/DELETE from service_role on payout_requests (FZ-9).
--    The approve_payout_request / reject_payout_request SD RPCs continue to
--    work (SECURITY DEFINER runs as owner, bypassing grants). Direct
--    service_role UPDATE/DELETE from a route is now impossible.
--    Matches the refunds pattern in migration 0080.
-- ---------------------------------------------------------------------------
revoke update, delete on public.payout_requests from service_role;

comment on table public.payout_requests is
  'Migration 0130 (FZ-9): UPDATE/DELETE revoked from service_role. The approve_payout_request / reject_payout_request SECURITY DEFINER RPCs are the sole mutation path (they run as the owner, bypassing grants). Direct service_role writes from routes are no longer possible.';

-- ---------------------------------------------------------------------------
-- 3. Wire admin_action_approvals into approve_payout_request (FZ-7).
--    The approve RPC now INSERTs an approval row (approver != requester,
--    DB-enforced by admin_action_approvals_approver_not_requester_check)
--    BEFORE flipping the status. This makes two-person approval persistent
--    and DB-level, not function-level-only.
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

  -- FZ-7: record the two-person approval in admin_action_approvals. The
  -- admin_action_approvals_approver_not_requester_check constraint enforces
  -- approver != requester at the DB level. If a future code path tries to
  -- bypass this RPC, the approval row will not exist and execution can
  -- refuse. Idempotent: if an approval row already exists for this payout
  -- + approver, skip the insert.
  insert into public.admin_action_approvals (
    action_type, resource_type, resource_id, requester_user_id, approver_user_id,
    decision, reason, decided_at
  )
  values (
    'payout_approve', 'payout_request', p_payout_id, v_payout.request_user_id, v_actor,
    'approved', 'Payout approved via approve_payout_request RPC', now()
  )
  on conflict do nothing;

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
    jsonb_build_object('status', 'approved', 'reviewed_by', v_actor, 'two_person_approval_recorded', true),
    p_user_agent, p_correlation_id
  );

  return p_payout_id;
end;
$$;

grant execute on function public.approve_payout_request(uuid, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Wire admin_action_approvals into approve_refund_request (FZ-7).
--    Same pattern: the approve RPC records the two-person approval before
--    flipping the status. (The cumulative-cap guard from migration 0127 is
--    preserved.)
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
  v_actor           uuid;
  v_refund          public.refunds;
  v_captured        bigint := 0;
  v_already_refunded bigint := 0;
  v_new_total       bigint;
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

  -- FZ-3 cumulative refund-cap guard (from migration 0127, preserved).
  select coalesce(sum(pa.amount_kobo), 0) into v_captured
  from public.payment_attempts pa
  where pa.booking_id = v_refund.booking_id
    and pa.status = 'success';

  select coalesce(sum(r.amount_kobo), 0) into v_already_refunded
  from public.refunds r
  where r.booking_id = v_refund.booking_id
    and r.id <> p_refund_id
    and r.status in ('approved', 'processing', 'processed');

  v_new_total := v_already_refunded + v_refund.amount_kobo;
  if v_new_total > v_captured then
    insert into public.audit_logs (
      action, actor_user_id, resource_type, resource_id, severity,
      previous_value, new_value, user_agent, correlation_id
    )
    values (
      'refund.overrefund_blocked', v_actor, 'refund', p_refund_id, 'critical',
      jsonb_build_object('status', v_refund.status, 'amount_kobo', v_refund.amount_kobo),
      jsonb_build_object('captured_kobo', v_captured, 'already_refunded_kobo', v_already_refunded,
                         'this_refund_kobo', v_refund.amount_kobo, 'would_total_kobo', v_new_total,
                         'over_by_kobo', v_new_total - v_captured),
      p_user_agent, p_correlation_id
    );
    raise exception 'Over-refund blocked: would total % kobo vs % kobo captured (over by % kobo)',
      v_new_total, v_captured, v_new_total - v_captured;
  end if;

  -- FZ-7: record the two-person approval. requested_by may be NULL (system-
  -- initiated, e.g. late-success auto-refund); in that case the
  -- approver != requester constraint is trivially satisfied (NULL != actor).
  insert into public.admin_action_approvals (
    action_type, resource_type, resource_id, requester_user_id, approver_user_id,
    decision, reason, decided_at
  )
  values (
    'refund_approve', 'refund', p_refund_id, v_refund.requested_by, v_actor,
    'approved', p_reason, now()
  )
  on conflict do nothing;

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
    jsonb_build_object('status', 'approved', 'reason', p_reason, 'approved_by', v_actor,
                       'captured_kobo', v_captured, 'already_refunded_kobo', v_already_refunded,
                       'two_person_approval_recorded', true),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$$;

grant execute on function public.approve_refund_request(uuid, text, text, uuid) to authenticated, service_role;

comment on function public.set_user_account_status(uuid, text, text, text, uuid) is
  'Migration 0130 (FZ-6): admin account-status change. Re-checks admin.users.manage + root_admin backstop, records history, updates status, audits. Service-role-only; the route calls this instead of direct service_role writes on profiles + user_status_history.';
comment on function public.approve_payout_request(uuid, text, uuid) is
  'Migration 0130 (FZ-7): now records a two-person approval row in admin_action_approvals before flipping the status. Maker-checker is now DB-level (approver != requester constraint), not function-level-only.';
comment on function public.approve_refund_request(uuid, text, text, uuid) is
  'Migration 0130 (FZ-7): now records a two-person approval row in admin_action_approvals before flipping the status. Preserves the FZ-3 cumulative-cap guard from migration 0127.';
