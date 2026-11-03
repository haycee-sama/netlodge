import { createClient } from "@supabase/supabase-js";
const sb = createClient("https://psmjjypiulliudepiurx.supabase.co", process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false }});
async function main() {
  // Try selecting with * to see all columns
  const { data, error } = await sb.from("payouts").select("*").limit(1);
  if (error) { console.log("Error:", error.message); }
  if (data && data.length > 0) {
    console.log("Columns:", Object.keys(data[0]).join(", "));
  } else {
    console.log("No rows. Trying to get columns from information_schema...");
    // Use RPC to query columns
    const { data: result } = await sb.rpc("platform_metrics");
    // Can't query information_schema directly via Supabase JS. Let me try inserting with minimal fields.
    const { error: insertErr } = await sb.from("payouts").insert({
      reference: "TEST-CHECK-COLUMNS",
      booking_id: "00000000-0000-0000-0000-000000000000",
      landlord_id: "00000000-0000-0000-0000-000000000000",
      gross_kobo: 0,
      platform_fee_kobo: 0,
      paystack_fee_kobo: 0,
      net_kobo: 0,
      status: "scheduled",
      scheduled_for: new Date().toISOString(),
    });
    if (insertErr) {
      console.log("Insert error (tells us required columns):", insertErr.message);
    } else {
      console.log("Insert succeeded — cleaning up...");
      await sb.from("payouts").delete().eq("reference", "TEST-CHECK-COLUMNS");
    }
  }
}
main();
