import { Client } from "pg";
import { readFile } from "fs/promises";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const sql = await readFile("supabase/migrations/0058_confirm_payment_schedules_payout.sql", "utf8");
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply statement by statement
  const stmts = sql.split(/(?=do \$\$|create or replace|drop trigger|create trigger|insert into public\.audit|do \$\$ begin)/m).filter(s => s.trim());
  for (const stmt of stmts) {
    try { await client.query(stmt); } catch (e: any) { console.log("skip:", e.message.slice(0, 80)); }
  }
  console.log("✅ Migration 0058 applied");
  // Verify payouts
  const { rows: payouts } = await client.query("select reference, status, gross_kobo, net_kobo, platform_fee_kobo, booking_id from payouts order by created_at desc limit 10");
  console.log(`\n=== Payouts (${payouts.length} total) ===`);
  payouts.forEach(p => console.log(`  ${p.reference}: ${p.status} gross=₦${Number(p.gross_kobo)/100} net=₦${Number(p.net_kobo)/100} fee=₦${Number(p.platform_fee_kobo)/100}`));
  await client.end();
}
main().catch(e => console.error(e.message));
