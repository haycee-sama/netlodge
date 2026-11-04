import { Client } from "pg";
import { config } from "dotenv";
import { readFile } from "fs/promises";

try { config(); } catch {}

const projectRef = "mmepornkpjfuvsmbzrlg";
const password = process.env.SUPABASE_DB_PASSWORD!;

async function main() {
  const sql = await readFile("supabase/migrations/0079_finance_admin_bank_account_access.sql", "utf8");
  
  // Try multiple pooler hosts (test project is in eu-west-2)
  const hosts = [
    "aws-0-eu-west-2.pooler.supabase.com",
    "aws-0-eu-west-1.pooler.supabase.com",
    "aws-0-us-east-1.pooler.supabase.com",
    `db.${projectRef}.supabase.co`,
  ];
  
  let client: Client | null = null;
  for (const host of hosts) {
    const isPooler = host.includes(".pooler.");
    const user = isPooler ? `postgres.${projectRef}` : "postgres";
    process.stdout.write(`  Trying ${host} as ${user}... `);
    const c = new Client({
      host,
      port: isPooler ? 6543 : 5432,
      user,
      password,
      database: "postgres",
      ssl: { rejectUnauthorized: false, servername: host },
      connectionTimeoutMillis: 15000,
    });
    try {
      await c.connect();
      console.log("✓ connected");
      client = c;
      break;
    } catch (e: any) {
      console.log(`✗ ${e.message.slice(0, 80)}`);
      try { await c.end(); } catch {}
    }
  }
  
  if (!client) {
    console.error("Could not connect to DB");
    process.exit(1);
  }
  
  // Split into statements and run each separately (more robust than transaction)
  const statements = sql.split(/;\s*\n/).filter(s => s.trim() && !s.trim().startsWith("--"));
  let ok = 0, failed = 0;
  for (const stmt of statements) {
    const trimmed = stmt.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;
    try {
      await client.query(trimmed + ";");
      ok++;
    } catch (e: any) {
      console.error("Statement failed:", e.message.slice(0, 200));
      console.error("SQL:", trimmed.slice(0, 200));
      failed++;
    }
  }
  console.log(`✅ Migration 0079: ${ok} ok, ${failed} failed`);
  await client.end();
}
main();
