-- ============================================================================
-- Phase 2 / Migration 0133 — B-1: refund approval-at-execution integrity
-- ============================================================================
-- Purpose:
--   Closes the FZ-7 (Layer 2) + FZ-5 + concurrency gaps left open after the
--   accepted B-0 commit (0132). B-0 corrected the admin_action_approvals
--   INSERT and made system-generated refunds fail-closed at *approval* time.
--   B-1 enforces the two-person approval at *execution* time, makes approval
--   consumption single-use, and stops reauthorize_refund from erasing prior
--   approval identity.
--
-- Scope (strictly additive + forward-only; no applied migration is edited):
--   1. Add four columns to public.refunds:
--        consumed_approval_id  uuid   — the admin_action_approvals row that
--                                       authorized this execution (single-use)
--        consumed_at           timestamptz — when execution consumed it
--        prior_approved_by     uuid   — prior approver, captured on reauth
--        prior_approved_at     timestamptz — prior approval time
--        prior_decision_reason text   — prior approval reason
--        prior_consumed_approval_id uuid — prior consumed approval (full cycle)
--      Plus a partial unique index on consumed_approval_id so a single
--      approval row can authorize at most ONE execution.
--
--   2. Re-create public.execute_refund (same signature) to, inside its single
--      SECURITY DEFINER transaction and under the existing FOR UPDATE row
--      lock on the refund:
--        (a) assert status = 'approved';
--        (b) atomically SELECT a matching, unconsumed admin_action_approvals
--            row (correct category + resource identity + approved decision +
--            approver set + maker-checker already DB-enforced at INSERT);
--        (c) stamp consumed_approval_id + consumed_at on the refund in the
--            SAME UPDATE that flips status approved → processing.
--      The refunds_active_execution_idx partial unique index (0127) remains
--      the backstop against double-execution; the consumed_approval_id
--      partial unique index is the new backstop against double-consume.
--
--   3. Re-create public.reauthorize_refund (same signature) to CAPTURE the
--      current approved_by/approved_at/decision_reason/consumed_approval_id
--      into the prior_* columns BEFORE NULLing them, and to extend the
--      refund.reauthorized audit row with the prior approval identity. The
--      admin_action_approvals row is NEVER touched (it is immutable per the
--      0081 admin_action_approvals_no_mutate_decided trigger).
--
-- D-7 / D-8 status (carried from the approved design, unchanged by B-1):
--   * System-generated refunds (requested_by IS NULL) remain fail-closed:
--     B-0.2 made approve_refund_request refuse them, so no refund_approval
--     row can ever exist for them, so execute_refund's Layer 2 check raises.
--     D-7 (a/b/c) is still an open product decision; B-1 does NOT relax it.
--   * D-8 (must executor differ from approver?) is still open; B-1 does not
--     add an executor≠approver rule.
--
-- This migration does NOT:
--   * alter the refunds.status CHECK (0127 already includes processing/failed),
--   * change execute_refund / reauthorize_refund signatures (route + cron
--     callers are unaffected),
--   * touch the admin_action_approvals table or its triggers,
--   * apply any data backfill (the new columns start NULL for all rows),
--   * perform any Paystack/provider call or money movement.
-- ============================================================================
-- Rollback: see 0133_rollback.sql (DROP columns + restore 0127 function bodies).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. New columns on public.refunds
-- ---------------------------------------------------------------------------
-- consumed_approval_id: the single admin_action_approvals row that
--   authorized THIS execution. Set atomically by execute_refund. NULL means
--   "not yet executed". A given approval row may be consumed by at most one
--   refund execution (enforced by refunds_consumed_approval_unique_idx below)
--   — this is what makes approval consumption single-use even if the approval
--   row itself is immutable (cannot be UPDATEd to "consumed").
alter table public.refunds
  add column if not exists consumed_approval_id uuid
    references public.admin_action_approvals(id) on delete set null;

alter table public.refunds
  add column if not exists consumed_at timestamptz;

-- prior_* columns: populated ONLY by reauthorize_refund, capturing the
-- approval identity of the immediately-preceding cycle before it is cleared
-- for re-approval. They are a convenience denormalization; the canonical
-- multi-approval history lives in the immutable admin_action_approvals table.
alter table public.refunds
  add column if not exists prior_approved_by uuid references public.profiles(id) on delete set null;

alter table public.refunds
  add column if not exists prior_approved_at timestamptz;

alter table public.refunds
  add column if not exists prior_decision_reason text;

alter table public.refunds
  add column if not exists prior_consumed_approval_id uuid
    references public.admin_action_approvals(id) on delete set null;

comment on column public.refunds.consumed_approval_id is
  'Migration 0133 (B-1): the admin_action_approvals row that authorized this execution. Single-use (enforced by refunds_consumed_approval_unique_idx). NULL = not yet executed.';
comment on column public.refunds.consumed_at is
  'Migration 0133 (B-1): when execute_refund consumed the approval row (atomic with approved→processing).';
