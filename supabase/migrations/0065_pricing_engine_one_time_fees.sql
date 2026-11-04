-- ===========================================================================
-- NetLodge Migration 0065: Pricing Engine + One-Time Fee Eligibility (M2)
-- ===========================================================================
-- This migration updates the pricing engine to:
--   1. Accept an optional p_student_id parameter in get_booking_pricing()
--   2. Calculate legal_fee from rentable_units.legal_fee_rate_pct (added in 0063)
--   3. Calculate caution_deposit from rentable_units.caution_deposit_rate_pct
--      (when rate > 0), falling back to the absolute caution_deposit_kobo
--   4. Exclude one-time fees (caution + legal) when the student has already
--      paid them for this property (student_property_fees_paid status in
--      'paid' or 'partially_refunded')
--   5. Return legal_fee_kobo and legal_fee_rate_pct in the result set
--   6. Update create_booking() to:
--      a. Pass p_student_id to get_booking_pricing()
--      b. Snapshot service_fee_rate_pct, legal_fee_kobo, legal_fee_rate_pct,
--         commission_rate_pct on the bookings row
--      c. Create student_property_fees_paid records after booking creation
--
-- Dependencies: Migration 0063 (schema foundation) must be applied first.
--
-- Business rules implemented:
--   - Service fee: 5.5% of base rent ONLY (not on caution, legal, or other charges)
--   - Service fee is NON-REFUNDABLE (confirmed by owner)
--   - Caution deposit: landlord-defined % of base rent, refundable liability
--   - Legal fee: landlord-defined % of base rent, refundability per BD-3
--   - One-time fees charged only on first qualifying booking at a property
--   - Same-property renewal: one-time fees NOT re-charged
--   - Different property: one-time fees charged again (new property relationship)
--   - All amounts in integer kobo
--   - All percentage calculations use round() for deterministic rounding
-- ===========================================================================

-- ===========================================================================
-- 1. Update get_booking_pricing — add p_student_id + legal fee + one-time exclusion
-- ===========================================================================

drop function if exists public.get_booking_pricing(uuid) cascade;
drop function if exists public.get_booking_pricing(uuid, uuid) cascade;

create function public.get_booking_pricing(
  p_unit_id uuid,
  p_student_id uuid default null
)
returns table(
  base_rent_kobo bigint,
  additional_charges_kobo bigint,
  caution_deposit_kobo bigint,
  service_fee_rate_pct numeric,
  service_fee_kobo bigint,
  legal_fee_rate_pct numeric,
  legal_fee_kobo bigint,
  total_kobo bigint,
  period_days integer,
  rental_period text
)
language plpgsql
security definer
set search_path = public
as $$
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
begin
  -- Read authoritative unit prices including the new rate columns from 0063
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

  -- Compute caution deposit from rate if rate > 0, otherwise use absolute amount
  if v_caution_rate_pct > 0 then
    v_caution_deposit := round(v_period_rent::numeric * v_caution_rate_pct / 100.0)::bigint;
  end if;
  if v_caution_deposit is null or v_caution_deposit < 0 then
    v_caution_deposit := 0;
  end if;

  -- Compute legal fee from rate (always rate-based per BD-3)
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

  -- Sum additional charges (one_time + annual; monthly excluded from upfront)
  select coalesce(sum(amount_kobo), 0) into v_additional
  from public.additional_charges
  where unit_id = p_unit_id
    and frequency in ('one_time', 'annual');

  if v_additional is null or v_additional < 0 then
    v_additional := 0;
  end if;

  -- Service fee on base rent ONLY (not on caution, legal, or additional charges)
  v_service_fee := round(v_period_rent::numeric * v_rate_pct / 100.0)::bigint;

  -- One-time fee exclusion: if student_id is provided, check if caution + legal
  -- have already been paid for this property. If so, exclude them from pricing.
  if p_student_id is not null and v_property_id is not null then
    -- Check caution deposit
    select * into v_fee_paid
    from public.student_property_fees_paid
    where student_id = p_student_id
      and property_id = v_property_id
      and fee_type = 'caution_deposit'
      and status in ('paid', 'partially_refunded')
    limit 1;

    if found then
      -- Student already paid caution for this property — don't charge again
      v_caution_deposit := 0;
    end if;

    -- Check legal fee
    select * into v_fee_paid
    from public.student_property_fees_paid
    where student_id = p_student_id
      and property_id = v_property_id
      and fee_type = 'legal_fee'
      and status in ('paid', 'partially_refunded')
    limit 1;

    if found then
      -- Student already paid legal fee for this property — don't charge again
      v_legal_fee := 0;
    end if;
  end if;

  -- Total = rent + additional + caution + legal + service_fee
  v_total := v_period_rent + v_additional + v_caution_deposit + v_legal_fee + v_service_fee;

  return query select
    v_period_rent,
    v_additional,
    v_caution_deposit,
    v_rate_pct,
    v_service_fee,
    v_legal_rate_pct,
    v_legal_fee,
    v_total,
    v_period_days,
    v_rental_period;
