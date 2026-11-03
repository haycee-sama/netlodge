import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  const { rows } = await client.query(`
    select column_name from information_schema.columns
    where table_name = 'payments' and table_schema = 'public'
    order by ordinal_position;
  `);
  console.log("=== payments table columns ===");
  rows.forEach(r => console.log(`  ${r.column_name}`));
  
  // Also check what schedule_payout_for_payment references
  const { rows: fnBody } = await client.query(`
    select prosrc from pg_proc where proname = 'schedule_payout_for_payment';
  `);
  if (fnBody[0]) {
    const body = fnBody[0].prosrc as string;
    // Find all v_payment. references
    const refs = body.match(/v_payment\.\w+/g) || [];
    console.log("\n=== v_payment references in RPC ===");
    [...new Set(refs)].forEach(r => console.log(`  ${r}`));
  }
  await client.end();
}
main();
