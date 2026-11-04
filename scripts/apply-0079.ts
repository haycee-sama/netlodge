import { Client } from "pg";
import { config } from "dotenv";
import { readFile } from "fs/promises";

try { config(); } catch {}

const DATABASE_URL = process.env.DATABASE_URL!;
const MIGRATION_PATH = "supabase/migrations/0079_finance_admin_bank_account_access.sql";

async function main() {
  const sql = await readFile(MIGRATION_PATH, "utf8");
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  console.log("Connected to:", DATABASE_URL.replace(/:[^:@]+@/, ":***@"));
  try {
    await client.query(sql);
    console.log("✅ Migration 0079 applied successfully");
  } catch (e: any) {
    console.error("❌ Migration failed:", e.message);
    process.exit(1);
  } finally {
    await client.end();
  }
}
main();
