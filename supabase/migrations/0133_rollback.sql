-- ============================================================================
-- Rollback for migration 0133 (B-1: refund approval-at-execution integrity)
-- ============================================================================
-- This rollback is a SAFETY ARTIFACT, not applied automatically. Supabase
-- migrations are forward-only in practice; this exists so a Chief Engineer
-- can manually reverse 0133 on a disposable/fork database if a defect is
-- found before it reaches PROD. It restores the 0127 function bodies exactly
-- and drops the columns 0133 added.
--
-- Applying this rollback loses the B-1 guarantees (approval-at-execution,
-- single-use consumption, prior-approval preservation). Do NOT apply it on a
-- database where any refund has a non-NULL consumed_approval_id — those
-- refunds would lose their execution-provenance link.
-- ============================================================================

-- 1. Restore the 0127 execute_refund body (no Layer 2 approval check, no
--    consumption stamp). Signature unchanged.
create or replace function public.execute_refund(
  p_refund_id uuid,
  p_idempotency_key text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor             uuid;
  v_refund            public.refunds;
  v_payment           public.payment_attempts;
  v_allocation        public.booking_financial_allocations;
begin
  v_actor := public.self_profile_id();
  if v_actor is not null then
    if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
    if not public.has_permission(v_actor, 'finance.refunds.approve') then
      raise exception 'Missing permission: finance.refunds.approve';
    end if;
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.status <> 'approved' then
    raise exception 'Refund is not approved (status: %)', v_refund.status;
  end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = v_refund.booking_id
    and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found for booking'; end if;

  select * into v_allocation
  from public.booking_financial_allocations
  where booking_id = v_refund.booking_id
  limit 1;
  if not found then
    raise exception 'No financial allocation found for booking (ledger not posted)';
  end if;

  update public.refunds
  set status = 'processing',
      originating_payment_attempt_id = v_payment.id,
      originating_transaction_id = v_allocation.transaction_id,
      executed_by = v_actor,
      executed_at = now(),
      idempotency_key = coalesce(p_idempotency_key, 'exec-' || p_refund_id::text),
      updated_at = now()
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.executed', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object(
      'originating_payment_attempt_id', v_payment.id,
      'originating_transaction_id', v_allocation.transaction_id,
      'amount_kobo', v_refund.amount_kobo,
      'idempotency_key', coalesce(p_idempotency_key, 'exec-' || p_refund_id::text)
    )
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.execute_refund(uuid, text) from anon, public;
grant execute on function public.execute_refund(uuid, text) to authenticated, service_role;

-- 2. Restore the 0127 reauthorize_refund body (erases prior approval — the
--    FZ-5 defect, restored only for rollback).
create or replace function public.reauthorize_refund(
  p_refund_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor  uuid;
  v_refund public.refunds;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.refunds.approve') then
    raise exception 'Missing permission: finance.refunds.approve';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.status <> 'failed' then
    raise exception 'Refund is not failed (status: %)', v_refund.status;
  end if;

  update public.refunds
  set status = 'pending',
      originating_payment_attempt_id = null,
      originating_transaction_id = null,
      executed_by = null,
      executed_at = null,
      failure_reason = null,
      idempotency_key = null,
      approved_by = null,
      approved_at = null,
      decision_reason = null,
      updated_at = now()
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.reauthorized', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object('amount_kobo', v_refund.amount_kobo)
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.reauthorize_refund(uuid) from anon, public;
grant execute on function public.reauthorize_refund(uuid) to authenticated, service_role;

-- 3. Drop the consumption unique index + the B-1 columns.
drop index if exists public.refunds_consumed_approval_unique_idx;

alter table public.refunds drop column if exists consumed_approval_id;
alter table public.refunds drop column if exists consumed_at;
alter table public.refunds drop column if exists prior_approved_by;
alter table public.refunds drop column if exists prior_approved_at;
alter table public.refunds drop column if exists prior_decision_reason;
alter table public.refunds drop column if exists prior_consumed_approval_id;
