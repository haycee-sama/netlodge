import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false }});
async function main() {
  const { data: payments } = await sb.from("payments").select("id, reference, status, booking_id, amount_kobo").eq("status", "successful").limit(10);
  console.log("=== Successful payments ===");
  payments?.forEach(p => console.log(`  ${p.reference}: ${p.status} ₦${Number(p.amount_kobo)/100} booking=${p.booking_id}`));
  
  const { data: payouts } = await sb.from("payouts").select("*").limit(10);
  console.log(`\n=== Payouts (${payouts?.length ?? 0} total) ===`);
  payouts?.forEach(p => console.log(`  ${p.reference}: ${p.status} net=₦${Number(p.net_kobo)/100} booking=${p.booking_id}`));
  
  // Check if any booking has a payment but no payout
  if (payments && payments.length > 0) {
    for (const p of payments) {
      const hasPayout = payouts?.some(po => po.booking_id === p.booking_id);
      console.log(`\n  Payment ${p.reference} → payout: ${hasPayout ? "YES ✅" : "NO ❌"}`);
    }
  }
}
main();
