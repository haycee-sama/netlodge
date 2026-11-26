-- ===========================================================================
-- NetLodge — Migration 0064: Fix ambiguous column reference in get_booking_pricing
-- ===========================================================================
-- The get_booking_pricing RPC (migration 0049) has an ambiguous column
-- reference on line 41:
--
--   select referrer_user_id into v_referrer
--   from public.referrals
--   where referred_user_id = p_student_id
--     and status = 'qualified'
--   order by attributed_at desc
--   limit 1;
--
-- The name `referrer_user_id` is ambiguous because:
--   1. The function's return type (TABLE(...referrer_user_id uuid...))
--      creates a PL/pgSQL variable named `referrer_user_id`
--   2. The `public.referrals` table also has a column named `referrer_user_id`
--
-- PostgreSQL cannot determine which one is meant → ERROR:
--   "column reference 'referrer_user_id' is ambiguous"
--
-- This caused ALL pricing API calls to fail with HTTP 500
-- "Pricing calculation failed", which blocked the entire booking flow
-- (the room detail page shows "Pricing unavailable" and the "Place hold"
-- button stays disabled).
--
-- Fix: alias the referrals table and qualify the column reference:
--   select r.referrer_user_id into v_referrer
--   from public.referrals r
--   where ...
--
-- The function body is otherwise unchanged from migration 0049.
-- ===========================================================================

create or replace function public.get_booking_pricing(
  p_unit_id uuid,
  p_check_in date default null,
  p_check_out date default null,
  p_rental_period rental_period default 'annual',
  p_student_id uuid default null
)
returns table (
  rent_kobo bigint,
  service_fee_kobo bigint,
  finding_fee_kobo bigint,
  legal_fee_kobo bigint,
  caution_fee_kobo bigint,
  total_kobo bigint,
  currency text,
  rental_period rental_period,
  service_fee_rate_pct numeric,
  finding_fee_rate_pct numeric,
  referrer_user_id uuid,
  fee_rule_version text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rent        bigint;
  v_service     bigint;
  v_finding     bigint;
  v_legal       bigint;
  v_caution     bigint;
  v_total       bigint;
  v_service_rate numeric := 0.0550;
  v_finding_rate numeric := 0.1000;
  v_rule_version text := '2026.01';
  v_referrer    uuid;
  v_is_repeat   boolean := false;
begin
  -- Resolve the unit + rent
  -- FIX: alias the table as 'u' and qualify ALL column references because
  -- the function's return type (TABLE(rent_kobo, caution_fee_kobo, ...))
  -- creates PL/pgSQL variables with the same names as the units table columns.
  select u.rent_kobo, u.caution_fee_kobo, u.legal_fee_kobo into v_rent, v_caution, v_legal
  from public.units u where u.id = p_unit_id;
  if not found then raise exception 'Unit not found'; end if;

  -- Default dates
  if p_check_in is null then p_check_in := current_date; end if;
  if p_check_out is null then
    p_check_out := case p_rental_period
      when 'annual' then p_check_in + interval '365 days'
      when 'quarterly' then p_check_in + interval '91 days'
      when 'semester' then p_check_in + interval '152 days'
      when 'monthly' then p_check_in + interval '30 days'
    end;
  end if;

  -- Check for prior qualifying booking at this property (same-property waiver)
  if p_student_id is not null then
    select exists (
      select 1 from public.bookings b
      join public.booking_items bi on bi.booking_id = b.id
      where bi.unit_id = p_unit_id
        and b.student_id = p_student_id
        and b.status in ('confirmed','checked_in','occupied','checked_out','completed')
    ) into v_is_repeat;
  end if;

  -- Compute fees
  v_service := round(v_rent * v_service_rate)::bigint;
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility (only for initial bookings).
  -- FIX: alias the table as 'r' and qualify the column as 'r.referrer_user_id'
  -- to avoid ambiguity with the PL/pgSQL variable created by the return type.
  if not v_is_repeat and p_student_id is not null then
    select r.referrer_user_id into v_referrer
    from public.referrals r
    where r.referred_user_id = p_student_id
      and r.status = 'qualified'
    order by r.attributed_at desc
    limit 1;
  end if;

  return query select
    v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version;
end;
$$;

-- Grants: keep the same as before (authenticated can call for pricing;
-- service_role for internal use).
grant execute on function public.get_booking_pricing(uuid, date, date, rental_period, uuid) to authenticated;
grant execute on function public.get_booking_pricing(uuid, date, date, rental_period, uuid) to service_role;
