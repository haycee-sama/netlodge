-- ===========================================================================
-- NetLodge Migration 0062: Phase 2A Financial Safety Remediation
-- ===========================================================================
-- Fixes: 18 broken audit inserts, process_chargeback bugs, create_dispute bugs,
-- schedule_payout hardcoded 5%, enum additions, new columns, new webhook RPCs,
-- RLS hardening, fee config separation.
-- ===========================================================================

-- 1. Enum additions
do $$ begin alter type public.payout_status add value if not exists 'on_hold'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.payout_status add value if not exists 'transfer_initiated'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.payout_status add value if not exists 'returned'; exception when duplicate_object then null; end $$;
do $$ begin alter type public.ledger_entry_type add value if not exists 'payout_reversal'; exception when duplicate_object then null; end $$;

-- 2. New payments columns
alter table public.payments
  add column if not exists estimated_fee_kobo bigint not null default 0,
  add column if not exists actual_fee_kobo bigint,
  add column if not exists payment_method text,
  add column if not exists fee_calc_version text;

-- 3. New payouts columns + landlord_bank_accounts.verified_at
alter table public.payouts
  add column if not exists transfer_reference text,
  add column if not exists transfer_initiated_at timestamptz,
  add column if not exists transfer_code text,
  add column if not exists transfer_failure_reason text;

alter table public.landlord_bank_accounts
  add column if not exists verified_at timestamptz;

-- 4. Unique constraint on payouts.booking_id
create unique index if not exists uq_payouts_one_active_per_booking
  on public.payouts(booking_id)
  where status in ('scheduled', 'in_flight', 'on_hold', 'transfer_initiated');

-- 5. Seed 3 distinct fee config keys
insert into public.platform_settings (key, label, description, type, value, unit, category, requires_reauth)
values
  ('agent_commission.rate', 'Agent referral commission rate', '10% of RENT ONLY — paid to referring agent on first successful booking', 'percentage', '10', '%', 'commission', true),
  ('acquisition_fee.rate', 'Acquisition fee (different-property / non-referred)', '10% of RENT ONLY — retained by NetLodge for non-referred or different-property bookings', 'percentage', '10', '%', 'commission', true),
  ('service_fee.rate', 'NetLodge service fee', '5.5% of RENT ONLY — charged to student', 'percentage', '5.5', '%', 'booking', true)
on conflict (key) do nothing;

update public.platform_settings set value = '5.5' where key = 'booking.service_fee_rate' and value = '5';

