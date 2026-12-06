-- ===========================================================================
-- NetLodge — Migration 0132: Correct admin_action_approvals writes in the
-- approve_refund_request and approve_payout_request RPCs (B-0.1), and make
-- the system-generated refund path fail-closed pending a product decision
-- on system-refund approval policy (B-0.2).
-- ===========================================================================
-- Background (from the T2 Financial Blocker Remediation Design, §2):
--   Migration 0130 re-created approve_refund_request and approve_payout_request
--   to INSERT a two-person approval row into admin_action_approvals (FZ-7).
--   That INSERT is defective in three independent ways and would raise a
--   Postgres error on every approve call against a database where 0081 + 0130
--   are both applied:
--
--     1. Column-name mismatch: the INSERT targets columns `action_type` and
--        `reason`, which do not exist on admin_action_approvals (0081). The
--        real columns are `category`, `request_reason`, `decision_reason`.
--     2. Enum-value mismatch: the INSERT supplies `'refund_approve'` /
--        `'payout_approve'`, which are not members of the
--        admin_action_category enum (0081). The real members are
--        `refund_approval` / `payout_approval`.
--     3. Missing NOT NULL columns: `request_reason` is `text NOT NULL` with no
--        default (0081); the 0130 INSERT omits it, so it would raise a
--        NOT NULL violation even if the column names were correct.
--
--   Additionally (B-0.2), the webhook late-success-after-cancellation branch
--   auto-creates a refund row with `requested_by = NULL` ("system-initiated").
--   The refunds table declares `requested_by uuid NOT NULL` (0071), so that
--   INSERT also violates a NOT NULL constraint. Separately, the approve RPC
--   passed `v_refund.requested_by` (possibly NULL) straight into
--   `admin_action_approvals.requester_user_id` (also NOT NULL, 0081).
--
--   The system-refund approval policy (human-approval vs auto-approval vs a
--   distinct senior-finance approval, AND sentinel-system-user vs nullable
--   requested_by) is an unresolved business decision (D-7 in the design). It
--   must NOT be silently chosen here. This migration makes the system-refund
--   path FAIL-CLOSED at the RPC layer (approve_refund_request refuses a NULL
--   requester) and leaves the schema NOT NULL constraints untouched. The
--   webhook route is updated separately to stop attempting the known-broken
--   NULL insert and to emit a critical audit event instead.
--
-- Scope (B-0 ONLY):
--   * Re-create approve_refund_request with:
--       - the corrected admin_action_approvals INSERT (real columns + enum),
--       - a fail-closed guard rejecting NULL requested_by (B-0.2),
--       - all existing behavior preserved (permission, self-approval block,
--         FZ-3 cumulative-cap guard, audit row, grants).
--   * Re-create approve_payout_request with the corrected INSERT only
--     (payouts always have a non-NULL request_user_id, so no fail-closed
--     guard is needed there).
--   * No schema changes. No new tables, columns, indexes, constraints, RLS
--     policies, or grants beyond re-affirming the existing EXECUTE grants.
--   * No change to the approval policy. No sentinel user. No NOT NULL
--     weakening. No new business rules.
--
-- Rollback considerations:
--   This migration is forward-only and re-creates two existing functions. It
--   does not alter schema, so rollback is `create or replace function` back
--   to the 0130 definitions (which re-introduces the defects — do NOT roll
--   back without re-applying a corrected version). A dedicated rollback file
--   is intentionally NOT provided: the safe rollback is to re-apply this
--   migration's corrected function bodies, not to revert to the broken 0130
--   state. No data is created or destroyed by this migration.
--
-- Ordering / replay compatibility:
--   Depends on: 0071 (refunds table), 0081 (admin_action_approvals + enums),
--               0127 (refunds.status CHECK extension + execution columns),
--               0130 (the defective RPCs being corrected here).
--   Idempotent: uses `create or replace function` and `grant execute`. Safe
--   to re-apply. Safe to apply on a fresh migration sequence (0081 + 0130
--   must be applied first).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Re-create approve_refund_request with the corrected
--    admin_action_approvals INSERT + the B-0.2 fail-closed guard.
-- ---------------------------------------------------------------------------
-- The function body is the 0130 version with TWO changes:
--   (a) B-0.2: after the `status <> 'pending'` check, raise if
--       requested_by IS NULL. A system-generated refund (requested_by NULL)
--       cannot be approved until D-7 is resolved. This is fail-closed: the
--       refund stays `pending` and finance is expected to intervene manually
--       (the webhook route emits a critical audit event for the late-success
--       case; see route change).
--   (b) B-0.1: the admin_action_approvals INSERT uses the real columns
--       (category, request_reason, request_payload, approver_user_id,
--       decided_at, decision, decision_reason, correlation_id) and the real
--       enum value `refund_approval`. The `on conflict do nothing` clause is
--       removed: there is no unique constraint on (resource_type, resource_id)
--       to conflict on, so the clause was a no-op that could mask real
--       errors. The pre-existing `status <> 'pending'` check already prevents
--       double-approval.
-- Everything else (permission check, account-active check, self-approval
-- block, FZ-3 cumulative-cap guard, refunds UPDATE, audit row, grant) is
-- preserved verbatim from 0130.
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

  -- =====================================================================
  -- B-0.2: fail-closed guard for system-generated refunds.
  -- A refund with requested_by IS NULL is system-generated (e.g. the webhook
  -- late-success-after-cancellation branch). The refunds.requested_by column
  -- is NOT NULL (0071), so such a row cannot normally exist; but if it ever
  -- does (via a future code path or a schema change), approving it would
  -- violate admin_action_approvals.requester_user_id NOT NULL (0081) AND
  -- would silently bypass two-person approval (NULL != actor is vacuous).
  -- The system-refund approval policy is undecided (D-7). Refuse here so the
  -- refund stays `pending` and finance intervenes manually. Do NOT invent a
  -- sentinel user or weaken the NOT NULL constraint.
  -- =====================================================================
  if v_refund.requested_by is null then
    raise exception 'Cannot approve a system-generated refund (requested_by is NULL). System-refund approval policy is undecided (D-7); intervene manually.'
      using errcode = 'P0003';
  end if;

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

  -- =====================================================================
  -- B-0.1: record the two-person approval with the CORRECT schema.
  --   category           = 'refund_approval'  (was 'refund_approve' — not a valid enum value)
  --   request_reason     = p_reason           (NOT NULL column; was omitted)
  --   request_payload    = {amount_kobo, booking_id}  (context for the maker's request)
  --   approver_user_id   = v_actor            (the checker)
  --   decided_at         = now()
  --   decision           = 'approved'
  --   decision_reason    = p_reason           (was 'reason' — column does not exist)
  --   correlation_id     = p_correlation_id   (was omitted)
  -- The `on conflict do nothing` from 0130 is removed: there is no unique
  -- constraint on (resource_type, resource_id) to conflict on, so it was a
  -- no-op. The `status <> 'pending'` check above already prevents double-
  -- approval; a second approve call raises 'Refund is not pending'.
  -- requester_user_id is guaranteed non-NULL here by the B-0.2 guard above.
  -- =====================================================================
  insert into public.admin_action_approvals (
    category, resource_type, resource_id, requester_user_id, request_reason,
    request_payload, approver_user_id, decided_at, decision, decision_reason,
    correlation_id
  )
  values (
    'refund_approval'::public.admin_action_category,
    'refund',
    p_refund_id,
    v_refund.requested_by,
    p_reason,
    jsonb_build_object('amount_kobo', v_refund.amount_kobo, 'booking_id', v_refund.booking_id),
    v_actor,
    now(),
    'approved',
    p_reason,
    p_correlation_id
  );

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
revoke execute on function public.approve_refund_request(uuid, text, text, uuid) from anon, public;

comment on function public.approve_refund_request(uuid, text, text, uuid) is
  'Migration 0132 (B-0.1 + B-0.2): corrects the admin_action_approvals INSERT to use the real schema (category=refund_approval, request_reason, decision_reason, request_payload, correlation_id) and adds a fail-closed guard refusing to approve a system-generated refund (requested_by IS NULL) pending the D-7 product decision. Preserves the FZ-3 cumulative-cap guard from 0127 and the two-person separation (approver != requester, DB-enforced).';

-- ---------------------------------------------------------------------------
-- 2. Re-create approve_payout_request with the corrected
--    admin_action_approvals INSERT. (No fail-closed guard needed: payouts
--    always have a non-NULL request_user_id.)
-- ---------------------------------------------------------------------------
-- The function body is the 0130 version with ONE change: the
-- admin_action_approvals INSERT uses the real columns + enum value
-- `payout_approval`. approve_payout_request has no p_reason parameter (its
-- signature is (p_payout_id, p_user_agent, p_correlation_id)), so the
-- request_reason / decision_reason are a descriptive system string — the
-- same string 0130 used as `reason`, now written to the correct columns.
-- Everything else (permission check, self-approval block, payout UPDATE,
-- audit row, grant) is preserved verbatim from 0130.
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
  v_reason  text := 'Payout approved via approve_payout_request RPC';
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

  -- =====================================================================
  -- B-0.1: record the two-person approval with the CORRECT schema.
  --   category           = 'payout_approval'  (was 'payout_approve' — not a valid enum value)
  --   request_reason     = v_reason           (NOT NULL column; was omitted)
  --   request_payload    = {amount_kobo}      (context for the maker's request)
  --   approver_user_id   = v_actor            (the checker)
  --   decided_at         = now()
  --   decision           = 'approved'
  --   decision_reason    = v_reason           (was 'reason' — column does not exist)
  --   correlation_id     = p_correlation_id   (was omitted)
  -- The `on conflict do nothing` from 0130 is removed (no unique constraint
  -- to conflict on; the `status <> 'pending'` check prevents double-approval).
  -- request_user_id is NOT NULL on payout_requests, so requester_user_id is
  -- always populated here.
  -- =====================================================================
  insert into public.admin_action_approvals (
    category, resource_type, resource_id, requester_user_id, request_reason,
    request_payload, approver_user_id, decided_at, decision, decision_reason,
    correlation_id
  )
  values (
    'payout_approval'::public.admin_action_category,
    'payout_request',
    p_payout_id,
    v_payout.request_user_id,
    v_reason,
    jsonb_build_object('amount_kobo', v_payout.amount_kobo, 'currency', v_payout.currency),
    v_actor,
    now(),
    'approved',
    v_reason,
    p_correlation_id
  );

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
revoke execute on function public.approve_payout_request(uuid, text, uuid) from anon, public;

comment on function public.approve_payout_request(uuid, text, uuid) is
  'Migration 0132 (B-0.1): corrects the admin_action_approvals INSERT to use the real schema (category=payout_approval, request_reason, decision_reason, request_payload, correlation_id). Preserves the two-person separation (approver != requester, DB-enforced). No behavior change to the payout approval flow itself.';
