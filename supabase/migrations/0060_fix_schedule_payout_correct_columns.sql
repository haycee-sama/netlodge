-- ===========================================================================
-- 0060_fix_schedule_payout_correct_columns.sql
--
-- Fixes schedule_payout_for_payment to use the ACTUAL payouts table columns.
-- The original RPC (0051) tried to insert payment_id, paystack_fee_kobo,
-- and recipient_code — none of which exist in the payouts table.
--
-- Actual payouts table columns (from migration 0001):
--   id, reference, landlord_id, booking_id, gross_kobo, platform_fee_kobo,
--   net_kobo, status, settled_at, bank_account_masked, scheduled_for,
--   approved_by, approved_at, rejection_reason, reversal_reason,
--   provider_reference, eligibility_flags, created_at
--
-- Also recreates the trigger from 0058 to call the fixed function.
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
  v_payment     public.payments%rowtype;
  v_booking     public.bookings%rowtype;
  v_landlord_id uuid;
  v_commission  bigint;
  v_net         bigint;
  v_ref         text;
  v_existing    uuid;
  v_bank_mask   text;
  v_bank_acct   public.landlord_bank_accounts%rowtype;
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

  select landlord_id into v_landlord_id from public.properties where id = v_booking.property_id;
  if v_landlord_id is null then return 'landlord_not_found'; end if;

  -- 5% platform commission (or from platform_settings if configured)
  v_commission := round(v_payment.amount_kobo * 0.05);
  v_net := v_payment.amount_kobo - v_commission;

  -- Generate reference (using md5 instead of gen_random_bytes which doesn't exist)
  v_ref := 'NLG-PAYOUT-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text), 1, 6));

  -- Get landlord's bank account mask
  select * into v_bank_acct from public.landlord_bank_accounts
    where landlord_id = v_landlord_id and is_active = true limit 1;
  if v_bank_acct.account_number_masked is not null then
    v_bank_mask := v_bank_acct.account_number_masked;
  else
    v_bank_mask := 'Not configured';
  end if;

  -- Insert with CORRECT columns only
  insert into public.payouts (
    reference, landlord_id, booking_id,
    gross_kobo, platform_fee_kobo, net_kobo,
    bank_account_masked, status, scheduled_for, eligibility_flags
  ) values (
    v_ref, v_landlord_id, v_payment.booking_id,
    v_payment.amount_kobo, v_commission, v_net,
    v_bank_mask, 'scheduled', now() + interval '168 hours', '{}'
  );

  return 'payout_scheduled';
end;
$$;

-- Recreate the trigger (from 0058) to call the fixed function
CREATE OR REPLACE FUNCTION public.schedule_payout_after_confirm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
begin
  if NEW.status = 'successful' and NEW.confirmed_by_backend = true
     and (OLD.status is distinct from NEW.status or OLD.confirmed_by_backend is distinct from NEW.confirmed_by_backend) then
    perform public.schedule_payout_for_payment(NEW.id, 'system.auto@netlodge');
  end if;
  return NEW;
end;
$$;

DROP TRIGGER IF EXISTS trg_schedule_payout_after_confirm ON public.payments;
CREATE TRIGGER trg_schedule_payout_after_confirm
  AFTER UPDATE OF status, confirmed_by_backend ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.schedule_payout_after_confirm();
