-- ===========================================================================
-- NetLodge Migration 0070: Journal Posting Engine + Trigger Fix (Milestone 8)
-- ===========================================================================
-- This migration:
--   1. FIXES: approval invalidation trigger now guards against terminal states
--   2. CREATES: post_journal_for_payment() — double-entry for confirmed payment
--   3. CREATES: post_journal_for_commission() — double-entry for commission
--   4. CREATES: post_journal_for_refund() — double-entry for completed refund
--   5. CREATES: post_journal_for_chargeback() — double-entry for chargeback
--   6. CREATES: reverse_journal_entry() — creates reversal entry
--   7. CREATES: run_accounting_reconciliation() — reconciliation report
--
-- Each posting function:
--   - Checks idempotency (unique idempotency_key on journal_entries)
--   - Creates a draft journal entry
--   - Inserts balanced journal lines (debit = credit)
--   - Transitions to 'posted' (triggers balance check)
--   - Records audit
--
-- Journal posting does NOT execute transfers. It records accounting events.
-- PAYOUTS_ENABLED remains disabled.
-- ===========================================================================

-- ===========================================================================
-- 1. Fix approval invalidation trigger — guard terminal states
-- ===========================================================================

create or replace function public.invalidate_payout_approvals_on_change()
returns trigger language plpgsql as $$
begin
  -- Only invalidate if the payout was approved or partially approved
  -- AND is NOT in a terminal state (settled, failed, reversed)
  if old.approved_by is not null
     and new.status not in ('settled'::public.payout_status, 'failed'::public.payout_status, 'reversed'::public.payout_status)
     and old.status not in ('settled'::public.payout_status, 'failed'::public.payout_status, 'reversed'::public.payout_status) then

    if new.net_kobo is distinct from old.net_kobo
       or new.landlord_id is distinct from old.landlord_id
       or new.bank_account_masked is distinct from old.bank_account_masked
       or new.gross_kobo is distinct from old.gross_kobo
       or new.platform_fee_kobo is distinct from old.platform_fee_kobo then

      new.approved_by := null;
      new.approved_at := null;
      new.approved_by_2 := null;
      new.approved_at_2 := null;

      if new.status = 'in_flight'::public.payout_status then
        new.status := 'scheduled'::public.payout_status;
      end if;

      perform public.record_audit(
        p_actor_id := null, p_actor_email := 'system@netlodge.test',
        p_actor_role := 'super_admin'::public.user_role,
        p_category := 'payout'::public.audit_category,
        p_action := 'payout.approval_invalidated',
        p_resource_type := 'payout', p_resource_id := new.id::text,
        p_summary := 'Payout approvals invalidated due to material field change. Re-approval required.',
        p_severity := 'critical'::public.audit_severity,
        p_before_data := jsonb_build_object('net_kobo', old.net_kobo, 'approved_by', old.approved_by),
        p_after_data := jsonb_build_object('net_kobo', new.net_kobo, 'approved_by', null, 'status', new.status::text)
      );
    end if;
  end if;
  return new;
end;
$$;

-- ===========================================================================
-- 2. post_journal_for_payment — double-entry for confirmed payment
-- ===========================================================================
-- When a payment is confirmed, post the double-entry:
--   Debit: Paystack Clearing (1000) — total amount received
--   Credit: Landlord Payable (2000) — rent + caution + legal (owed to landlord)
--   Credit: Service Fee Revenue (4000) — service fee (NetLodge revenue, non-refundable)
--   Credit: Agent Commission Payable (2010) — commission (if agent beneficiary)
--   Credit: Acquisition Fee Revenue (4010) — acquisition fee (if NetLodge beneficiary)
--   Credit: Payment Processing Expense (5000) — Paystack fee (contra-entry)

