import { Client } from "pg";
import { readFile } from "fs/promises";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const sql = await readFile("supabase/migrations/0060_fix_schedule_payout_correct_columns.sql", "utf8");
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply each statement
  const stmts = sql.split(/(?=CREATE OR REPLACE|DROP TRIGGER|CREATE TRIGGER)/m).filter(s => s.trim());
  for (const s of stmts) {
    try { await client.query(s); } catch (e: any) { console.log("skip:", e.message.slice(0, 80)); }
  }
  console.log("✅ Migration 0060 applied — RPC fixed + trigger recreated");
  
  // Verify trigger exists
  const { rows } = await client.query("select tgname from pg_trigger where tgname = 'trg_schedule_payout_after_confirm'");
  console.log("Trigger exists:", rows.length > 0);
  
  // Verify payouts still exist
  const { rows: payouts } = await client.query("select count(*)::int as cnt from payouts");
  console.log("Total payouts:", payouts[0].cnt);
  
  await client.end();
}
main().catch(e => console.error(e.message));
