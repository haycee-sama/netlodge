import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  // Check if the room still exists
  const { rows: existing } = await client.query(`
    select id, identifier, property_id from rentable_units
    where identifier = 'QA-TEST-001';
  `);
  console.log("Found QA-TEST-001 rooms:", existing.length);
  if (existing.length === 0) {
    console.log("✅ Already deleted — nothing to do.");
    await client.end();
    return;
  }
  for (const r of existing) {
    console.log(`  Deleting ${r.id} from property ${r.property_id}...`);
    await client.query("delete from rentable_units where id = $1", [r.id]);
    console.log("  ✅ Deleted");
  }
  // Verify counters refreshed (the trigger should have fired)
  const { rows: prop } = await client.query(`
    select name, total_units, available_units from properties
    where id = '8c498217-f12a-4128-9c5e-ed0ab3a46ec8';
  `);
  console.log("\nAkoka Heights after cleanup:", prop[0]);
  await client.end();
}
main().catch(e => { console.error("❌", e.message); process.exit(1); });
