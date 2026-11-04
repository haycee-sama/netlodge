-- ===========================================================================
-- 0059_fix_schedule_payout_column_name.sql
--
-- FIX: schedule_payout_for_payment() referenced v_payment.paystack_fee_kobo
-- but the payments table column is named fee_kobo (not paystack_fee_kobo).
-- This caused the RPC to fail with:
--   record "v_payment" has no field "paystack_fee_kobo"
--
-- Fix: recreate the function using v_payment.fee_kobo.
-- Then backfill payouts for the 3 existing successful payments.
-- ===========================================================================

CREATE OR REPLACE FUNCTION public.schedule_payout_for_payment(
  p_payment_id uuid,
  p_actor_email text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_payment        public.payments%rowtype;
  v_booking        public.bookings%rowtype;
  v_property_id    uuid;
  v_landlord_id    uuid;
  v_commission_pct numeric;
  v_delay_hours    integer;
  v_platform_fee   bigint;
  v_paystack_fee   bigint;
  v_net            bigint;
  v_payout_ref     text;
  v_existing       uuid;
  v_bank_mask      text;
  v_recipient_code text;
  v_bank_account   public.landlord_bank_accounts%rowtype;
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

  -- Commission rate from platform_settings
  select cast(value as numeric) into v_commission_pct
    from public.platform_settings where key = 'commission.default_rate';
  if v_commission_pct is null then v_commission_pct := 5.0; end if;

  -- Payout delay
  select cast(value as integer) into v_delay_hours
    from public.platform_settings where key = 'payout.delay_hours';
  if v_delay_hours is null then v_delay_hours := 168; end if; -- 7 days default

  -- Calculate fees
  v_platform_fee := round(v_payment.amount_kobo * v_commission_pct / 100);
  v_paystack_fee := v_payment.fee_kobo;  -- FIXED: was paystack_fee_kobo
  v_net := v_payment.amount_kobo - v_platform_fee - v_paystack_fee;

  -- Generate payout reference
  v_payout_ref := 'NLG-PAYOUT-' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));

  -- Get landlord's active bank account
  select * into v_bank_account from public.landlord_bank_accounts
    where landlord_id = v_landlord_id and is_active = true limit 1;

  if v_bank_account.account_number_masked is not null then
    v_bank_mask := v_bank_account.account_number_masked;
    v_recipient_code := v_bank_account.paystack_recipient_code;
  else
    v_bank_mask := 'Not configured';
    v_recipient_code := null;
  end if;

  -- Insert payout
  insert into public.payouts (
    reference, booking_id, landlord_id, payment_id,
    gross_kobo, platform_fee_kobo, paystack_fee_kobo, net_kobo,
    bank_account_masked, recipient_code,
    status, scheduled_for
  ) values (
    v_payout_ref, v_payment.booking_id, v_landlord_id, p_payment_id,
    v_payment.amount_kobo, v_platform_fee, v_paystack_fee, v_net,
    v_bank_mask, v_recipient_code,
    'scheduled', now() + (v_delay_hours || ' hours')::interval
  );

  -- Record audit
  perform public.record_audit(
    v_landlord_id, p_actor_email, 'super_admin'::public.user_role,
    'payout'::public.audit_category, 'payout.scheduled',
    'payout', v_payout_ref,
    'Payout scheduled: ' || v_payout_ref || ' for ₦' || (v_net / 100)::text || ' (net)',
    'info'::public.audit_severity
  );

  return 'payout_scheduled';
end;
$$;

-- Backfill payouts for existing successful payments
do $$
declare
  p_rec record;
  p_result text;
  p_count integer := 0;
begin
  for p_rec in
    select p.id, p.reference
    from public.payments p
    where p.status = 'successful' and p.confirmed_by_backend = true
  loop
    select public.schedule_payout_for_payment(p_rec.id, 'system.backfill@netlodge') into p_result;
    raise notice 'Payment %: %', p_rec.reference, p_result;
    if p_result = 'payout_scheduled' then p_count := p_count + 1; end if;
  end loop;
  raise notice 'Backfilled % payouts', p_count;
end $$;
