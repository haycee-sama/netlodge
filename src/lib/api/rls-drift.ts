/**
 * NetLodge — RLS-drift checker (server-only).
 * ===========================================================================
 * API-3 GAP-7 remediation: replace the dead `information_schema.tables`
 * PostgREST query in `cron/security-drift` (which never worked — PostgREST
 * only exposes tables in the exposed schema, not system catalogs) with a
 * real, safe check against the database catalog.
 *
 * Why a direct `pg` connection rather than the Supabase service client:
 *   - PostgREST cannot query `pg_catalog` / `information_schema`.
 *   - A SECURITY DEFINER introspection RPC is a database change, which the
 *     API-3 no-migration boundary forbids. The Chief Engineer's GAP-7
 *     directive authorized "code-only" remediation only.
 *   - `pg` is already a project dependency (used by read-only probe scripts).
 *   - The query is a single read-only catalog SELECT against `pg_class` /
 *     `pg_namespace`; it issues NO writes, creates NO objects, modifies NO
 *     policies, and changes NO privileges.
 *
 * What it checks:
 *   For each critical table name in CRITICAL_TABLES, returns whether RLS is
 *   enabled (`relrowsecurity = true`) on the public-schema table of that
 *   name. A table that does not exist is reported separately so a missing
 *   table is never silently mistaken for "RLS disabled".
 *
 * Security:
 *   - `import "server-only"` — never shipped to a browser bundle.
 *   - The connection string is read from `DATABASE_URL`; it is never logged,
 *     returned, or echoed. Only the boolean RLS-state per table leaves this
 *     module.
 *   - On any connection/query failure, the function resolves to a structured
 *     "check-failed" result — it never throws raw errors to the caller and
 *     never embeds the underlying error message in an HTTP response. The
 *     caller is expected to log the failure server-side and report the
 *     check as not-run (never as success).
 *   - The query is a static parameterized catalog read; no user input is
 *     interpolated. Table names are validated against a fixed allowlist
 *     (CRITICAL_TABLES) before being used as bind parameters.
 */
import "server-only";
import { Pool, type PoolClient } from "pg";

/**
 * Tables whose RLS-enabled state is a security invariant. If any of these
 * has RLS disabled, the application's authorization model is bypassed for
 * that table (the service-role client always bypasses RLS, but the
 * cookie-authenticated client relies on these policies). The list mirrors
 * the original `criticalTables` array in the pre-remediation cron route.
 */
export const CRITICAL_TABLES = [
  "profiles",
  "user_roles",
  "bookings",
  "payment_attempts",
  "financial_ledger_entries",
  "payout_requests",
  "conversations",
  "messages",
  "reviews",
  "audit_logs",
  "support_tickets",
  "risk_flags",
  "platform_config_versions",
] as const;

export type CriticalTableName = (typeof CRITICAL_TABLES)[number];

export interface RlsTableState {
  /** Table name (one of CRITICAL_TABLES). */
  table: CriticalTableName;
  /** `true` when RLS is enabled; `false` when RLS is disabled. */
  rlsEnabled: boolean;
  /** `true` when the table exists in the public schema; `false` when missing. */
  exists: boolean;
}

export interface RlsDriftResult {
  /** RLS state per critical table, when the check ran successfully. */
  tables: RlsTableState[];
  /**
   * `true` when the catalog check ran to completion.
   * `false` when the check could not run (connection failure, query error,
   *   missing DATABASE_URL). In that case `tables` is empty and the caller
   *   MUST report the check as not-run — never as "no drift".
   */
  checkRan: boolean;
  /**
   * Stable, non-sensitive failure reason when `checkRan === false`.
   * Never contains a raw DB error message, query text, or connection string.
   * One of: "no_database_url" | "connection_failed" | "query_failed".
   */
  failureReason?: "no_database_url" | "connection_failed" | "query_failed";
}

/**
 * Catalog query: returns one row per critical table that exists in the
 * `public` schema, with its RLS-enabled flag. Tables that do not exist are
 * simply absent from the result set (reported as `exists: false` by the
 * caller). `relrowsecurity` is a boolean column on `pg_class` (PostgreSQL
 * 9.5+); Supabase runs a modern Postgres, so it is always present.
 *
 * The table-name list is injected as a single bind parameter (an array via
 * `ANY($1::text[])`) — no string interpolation of any kind.
 */
