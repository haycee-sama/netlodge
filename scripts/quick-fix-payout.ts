import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false }});
async function main() {
  // Direct insert payouts for the 3 successful payments
  const { data: payments } = await sb.from("payments").select("id, reference, booking_id, amount_kobo, fee_kobo").eq("status", "successful").eq("confirmed_by_backend", true);
  for (const p of payments ?? []) {
    const { data: booking } = await sb.from("bookings").select("property_id").eq("id", p.booking_id).single();
    if (!booking) continue;
    const { data: property } = await sb.from("properties").select("landlord_id").eq("id", booking.property_id).single();
    if (!property) continue;
    const commission = Math.round(Number(p.amount_kobo) * 0.05);
    const fee = Number(p.fee_kobo || 0);
    const net = Number(p.amount_kobo) - commission - fee;
    const ref = `NLG-PAYOUT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const { error } = await sb.from("payouts").insert({
      reference: ref, booking_id: p.booking_id, landlord_id: property.landlord_id,
      payment_id: p.id, gross_kobo: p.amount_kobo, platform_fee_kobo: commission,
      paystack_fee_kobo: fee, net_kobo: net, bank_account_masked: "Not configured",
      status: "scheduled", scheduled_for: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    console.log(`${p.reference}: ${error ? "❌ " + error.message : "✅ payout ₦" + net / 100}`);
  }
  const { data: all } = await sb.from("payouts").select("reference, status, gross_kobo, net_kobo, platform_fee_kobo");
  console.log(`\nTotal payouts: ${all?.length ?? 0}`);
  all?.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100}`));
}
main();
