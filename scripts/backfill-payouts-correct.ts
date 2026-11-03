import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false }});

async function main() {
  const { data: payments } = await sb.from("payments")
    .select("id, reference, booking_id, amount_kobo, fee_kobo")
    .eq("status", "successful").eq("confirmed_by_backend", true);
  
  console.log(`Found ${payments?.length ?? 0} successful payments`);
  
  for (const p of payments ?? []) {
    // Check if payout exists
    const { data: existing } = await sb.from("payouts").select("id").eq("booking_id", p.booking_id).limit(1);
    if (existing && existing.length > 0) { console.log(`  ${p.reference}: already has payout ✅`); continue; }
    
    // Get landlord
    const { data: booking } = await sb.from("bookings").select("property_id").eq("id", p.booking_id).single();
    const { data: property } = await sb.from("properties").select("landlord_id").eq("id", booking?.property_id).single();
    if (!property) { console.log(`  ${p.reference}: no property ❌`); continue; }
    
    const commission = Math.round(Number(p.amount_kobo) * 0.05); // 5% commission
    const net = Number(p.amount_kobo) - commission;
    const ref = `NLG-PAYOUT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    
    // Insert with CORRECT columns only (no payment_id, paystack_fee_kobo, recipient_code)
    const { error } = await sb.from("payouts").insert({
      reference: ref,
      booking_id: p.booking_id,
      landlord_id: property.landlord_id,
      gross_kobo: Number(p.amount_kobo),
      platform_fee_kobo: commission,
      net_kobo: net,
      bank_account_masked: "Not configured",
      status: "scheduled",
      scheduled_for: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      eligibility_flags: [],
    });
    
    console.log(`  ${p.reference}: ${error ? "❌ " + error.message : "✅ payout ₦" + net / 100 + " (commission ₦" + commission / 100 + ")"}`);
  }
  
  // Verify
  const { data: all } = await sb.from("payouts").select("reference, status, gross_kobo, net_kobo, platform_fee_kobo, bank_account_masked");
  console.log(`\n=== Payouts (${all?.length ?? 0} total) ===`);
  all?.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100} bank=${p.bank_account_masked}`));
}
main();
