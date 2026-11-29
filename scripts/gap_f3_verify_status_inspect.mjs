/**
 * GAP-F3 final confirmation: count student_profiles by verification_status
 * (the exact predicate is_verified checks), and dump the deployed trigger
 * function body. READ ONLY transaction. No RPC, no writes.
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

// Direct count of student_profiles by verification_status (the exact predicate
// is_verified(p_user,'student') evaluates).
await q(
  "student_profiles_by_verification_status",
  `SELECT verification_status, count(*)::int AS n
     FROM public.student_profiles
    GROUP BY verification_status
    ORDER BY verification_status`
);

// Deployed trigger function body (to confirm it raises on unverified).
await q(
  "trigger_function_body",
  `SELECT pg_get_functiondef(p.oid) AS definition
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'check_student_verified_for_booking'`
);

// Sanity: total student_profiles rows.
await q(
  "total_student_profiles",
  `SELECT count(*)::int AS n FROM public.student_profiles`
);

await client.query("ROLLBACK").catch(() => {});
await client.end().catch(() => {});
console.log(JSON.stringify(out, null, 2));