end;
$$;

do $$ begin
  grant execute on function public.get_booking_pricing(uuid, uuid)
    to authenticated, anon, service_role;
exception when duplicate_object then null;
end $$;

-- ===========================================================================
-- 2. Update create_booking — snapshot new columns + create fee records
-- ===========================================================================

drop function if exists public.create_booking(uuid, uuid, date, date, rental_period) cascade;

create function public.create_booking(
  p_student_id uuid,
  p_unit_id uuid,
  p_check_in date,
  p_check_out date,
  p_rental_period rental_period
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id     uuid;
  v_unit_period     rental_period;
  v_active_count    integer;
  v_booking_id      uuid;
  v_reference       text;
  v_hold_expires    timestamptz;
  v_base_rent       bigint;
  v_additional      bigint;
  v_caution_deposit bigint;
  v_rate_pct        numeric;
  v_service_fee     bigint;
  v_legal_rate_pct  numeric;
  v_legal_fee       bigint;
  v_total           bigint;
  v_expected_days   integer;
  v_actual_days     integer;
  v_commission_pct  numeric;
  v_commission_str  text;
begin
  -- Auth check: caller must be the student
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if auth.uid() <> p_student_id then
    raise exception 'Caller must be the student' using errcode = '42501';
  end if;

  -- Validate inputs
  if p_check_in is null or p_check_out is null then
    raise exception 'Check-in and check-out dates are required';
  end if;
  if p_check_out <= p_check_in then
    raise exception 'Check-out must be after check-in';
  end if;

  -- Load unit with lock
  select property_id, rental_period into v_property_id, v_unit_period
  from public.rentable_units
  where id = p_unit_id
  for update;

  if not found then
    raise exception 'Room not found';
  end if;

  if v_property_id is null then
    raise exception 'Room has no associated property';
  end if;

  -- Validate rental period matches unit
  if p_rental_period::text <> v_unit_period::text then
    raise exception 'Booking period % does not match unit period %',
      p_rental_period, v_unit_period;
  end if;

  -- One active booking per student (global check)
  select count(*) into v_active_count
  from public.bookings
  where student_id = p_student_id
    and status in ('pending_payment', 'payment_initiated', 'confirmed', 'active');

  if v_active_count > 0 then
    raise exception 'You already have an active booking. Complete or cancel it first.';
  end if;

  -- Check room availability
  if exists(
    select 1 from public.bookings
    where rentable_unit_id = p_unit_id
    and status in ('pending_payment', 'payment_initiated', 'confirmed', 'active')
    and check_in < p_check_out
    and p_check_in < check_out
  ) then
    raise exception 'Room is already booked for the selected period';
  end if;

  -- =====================================================================
  -- Compute authoritative prices — NOW passes p_student_id for one-time
  -- fee exclusion (same-property renewal doesn't re-charge caution + legal)
  -- =====================================================================
  select base_rent_kobo, additional_charges_kobo, caution_deposit_kobo,
         service_fee_rate_pct, service_fee_kobo, legal_fee_rate_pct,
         legal_fee_kobo, total_kobo, period_days
    into v_base_rent, v_additional, v_caution_deposit,
         v_rate_pct, v_service_fee, v_legal_rate_pct,
         v_legal_fee, v_total, v_expected_days
  from public.get_booking_pricing(p_unit_id, p_student_id);

  -- Defensive: all amounts must be non-negative
  if v_base_rent < 0 or v_additional < 0 or v_caution_deposit < 0
     or v_service_fee < 0 or v_legal_fee < 0 or v_total < 0 then
    raise exception 'Computed booking amounts are invalid';
  end if;

  -- Validate date range matches period duration
  v_actual_days := p_check_out - p_check_in;
  if abs(v_actual_days - v_expected_days) > 2 then
    raise exception 'Booking duration (%) days does not match the % period (% days)',
      v_actual_days, p_rental_period, v_expected_days;
  end if;

  -- Read commission rate for snapshot (from agent_commission.rate or
  -- acquisition_fee.rate — the determination of which applies is Milestone 3)
  v_commission_pct := 0;
  select value into v_commission_str
  from public.platform_settings
  where key = 'agent_commission.rate';

  if v_commission_str is not null then
    begin
      v_commission_pct := v_commission_str::numeric;
    exception when others then
      v_commission_pct := 0;
    end;
  end if;

  -- Generate reference + hold expiry
  v_reference := 'NLG-BKG-' || upper(substr(md5(random()::text), 1, 6));
  v_hold_expires := now() + interval '24 hours';

  -- Create the booking with the authoritative cost snapshot.
  -- NOW includes: service_fee_rate_pct, legal_fee_kobo, legal_fee_rate_pct,
  -- commission_rate_pct (all snapshotted from the pricing function + settings)
  insert into public.bookings (
    reference, student_id, property_id, rentable_unit_id,
    status, current_step, check_in, check_out, rental_period,
    base_rent_kobo, additional_charges_kobo, caution_deposit_kobo,
    service_fee_kobo, service_fee_rate_pct,
    legal_fee_kobo, legal_fee_rate_pct,
    commission_rate_pct,
    total_kobo, paid_kobo, outstanding_kobo,
    hold_expires_at
  ) values (
    v_reference, p_student_id, v_property_id, p_unit_id,
    'pending_payment', 'booking_creation', p_check_in, p_check_out, p_rental_period,
    v_base_rent, v_additional, v_caution_deposit,
    v_service_fee, v_rate_pct,
    v_legal_fee, v_legal_rate_pct,
    v_commission_pct,
    v_total, 0, v_total,
    v_hold_expires
  )
  returning id into v_booking_id;

  -- Mark the room as held
  update public.rentable_units
  set status = 'held', active_hold_id = v_booking_id, updated_at = now()
  where id = p_unit_id;

  -- Record status history
  insert into public.booking_status_history (booking_id, to_status, changed_by)
  values (v_booking_id, 'pending_payment', p_student_id);

  -- =====================================================================
  -- Create student_property_fees_paid records for one-time fees charged.
  -- The unique(student_id, property_id, fee_type) constraint prevents
  -- duplicates even under concurrent booking attempts.
  -- Only create records for fees actually charged (amount > 0).
  -- =====================================================================
  if v_caution_deposit > 0 then
    insert into public.student_property_fees_paid (
      student_id, property_id, fee_type, booking_id,
      rate_pct, amount_kobo, rent_base_kobo, status
    ) values (
      p_student_id, v_property_id, 'caution_deposit', v_booking_id,
      case when v_caution_deposit > 0 and v_base_rent > 0
           then round(v_caution_deposit::numeric * 100.0 / v_base_rent::numeric, 2)
           else null end,
      v_caution_deposit, v_base_rent, 'paid'
    )
    on conflict (student_id, property_id, fee_type) do nothing;
  end if;

  if v_legal_fee > 0 then
    insert into public.student_property_fees_paid (
      student_id, property_id, fee_type, booking_id,
      rate_pct, amount_kobo, rent_base_kobo, status
    ) values (
      p_student_id, v_property_id, 'legal_fee', v_booking_id,
      v_legal_rate_pct,
      v_legal_fee, v_base_rent, 'paid'
    )
    on conflict (student_id, property_id, fee_type) do nothing;
  end if;

  return v_booking_id;
end;
$$;

do $$ begin
  grant execute on function public.create_booking(
    uuid, uuid, date, date, rental_period
  ) to authenticated, service_role;
exception when duplicate_object then null;
end $$;

-- ===========================================================================
-- 3. Comment
-- ===========================================================================

comment on function public.get_booking_pricing(uuid, uuid) is
  'Phase 2B Milestone 2: Accepts optional p_student_id. When provided, excludes one-time fees (caution + legal) already paid for this property. Returns legal_fee_kobo and legal_fee_rate_pct. Service fee is 5.5% of base rent ONLY (non-refundable).';

comment on function public.create_booking(uuid, uuid, date, date, rental_period) is
  'Phase 2B Milestone 2: Passes p_student_id to get_booking_pricing for one-time fee exclusion. Snapshots service_fee_rate_pct, legal_fee_kobo, legal_fee_rate_pct, commission_rate_pct on bookings row. Creates student_property_fees_paid records for caution + legal when charged.';
