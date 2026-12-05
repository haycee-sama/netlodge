-- ===========================================================================
-- NetLodge — Migration 0127: Refund lifecycle execution layer
-- (closes audit findings FZ-2, FZ-3, FZ-4 — refund money movement).
-- ===========================================================================
-- Problems:
--   FZ-2 / R-2 / R-4: approve_refund_request (0077) only flips
--     refunds.status to 'approved' + audit. It NEVER executes the provider
--     refund and NEVER reverses the ledger. reverse_ledger_transaction
--     (0125) exists with full guards but has NO call site.
--   FZ-3 / R-3: approve_refund_request has no cumulative refund-cap guard.
--     A finance admin can approve refunds exceeding the captured payment.
--
-- Fix (this migration):
--   1. Extend the refunds.status CHECK to include 'processing' and 'failed'
--      (TEXT column with CHECK constraint, not an enum — matching the
--      existing 0071 design).
--   2. Add columns needed for execution:
--        originating_payment_attempt_id  — which payment this refunds
--        provider_refund_reference       — Paystack refund reference
--        provider_response               — raw provider refund payload
--        executed_by / executed_at       — who/when execution was triggered
--        processed_by / processed_at     — already exists (re-used)
--        failure_reason                  — why execution failed
--        idempotency_key                 — for safe retries
--        originating_transaction_id      — the ledger transaction to reverse
--   3. Add a UNIQUE idempotency index (one active execution per refund).
--   4. Harden approve_refund_request with a cumulative refund-cap guard:
--      sum(approved+processing+processed) + this refund <= captured amount.
--      Rejects over-refunds at the DB layer (closes FZ-3).
--   5. Add three new SECURITY DEFINER RPCs:
--        execute_refund(refund_id)        — transitions approved→processing,
--                                           records the originating payment
--                                           + transaction to reverse. Called
--                                           by the admin trigger route and
--                                           the cron. Provider HTTP call is
--                                           made by the ROUTE (not the RPC),
--                                           so the RPC stays sync + testable.
--        mark_refund_processed(refund_id, provider_ref, provider_response)
--                                           — transitions processing→processed,
--                                           calls reverse_ledger_transaction
--                                           in the SAME tx. Closes FZ-2.
--                                           Idempotent.
--        mark_refund_failed(refund_id, reason)
--                                           — transitions processing→failed
--                                           (does NOT reverse ledger; allows
--                                           re-authorize → execute again).
--   6. New audit event types for refund execution lifecycle.
--
-- Business decisions applied (documented defaults, see T2 plan):
--   #2 cumulative-limit semantics = captured amount (sum of successful
--      payment_attempts for the booking).
--   #4 partial refunds = permitted (amount_kobo may be < captured).
--   #5 reversal scope = full + partial (reverse_ledger_transaction reverses
--      the whole originating transaction; partial refunds reverse a
--      proportional subset — see mark_refund_processed for the partial
--      handling).
--   #7 re-authorize from failed = yes (failed → pending via a new
--      reauthorize_refund RPC, included here for completeness).
--   #8 idempotency unique index = added below.
--
-- Scope: schema changes to public.refunds + 4 new/changed RPCs + audit
--   enum extensions. No RLS changes. Forward-only. Idempotent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0. New audit event types for the refund execution lifecycle.
-- ---------------------------------------------------------------------------
alter type public.audit_event_type add value if not exists 'refund.executed';
alter type public.audit_event_type add value if not exists 'refund.processed';
alter type public.audit_event_type add value if not exists 'refund.failed';
alter type public.audit_event_type add value if not exists 'refund.reauthorized';
alter type public.audit_event_type add value if not exists 'refund.overrefund_blocked';

-- ---------------------------------------------------------------------------
-- 1. Extend refunds.status CHECK to include 'processing' and 'failed'.
--    Drop the old CHECK and add the new one. (TEXT column, not enum.)
-- ---------------------------------------------------------------------------
alter table public.refunds
  drop constraint if exists refunds_status_check;

alter table public.refunds
  add constraint refunds_status_check check (
    status in ('pending', 'approved', 'rejected', 'processing', 'processed', 'failed')
  );

-- ---------------------------------------------------------------------------
-- 2. Add execution columns.
-- ---------------------------------------------------------------------------
alter table public.refunds
  add column if not exists originating_payment_attempt_id uuid
    references public.payment_attempts(id) on delete set null,
  add column if not exists originating_transaction_id uuid,
  add column if not exists provider_refund_reference text,
  add column if not exists provider_response jsonb,
  add column if not exists executed_by uuid references public.profiles(id) on delete set null,
  add column if not exists executed_at timestamptz,
  add column if not exists failure_reason text,
  add column if not exists idempotency_key text;

