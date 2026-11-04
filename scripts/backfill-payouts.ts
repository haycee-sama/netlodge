import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false }});

async function main() {
  // Get all successful payments
  const { data: payments } = await sb.from("payments")
    .select("id, reference, booking_id")
    .eq("status", "successful")
    .eq("confirmed_by_backend", true);
  
  console.log(`Found ${payments?.length ?? 0} successful payments`);
  
  for (const p of payments ?? []) {
    // Check if payout exists
    const { data: existing } = await sb.from("payouts").select("id").eq("booking_id", p.booking_id).limit(1);
    if (existing && existing.length > 0) {
      console.log(`  ${p.reference}: payout already exists ✅`);
      continue;
    }
    
    // Call schedule_payout_for_payment RPC
    const { data, error } = await sb.rpc("schedule_payout_for_payment", {
      p_payment_id: p.id,
      p_actor_email: "system.backfill@netlodge",
    });
    
    if (error) {
      console.log(`  ${p.reference}: ❌ ${error.message}`);
    } else {
      console.log(`  ${p.reference}: ✅ payout scheduled (${data})`);
    }
  }
  
  // Verify
  const { data: allPayouts } = await sb.from("payouts").select("reference, status, gross_kobo, net_kobo, platform_fee_kobo");
  console.log(`\n=== All payouts (${allPayouts?.length ?? 0}) ===`);
  allPayouts?.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100}`));
}
main();
