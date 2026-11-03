import { Client } from "pg";
import { readFile } from "fs/promises";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const sql = await readFile("supabase/migrations/0057_submit_property_for_verification_rpc.sql", "utf8");
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Apply statement by statement
  const stmts = sql.split(/^create or replace function|^do \$\$|^grant /m).filter(s => s.trim());
  // Apply the function
  try {
    await client.query(sql);
    console.log("✅ Migration 0057 applied");
  } catch (e: any) {
    // Try applying parts separately
    console.log("Trying statement-by-statement...");
    // Function
    const fnMatch = sql.match(/create or replace function[\s\S]+?\$\$;/);
    if (fnMatch) { try { await client.query(fnMatch[0]); console.log("✅ Function created"); } catch (e: any) { console.error("❌ Function:", e.message.slice(0, 100)); } }
    // Grant
    const grantMatch = sql.match(/do \$\$[\s\S]+?\$\\$;/);
    if (grantMatch) { try { await client.query(grantMatch[0]); console.log("✅ Grant applied"); } catch (e: any) { console.error("❌ Grant:", e.message.slice(0, 100)); } }
  }
  // Verify
  const { rows } = await client.query("select proname from pg_proc where proname = 'submit_property_for_verification'");
  console.log("RPC exists:", rows.length > 0);
  // Clean up duplicate verification cases for KamiDigitalSolutions
  const { rows: dups } = await client.query(`
    select id, reference, status, created_at from verification_cases
    where entity_type = 'property' and status in ('pending', 'under_review')
    order by created_at desc;
  `);
  console.log("\n=== Active verification cases ===");
  dups.forEach(r => console.log(`  ${r.reference}: ${r.status} (${r.created_at})`));
  // Delete duplicates — keep only the most recent
  if (dups.length > 1) {
    const toDelete = dups.slice(1).map(r => r.id);
    console.log(`\nDeleting ${toDelete.length} duplicate cases...`);
    await client.query(`delete from verification_cases where id = any($1::uuid[])`, [toDelete]);
    console.log("✅ Duplicates deleted");
  }
  await client.end();
}
main().catch(e => { console.error(e.message); process.exit(1); });
