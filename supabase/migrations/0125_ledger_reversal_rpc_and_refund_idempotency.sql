-- ===========================================================================
-- NetLodge — Migration 0125: Ledger reversal RPC (corrected)
-- ===========================================================================
-- Scope A: Creates reverse_ledger_transaction RPC for safe, atomic
--   compensating-entry reversals. Includes:
--   - Advisory lock for concurrent reversal prevention
--   - Duplicate reversal detection
--   - Balance verification (total debits = total credits)
--   - Audit-log entry creation in the same transaction
--   - Service-role-only execution
--
-- Scope B: REMOVED — the refund idempotency index has been removed because
--   the existing index refunds_one_active_per_booking_idx (covering
--   pending/approved/processed) is strictly stronger. The Batch 2 index
--   (booking_id, amount_kobo WHERE status='pending') was redundant.
--
-- This migration is forward-only and additive. No existing migrations are
-- edited. No RLS policies are changed.
-- ===========================================================================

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
  v_total_debit bigint;
  v_total_credit bigint;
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

  -- 4. Verify the original transaction is balanced (defense-in-depth)
  --    Total debits must equal total credits for the original entries.
  --    An unbalanced original indicates a posting defect; reversing it
  --    would propagate the imbalance.
  select coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
  into v_total_debit, v_total_credit
  from public.financial_ledger_entries
  where transaction_id = p_transaction_id
    and reversal_of_id is null;

  if v_total_debit <> v_total_credit then
    raise exception 'UNBALANCED_TRANSACTION' using errcode = 'P0004',
      detail = 'Debit total does not match credit total';
  end if;

  -- 5. Create compensating entries: for each original entry, create a mirror
  --    entry with swapped debit/credit, linked via reversal_of_id.
  --    The original entry is NEVER modified or deleted.
  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id,
    payment_attempt_id, account_code, debit_kobo, credit_kobo, currency,
    description, actor_user_id, idempotency_key, reversal_of_id
  )
  select
    p_transaction_id,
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

  -- 6. Create audit-log entry in the same transaction
  insert into public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  )
  values (
    'ledger.reversal',
    p_actor_user_id,
    'financial_ledger_transaction',
    p_transaction_id,
    'critical'::public.audit_severity,
    jsonb_build_object(
      'reason', p_reason,
      'reversed_entry_count', v_count,
      'total_debit_kobo', v_total_debit,
      'total_credit_kobo', v_total_credit,
      'currency', v_currency
    )
  );

  -- 7. Return the reversal mapping for audit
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
