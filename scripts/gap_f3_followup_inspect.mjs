/**
 * GAP-F3 follow-up read-only check: how are migration versions stored, and
 * is 0098 (and its neighbours) recorded as applied? Same read-only guard.
 */
import pg from "pg";
import { readFileSync } from "node:fs";

const envText = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const DATABASE_URL = envText
  .split("\n")
  .find((l) => l.startsWith("DATABASE_URL="))
  ?.slice("DATABASE_URL=".length)
  ?.trim()
  ?.replace(/^["']|["']$/g, "");

const client = new pg.Client({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 15000,
  query_timeout: 20000,
});
await client.connect();
await client.query("BEGIN READ ONLY");

const out = {};
const q = async (label, sql) => {
  try {
    await client.query("SAVEPOINT inspect");
    out[label] = (await client.query(sql)).rows;
    await client.query("RELEASE SAVEPOINT inspect");
  } catch (e) {
    out[label] = { __error: e.message };
    await client.query("ROLLBACK TO SAVEPOINT inspect").catch(() => {});
  }
};

// All versions whose filename starts with 0094/0096/0098/0099 (prefix match).
await q(
  "migrations_009x_applied",
  `SELECT version, name, content_hash
     FROM supabase_migrations.schema_migrations
    WHERE version LIKE '0094%' OR version LIKE '0096%'
          OR version LIKE '0098%' OR version LIKE '0099%'
    ORDER BY version`
);

// Sample of how versions are stored (first 5 and last 5).
await q(
  "version_format_sample",
  `SELECT version FROM supabase_migrations.schema_migrations
    ORDER BY version LIMIT 5`
);

// Does any version mention 0098 / cost_breakdowns fix?
await q(
  "any_version_with_0098_or_cost_breakdown",
  `SELECT version, name FROM supabase_migrations.schema_migrations
    WHERE version ILIKE '%0098%' OR name ILIKE '%cost_breakdown%'
    ORDER BY version`
);

// Total count, again, for sanity.
await q(
  "total",
  `SELECT count(*)::int AS n FROM supabase_migrations.schema_migrations`
);

await client.query("ROLLBACK").catch(() => {});
await client.end().catch(() => {});
console.log(JSON.stringify(out, null, 2));