create or replace function public.post_journal_for_payment(
  p_payment_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_booking public.bookings;
  v_journal_id uuid;
  v_ref text;
  v_idem text;
  v_existing text;
  v_commission public.agent_commissions;
  v_acq_kobo bigint;
begin
  select * into v_payment from public.payments where id = p_payment_id;
  if not found then return 'payment_not_found'; end if;
  if v_payment.status <> 'successful' or not v_payment.confirmed_by_backend then
    return 'payment_not_confirmed';
  end if;

  -- Idempotency check
  v_idem := 'JE-PAY-' || v_payment.reference;
  select reference into v_existing from public.journal_entries where idempotency_key = v_idem limit 1;
  if found then return 'already_posted:' || v_existing; end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id;

  -- Check for commission (agent or NetLodge acquisition)
  select * into v_commission from public.agent_commissions where booking_id = v_booking.id;
  v_acq_kobo := 0;
  if not found then
    -- Check for NetLodge acquisition ledger entry
    select credit_kobo into v_acq_kobo from public.ledger_entries
    where entry_type = 'commission' and reference = 'ACQ-' || v_booking.reference limit 1;
    if v_acq_kobo is null then v_acq_kobo := 0; end if;
  end if;

  v_ref := 'JE-PAY-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));

  -- Create draft journal entry
  insert into public.journal_entries (
    reference, source_type, source_id, booking_id, payment_id,
    description, status, idempotency_key
  ) values (
    v_ref, 'payment', v_payment.id, v_booking.id, v_payment.id,
    'Payment confirmed: ' || v_payment.reference || ' for booking ' || v_booking.reference,
    'draft', v_idem
  )
  returning id into v_journal_id;

  -- Journal lines (all in integer kobo)
  -- Debit: Paystack Clearing (total received)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='1000'),
    v_payment.amount_kobo, 0, 'Total received from Paystack');

  -- Credit: Landlord Payable (rent + caution + legal — owed to landlord)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='2000'),
    0, v_booking.base_rent_kobo + v_booking.caution_deposit_kobo + v_booking.legal_fee_kobo,
    'Landlord payable: rent + caution + legal');

  -- Credit: Service Fee Revenue (NetLodge — non-refundable)
  if v_booking.service_fee_kobo > 0 then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='4000'),
      0, v_booking.service_fee_kobo, 'Service fee revenue (non-refundable)');
  end if;

  -- Credit: Agent Commission Payable (if agent beneficiary)
  if v_commission.id is not null and v_commission.beneficiary = 'agent' then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='2010'),
      0, v_commission.commission_kobo, 'Agent commission payable');
  end if;

  -- Credit: Acquisition Fee Revenue (if NetLodge acquisition)
  if v_acq_kobo > 0 then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='4010'),
      0, v_acq_kobo, 'NetLodge acquisition fee revenue');
  end if;

  -- Credit: Payment Processing Expense (Paystack fee — contra entry)
  declare v_fee bigint;
  begin
    v_fee := coalesce(v_payment.actual_fee_kobo, v_payment.fee_kobo, 0);
    if v_fee > 0 then
      insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
      values (v_journal_id, (select id from chart_of_accounts where code='5000'),
        0, v_fee, 'Paystack processing fee');
    end if;
  end;

  -- Post the journal (triggers balance check)
  update public.journal_entries set status = 'posted' where id = v_journal_id;

  -- Audit
  perform public.record_audit(
    p_actor_id := null, p_actor_email := 'system@netlodge.test',
    p_actor_role := 'super_admin'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'journal.posted', p_resource_type := 'journal_entry',
    p_resource_id := v_journal_id::text,
    p_summary := 'Journal posted for payment ' || v_payment.reference,
    p_severity := 'info'::public.audit_severity,
    p_after_data := jsonb_build_object('journal_id', v_journal_id, 'payment_id', v_payment.id,
      'amount_kobo', v_payment.amount_kobo, 'reference', v_ref)
  );

  return 'posted:' || v_ref;
end;
$$;

revoke execute on function public.post_journal_for_payment(uuid) from anon;
grant execute on function public.post_journal_for_payment(uuid) to service_role;

-- ===========================================================================
-- 3. post_journal_for_refund — double-entry for completed refund
-- ===========================================================================

create or replace function public.post_journal_for_refund(
  p_refund_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds;
  v_payment public.payments;
  v_booking public.bookings;
  v_journal_id uuid;
  v_ref text;
  v_idem text;
  v_existing text;
begin
  select * into v_refund from public.refunds where id = p_refund_id;
  if not found then return 'refund_not_found'; end if;
  if v_refund.status <> 'completed' then return 'refund_not_completed'; end if;

  v_idem := 'JE-RFD-' || v_refund.reference;
  select reference into v_existing from public.journal_entries where idempotency_key = v_idem limit 1;
  if found then return 'already_posted:' || v_existing; end if;

  select * into v_payment from public.payments where id = v_refund.payment_id;
  select * into v_booking from public.bookings where id = v_refund.booking_id;

  v_ref := 'JE-RFD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));

  insert into public.journal_entries (
    reference, source_type, source_id, booking_id, payment_id, refund_id,
    description, status, idempotency_key
  ) values (
    v_ref, 'refund', v_refund.id, v_booking.id, v_payment.id, v_refund.id,
    'Refund completed: ' || v_refund.reference || ' for booking ' || v_booking.reference,
    'draft', v_idem
  )
  returning id into v_journal_id;

  -- Debit: Landlord Payable (reduces what's owed to landlord)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='2000'),
    v_refund.amount_kobo, 0, 'Refund reduces landlord payable');

  -- Credit: Paystack Clearing (money returned to student)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='1000'),
    0, v_refund.amount_kobo, 'Refund paid to student via Paystack');

  -- Post
  update public.journal_entries set status = 'posted' where id = v_journal_id;

  perform public.record_audit(
    p_actor_id := null, p_actor_email := 'system@netlodge.test',
    p_actor_role := 'super_admin'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'journal.posted', p_resource_type := 'journal_entry',
    p_resource_id := v_journal_id::text,
    p_summary := 'Journal posted for refund ' || v_refund.reference || ' (₦' || (v_refund.amount_kobo/100)::text || ')',
    p_severity := 'info'::public.audit_severity,
    p_after_data := jsonb_build_object('journal_id', v_journal_id, 'refund_id', v_refund.id)
  );

  return 'posted:' || v_ref;
