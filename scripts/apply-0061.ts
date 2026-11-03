import { Client } from "pg";
import { readFile } from "fs/promises";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const sql = await readFile("supabase/migrations/0061_expand_notification_types.sql", "utf8");
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply statement by statement (ALTER TYPE ADD VALUE can't be in a transaction block with other statements)
  const stmts = sql.split(/(?=ALTER TYPE|ALTER TABLE|CREATE INDEX|INSERT INTO)/m).filter(s => s.trim());
  for (const s of stmts) {
    try { await client.query(s); console.log("✅", s.slice(0, 60).replace(/\n/g, " ")); }
    catch (e: any) { console.log("skip:", e.message.slice(0, 80)); }
  }
  // Verify enum values
  const { rows: enums } = await client.query("SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'notification_type' ORDER BY e.enumsortorder");
  console.log("\n=== notification_type enum values ===");
  enums.forEach(r => console.log("  " + r.enumlabel));
  // Verify new columns
  const { rows: cols } = await client.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'notifications' AND column_name IN ('actor_user_id','category','entity_type','entity_id','metadata','read_at','expires_at')");
  console.log(`\n=== New columns: ${cols.length}/7 present ===`);
  cols.forEach(r => console.log("  " + r.column_name));
  await client.end();
}
main().catch(e => console.error(e.message));