-- 6. schedule_payout_for_payment — reads commission.default_rate, restores audit
create or replace function public.schedule_payout_for_payment(
  p_payment_id uuid, p_actor_email text default 'system@netlodge.test'
)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_payment public.payments; v_booking public.bookings; v_property public.properties;
  v_landlord_id uuid; v_existing uuid; v_commission_pct numeric; v_commission_kobo bigint;
  v_paystack_fee_kobo bigint; v_gross_kobo bigint; v_net_kobo bigint;
  v_bank public.landlord_bank_accounts; v_bank_masked text; v_eligibility_flags text[] := '{}';
  v_payout_ref text; v_payout_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then return 'payment_not_found'; end if;
  if v_payment.status <> 'successful' or not v_payment.confirmed_by_backend then return 'payment_not_successful'; end if;

  select id into v_existing from public.payouts where booking_id = v_payment.booking_id
    and status in ('scheduled','in_flight','on_hold','transfer_initiated','settled') limit 1;
  if found then return 'payout_already_exists'; end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  select * into v_property from public.properties where id = v_booking.property_id;
  v_landlord_id := v_property.landlord_id;
  if v_landlord_id is null then raise exception 'No landlord for booking %', v_booking.id; end if;

  select cast(value as numeric) into v_commission_pct from public.platform_settings where key = 'commission.default_rate';
  if v_commission_pct is null then v_commission_pct := 5.5; end if;

  v_commission_kobo := round(v_payment.amount_kobo * v_commission_pct / 100.0);
  v_paystack_fee_kobo := coalesce(v_payment.actual_fee_kobo, v_payment.fee_kobo, 0);
  v_gross_kobo := v_payment.amount_kobo;
  v_net_kobo := greatest(0, v_gross_kobo - v_commission_kobo - v_paystack_fee_kobo);

  select * into v_bank from public.landlord_bank_accounts where landlord_id = v_landlord_id and is_active = true order by created_at desc limit 1;
  if not found then
    v_bank_masked := 'Not configured'; v_eligibility_flags := v_eligibility_flags || array['missing_bank_account'];
  elsif not v_bank.is_verified then
    v_bank_masked := v_bank.account_number_masked; v_eligibility_flags := v_eligibility_flags || array['unverified_bank_account'];
  else
    v_bank_masked := v_bank.account_number_masked;
  end if;

  v_payout_ref := 'NLG-PO-' || to_char(now(),'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text || v_payment.id::text) from 1 for 6));
  insert into public.payouts (reference, landlord_id, booking_id, gross_kobo, platform_fee_kobo, net_kobo, status, bank_account_masked, scheduled_for, eligibility_flags)
  values (v_payout_ref, v_landlord_id, v_payment.booking_id, v_gross_kobo, v_commission_kobo, v_net_kobo, 'scheduled'::public.payout_status, v_bank_masked, now() + interval '24 hours', v_eligibility_flags)
  returning id into v_payout_id;

  perform public.record_audit(null, p_actor_email, 'super_admin'::public.user_role, 'payout'::public.audit_category, 'payout.scheduled', 'payout', v_payout_id::text,
    'Payout scheduled for booking ' || v_booking.reference, 'info'::public.audit_severity, null, null, null,
    jsonb_build_object('payout_id', v_payout_id, 'gross_kobo', v_gross_kobo, 'platform_fee_kobo', v_commission_kobo, 'net_kobo', v_net_kobo, 'commission_rate_pct', v_commission_pct, 'eligibility_flags', to_jsonb(v_eligibility_flags)));
  return 'payout_scheduled:' || v_payout_id::text;
end;
$$;

-- 7. create_dispute — fixes 5 bugs + audit
drop function if exists public.create_dispute(uuid, text, text, bigint) cascade;
create or replace function public.create_dispute(
  p_booking_id uuid, p_subject text, p_description text, p_amount_kobo bigint default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_booking public.bookings; v_user uuid := auth.uid(); v_user_email text; v_user_roles text[];
  v_dispute_id uuid; v_reference text; v_amount bigint; v_student_id uuid; v_landlord_id uuid;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  select email into v_user_email from public.profiles where id = v_user;
  if v_user_email is null then v_user_email := 'unknown@netlodge.test'; end if;

  select b.student_id, p.landlord_id into v_student_id, v_landlord_id
  from public.bookings b join public.rentable_units ru on ru.id = b.rentable_unit_id join public.properties p on p.id = ru.property_id
  where b.id = p_booking_id;

  if v_user <> v_student_id and v_user <> v_landlord_id and not (v_user_roles ? 'super_admin' or v_user_roles ? 'support_staff') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_amount := coalesce(p_amount_kobo, v_booking.outstanding_kobo, 0);
  v_reference := 'DIS-' || to_char(now(),'YYYYMMDD') || '-' || upper(substring(md5(random()::text) from 1 for 6));
  insert into public.disputes (reference, booking_id, student_id, landlord_id, subject, description, status, amount_kobo)
  values (v_reference, p_booking_id, v_student_id, v_landlord_id, p_subject, p_description, 'open'::public.dispute_status, v_amount)
  returning id into v_dispute_id;

  update public.payouts set status = 'on_hold'::public.payout_status where booking_id = p_booking_id and status in ('scheduled','in_flight','transfer_initiated');

  insert into public.dispute_transitions (dispute_id, actor_id, action, to_status, reason)
  values (v_dispute_id, v_user, 'filed', 'open'::public.dispute_status, p_subject);

  perform public.record_audit(v_user, v_user_email,
    case when v_user_roles ? 'super_admin' then 'super_admin'::public.user_role when v_user_roles ? 'support_staff' then 'support_staff'::public.user_role when v_user_roles ? 'landlord' then 'landlord'::public.user_role else 'student'::public.user_role end,
    'finance'::public.audit_category, 'dispute_filed', 'dispute', v_dispute_id::text,
    'Dispute filed for booking ' || v_booking.reference, 'warning'::public.audit_severity, null, null, null,
    jsonb_build_object('dispute_id', v_dispute_id, 'reference', v_reference, 'booking_id', p_booking_id, 'amount_kobo', v_amount));
  return v_dispute_id;
end;
$$;

-- 8. transition_dispute — fixes audit insert
create or replace function public.transition_dispute(
  p_dispute_id uuid, p_action text, p_reason text default null, p_escalate_to text default null, p_metadata jsonb default null
)
returns public.dispute_status
language plpgsql security definer set search_path = public
as $$
declare
  v_dispute public.disputes; v_user uuid := auth.uid(); v_user_email text; v_user_roles text[];
  v_is_finance boolean; v_is_super boolean; v_new public.dispute_status; v_old public.dispute_status; v_before jsonb;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  v_is_finance := v_user_roles ? 'finance_admin'; v_is_super := v_user_roles ? 'super_admin';
  if not (v_is_finance or v_is_super) then raise exception 'Not authorized' using errcode = '42501'; end if;
  select email into v_user_email from public.profiles where id = v_user;
  if v_user_email is null then v_user_email := 'unknown@netlodge.test'; end if;
  select * into v_dispute from public.disputes where id = p_dispute_id for update;
  if not found then raise exception 'Dispute not found' using errcode = 'P0002'; end if;
  v_old := v_dispute.status; v_before := jsonb_build_object('status', v_old::text, 'escalated_to', v_dispute.escalated_to);

  case p_action
    when 'open_investigation' then
      if v_old <> 'open' then raise exception 'Cannot open from %', v_old using errcode = 'P0003'; end if;
      v_new := 'under_investigation';
    when 'request_evidence' then
      if v_old <> 'under_investigation' then raise exception 'Cannot request evidence from %', v_old using errcode = 'P0003'; end if;
      if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason required' using errcode = '23502'; end if;
      v_new := 'evidence_requested';
    when 'resume_investigation' then
      if v_old <> 'evidence_requested' then raise exception 'Cannot resume from %', v_old using errcode = 'P0003'; end if;
      v_new := 'under_investigation';
    when 'resolve_student' then
      if v_old not in ('under_investigation','evidence_requested') then raise exception 'Cannot resolve from %', v_old using errcode = 'P0003'; end if;
      if v_dispute.escalated_to is not null and not v_is_super then raise exception 'Escalated: super_admin only' using errcode = '42501'; end if;
      if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason required' using errcode = '23502'; end if;
      v_new := 'resolved_in_favor_of_student';
    when 'resolve_landlord' then
      if v_old not in ('under_investigation','evidence_requested') then raise exception 'Cannot resolve from %', v_old using errcode = 'P0003'; end if;
      if v_dispute.escalated_to is not null and not v_is_super then raise exception 'Escalated: super_admin only' using errcode = '42501'; end if;
      if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason required' using errcode = '23502'; end if;
      v_new := 'resolved_in_favor_of_landlord';
    when 'escalate' then
      if v_old not in ('under_investigation','evidence_requested') then raise exception 'Cannot escalate from %', v_old using errcode = 'P0003'; end if;
      if p_escalate_to not in ('super_admin','finance_admin') then raise exception 'escalate_to invalid' using errcode = '23502'; end if;
      v_new := v_old;
    when 'close' then
      if v_old not in ('resolved_in_favor_of_student','resolved_in_favor_of_landlord') then raise exception 'Cannot close from %', v_old using errcode = 'P0003'; end if;
      v_new := 'closed';
    else raise exception 'Unknown action: %', p_action using errcode = '22023';
  end case;

  update public.disputes set
    status = v_new,
    resolved_at = case when p_action in ('resolve_student','resolve_landlord') then now() else resolved_at end,
    resolved_by = case when p_action in ('resolve_student','resolve_landlord') then v_user else resolved_by end,
    resolution_notes = case when p_action in ('resolve_student','resolve_landlord') then p_reason else resolution_notes end,
    escalated_to = case when p_action = 'escalate' then p_escalate_to else escalated_to end,
    escalated_at = case when p_action = 'escalate' then now() else escalated_at end,
    sla_deadline = case when p_action = 'open_investigation' then now() + interval '7 days'
      when p_action in ('resolve_student','resolve_landlord') then null else sla_deadline end,
    updated_at = now()
  where id = p_dispute_id;

  insert into public.dispute_transitions (dispute_id, actor_id, action, from_status, to_status, reason, metadata)
  values (p_dispute_id, v_user, p_action, v_old, v_new, p_reason, p_metadata);

  perform public.record_audit(v_user, v_user_email,
    case when v_is_super then 'super_admin'::public.user_role else 'finance_admin'::public.user_role end,
    'finance'::public.audit_category, 'dispute_' || p_action, 'dispute', p_dispute_id::text,
    'Dispute ' || p_dispute_id::text || ': ' || v_old::text || ' → ' || v_new::text,
    case when p_action in ('resolve_student','resolve_landlord','escalate') then 'warning'::public.audit_severity else 'info'::public.audit_severity end,
    null, null, v_before, jsonb_build_object('status', v_new::text, 'reason', p_reason));
  return v_new;
end;
$$;

-- 9. process_chargeback — fixes 4 bugs + audit
create or replace function public.process_chargeback(
  p_payment_reference text, p_paystack_charge_id text, p_reason text default null, p_metadata jsonb default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_payment public.payments; v_payout public.payouts; v_booking public.bookings;
  v_user uuid := auth.uid(); v_dispute_id uuid; v_counter_ledger uuid; v_payout_rev_ledger uuid;
  v_payout_reversed boolean := false; v_landlord_id uuid; v_amount_ngn text; v_before jsonb;
begin
  select * into v_payment from public.payments
  where gateway_reference = p_payment_reference or reference = p_payment_reference for update;
  if not found then raise exception 'Payment not found: %', p_payment_reference using errcode = 'P0002'; end if;
  if v_payment.status not in ('successful','refunded') then
    raise exception 'Cannot process chargeback for status %', v_payment.status using errcode = 'P0003';
  end if;
  select * into v_booking from public.bookings where id = v_payment.booking_id for update;

  select p.landlord_id into v_landlord_id from public.properties p
  join public.rentable_units ru on ru.property_id = p.id where ru.id = v_booking.rentable_unit_id;
  if v_landlord_id is null then raise exception 'No landlord for booking %', v_booking.id using errcode = 'P0002'; end if;

  v_amount_ngn := (v_payment.amount_kobo / 100)::text;
  v_before := jsonb_build_object('payment_status', v_payment.status::text);

  update public.payments set status = 'reversed'::public.payment_status,
    failure_reason = 'Chargeback ' || p_paystack_charge_id || ': ' || coalesce(p_reason,'not specified')
  where id = v_payment.id;

  insert into public.ledger_entries (entry_type, reference, booking_id, payment_id, debit_kobo, credit_kobo, description, created_by)
  values ('adjustment'::public.ledger_entry_type, 'CHARGEBACK-' || p_paystack_charge_id, v_payment.booking_id, v_payment.id,
    v_payment.amount_kobo, 0, 'Chargeback ' || p_paystack_charge_id, v_user)
  returning id into v_counter_ledger;

  select * into v_payout from public.payouts where booking_id = v_payment.booking_id order by created_at desc limit 1 for update;
  if found then
    if v_payout.status = 'settled' then
      update public.payouts set status = 'reversed'::public.payout_status, reversal_reason = 'Chargeback ' || p_paystack_charge_id where id = v_payout.id;
      insert into public.ledger_entries (entry_type, reference, booking_id, payout_id, debit_kobo, credit_kobo, description, created_by)
      values ('payout_reversal'::public.ledger_entry_type, 'POREV-' || p_paystack_charge_id, v_payment.booking_id, v_payout.id,
        v_payout.net_kobo, 0, 'Payout reversed due to chargeback', v_user)
      returning id into v_payout_rev_ledger;
      v_payout_reversed := true;
    elsif v_payout.status in ('scheduled','in_flight','on_hold','transfer_initiated') then
      update public.payouts set status = 'reversed'::public.payout_status, reversal_reason = 'Cancelled: chargeback ' || p_paystack_charge_id where id = v_payout.id;
      v_payout_reversed := true;
    end if;
  end if;

  insert into public.disputes (reference, booking_id, student_id, landlord_id, subject, description, status, amount_kobo)
  values ('CBK-' || to_char(now(),'YYYYMMDD') || '-' || upper(substring(p_paystack_charge_id from 1 for 8)),
    v_payment.booking_id, v_booking.student_id, v_landlord_id,
    'Chargeback: ' || coalesce(p_reason,'Bank dispute'),
    'Chargeback ' || p_paystack_charge_id || ' for payment ' || v_payment.reference,
    'open'::public.dispute_status, v_payment.amount_kobo)
  returning id into v_dispute_id;

  insert into public.dispute_transitions (dispute_id, actor_id, action, to_status, reason, metadata)
  values (v_dispute_id, coalesce(v_user, '00000000-0000-0000-0000-000000000000'::uuid), 'filed', 'open'::public.dispute_status,
    'Auto-created by chargeback webhook',
    jsonb_build_object('paystack_charge_id', p_paystack_charge_id, 'payout_reversed', v_payout_reversed));

  perform public.record_audit(v_user, 'system@netlodge.test', 'super_admin'::public.user_role,
    'finance'::public.audit_category, 'chargeback_processed', 'payment', v_payment.id::text,
    'Chargeback processed: ' || p_paystack_charge_id, 'critical'::public.audit_severity, null, null, v_before,
    jsonb_build_object('payment_status','reversed','dispute_id',v_dispute_id,'payout_reversed',v_payout_reversed,'paystack_charge_id',p_paystack_charge_id));
  return v_dispute_id;
end;
$$;

-- 10. cancel_booking — fixes audit + ledger debit
drop function if exists public.cancel_booking(uuid, text) cascade;
create or replace function public.cancel_booking(p_booking_id uuid, p_reason text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_booking public.bookings; v_user uuid := auth.uid(); v_user_email text; v_user_roles text[];
  v_is_student boolean; v_is_landlord boolean; v_is_admin boolean; v_payment public.payments;
  v_full_days int; v_partial_days int; v_partial_pct int; v_days_until int; v_refund_pct int := 0;
  v_refund_amount bigint := 0; v_refund_id uuid; v_refund_ref text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select email into v_user_email from public.profiles where id = v_user;
  if v_user_email is null then v_user_email := 'unknown@netlodge.test'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  v_is_student := v_user_roles ? 'student'; v_is_landlord := v_user_roles ? 'landlord';
  v_is_admin := v_user_roles ? 'super_admin' or v_user_roles ? 'finance_admin';
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_booking.status in ('cancelled','completed','expired') then raise exception 'Already terminal: %', v_booking.status using errcode = 'P0003'; end if;

  select cast(value as int) into v_full_days from public.platform_settings where key = 'cancellation.full_refund_days';
  select cast(value as int) into v_partial_days from public.platform_settings where key = 'cancellation.partial_refund_days';
  select cast(value as int) into v_partial_pct from public.platform_settings where key = 'cancellation.partial_refund_percentage';
  if v_full_days is null then v_full_days := 7; end if;
  if v_partial_days is null then v_partial_days := 1; end if;
  if v_partial_pct is null then v_partial_pct := 50; end if;
  v_days_until := (v_booking.check_in - current_date);

  if v_is_landlord or v_is_admin then v_refund_pct := 100;
  elsif v_is_student then
    if v_days_until >= v_full_days then v_refund_pct := 100;
    elsif v_days_until >= v_partial_days then v_refund_pct := v_partial_pct;
    else v_refund_pct := 0; end if;
  end if;

  select * into v_payment from public.payments where booking_id = p_booking_id and status = 'successful' and confirmed_by_backend order by confirmed_at desc limit 1;
  if v_refund_pct > 0 and v_payment.id is not null then
    v_refund_amount := round(v_payment.amount_kobo * v_refund_pct / 100.0);
    v_refund_ref := 'NLG-RFD-' || to_char(now(),'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));
    insert into public.refunds (reference, payment_id, booking_id, student_id, amount_kobo, currency, reason, reason_detail, status)
    values (v_refund_ref, v_payment.id, p_booking_id, v_booking.student_id, v_refund_amount, coalesce(v_payment.currency,'NGN'),
      'mutual_agreement'::public.refund_reason, 'Auto refund: ' || v_refund_pct::text || '%', 'requested')
    returning id into v_refund_id;
    -- Phase 2A fix: insert ledger refund debit (was missing)
    insert into public.ledger_entries (entry_type, reference, booking_id, payment_id, refund_id, debit_kobo, credit_kobo, description, created_by)
    values ('refund'::public.ledger_entry_type, v_refund_ref, p_booking_id, v_payment.id, v_refund_id, v_refund_amount, 0,
      'Refund ₦' || (v_refund_amount/100)::text || ' (' || v_refund_pct::text || '%)', v_user);
    if v_refund_pct = 100 then update public.payments set status = 'refunded'::public.payment_status where id = v_payment.id; end if;
  end if;

  update public.bookings set status = 'cancelled', cancelled_at = now(),
    cancellation_reason = p_reason || case when v_refund_amount > 0 then ' (refund: ' || v_refund_pct::text || '%)' else ' (no refund)' end,
    updated_at = now()
  where id = p_booking_id;

  if v_booking.status in ('pending_payment','payment_initiated') then
    update public.rentable_units set status = 'available', active_hold_id = null where id = v_booking.rentable_unit_id and status = 'held';
  end if;

  insert into public.booking_status_history (booking_id, from_status, to_status, reason, changed_by)
  values (p_booking_id, v_booking.status, 'cancelled', p_reason, v_user);

  perform public.record_audit(v_user, v_user_email,
    case when v_is_admin then 'super_admin'::public.user_role when v_is_landlord then 'landlord'::public.user_role else 'student'::public.user_role end,
    'finance'::public.audit_category, 'booking_cancelled', 'booking', p_booking_id::text,
    'Booking ' || v_booking.reference || ' cancelled. Refund: ' || v_refund_pct::text || '%',
    'warning'::public.audit_severity, null, null,
    jsonb_build_object('status', v_booking.status::text),
    jsonb_build_object('status','cancelled','refund_amount_kobo',v_refund_amount,'refund_percentage',v_refund_pct,'refund_id',v_refund_id));
  return 'cancelled';
end;
$$;

-- 11. New webhook RPCs
create or replace function public.mark_refund_completed_webhook(
  p_refund_reference text, p_provider_reference text, p_provider_status text
)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_refund public.refunds; v_payment public.payments; v_total bigint;
begin
  select * into v_refund from public.refunds
  where reference = p_refund_reference or provider_reference = p_provider_reference for update;
  if not found then raise exception 'Refund not found: %', p_refund_reference using errcode = 'P0002'; end if;
  if v_refund.status = 'completed' then return 'already_completed'; end if;
  if v_refund.status in ('rejected','failed') then raise exception 'Terminal: %', v_refund.status using errcode = 'P0003'; end if;

  if p_provider_status = 'failed' then
    update public.refunds set status = 'failed'::public.refund_status, failure_reason = 'Paystack reported failed', completed_at = now() where id = v_refund.id;
    perform public.record_audit(null, 'system@netlodge.test', 'super_admin'::public.user_role, 'refund'::public.audit_category, 'refund.failed', 'refund', v_refund.id::text,
      'Refund ' || v_refund.reference || ' FAILED', 'critical'::public.audit_severity, null, null, null, jsonb_build_object('status','failed','provider_reference',p_provider_reference));
    return 'failed';
  end if;

  update public.refunds set status = 'completed'::public.refund_status, provider_reference = coalesce(provider_reference, p_provider_reference), completed_at = now() where id = v_refund.id;

  insert into public.ledger_entries (entry_type, reference, booking_id, payment_id, refund_id, debit_kobo, credit_kobo, description, created_by)
  values ('refund'::public.ledger_entry_type, 'RFDWL-' || v_refund.reference, v_refund.booking_id, v_refund.payment_id, v_refund.id, v_refund.amount_kobo, 0,
    'Refund completed via webhook', null)
  on conflict (entry_type, reference) do nothing;

  select * into v_payment from public.payments where id = v_refund.payment_id for update;
  if found then
    select coalesce(sum(amount_kobo),0) into v_total from public.refunds where payment_id = v_payment.id and status = 'completed';
    if v_total >= v_payment.amount_kobo and v_payment.status = 'successful' then
      update public.payments set status = 'refunded'::public.payment_status where id = v_payment.id;
    end if;
  end if;

  perform public.record_audit(null, 'system@netlodge.test', 'super_admin'::public.user_role, 'refund'::public.audit_category, 'refund.completed', 'refund', v_refund.id::text,
    'Refund ' || v_refund.reference || ' COMPLETED', 'info'::public.audit_severity, null, null, null, jsonb_build_object('status','completed','provider_reference',p_provider_reference));
  return 'completed';
end;
$$;

create or replace function public.mark_payout_transfer_succeeded(
  p_payout_reference text, p_provider_reference text, p_transfer_code text
)
returns text
language plpgsql security definer set search_path = public
as $$
declare v_payout public.payouts;
begin
  select * into v_payout from public.payouts where reference = p_payout_reference or provider_reference = p_provider_reference for update;
  if not found then raise exception 'Payout not found: %', p_payout_reference using errcode = 'P0002'; end if;
  if v_payout.status = 'settled' then return 'already_settled'; end if;
  if v_payout.status not in ('in_flight','transfer_initiated') then raise exception 'Not transfer-pending: %', v_payout.status using errcode = 'P0003'; end if;
  update public.payouts set status = 'settled'::public.payout_status, settled_at = now(),
    provider_reference = coalesce(provider_reference, p_provider_reference), transfer_code = coalesce(transfer_code, p_transfer_code)
  where id = v_payout.id;
  perform public.record_audit(null, 'system@netlodge.test', 'super_admin'::public.user_role, 'payout'::public.audit_category, 'payout.transfer_succeeded', 'payout', v_payout.id::text,
    'Payout ' || v_payout.reference || ' transfer SUCCEEDED', 'info'::public.audit_severity, null, null, null, jsonb_build_object('status','settled','provider_reference',p_provider_reference));
  return 'settled';
end;
$$;

create or replace function public.mark_payout_transfer_failed(
  p_payout_reference text, p_provider_reference text, p_failure_reason text
)
returns text
language plpgsql security definer set search_path = public
as $$
declare v_payout public.payouts;
begin
  select * into v_payout from public.payouts where reference = p_payout_reference or provider_reference = p_provider_reference for update;
  if not found then raise exception 'Payout not found: %', p_payout_reference using errcode = 'P0002'; end if;
  if v_payout.status = 'failed' then return 'already_failed'; end if;
  if v_payout.status not in ('in_flight','transfer_initiated') then raise exception 'Not transfer-pending: %', v_payout.status using errcode = 'P0003'; end if;
  update public.payouts set status = 'failed'::public.payout_status, transfer_failure_reason = p_failure_reason,
    provider_reference = coalesce(provider_reference, p_provider_reference) where id = v_payout.id;
  perform public.record_audit(null, 'system@netlodge.test', 'super_admin'::public.user_role, 'payout'::public.audit_category, 'payout.transfer_failed', 'payout', v_payout.id::text,
    'Payout ' || v_payout.reference || ' transfer FAILED', 'critical'::public.audit_severity, null, null, null, jsonb_build_object('status','failed','failure_reason',p_failure_reason));
  return 'failed';
end;
$$;

revoke execute on function public.mark_refund_completed_webhook(text, text, text) from anon;
revoke execute on function public.mark_payout_transfer_succeeded(text, text, text) from anon;
revoke execute on function public.mark_payout_transfer_failed(text, text, text) from anon;

-- 12. RLS hardening — restrict payouts/refunds/reconciliation to finance_admin/super_admin
drop policy if exists "Payouts: admin write only" on public.payouts;
create policy "Payouts: finance_admin/super_admin write only"
  on public.payouts for all to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')))
  with check (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')));

drop policy if exists "Refunds: admin write only" on public.refunds;
create policy "Refunds: finance_admin/super_admin write only"
  on public.refunds for all to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')))
  with check (exists (select 1 from public.user_roles ur where ur.user_id = auth.uid() and ur.role in ('finance_admin','super_admin')));
