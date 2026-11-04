-- ===========================================================================
-- 0074_agent_fee_rules_and_landlord_fee.sql
-- ===========================================================================
-- Business rules for agent fee and landlord fee:
--
-- AGENT FEE (10% of base rent, paid by STUDENT):
--   - First-time booking at a property + referred by agent → fee goes to agent
--   - First-time booking at a property + NOT referred → fee goes to NetLodge
--   - Renewal or re-booking at SAME property → NO agent fee
--   - Booking at a DIFFERENT property → agent fee IS charged
--
-- LANDLORD FEE (5.5% of base rent, paid by LANDLORD):
--   - Deducted from each successful payout
--   - Separate from the student's service fee
--   - Configurable via platform_settings key 'landlord.payout_fee_rate'
--
-- Changes:
-- 1. Update get_booking_pricing to exclude agent fee for same-property renewals
-- 2. Update schedule_payout_for_payment to deduct 5.5% landlord fee from payout
-- 3. Add landlord.payout_fee_rate to platform_settings (default 5.5%)
-- ===========================================================================

-- 3. Add landlord fee rate to platform_settings
INSERT INTO public.platform_settings (key, label, description, type, value, unit, category, requires_reauth)
VALUES (
  'landlord.payout_fee_rate',
  'Landlord payout fee rate',
  '5.5% of base rent — deducted from each successful payout to the landlord. This is the platform fee the landlord pays for using NetLodge.',
  'percentage', '5.5', '%', 'payments', true
)
ON CONFLICT (key) DO NOTHING;

