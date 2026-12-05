-- ===========================================================================
-- NetLodge — Migration 0125: Ledger reversal RPC + refund idempotency
-- ===========================================================================
-- Scope A: Creates reverse_ledger_transaction RPC for safe, atomic
--   compensating-entry reversals. The schema already has reversal_of_id
--   (migration 0036) and the no-delete/no-update triggers (migration 0109),
--   but no operational RPC to create reversals.
--
-- Scope B: Adds a unique constraint on refunds to prevent duplicate pending
--   refund requests for the same booking+amount.
--
-- This migration is forward-only and additive. No existing migrations are
-- edited. No RLS policies are changed.
-- ===========================================================================

-- ============================================================================
-- SCOPE A: reverse_ledger_transaction RPC
-- ============================================================================

create or replace function public.reverse_ledger_transaction(
  p_transaction_id uuid,
  p_actor_user_id uuid,
  p_reason text default null
)
returns table (
  original_entry_id uuid,
  reversal_entry_id uuid,
  account_code text,
  original_debit bigint,
  original_credit bigint,
  reversal_debit bigint,
  reversal_credit bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
  v_existing_reversal int;
  v_currency text;
  v_source_type text;
  v_source_id uuid;
  v_booking_id uuid;
  v_payment_attempt_id uuid;
  v_description text;
  v_reversal_id uuid;
begin
  -- 1. Serialize: advisory lock on the transaction to prevent concurrent reversals
  if not pg_try_advisory_xact_lock(hashtext('ledger_txn:' || p_transaction_id::text)) then
    raise exception 'CONCURRENT_REVERSAL' using errcode = '55P03';
  end if;

  -- 2. Validate the original transaction exists and has posted entries
  select count(*), max(currency), max(source_type), max(source_id),
         max(booking_id), max(payment_attempt_id), max(description)
  into v_count, v_currency, v_source_type, v_source_id,
       v_booking_id, v_payment_attempt_id, v_description
  from public.financial_ledger_entries
  where transaction_id = p_transaction_id;

  if v_count = 0 then
    raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- 3. Check no existing reversal exists for this transaction
  select count(*) into v_existing_reversal
  from public.financial_ledger_entries
  where reversal_of_id in (
    select id from public.financial_ledger_entries
    where transaction_id = p_transaction_id
  );

  if v_existing_reversal > 0 then
    raise exception 'ALREADY_REVERSED' using errcode = 'P0003';
  end if;

  -- 4. Create compensating entries: for each original entry, create a mirror
  --    entry with swapped debit/credit, linked via reversal_of_id.
  --    The original entry is NEVER modified or deleted.
  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id,
    payment_attempt_id, account_code, debit_kobo, credit_kobo, currency,
    description, actor_user_id, idempotency_key, reversal_of_id
  )
  select
    p_transaction_id,  -- same transaction_id for audit grouping
    e.entry_type,
    e.source_type,
    e.source_id,
    e.booking_id,
    e.payment_attempt_id,
    e.account_code,
    e.credit_kobo,  -- SWAPPED: original credit becomes reversal debit
    e.debit_kobo,   -- SWAPPED: original debit becomes reversal credit
    e.currency,
    coalesce(p_reason, 'Reversal of transaction ' || p_transaction_id::text),
    p_actor_user_id,
    'reversal:' || p_transaction_id::text || ':' || e.id::text,
    e.id  -- reversal_of_id links to the original entry
  from public.financial_ledger_entries e
  where e.transaction_id = p_transaction_id
    and e.reversal_of_id is null  -- don't reverse a reversal
  returning id into v_reversal_id;

  -- 5. Return the reversal mapping for audit
  return query
  select
    e.id as original_entry_id,
    r.id as reversal_entry_id,
    e.account_code,
    e.debit_kobo as original_debit,
    e.credit_kobo as original_credit,
    r.debit_kobo as reversal_debit,
    r.credit_kobo as reversal_credit
  from public.financial_ledger_entries e
  join public.financial_ledger_entries r on r.reversal_of_id = e.id
  where e.transaction_id = p_transaction_id
    and e.reversal_of_id is null;
end;
$$;

-- Grant execute only to service_role (server-side trusted code only)
revoke execute on function public.reverse_ledger_transaction(uuid, uuid, text) from public;
revoke execute on function public.reverse_ledger_transaction(uuid, uuid, text) from anon;
revoke execute on function public.reverse_ledger_transaction(uuid, uuid, text) from authenticated;
grant execute on function public.reverse_ledger_transaction(uuid, uuid, text) to service_role;

-- ============================================================================
-- SCOPE B: Refund idempotency — unique constraint on pending refunds
-- ============================================================================

-- Prevent duplicate pending refund requests for the same booking + amount.
-- A booking can have multiple refunds (e.g., partial), but not duplicate
-- pending requests for the same amount. Once a refund is approved/rejected,
-- a new pending request for the same amount is allowed.
create unique index if not exists refunds_pending_unique_idx
  on public.refunds (booking_id, amount_kobo)
  where status = 'pending';
