/**
 * GAP-F3 read-only TEST database inspection.
 * ===========================================================================
 * STRICTLY READ-ONLY. This script:
 *   1. Opens a single connection to the TEST Supabase database (DATABASE_URL).
 *   2. Issues BEGIN READ ONLY as the very first statement, so the entire
 *      session is in a read-only transaction. Postgres will reject ANY write
 *      (INSERT/UPDATE/DELETE/DDL) even though the underlying role is
 *      write-capable. This is the safety guard mandated by the task directive.
 *   3. Runs ONLY SELECT queries against pg_catalog / information_schema /
 *      supabase_migrations.schema_migrations — all inherently read-only.
 *   4. NEVER calls create_booking or any application RPC.
 *   5. NEVER applies a migration, NEVER writes, NEVER changes RLS/permissions.
 *
 * It prints (no secrets):
 *   - which of migrations 0094/0096/0098/0099 are recorded as applied
 *   - the deployed create_booking function signature + definition (truncated)
 *   - the actual booking_cost_breakdowns columns
 *   - whether the deployed create_booking body references the broken column
 *     names (service_rate / finding_rate / rule_version / is_repeat_booking)
 *     vs the corrected names (service_fee_rate_pct / finding_fee_rate_pct /
 *     fee_rule_version / referrer_user_id)
 *
 * Exit codes: 0 = inspection completed; 2 = read-only access could not be
 * established (script aborts without running any inspection query).
 */
import pg from "pg";
import { readFileSync } from "node:fs";

// Load DATABASE_URL from .env.local without printing it.
const envPath = new URL("../.env.local", import.meta.url);
const envText = readFileSync(envPath, "utf8");
const DATABASE_URL = envText
  .split("\n")
  .find((l) => l.startsWith("DATABASE_URL="))
  ?.slice("DATABASE_URL=".length)
  ?.trim()
  ?.replace(/^["']|["']$/g, "");

if (!DATABASE_URL) {
  console.error("ABORT: DATABASE_URL not found in .env.local");
  process.exit(2);
}

const MIGRATIONS_OF_INTEREST = ["0094", "0096", "0098", "0099"];

async function main() {
  const client = new pg.Client({
    connectionString: DATABASE_URL,
    // Short timeouts so we fail fast rather than hang on an unreachable DB.
    connectionTimeoutMillis: 15000,
    query_timeout: 20000,
  });

  try {
    await client.connect();
  } catch (e) {
    console.error("ABORT: could not connect to TEST database:", e.message);
    process.exit(2);
  }

  // ---- Read-only guard: the very first statement after connect. ----
  // BEGIN READ ONLY is a hard Postgres guarantee: for the lifetime of this
  // transaction, ANY write (INSERT/UPDATE/DELETE) or DDL (CREATE/ALTER/DROP)
  // is rejected with "cannot execute ... in a read-only transaction" and the
  // transaction is aborted. This is the safety guard mandated by the task
  // directive. No separate probe is needed — the guarantee is structural.
  try {
    await client.query("BEGIN READ ONLY");
  } catch (e) {
    console.error(
      "ABORT: could not establish a READ ONLY transaction (required by directive):",
      e.message
    );
    await client.end().catch(() => {});
    process.exit(2);
  }

  const out = {};
  // Each inspection query runs in its own SAVEPOINT so that if one query
  // errors (e.g. a missing table), the transaction is not poisoned for the
  // remaining queries. The outer READ ONLY transaction stays in force.
  const q = async (label, sql) => {
    try {
      await client.query("SAVEPOINT inspect");
      const { rows } = await client.query(sql);
      out[label] = rows;
      await client.query("RELEASE SAVEPOINT inspect");
    } catch (e) {
      out[label] = { __error: e.message };
      await client.query("ROLLBACK TO SAVEPOINT inspect").catch(() => {});
    }
  };

  // 1. Which migrations of interest are recorded as applied?
  await q(
    "migrations_of_interest_applied",
    `SELECT version, name, content_hash
       FROM supabase_migrations.schema_migrations
      WHERE version IN ('0094','0096','0098','0099')
      ORDER BY version`
  );

  // 1b. Total applied migration count + the highest version (sanity).
  await q(
    "applied_migration_count_and_max",
    `SELECT count(*)::int AS total_applied,
            max(version) AS highest_version
       FROM supabase_migrations.schema_migrations`
  );

  // 2. Deployed create_booking signature + argument types.
  await q(
    "create_booking_signature",
    `SELECT p.proname AS function_name,
            pg_get_function_identity_arguments(p.oid) AS args,
            pg_get_function_result(p.oid) AS return_type,
            l.lanname AS language,
            p.prosecdef AS is_security_definer,
            obj_description(p.oid, 'pg_proc') AS comment
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_language l ON l.oid = p.prolang
      WHERE n.nspname = 'public' AND p.proname = 'create_booking'`
  );

  // 3. The deployed create_booking function body (truncated for readability).
  await q(
    "create_booking_body",
    `SELECT pg_get_functiondef(p.oid) AS definition
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'create_booking'`
  );

  // 4. Actual booking_cost_breakdowns columns (the schema truth).
  await q(
    "booking_cost_breakdowns_columns",
    `SELECT column_name, data_type, udt_name, is_nullable, column_default
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'booking_cost_breakdowns'
      ORDER BY ordinal_position`
  );

  // 5. Does the deployed create_booking body reference the broken vs fixed
  //    column names? (substring search over pg_get_functiondef output.)
  await q(
    "create_booking_column_references",
    `WITH def AS (
        SELECT pg_get_functiondef(p.oid) AS d
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'create_booking'
     )
     SELECT
       (d ~ 'service_rate[^_]')        AS references_broken_service_rate,
       (d ~ 'finding_rate[^_]')        AS references_broken_finding_rate,
       (d ~ 'rule_version[^_]')        AS references_broken_rule_version,
       (d ~ 'is_repeat_booking')       AS references_broken_is_repeat_booking,
       (d ~ 'service_fee_rate_pct')    AS references_fixed_service_fee_rate_pct,
       (d ~ 'finding_fee_rate_pct')    AS references_fixed_finding_fee_rate_pct,
       (d ~ 'fee_rule_version')        AS references_fixed_fee_rule_version,
       (d ~ 'referrer_user_id')        AS references_fixed_referrer_user_id
     FROM def`
  );

  // 6. Does the deployed body call expire_overlapping_holds_for_unit?
  //    (present in 0096/0098, absent in 0094 — helps pin the deployed version)
  await q(
    "create_booking_calls_expire_overlapping",
    `WITH def AS (
        SELECT pg_get_functiondef(p.oid) AS d
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'create_booking'
     )
     SELECT (d ~ 'expire_overlapping_holds_for_unit') AS calls_expire_overlapping
     FROM def`
  );

  // 7. Execute privileges on create_booking (who can call it).
  await q(
    "create_booking_grants",
    `SELECT grantee, proacl::text AS acl
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace,
            unnest(coalesce(p.proacl, ARRAY[]::aclitem[])) AS g(grantee)
      WHERE n.nspname = 'public' AND p.proname = 'create_booking'`
  );

  // 8. Does the referenced helper self_profile_id exist? (function depends on it)
  await q(
    "helper_functions_exist",
    `SELECT p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('self_profile_id','is_account_active','has_permission',
                          'has_prior_qualifying_booking','expire_overlapping_holds_for_unit')
      ORDER BY p.proname`
  );

  await client.query("ROLLBACK").catch(() => {});
  await client.end().catch(() => {});

  // Print results as JSON (no secrets — only catalogue metadata + function text).
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(2);
});
