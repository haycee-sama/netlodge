-- ===========================================================================
-- NetLodge — Migration 0048: Fix allocation total for waived finding fee
-- ===========================================================================
-- Migration 0047 set finding_fee_kobo = 0 for same-property repeats but kept
-- total_kobo = cost.total_kobo (which includes the finding fee). The CHECK
-- constraint allocation_total_check (total = rent + service + finding + legal
-- + caution) failed because 0 ≠ finding_fee_kobo.
-- Fix: for same-property repeats, total_kobo = rent + service + 0 + legal +
-- caution (without the waived finding fee).
-- ===========================================================================

create or replace function public.allocate_booking_finances(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor           uuid;
  v_booking         public.bookings;
  v_cost            public.booking_cost_breakdowns;
  v_payment         public.payment_attempts;
  v_transaction_id  uuid := gen_random_uuid();
  v_referrer        uuid;
  v_referral_id     uuid;
  v_attributed      boolean := false;
  v_attribution_reason text;
  v_existing_alloc  uuid;
  v_overlap_count   bigint;
  v_prev_same_property_count integer := 0;
  v_prev_any_property_count integer := 0;
  v_finding_fee_kobo bigint;
  v_finding_fee_account text;
  v_finding_fee_entry_type public.ledger_entry_type;
  v_finding_fee_description text;
  v_is_same_property_repeat boolean := false;
  v_is_different_property boolean := false;
  v_is_initial_booking boolean := false;
  v_alloc_total_kobo bigint;
begin
  v_actor := public.self_profile_id();
  if v_actor is not null then
    if not public.has_permission(v_actor, 'finance.ledger.read') then
      raise exception 'Missing permission: finance.ledger.read';
    end if;
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  select transaction_id into v_existing_alloc
  from public.booking_financial_allocations where booking_id = p_booking_id;
  if v_existing_alloc is not null then
    return v_existing_alloc;
  end if;

  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  -- §2: Finding-fee eligibility
  select count(*) into v_prev_same_property_count
  from public.bookings b
  join public.booking_financial_allocations a on a.booking_id = b.id
  where b.student_id = v_booking.student_id
    and b.property_id = v_booking.property_id
    and b.id <> p_booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

  select count(*) into v_prev_any_property_count
  from public.bookings b
  join public.booking_financial_allocations a on a.booking_id = b.id
  where b.student_id = v_booking.student_id
    and b.id <> p_booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

  if v_prev_same_property_count > 0 then
    v_is_same_property_repeat := true;
    v_finding_fee_kobo := 0;
    v_attribution_reason := 'same_property_repeat_finding_fee_waived';
    v_referrer := null; v_attributed := false;
  elsif v_prev_any_property_count > 0 then
    v_is_different_property := true;
    v_finding_fee_kobo := v_cost.finding_fee_kobo;
    v_finding_fee_account := '2100';
    v_finding_fee_entry_type := 'finding_fee_attribution';
    v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (different property)';
    v_attribution_reason := 'different_property_finding_fee_to_netlodge';
    v_referrer := null; v_attributed := false;
  else
    v_is_initial_booking := true;
    v_finding_fee_kobo := v_cost.finding_fee_kobo;
    if v_cost.referrer_user_id is not null then
      select id into v_referral_id from public.referrals
      where referred_user_id = v_booking.student_id
        and referrer_user_id = v_cost.referrer_user_id and status = 'qualified'
      order by attributed_at desc limit 1;
      if v_referral_id is not null and v_cost.referrer_user_id <> v_booking.student_id then
        v_referrer := v_cost.referrer_user_id; v_attributed := true;
        v_finding_fee_account := '4000'; v_finding_fee_entry_type := 'referrer_payable';
        v_finding_fee_description := 'Finding fee (10%) attributed to referrer';
        v_attribution_reason := 'initial_booking_referrer_reward';
      else
        v_referrer := null; v_attributed := false;
        v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
        if v_cost.referrer_user_id = v_booking.student_id then
          v_finding_fee_description := 'Finding fee (10%) NetLodge (self-referral blocked)';
          v_attribution_reason := 'self_referral_blocked';
        else
          v_finding_fee_description := 'Finding fee (10%) NetLodge (referral no longer qualified)';
          v_attribution_reason := 'referral_no_longer_qualified';
        end if;
      end if;
    else
      v_referrer := null; v_attributed := false;
      v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
      v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (no referrer)';
      v_attribution_reason := 'initial_booking_no_referrer_netlodge';
    end if;
  end if;

  -- Allocation total: for repeats, exclude waived finding fee.
  v_alloc_total_kobo := case when v_is_same_property_repeat
    then v_cost.rent_kobo + v_cost.service_fee_kobo + 0 + v_cost.legal_fee_kobo + v_cost.caution_fee_kobo
    else v_cost.total_kobo end;

  -- Ledger entries
  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, debit_kobo, description, actor_user_id, idempotency_key)
  values (v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id, '1000', v_cost.total_kobo, 'Payment received for booking', v_actor, 'alloc-' || p_booking_id::text);

  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
  values (v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id, '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor);

  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id, '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor);
  end if;

  if v_is_same_property_repeat then
    if v_cost.finding_fee_kobo > 0 then
      insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
      values (v_transaction_id, 'adjustment', 'booking', p_booking_id, p_booking_id, v_payment.id, '9000', v_cost.finding_fee_kobo, 'Finding fee waived (same-property repeat)', v_actor);
    end if;
  elsif v_finding_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, v_finding_fee_entry_type, 'booking', p_booking_id, p_booking_id, v_payment.id, v_finding_fee_account, v_finding_fee_kobo, v_finding_fee_description, v_actor);
  end if;

  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id, '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor);
  end if;

  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id, '3200', v_cost.caution_fee_kobo, 'Caution fee liability', v_actor);
  end if;

  -- Verify balance
  select count(*) into v_overlap_count from (select sum(debit_kobo) d, sum(credit_kobo) c from public.financial_ledger_entries where transaction_id = v_transaction_id) s where s.d <> s.c;
  if v_overlap_count > 0 then raise exception 'Ledger imbalance'; end if;

  -- Allocation summary
  insert into public.booking_financial_allocations (booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, allocation_snapshot)
  values (p_booking_id, v_payment.id, v_transaction_id, v_cost.rent_kobo, v_cost.service_fee_kobo, case when v_is_same_property_repeat then 0 else v_cost.finding_fee_kobo end, v_cost.legal_fee_kobo, v_cost.caution_fee_kobo, v_alloc_total_kobo, v_referrer, v_attributed,
    jsonb_build_object('cost_snapshot', row_to_json(v_cost), 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'is_different_property', v_is_different_property, 'is_initial_booking', v_is_initial_booking, 'prev_same_property_count', v_prev_same_property_count, 'prev_any_property_count', v_prev_any_property_count, 'finding_fee_waived', v_is_same_property_repeat, 'fee_rule_version', v_cost.fee_rule_version));

  insert into public.referral_attribution_snapshots (booking_id, referrer_user_id, referral_id, attributed, attribution_reason)
  values (p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason);

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.allocated', v_actor, 'booking', p_booking_id, 'info', jsonb_build_object('transaction_id', v_transaction_id, 'total_kobo', v_alloc_total_kobo, 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'finding_fee_waived', v_is_same_property_repeat));

  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('finance.allocated', 'booking', p_booking_id, v_booking.student_id, jsonb_build_object('title', 'Payment confirmed and funds allocated', 'message', 'Your booking has been confirmed.', 'booking_id', p_booking_id, 'transaction_id', v_transaction_id, 'total_kobo', v_alloc_total_kobo, 'finding_fee_waived', v_is_same_property_repeat));

  return v_transaction_id;
end;
$$;

grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;
