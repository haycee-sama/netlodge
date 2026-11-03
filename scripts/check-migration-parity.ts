#!/usr/bin/env bun
/**
 * Migration parity checker — verifies that production and test databases
 * have the same RPCs and tables.
 *
 * Run: bun run scripts/check-migration-parity.ts
 *
 * Exit code 0 = parity, exit code 1 = mismatch (CI should fail).
 *
 * This prevents the "migrations applied to test but not production" failure
 * that caused grant_consent to be missing on production for weeks.
 */

import { Client } from "pg";

const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres.mmepornkpjfuvsmbzrlg:1234567890Agucollins20@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?pgbouncer=true";
const PROD_URL = process.env.PROD_DATABASE_URL ?? "postgresql://postgres.psmjjypiulliudepiurx:oc2v2RvOPhsOITWi@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true";

async function getSchema(url: string): Promise<{ rpcs: Set<string>; tables: Set<string> }> {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
  await c.connect();

  const { rows: rpcRows } = await c.query(`
    select proname from pg_proc
    where pronamespace = 'public'::regnamespace and prokind = 'f'
  `);
  const { rows: tableRows } = await c.query(`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
  `);

  await c.end();
  return {
    rpcs: new Set(rpcRows.map(r => r.proname)),
    tables: new Set(tableRows.map(t => t.table_name)),
  };
}

async function main() {
  console.log("Checking migration parity between TEST and PRODUCTION...\n");

  const [test, prod] = await Promise.all([
    getSchema(TEST_URL, ),
    getSchema(PROD_URL),
  ]);

  console.log(`Test DB:      ${test.tables.size} tables, ${test.rpcs.size} RPCs`);
  console.log(`Production DB: ${prod.tables.size} tables, ${prod.rpcs.size} RPCs`);

  let hasMismatch = false;

  // Check RPCs
  const missingRpcsInProd = Array.from(test.rpcs).filter(r => !prod.rpcs.has(r)).sort();
  const missingRpcsInTest = Array.from(prod.rpcs).filter(r => !test.rpcs.has(r)).sort();

  if (missingRpcsInProd.length > 0) {
    console.log(`\n❌ MISSING IN PRODUCTION (${missingRpcsInProd.length} RPCs):`);
    missingRpcsInProd.forEach(r => console.log(`   - ${r}`));
    hasMismatch = true;
  }
  if (missingRpcsInTest.length > 0) {
    console.log(`\n⚠️  MISSING IN TEST (${missingRpcsInTest.length} RPCs):`);
    missingRpcsInTest.forEach(r => console.log(`   - ${r}`));
    hasMismatch = true;
  }

  // Check tables
  const missingTablesInProd = Array.from(test.tables).filter(t => !prod.tables.has(t)).sort();
  const missingTablesInTest = Array.from(prod.tables).filter(t => !test.tables.has(t)).sort();

  if (missingTablesInProd.length > 0) {
    console.log(`\n❌ MISSING IN PRODUCTION (${missingTablesInProd.length} tables):`);
    missingTablesInProd.forEach(t => console.log(`   - ${t}`));
    hasMismatch = true;
  }
  if (missingTablesInTest.length > 0) {
    console.log(`\n⚠️  MISSING IN TEST (${missingTablesInTest.length} tables):`);
    missingTablesInTest.forEach(t => console.log(`   - ${t}`));
    hasMismatch = true;
  }

  if (!hasMismatch) {
    console.log("\n✅ PARITY: Test and production databases match.");
    process.exit(0);
  } else {
    console.log("\n❌ MISMATCH: Databases are out of sync. Apply missing migrations.");
    process.exit(1);
  }
}

main().catch(e => {
  console.error("FATAL:", e);
  process.exit(1);
});