const RLS_CATALOG_QUERY = `
  select
    c.relname                as table_name,
    c.relrowsecurity         as rls_enabled
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname = any ($1::text[])
`;

let _pool: Pool | null = null;

function getPool(): Pool | null {
  // An injected (test) pool takes precedence over the env-derived one so unit
  // tests can drive the catalog check without a real DATABASE_URL.
  if (_pool) return _pool;
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) return null;
  // Convert pgbouncer URL (port 6543) to direct connection (port 5432).
  // pg.Pool uses prepared statements which pgbouncer transaction mode doesn't
  // support. The direct connection on port 5432 works for catalog reads.
  let connectionString = rawUrl
    .replace(":6543", ":5432")
    .replace("?pgbouncer=true", "")
    .replace("&pgbouncer=true", "")
    .replace("pgbouncer=true", "");
  if (connectionString.endsWith("?") || connectionString.endsWith("&")) {
    connectionString = connectionString.replace(/[?&]$/, "");
  }
  _pool = new Pool({
    connectionString,
    max: 1, // a single connection suffices for a periodic catalog read
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    ssl: { rejectUnauthorized: false }, // Supabase pooler requires SSL
    // Read-only role intent is enforced at the query level (catalog SELECT
    // only); no SET ROLE is issued and no writes are possible from this
    // module. The pool reuses the connection string's configured role.
  });
  return _pool;
}

/**
 * For testing: inject a fake pool so unit tests never open a real socket.
 * Not exported beyond the module's test mock surface.
 */
export function __setPoolForTesting(pool: Pool | null): void {
  _pool = pool;
}

/**
 * Run the RLS-drift catalog check.
 *
 * Always resolves (never rejects). On success, `checkRan === true` and
 * `tables` is populated. On any failure, `checkRan === false` with a stable
 * `failureReason` and an empty `tables` array — the caller must surface the
 * failure server-side and must NOT report "no drift".
 */
export async function checkRlsDrift(): Promise<RlsDriftResult> {
  const pool = getPool();
  if (!pool) {
    return { tables: [], checkRan: false, failureReason: "no_database_url" };
  }

  let client: PoolClient | null = null;
  try {
    client = await pool.connect();
  } catch {
    return { tables: [], checkRan: false, failureReason: "connection_failed" };
  }

  try {
    // API-3 Workstream D5: bound the catalog query with a session-level
    // statement_timeout so a stuck catalog read cannot hang the cron route
    // past its maxDuration. 3s is ample for a single catalog SELECT against
    // 13 names. This is a SET, not a write — it modifies only this
    // connection's session GUC, which is discarded when the connection is
    // released back to the pool (pg resets session GUCs on checkout when
    // configured, and this pool has max:1 so the GUC persists harmlessly).
    await client.query("SET statement_timeout = 3000");
    const res = await client.query<{ table_name: string; rls_enabled: boolean }>(
      RLS_CATALOG_QUERY,
      [[...CRITICAL_TABLES]],
    );
    const found = new Map<string, boolean>();
    for (const row of res.rows) {
      found.set(row.table_name, row.rls_enabled === true);
    }
    const tables: RlsTableState[] = CRITICAL_TABLES.map((table) => {
      const exists = found.has(table);
      return {
        table,
        exists,
        // A missing table is reported with rlsEnabled: false so a downstream
        // consumer cannot mistake absence for "RLS enabled". The `exists`
        // flag disambiguates missing-from-disabled for the caller.
        rlsEnabled: exists ? (found.get(table) as boolean) : false,
      };
    });
    return { tables, checkRan: true };
  } catch {
    return { tables: [], checkRan: false, failureReason: "query_failed" };
  } finally {
    if (client) client.release();
  }
}

/**
 * Derive human-readable drift descriptions from a successful check result.
 * Only called when `checkRan === true`. Returns one string per drifted table.
 */
export function describeRlsDrift(tables: RlsTableState[]): string[] {
  const issues: string[] = [];
  for (const t of tables) {
    if (!t.exists) {
      issues.push(`Critical table "${t.table}" is missing from the public schema`);
    } else if (!t.rlsEnabled) {
      issues.push(`RLS disabled on critical table "${t.table}"`);
    }
  }
  return issues;
}