comment on column public.refunds.prior_approved_by is
  'Migration 0133 (B-1): approver of the immediately-preceding approval cycle, captured by reauthorize_refund before clearing.';
comment on column public.refunds.prior_approved_at is
  'Migration 0133 (B-1): approval time of the immediately-preceding cycle.';
comment on column public.refunds.prior_decision_reason is
  'Migration 0133 (B-1): approval reason of the immediately-preceding cycle.';
comment on column public.refunds.prior_consumed_approval_id is
  'Migration 0133 (B-1): the approval row consumed by the immediately-preceding execution cycle.';

-- ---------------------------------------------------------------------------
-- 2. Single-use consumption constraint
-- ---------------------------------------------------------------------------
-- A given admin_action_approvals row may be the consumed_approval_id of at
-- most ONE refund. This is the DB-level guarantee that an approval cannot be
-- consumed twice, independent of application logic. Partial (only non-NULL
-- consumed_approval_id rows are indexed) so unconsumed refunds don't collide.
create unique index if not exists refunds_consumed_approval_unique_idx
  on public.refunds (consumed_approval_id)
  where consumed_approval_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Re-create execute_refund — add Layer 2 approval-at-execution check
-- ---------------------------------------------------------------------------
-- Signature is UNCHANGED: execute_refund(p_refund_id uuid, p_idempotency_key text).
-- The admin route and the cron worker call it identically.
--
-- Atomicity + concurrency model:
--   * The function is SECURITY DEFINER and runs in a single transaction.
--   * `select ... for update` on the refund takes a row-level lock, so two
--     concurrent execute_refund calls for the SAME refund serialize: the
--     second sees status='processing' (or 'processed') and raises.
--   * The approval lookup + the status flip + the consumption stamp happen
--     in ONE UPDATE statement, so there is no window where the approval is
--     "checked but not consumed".
--   * refunds_active_execution_idx (0127, unique on id where status='processing')
--     is the backstop: even a path that bypassed the FOR UPDATE lock could
--     not create two processing rows.
--   * refunds_consumed_approval_unique_idx (above) is the backstop: even a
--     path that bypassed the row lock could not consume the same approval
--     twice (raises unique_violation).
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
  v_approval          public.admin_action_approvals;
begin
  v_actor := public.self_profile_id();
  -- service_role (cron) path: v_actor is null — allowed. The cron executes
  -- refunds that a human finance admin already approved; the approval row's
  -- approver_user_id is the human, satisfying two-person separation.
  if v_actor is not null then
    if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
    if not public.has_permission(v_actor, 'finance.refunds.approve') then
      raise exception 'Missing permission: finance.refunds.approve';
    end if;
  end if;

  -- Row-level lock serializes concurrent execute_refund for the same refund.
  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.status <> 'approved' then
    raise exception 'Refund is not approved (status: %)', v_refund.status;
  end if;

  -- =====================================================================
  -- B-1 Layer 2: verify a recorded two-person approval exists for THIS
  -- exact refund, with the correct category + resource identity, an
  -- approved decision, and a real approver. Maker-checker separation
  -- (approver <> requester) is already DB-enforced by the
  -- admin_action_approvals_approver_not_requester_check constraint at
  -- INSERT time (0081), so we do not re-check it here — but we DO require
  -- approver_user_id IS NOT NULL, which also rules out pending rows.
  --
  -- "Has not already been consumed or invalidated":
  --   * consumed  — the refund's own consumed_approval_id is already set
  --                 (a previous execution consumed an approval). We reject
  --                 by requiring the approval we pick to be unconsumed BY
  --                 ANY refund (left join ... where r2.id is null).
  --   * invalidated — a withdrawn/rejected decision is excluded by
  --                 decision = 'approved'. (Decided rows are immutable, so
  --                 an approved row cannot later become withdrawn.)
  -- =====================================================================
  select a.* into v_approval
  from public.admin_action_approvals a
  left join public.refunds r2
    on r2.consumed_approval_id = a.id
  where a.category     = 'refund_approval'::public.admin_action_category
    and a.resource_type = 'refund'
    and a.resource_id   = p_refund_id
    and a.decision      = 'approved'
    and a.approver_user_id is not null
    and r2.id is null                       -- not consumed by any refund
  order by a.decided_at desc
  limit 1
  for update of a;                          -- lock the approval row too

  if not found then
    raise exception
      'No unconsumed recorded two-person approval for refund %',
      p_refund_id
      using errcode = 'P0003';
  end if;

  -- Resolve the originating successful payment_attempt for this booking.
  select * into v_payment
  from public.payment_attempts
  where booking_id = v_refund.booking_id
    and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found for booking'; end if;

  -- Resolve the ledger transaction_id from the allocation.
  select * into v_allocation
  from public.booking_financial_allocations
  where booking_id = v_refund.booking_id
  limit 1;
  if not found then
    raise exception 'No financial allocation found for booking (ledger not posted)';
  end if;

  -- Transition approved → processing AND stamp the consumed approval in the
  -- SAME UPDATE. This is the atomic "verify + transition + consume" step.
  -- If a concurrent transaction had already consumed this approval, the
  -- refunds_consumed_approval_unique_idx raises unique_violation here.
  update public.refunds
  set status = 'processing',
      originating_payment_attempt_id = v_payment.id,
      originating_transaction_id = v_allocation.transaction_id,
      executed_by = v_actor,
      executed_at = now(),
      idempotency_key = coalesce(p_idempotency_key, 'exec-' || p_refund_id::text),
      consumed_approval_id = v_approval.id,
      consumed_at = now(),
      updated_at = now()
  where id = p_refund_id
    and status = 'approved';                -- guard against TOCTOU under lock

  if not found then
    -- Lost the race: another transaction flipped status out of 'approved'
    -- between our SELECT FOR UPDATE and this UPDATE.
    raise exception 'Refund % is no longer approved (concurrent transition)', p_refund_id;
  end if;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.executed', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object(
      'originating_payment_attempt_id', v_payment.id,
      'originating_transaction_id', v_allocation.transaction_id,
      'amount_kobo', v_refund.amount_kobo,
      'idempotency_key', coalesce(p_idempotency_key, 'exec-' || p_refund_id::text),
      'consumed_approval_id', v_approval.id,
      'consumed_approver_user_id', v_approval.approver_user_id,
      'two_person_approval_verified_at_execution', true
    )
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.execute_refund(uuid, text) from anon, public;
grant execute on function public.execute_refund(uuid, text) to authenticated, service_role;

