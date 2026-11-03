import { Client } from "pg";
import { readFile } from "fs/promises";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const sql = await readFile("supabase/migrations/0059_fix_schedule_payout_column_name.sql", "utf8");
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply the function recreation first
  const fnMatch = sql.match(/CREATE OR REPLACE FUNCTION[\s\S]+?\$\$;/);
  if (fnMatch) { await client.query(fnMatch[0]); console.log("✅ Function fixed"); }
  // Apply the backfill
  const bfMatch = sql.match(/do \$\$[\s\S]+?\$\$;/);
  if (bfMatch) { 
    try { const res = await client.query(bfMatch[0]); } catch (e: any) { console.log("Backfill:", e.message.slice(0, 100)); }
  }
  // Verify payouts
  const { rows: payouts } = await client.query("select reference, status, gross_kobo, net_kobo, platform_fee_kobo, booking_id from payouts order by created_at desc");
  console.log(`\n=== Payouts (${payouts.length} total) ===`);
  payouts.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100}`));
  await client.end();
}
main().catch(e => console.error(e.message));