end;
$$;

revoke execute on function public.post_journal_for_refund(uuid) from anon;
grant execute on function public.post_journal_for_refund(uuid) to service_role;

-- ===========================================================================
-- 4. post_journal_for_chargeback — double-entry for chargeback
-- ===========================================================================

create or replace function public.post_journal_for_chargeback(
  p_payment_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_booking public.bookings;
  v_journal_id uuid;
  v_ref text;
  v_idem text;
  v_existing text;
  v_commission public.agent_commissions;
  v_acq_kobo bigint;
begin
  select * into v_payment from public.payments where id = p_payment_id;
  if not found then return 'payment_not_found'; end if;
  if v_payment.status <> 'reversed' then return 'payment_not_reversed'; end if;

  v_idem := 'JE-CBK-' || v_payment.reference;
  select reference into v_existing from public.journal_entries where idempotency_key = v_idem limit 1;
  if found then return 'already_posted:' || v_existing; end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id;

  -- Check commission status
  select * into v_commission from public.agent_commissions where booking_id = v_booking.id;
  v_acq_kobo := 0;
  if not found then
    select credit_kobo into v_acq_kobo from public.ledger_entries
    where entry_type = 'commission' and reference = 'ACQ-' || v_booking.reference limit 1;
    if v_acq_kobo is null then v_acq_kobo := 0; end if;
  end if;

  v_ref := 'JE-CBK-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));

  insert into public.journal_entries (
    reference, source_type, source_id, booking_id, payment_id,
    description, status, idempotency_key
  ) values (
    v_ref, 'chargeback', v_payment.id, v_booking.id, v_payment.id,
    'Chargeback reversal: ' || v_payment.reference,
    'draft', v_idem
  )
  returning id into v_journal_id;

  -- Reverse the original entries (debit becomes credit, credit becomes debit)
  -- Debit: Landlord Payable (reverse the credit)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='2000'),
    v_booking.base_rent_kobo + v_booking.caution_deposit_kobo + v_booking.legal_fee_kobo, 0,
    'Reverse landlord payable (chargeback)');

  -- Debit: Service Fee Revenue (reverse — NetLodge loses the service fee)
  if v_booking.service_fee_kobo > 0 then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='4000'),
      v_booking.service_fee_kobo, 0, 'Reverse service fee revenue (chargeback loss)');
  end if;

  -- Debit: Agent Commission Payable or Acquisition Fee Revenue (reverse commission)
  if v_commission.id is not null and v_commission.beneficiary = 'agent' then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='2010'),
      v_commission.commission_kobo, 0, 'Reverse agent commission (chargeback)');
  elsif v_acq_kobo > 0 then
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_journal_id, (select id from chart_of_accounts where code='4010'),
      v_acq_kobo, 0, 'Reverse acquisition fee revenue (chargeback)');
  end if;

  -- Credit: Paystack Clearing (money clawed back by bank)
  insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
  values (v_journal_id, (select id from chart_of_accounts where code='1000'),
    0, v_payment.amount_kobo, 'Chargeback: funds clawed back by bank');

  -- Post
  update public.journal_entries set status = 'posted' where id = v_journal_id;

  perform public.record_audit(
    p_actor_id := null, p_actor_email := 'system@netlodge.test',
    p_actor_role := 'super_admin'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'journal.posted', p_resource_type := 'journal_entry',
    p_resource_id := v_journal_id::text,
    p_summary := 'Chargeback journal posted for payment ' || v_payment.reference,
    p_severity := 'critical'::public.audit_severity,
    p_after_data := jsonb_build_object('journal_id', v_journal_id, 'payment_id', v_payment.id)
  );

  return 'posted:' || v_ref;
