import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";

const FIXED_FN = `
CREATE OR REPLACE FUNCTION public.schedule_payout_for_payment(
  p_payment_id uuid, p_actor_email text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare
  v_payment public.payments%rowtype;
  v_booking public.bookings%rowtype;
  v_landlord_id uuid;
  v_commission_pct numeric;
  v_platform_fee bigint;
  v_paystack_fee bigint;
  v_net bigint;
  v_payout_ref text;
  v_existing uuid;
  v_bank_mask text;
  v_recipient_code text;
  v_bank_account public.landlord_bank_accounts%rowtype;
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
  select cast(value as numeric) into v_commission_pct from public.platform_settings where key = 'commission.default_rate';
  if v_commission_pct is null then v_commission_pct := 5.0; end if;
  v_platform_fee := round(v_payment.amount_kobo * v_commission_pct / 100);
  v_paystack_fee := v_payment.fee_kobo;
  v_net := v_payment.amount_kobo - v_platform_fee - v_paystack_fee;
  v_payout_ref := 'NLG-PAYOUT-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);
  select * into v_bank_account from public.landlord_bank_accounts where landlord_id = v_landlord_id and is_active = true limit 1;
  if v_bank_account.account_number_masked is not null then
    v_bank_mask := v_bank_account.account_number_masked;
    v_recipient_code := v_bank_account.paystack_recipient_code;
  else
    v_bank_mask := 'Not configured';
    v_recipient_code := null;
  end if;
  insert into public.payouts (
    reference, booking_id, landlord_id, payment_id,
    gross_kobo, platform_fee_kobo, paystack_fee_kobo, net_kobo,
    bank_account_masked, recipient_code, status, scheduled_for
  ) values (
    v_payout_ref, v_payment.booking_id, v_landlord_id, p_payment_id,
    v_payment.amount_kobo, v_platform_fee, v_paystack_fee, v_net,
    v_bank_mask, v_recipient_code, 'scheduled', now() + interval '168 hours'
  );
  return 'payout_scheduled';
end;
$$;`;

async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply the fixed function
  await client.query(FIXED_FN);
  console.log("✅ schedule_payout_for_payment fixed (using md5 instead of gen_random_bytes)");
  
  // Backfill payouts
  const { rows: payments } = await client.query(
    "select id, reference from payments where status = 'successful' and confirmed_by_backend = true"
  );
  console.log(`Found ${payments.length} successful payments`);
  
  for (const p of payments) {
    const { rows } = await client.query("select id from payouts where booking_id = (select booking_id from payments where id = $1) limit 1", [p.id]);
    if (rows.length > 0) { console.log(`  ${p.reference}: already has payout ✅`); continue; }
    
    const result = await client.query("select public.schedule_payout_for_payment($1, 'system.backfill@netlodge')", [p.id]);
    console.log(`  ${p.reference}: ${result.rows[0].schedule_payout_for_payment}`);
  }
  
  // Verify
  const { rows: payouts } = await client.query("select reference, status, gross_kobo, net_kobo, platform_fee_kobo, bank_account_masked from payouts order by created_at desc");
  console.log(`\n=== Payouts (${payouts.length} total) ===`);
  payouts.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100} bank=${p.bank_account_masked}`));
  
  await client.end();
}
main().catch(e => console.error(e.message));