comment on function public.execute_refund(uuid, text) is
  'Migration 0133 (B-1): approved → processing. ATOMICALLY verifies an unconsumed recorded two-person approval (admin_action_approvals row: category=refund_approval, resource_type=refund, resource_id=this refund, decision=approved, approver set, not consumed by any refund) and stamps consumed_approval_id+consumed_at in the same UPDATE as the status flip. Single-use consumption enforced by refunds_consumed_approval_unique_idx. System-generated refunds (requested_by IS NULL) cannot have an approval row (B-0.2), so they fail-closed here too. D-7/D-8 remain open.';

-- ---------------------------------------------------------------------------
-- 4. Re-create reauthorize_refund — preserve prior approval identity
-- ---------------------------------------------------------------------------
-- Signature UNCHANGED: reauthorize_refund(p_refund_id uuid).
--
-- Change vs 0127: BEFORE clearing approved_by/approved_at/decision_reason,
-- capture them (plus the consumed_approval_id from the failed execution
-- cycle) into the prior_* columns, so the refund row stays self-describing
-- of its immediately-preceding approval. The canonical, immutable, multi-
-- cycle history remains in admin_action_approvals (untouched here). The
-- refund.reauthorized audit row is extended to carry the prior approval
-- identity for the audit trail.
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
  -- Only a refund that FAILED execution can be reauthorized (0127 invariant,
  -- unchanged). A terminal 'processed' refund cannot be pushed back to
  -- 'pending' / 'processing' — B-1 does not relax this.
  if v_refund.status <> 'failed' then
    raise exception 'Refund is not failed (status: %)', v_refund.status;
  end if;

  -- Capture the immediately-preceding approval identity BEFORE clearing.
  -- prior_* always reflects the most recent prior cycle (D-12: overwrite, not
  -- chain — the full chain lives in immutable admin_action_approvals).
  update public.refunds
  set status = 'pending',
      originating_payment_attempt_id = null,
      originating_transaction_id = null,
      executed_by = null,
      executed_at = null,
      failure_reason = null,
      idempotency_key = null,
      -- preserve the prior approval identity (FZ-5 fix):
      prior_approved_by = v_refund.approved_by,
      prior_approved_at = v_refund.approved_at,
      prior_decision_reason = v_refund.decision_reason,
      prior_consumed_approval_id = v_refund.consumed_approval_id,
      -- clear the current cycle so it returns to a clean pending state:
      approved_by = null,
      approved_at = null,
      decision_reason = null,
      consumed_approval_id = null,
      consumed_at = null,
      updated_at = now()
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.reauthorized', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object(
      'amount_kobo', v_refund.amount_kobo,
      'prior_approved_by', v_refund.approved_by,
      'prior_approved_at', v_refund.approved_at,
      'prior_decision_reason', v_refund.decision_reason,
      'prior_consumed_approval_id', v_refund.consumed_approval_id
    )
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.reauthorize_refund(uuid) from anon, public;
grant execute on function public.reauthorize_refund(uuid) to authenticated, service_role;

comment on function public.reauthorize_refund(uuid) is
  'Migration 0133 (B-1): failed → pending for re-approval. Preserves the immediately-preceding approval identity in prior_approved_by/prior_approved_at/prior_decision_reason/prior_consumed_approval_id before clearing the current cycle (FZ-5 fix). Only failed refunds can be reauthorized (terminal processed refunds cannot revert). The immutable admin_action_approvals row is never touched. D-12 (overwrite vs chain) keeps the minimal most-recent-prior design; full chain remains in admin_action_approvals.';