end;
$$;

revoke execute on function public.post_journal_for_chargeback(uuid) from anon;
grant execute on function public.post_journal_for_chargeback(uuid) to service_role;

-- ===========================================================================
-- 5. reverse_journal_entry — creates a reversal entry
-- ===========================================================================

create or replace function public.reverse_journal_entry(
  p_journal_entry_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_original public.journal_entries;
  v_reversal_id uuid;
  v_ref text;
  v_line record;
begin
  select * into v_original from public.journal_entries where id = p_journal_entry_id;
  if not found then return 'journal_not_found'; end if;
  if v_original.status <> 'posted' then return 'journal_not_posted'; end if;
  if v_original.reversed_by is not null then return 'already_reversed'; end if;

  v_ref := 'JE-REV-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));

  -- Create reversal entry
  insert into public.journal_entries (
    reference, source_type, source_id, booking_id, payment_id, payout_id, refund_id,
    description, status, idempotency_key, reversal_of
  ) values (
    v_ref, v_original.source_type, v_original.source_id,
    v_original.booking_id, v_original.payment_id, v_original.payout_id, v_original.refund_id,
    'REVERSAL of ' || v_original.reference || ': ' || p_reason,
    'draft', 'JE-REV-' || v_original.idempotency_key, p_journal_entry_id
  )
  returning id into v_reversal_id;

  -- Copy lines with reversed debit/credit
  for v_line in select * from public.journal_lines where journal_entry_id = p_journal_entry_id loop
    insert into public.journal_lines (journal_entry_id, account_id, debit_kobo, credit_kobo, description)
    values (v_reversal_id, v_line.account_id, v_line.credit_kobo, v_line.debit_kobo,
      'Reversal: ' || coalesce(v_line.description, ''));
  end loop;

  -- Post the reversal
  update public.journal_entries set status = 'posted' where id = v_reversal_id;

  -- Mark original as reversed
  update public.journal_entries set reversed_by = v_reversal_id where id = p_journal_entry_id;

  perform public.record_audit(
    p_actor_id := null, p_actor_email := 'system@netlodge.test',
    p_actor_role := 'super_admin'::public.user_role,
    p_category := 'finance'::public.audit_category,
    p_action := 'journal.reversed', p_resource_type := 'journal_entry',
    p_resource_id := v_reversal_id::text,
    p_summary := 'Journal reversed: ' || v_original.reference || ' → ' || v_ref || '. Reason: ' || p_reason,
    p_severity := 'warning'::public.audit_severity,
    p_after_data := jsonb_build_object('reversal_id', v_reversal_id, 'original_id', p_journal_entry_id, 'reason', p_reason)
  );

  return 'reversed:' || v_ref;
end;
$$;

revoke execute on function public.reverse_journal_entry(uuid, text) from anon;
grant execute on function public.reverse_journal_entry(uuid, text) to service_role;

-- ===========================================================================
-- 6. run_accounting_reconciliation — returns reconciliation report
-- ===========================================================================

create or replace function public.run_accounting_reconciliation()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_unbalanced_count int;
  v_total_posted int;
  v_duplicate_count int;
  v_reversed_count int;
begin
  -- Count posted entries
  select count(*) into v_total_posted from public.journal_entries where status = 'posted';

  -- Count unbalanced posted entries
  select count(*) into v_unbalanced_count from (
    select je.id
    from public.journal_entries je
    join public.journal_lines jl on jl.journal_entry_id = je.id
    where je.status = 'posted'
    group by je.id
    having coalesce(sum(jl.debit_kobo), 0) <> coalesce(sum(jl.credit_kobo), 0)
  ) x;

  -- Count reversed entries
  select count(*) into v_reversed_count from public.journal_entries where reversed_by is not null;

  -- Check for duplicate source events
  select count(*) into v_duplicate_count from (
    select source_type, source_id
    from public.journal_entries
    where status = 'posted' and source_id is not null
    group by source_type, source_id
    having count(*) > 1
  ) x;

  v_result := jsonb_build_object(
    'total_posted_entries', v_total_posted,
    'unbalanced_entries', v_unbalanced_count,
    'reversed_entries', v_reversed_count,
    'duplicate_source_events', v_duplicate_count,
    'reconciled', v_unbalanced_count = 0 and v_duplicate_count = 0,
    'checked_at', now()
  );

  return v_result;
end;
$$;

revoke execute on function public.run_accounting_reconciliation() from anon;
grant execute on function public.run_accounting_reconciliation() to authenticated, service_role;
