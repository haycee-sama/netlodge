import { Client } from "pg";
const CONN = "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
async function main() {
  const client = new Client({ connectionString: CONN });
  await client.connect();
  
  // Check user_role enum values
  const { rows: enumVals } = await client.query(`
    select t.typname, e.enumlabel 
    from pg_type t join pg_enum e on t.oid = e.enumtypid 
    where t.typname = 'user_role' order by e.enumsortorder;
  `);
  console.log("=== user_role enum values ===");
  enumVals.forEach(r => console.log(`  ${r.enumlabel}`));
  
  // Check property_assignments columns
  const { rows: paCols } = await client.query(`
    select column_name, data_type from information_schema.columns 
    where table_name = 'property_assignments' order by ordinal_position;
  `);
  console.log("\n=== property_assignments columns ===");
  paCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type}`));
  
  // Check manager_profiles columns
  const { rows: mpCols } = await client.query(`
    select column_name, data_type from information_schema.columns 
    where table_name = 'manager_profiles' order by ordinal_position;
  `);
  console.log("\n=== manager_profiles columns ===");
  mpCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type}`));
  
  // Check agent_profiles columns
  const { rows: apCols } = await client.query(`
    select column_name, data_type from information_schema.columns 
    where table_name = 'agent_profiles' order by ordinal_position;
  `);
  console.log("\n=== agent_profiles columns ===");
  apCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type}`));
  
  // Check referrals columns
  const { rows: refCols } = await client.query(`
    select column_name, data_type, is_nullable from information_schema.columns 
    where table_name = 'referrals' order by ordinal_position;
  `);
  console.log("\n=== referrals columns ===");
  refCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (${r.is_nullable})`));
  
  await client.end();
}
main();