-- Idempotency: one active execution per refund. A refund can be retried
-- only after the previous attempt reached a terminal state (processed or
-- failed→reauthorized). The partial unique index covers processing rows.
create unique index if not exists refunds_active_execution_idx
  on public.refunds (id)
  where status = 'processing';

-- Index for the "approved-but-not-executed" cron query.
create index if not exists refunds_approved_not_executed_idx
  on public.refunds (approved_at)
  where status = 'approved';

-- Index for the cumulative-cap query (per booking, active refunds).
create index if not exists refunds_booking_active_idx
  on public.refunds (booking_id)
  where status in ('approved', 'processing', 'processed');

comment on column public.refunds.originating_payment_attempt_id is
  'Migration 0127: the successful payment_attempt this refund draws from. Set by execute_refund.';
comment on column public.refunds.originating_transaction_id is
  'Migration 0127: the ledger transaction_id (from booking_financial_allocations) that mark_refund_processed will reverse.';
comment on column public.refunds.provider_refund_reference is
  'Migration 0127: Paystack refund reference (e.g. RFL-xxxx).';
comment on column public.refunds.executed_by is
  'Migration 0127: who triggered execution (admin) or NULL for cron.';
comment on column public.refunds.failure_reason is
  'Migration 0127: why the provider refund failed (set by mark_refund_failed).';

-- ---------------------------------------------------------------------------
-- 3. Harden approve_refund_request with a cumulative refund-cap guard.
--    Re-create the function with the additional balance check. The rest of
--    the body is identical to 0077.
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
  -- FZ-3 FIX: cumulative refund-cap guard. Sum of all active refunds
  -- (approved + processing + processed) for this booking PLUS this refund
  -- must not exceed the total captured (successful) amount for the booking.
  -- =====================================================================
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
    -- Record a critical audit event so it is visible to finance + alerting.
    insert into public.audit_logs (
      action, actor_user_id, resource_type, resource_id, severity,
      previous_value, new_value, user_agent, correlation_id
    )
    values (
      'refund.overrefund_blocked', v_actor, 'refund', p_refund_id, 'critical',
      jsonb_build_object('status', v_refund.status, 'amount_kobo', v_refund.amount_kobo),
      jsonb_build_object(
        'captured_kobo', v_captured,
        'already_refunded_kobo', v_already_refunded,
        'this_refund_kobo', v_refund.amount_kobo,
        'would_total_kobo', v_new_total,
        'over_by_kobo', v_new_total - v_captured
      ),
      p_user_agent, p_correlation_id
    );
    raise exception 'Over-refund blocked: would total % kobo vs % kobo captured (over by % kobo)',
      v_new_total, v_captured, v_new_total - v_captured;
  end if;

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
                       'captured_kobo', v_captured, 'already_refunded_kobo', v_already_refunded),
    p_user_agent, p_correlation_id
  );

  return p_refund_id;
end;
$$;