-- 1. Update get_booking_pricing to exclude agent fee for same-property renewals
CREATE OR REPLACE FUNCTION public.get_booking_pricing(p_unit_id uuid, p_student_id uuid DEFAULT NULL::uuid)
RETURNS TABLE(
  base_rent_kobo bigint,
  additional_charges_kobo bigint,
  caution_deposit_kobo bigint,
  commission_rate_pct numeric,
  commission_kobo bigint,
  service_fee_rate_pct numeric,
  service_fee_kobo bigint,
  legal_fee_rate_pct numeric,
  legal_fee_kobo bigint,
  total_kobo bigint,
  period_days integer,
  rental_period text,
  is_renewal boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_period_rent       bigint;
  v_caution_deposit   bigint;
  v_caution_rate_pct  numeric;
  v_legal_rate_pct    numeric;
  v_legal_fee         bigint;
  v_rate_str          text;
  v_rate_pct          numeric;
  v_additional        bigint;
  v_service_fee       bigint;
  v_total             bigint;
  v_period_days       integer;
  v_rental_period     text;
  v_property_id       uuid;
  v_fee_paid          record;
  v_commission_pct    numeric;
  v_commission_kobo   bigint;
  v_commission_str    text;
  v_is_renewal        boolean := false;
  v_existing_booking  uuid;
begin
  -- Read authoritative unit prices
  select ru.period_rent_kobo,
         coalesce(ru.caution_deposit_kobo, 0),
         coalesce(ru.caution_deposit_rate_pct, 0),
         coalesce(ru.legal_fee_rate_pct, 0),
         ru.rental_period::text,
         ru.property_id
    into v_period_rent, v_caution_deposit, v_caution_rate_pct,
         v_legal_rate_pct, v_rental_period, v_property_id
  from public.rentable_units ru
  where ru.id = p_unit_id;

  if not found then
    raise exception 'Room not found';
  end if;

  if v_period_rent is null or v_period_rent < 0 then
    raise exception 'Room has invalid period rent';
  end if;

  -- Compute caution deposit from rate if rate > 0
  if v_caution_rate_pct > 0 then
    v_caution_deposit := round(v_period_rent::numeric * v_caution_rate_pct / 100.0)::bigint;
  end if;
  if v_caution_deposit is null or v_caution_deposit < 0 then
    v_caution_deposit := 0;
  end if;

  -- Compute legal fee from rate
  if v_legal_rate_pct > 0 then
    v_legal_fee := round(v_period_rent::numeric * v_legal_rate_pct / 100.0)::bigint;
  else
    v_legal_fee := 0;
  end if;

  -- Determine period days
  case v_rental_period
    when 'annual'    then v_period_days := 365;
    when 'quarterly' then v_period_days := 91;
    when 'semester'  then v_period_days := 152;
    when 'biannual'  then v_period_days := 183;
    when 'monthly'   then v_period_days := 30;
    else
      raise exception 'Unsupported rental period: %', v_rental_period;
  end case;

  -- Read service fee rate from platform_settings (5.5% of base rent ONLY)
  v_rate_pct := 0;
  select value into v_rate_str
  from public.platform_settings
  where key = 'booking.service_fee_rate';

  if v_rate_str is not null then
    begin
      v_rate_pct := v_rate_str::numeric;
      if v_rate_pct is null or v_rate_pct < 0 or v_rate_pct > 100 then
        v_rate_pct := 0;
      end if;
    exception when others then
      v_rate_pct := 0;
    end;
  end if;

  -- Read agent commission rate from platform_settings (10% of base rent)
  v_commission_pct := 0;
  select value into v_commission_str
  from public.platform_settings
  where key = 'commission.default_rate';

  if v_commission_str is not null then
    begin
      v_commission_pct := v_commission_str::numeric;
      if v_commission_pct is null or v_commission_pct < 0 or v_commission_pct > 100 then
        v_commission_pct := 0;
      end if;
    exception when others then
      v_commission_pct := 0;
    end;
  end if;

  -- Sum additional charges
  select coalesce(sum(amount_kobo), 0) into v_additional
  from public.additional_charges
  where unit_id = p_unit_id
    and frequency in ('one_time', 'annual');

  if v_additional is null or v_additional < 0 then
    v_additional := 0;
  end if;

  -- Service fee on base rent ONLY
  v_service_fee := round(v_period_rent::numeric * v_rate_pct / 100.0)::bigint;

  -- AGENT FEE LOGIC:
  -- Check if student has an existing booking at the SAME property.
  -- If so, this is a renewal/re-booking → NO agent fee.
  -- If student_id is NULL (anonymous browse), assume first-time (show fee).
  v_commission_kobo := 0;
  if p_student_id is not null and v_property_id is not null then
    -- Check for existing booking at the same property (any room)
    select id into v_existing_booking
    from public.bookings b
    where b.student_id = p_student_id
      and b.property_id = v_property_id
      and b.status in ('confirmed', 'active', 'completed', 'pending_payment', 'payment_initiated')
    limit 1;

    if found then
      -- Student already booked at this property → renewal, no agent fee
      v_is_renewal := true;
      v_commission_kobo := 0;
    else
      -- First-time booking at this property → charge agent fee
      v_is_renewal := false;
      v_commission_kobo := round(v_period_rent::numeric * v_commission_pct / 100.0)::bigint;
    end if;
  else
    -- Anonymous browse (no student_id) → show full pricing including agent fee
    v_commission_kobo := round(v_period_rent::numeric * v_commission_pct / 100.0)::bigint;
    v_is_renewal := false;
  end if;

  -- One-time fee exclusion: if student already paid caution/legal for this property
  if p_student_id is not null and v_property_id is not null then
    select * into v_fee_paid
    from public.student_property_fees_paid
    where student_id = p_student_id
      and property_id = v_property_id
      and fee_type = 'caution_deposit'
      and status in ('paid', 'partially_refunded')
    limit 1;

    if found then
      v_caution_deposit := 0;
    end if;

    select * into v_fee_paid
    from public.student_property_fees_paid
    where student_id = p_student_id
      and property_id = v_property_id
      and fee_type = 'legal_fee'
      and status in ('paid', 'partially_refunded')
    limit 1;

    if found then
      v_legal_fee := 0;
    end if;
  end if;

  -- Total = rent + additional + caution + commission + legal + service_fee
  v_total := v_period_rent + v_additional + v_caution_deposit + v_commission_kobo + v_legal_fee + v_service_fee;

  return query select
    v_period_rent,
    v_additional,
    v_caution_deposit,
    v_commission_pct,
    v_commission_kobo,
    v_rate_pct,
    v_service_fee,
    v_legal_rate_pct,
    v_legal_fee,
    v_total,
    v_period_days,
    v_rental_period,
    v_is_renewal;
end;
$function$;

-- 2. Update schedule_payout_for_payment to deduct 5.5% landlord fee
CREATE OR REPLACE FUNCTION public.schedule_payout_for_payment(
  p_payment_id uuid, p_actor_email text DEFAULT NULL::text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_payment        public.payments%rowtype;
  v_booking        public.bookings%rowtype;
  v_property_id    uuid;
  v_landlord_id    uuid;
  v_commission_kobo bigint;
  v_service_fee_kobo bigint;
  v_landlord_fee_pct numeric;
  v_landlord_fee   bigint;
  v_platform_fee   bigint;
  v_paystack_fee   bigint;
  v_net            bigint;
  v_payout_ref     text;
  v_existing       uuid;
  v_bank_mask      text;
  v_recipient_code text;
  v_fee_str        text;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then return 'payment_not_found'; end if;

  select id into v_existing from public.payouts where booking_id = v_payment.booking_id limit 1;
  if found then return 'payout_already_exists'; end if;

  if v_payment.status <> 'successful' or not v_payment.confirmed_by_backend then
    return 'payment_not_confirmed';
  end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  if not found then return 'booking_not_found'; end if;

  select id, landlord_id into v_property_id, v_landlord_id
    from public.properties where id = v_booking.property_id;
  if v_landlord_id is null then return 'landlord_not_found'; end if;

  -- Commission (agent fee) from the booking record
  v_commission_kobo := coalesce(v_booking.commission_kobo, 0);

  -- Service fee from the booking record
  v_service_fee_kobo := coalesce(v_booking.service_fee_kobo, 0);

  -- Landlord fee: 5.5% of base rent (deducted from landlord's payout)
  v_landlord_fee_pct := 0;
  select value into v_fee_str
  from public.platform_settings
  where key = 'landlord.payout_fee_rate';

  if v_fee_str is not null then
    begin
      v_landlord_fee_pct := v_fee_str::numeric;
      if v_landlord_fee_pct is null or v_landlord_fee_pct < 0 or v_landlord_fee_pct > 100 then
        v_landlord_fee_pct := 0;
      end if;
    exception when others then
      v_landlord_fee_pct := 0;
    end;
  end if;

  v_landlord_fee := round(v_booking.base_rent_kobo::numeric * v_landlord_fee_pct / 100.0)::bigint;

  -- Platform fee = commission (agent fee) + service fee + landlord fee
  -- Commission and service fee are paid by the student (in the total)
  -- Landlord fee is deducted from the landlord's share
  v_platform_fee := v_commission_kobo + v_service_fee_kobo + v_landlord_fee;
  v_paystack_fee := coalesce(v_payment.actual_fee_kobo, v_payment.fee_kobo, 0);

  -- Landlord net = total paid - platform fees - paystack fee
  -- (total includes base rent + caution + commission + service fee + legal + additional)
  -- So landlord gets: base rent + caution + legal + additional - landlord_fee - paystack_fee
  v_net := v_payment.amount_kobo - v_platform_fee - v_paystack_fee;
  if v_net < 0 then
    v_net := 0;
  end if;

  -- Generate a unique payout reference
  v_payout_ref := 'NLG-PAYOUT-' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));

  -- Look up the landlord's active verified bank account
  select account_number_masked, paystack_recipient_code
    into v_bank_mask, v_recipient_code
    from public.landlord_bank_accounts
    where landlord_id = v_landlord_id
      and is_active = true
      and is_verified = true
    limit 1;

  insert into public.payouts (
    reference, landlord_id, booking_id,
    gross_kobo, platform_fee_kobo, net_kobo,
    status, bank_account_masked, scheduled_for,
    eligibility_flags
  ) values (
    v_payout_ref, v_landlord_id, v_booking.id,
    v_payment.amount_kobo, v_platform_fee, v_net,
    'scheduled',
    coalesce(v_bank_mask, 'PENDING_VERIFICATION'),
    now() + interval '24 hours',
    case when v_recipient_code is null then array['missing_bank_account'] else array[]::text[] end
  )
  on conflict (reference) do nothing
  returning id into v_existing;

  if v_existing is null then
    return 'payout_already_exists';
  end if;

  -- Record audit
  perform public.record_audit(
    p_actor_id    := null,
    p_actor_email := coalesce(p_actor_email, 'system.schedule_payout@system.netlodge.com'),
    p_actor_role  := 'super_admin'::public.user_role,
    p_category    := 'payout'::public.audit_category,
    p_action      := 'payout.scheduled',
    p_resource_type := 'payout',
    p_resource_id := v_existing::text,
    p_summary     := format('Scheduled payout %s for landlord %s: gross=₦%s, platform_fee=₦%s (commission=₦%s, service_fee=₦%s, landlord_fee=₦%s), paystack_fee=₦%s, net=₦%s',
                            v_payout_ref, v_landlord_id,
                            v_payment.amount_kobo, v_platform_fee,
                            v_commission_kobo, v_service_fee_kobo, v_landlord_fee,
                            v_paystack_fee, v_net),
    p_severity    := 'info'::public.audit_severity
  );

  return 'scheduled';
end;
$function$;

NOTIFY pgrst, 'reload schema';