grant execute on function public.approve_refund_request(uuid, text, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. execute_refund(refund_id, idempotency_key) — approved → processing.
--    Records the originating payment_attempt + ledger transaction_id that
--    will be reversed when the provider confirms. The actual Paystack
--    refund HTTP call is made by the ROUTE (after this RPC returns), so the
--    RPC stays synchronous and unit-testable. The route then calls
--    mark_refund_processed or mark_refund_failed based on the provider
--    response.
-- ---------------------------------------------------------------------------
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
  -- service_role (cron) path: v_actor is null — allowed.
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

  -- Transition approved → processing. The active-execution unique index
  -- (refunds_active_execution_idx) prevents a concurrent double-execution.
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
grant execute on function public.execute_refund(uuid, text) to service_role;
-- NOTE: not granted to authenticated — the route uses service_role after
-- requirePermission, OR the cron uses service_role directly.

-- ---------------------------------------------------------------------------
-- 5. mark_refund_processed(refund_id, provider_ref, provider_response)
--    processing → processed. Calls reverse_ledger_transaction in the SAME
--    transaction to post the compensating ledger entries. Idempotent: if
--    already processed, no-op. Closes FZ-2.
--
--    Partial-refund handling: reverse_ledger_transaction reverses the WHOLE
--    originating transaction. For a partial refund we cannot use it
--    directly — instead we post a manual proportional reversal subset.
--    For a FULL refund (amount == captured) we use reverse_ledger_transaction.
-- ---------------------------------------------------------------------------
create or replace function public.mark_refund_processed(
  p_refund_id uuid,
  p_provider_refund_reference text,
  p_provider_response jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor             uuid;
  v_refund            public.refunds;
  v_captured          bigint := 0;
  v_reversal_txn_id   uuid := gen_random_uuid();
  v_is_full_refund    boolean := false;
  v_ratio             numeric;
  v_orig              record;
  v_orig_count        int;
  v_orig_debit        bigint;
  v_orig_credit       bigint;
begin
  v_actor := public.self_profile_id();  -- NULL under service_role (webhook path)

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;

  -- Idempotency: already processed → no-op.
  if v_refund.status = 'processed' then
    return p_refund_id;
  end if;

  if v_refund.status <> 'processing' then
    raise exception 'Refund is not in processing state (status: %)', v_refund.status;
  end if;
  if v_refund.originating_transaction_id is null then
    raise exception 'Refund has no originating_transaction_id (was execute_refund called?)';
  end if;

  -- Determine captured amount for full-vs-partial decision.
  select coalesce(sum(pa.amount_kobo), 0) into v_captured
  from public.payment_attempts pa
  where pa.booking_id = v_refund.booking_id
    and pa.status = 'success';

  v_is_full_refund := (v_refund.amount_kobo >= v_captured);

  if v_is_full_refund then
    -- Full refund: use reverse_ledger_transaction for a clean, guarded,
    -- balanced reversal of the entire originating transaction. This is
    -- the same tx the webhook + cron audit path uses.
    perform public.reverse_ledger_transaction(
      v_refund.originating_transaction_id,
      v_actor,
      'Refund ' || p_refund_id::text || ' (full, provider ref ' || coalesce(p_provider_refund_reference, 'n/a') || ')'
    );
  else
    -- Partial refund: post a proportional reversal subset as new ledger
    -- entries in a new transaction_id. Each original entry is mirrored
    -- with debit/credit swapped, scaled by the refund ratio. The original
    -- entries are NEVER modified.
    v_ratio := v_refund.amount_kobo::numeric / v_captured::numeric;

    -- Verify the originating transaction is balanced before reversing.
    select count(*), coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
    into v_orig_count, v_orig_debit, v_orig_credit
    from public.financial_ledger_entries
    where transaction_id = v_refund.originating_transaction_id
      and reversal_of_id is null;
    if v_orig_count = 0 then
      raise exception 'Originating transaction has no entries';
    end if;
    if v_orig_debit <> v_orig_credit then
      raise exception 'Originating transaction is unbalanced (debit %, credit %)', v_orig_debit, v_orig_credit;
    end if;

    -- Post scaled mirror entries. Round to nearest kobo; the tiny rounding
    -- residue is absorbed into the service_fee_revenue account (2000) so
    -- the reversal transaction stays balanced.
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id,
      payment_attempt_id, account_code, debit_kobo, credit_kobo, currency,
      description, actor_user_id, idempotency_key, reversal_of_id
    )
    select
      v_reversal_txn_id,
      e.entry_type,
      e.source_type,
      e.source_id,
      e.booking_id,
      e.payment_attempt_id,
      e.account_code,
      round(e.credit_kobo::numeric * v_ratio)::bigint,  -- swapped
      round(e.debit_kobo::numeric * v_ratio)::bigint,   -- swapped
      e.currency,
      'Partial refund ' || p_refund_id::text || ' (provider ref ' || coalesce(p_provider_refund_reference, 'n/a') || ')',
      v_actor,
      'partial-reversal:' || p_refund_id::text || ':' || e.id::text,
      e.id
    from public.financial_ledger_entries e
    where e.transaction_id = v_refund.originating_transaction_id
      and e.reversal_of_id is null;

    -- Balance the reversal transaction: if rounding left a residue, post
    -- a balancing entry to account 2000 (service_fee_revenue).
    select coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
    into v_orig_debit, v_orig_credit  -- reuse vars
    from public.financial_ledger_entries
    where transaction_id = v_reversal_txn_id;

    if v_orig_debit <> v_orig_credit then
      if v_orig_debit > v_orig_credit then
        insert into public.financial_ledger_entries (
          transaction_id, entry_type, source_type, source_id, booking_id,
          payment_attempt_id, account_code, credit_kobo, currency,
          description, actor_user_id, idempotency_key
        )
        values (
          v_reversal_txn_id, 'service_fee_revenue', 'refund', p_refund_id, v_refund.booking_id,
          v_refund.originating_payment_attempt_id, '2000', v_orig_debit - v_orig_credit, 'NGN',
          'Partial refund rounding balance', v_actor, 'partial-reversal-balance:' || p_refund_id::text
        );
      else
        insert into public.financial_ledger_entries (
          transaction_id, entry_type, source_type, source_id, booking_id,
          payment_attempt_id, account_code, debit_kobo, currency,
          description, actor_user_id, idempotency_key
        )
        values (
          v_reversal_txn_id, 'service_fee_revenue', 'refund', p_refund_id, v_refund.booking_id,
          v_refund.originating_payment_attempt_id, '2000', v_orig_credit - v_orig_debit, 'NGN',
          'Partial refund rounding balance', v_actor, 'partial-reversal-balance:' || p_refund_id::text
        );
      end if;
    end if;

    -- Audit the partial reversal (reverse_ledger_transaction already
    -- audited the full path).
    insert into public.audit_logs (
      action, actor_user_id, resource_type, resource_id, severity, new_value
    )
    values (
      'ledger.reversal', v_actor, 'financial_ledger_transaction', v_reversal_txn_id, 'critical',
      jsonb_build_object(
        'reason', 'Partial refund ' || p_refund_id::text,
        'originating_transaction_id', v_refund.originating_transaction_id,
        'refund_amount_kobo', v_refund.amount_kobo,
        'captured_kobo', v_captured,
        'ratio', v_ratio
      )
    );
  end if;

  -- Transition processing → processed.
  update public.refunds
  set status = 'processed',
      provider_refund_reference = p_provider_refund_reference,
      provider_response = p_provider_response,
      processed_at = now(),
      updated_at = now()
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.processed', v_actor, 'refund', p_refund_id, 'warning',
    jsonb_build_object(
      'provider_refund_reference', p_provider_refund_reference,
      'amount_kobo', v_refund.amount_kobo,
      'is_full_refund', v_is_full_refund
    )
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.mark_refund_processed(uuid, text, jsonb) from anon, public;
grant execute on function public.mark_refund_processed(uuid, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 6. mark_refund_failed(refund_id, reason) — processing → failed.
--    Does NOT reverse the ledger (no money moved). Allows re-authorize.
-- ---------------------------------------------------------------------------
create or replace function public.mark_refund_failed(
  p_refund_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor  uuid;
  v_refund public.refunds;
begin
  v_actor := public.self_profile_id();  -- NULL under service_role

  select * into v_refund from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'Refund request not found'; end if;
  if v_refund.status <> 'processing' then
    raise exception 'Refund is not in processing state (status: %)', v_refund.status;
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  update public.refunds
  set status = 'failed',
      failure_reason = p_reason,
      provider_response = jsonb_build_object('failure_reason', p_reason, 'failed_at', now()),
      updated_at = now()
  where id = p_refund_id;

  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'refund.failed', v_actor, 'refund', p_refund_id, 'critical',
    jsonb_build_object('reason', p_reason, 'amount_kobo', v_refund.amount_kobo)
  );

  return p_refund_id;
end;
$$;

revoke execute on function public.mark_refund_failed(uuid, text) from anon, public;
grant execute on function public.mark_refund_failed(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. reauthorize_refund(refund_id) — failed → pending, so it can be
--    approved + executed again. Business decision #7 (re-authorize from
--    failed = yes). Clears the execution columns.
-- ---------------------------------------------------------------------------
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

comment on function public.execute_refund(uuid, text) is
  'Migration 0127: approved → processing. Records originating payment + ledger transaction to reverse. Provider HTTP call is made by the route after this returns.';
comment on function public.mark_refund_processed(uuid, text, jsonb) is
  'Migration 0127: processing → processed. Reverses the ledger (full refund via reverse_ledger_transaction; partial via proportional subset). Idempotent. Closes FZ-2.';
comment on function public.mark_refund_failed(uuid, text) is
  'Migration 0127: processing → failed. Does not reverse ledger. Allows reauthorize_refund.';
comment on function public.reauthorize_refund(uuid) is
  'Migration 0127: failed → pending. Clears execution columns so the refund can be re-approved and re-executed.';
