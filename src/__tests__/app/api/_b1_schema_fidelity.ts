/**
 * B-1 schema-fidelity helper.
 * ===========================================================================
 * Extracts real schema + function bodies directly from migration source text,
 * so the B-1 test suite asserts against actual DDL rather than hand-maintained
 * constants. A schema change in 0081/0071/0127/0133 surfaces here.
 *
 * This is NOT a live-SQL execution (no disposable PostgreSQL is available in
 * this sandbox — see the B-0 precedent and the final report). It is structural
 * validation against the real DDL source. A live-DB test (T7) remains required
 * to prove the migration applies and the functions execute; that is documented
 * as a skipped/deferred scenario and NOT claimed here.
 *
 * Surfaces:
 *   - parseRefundsColumns()       : every column on public.refunds across
 *                                   0071 (base) + 0127 (execution cols) +
 *                                   0133 (B-1 cols), with type + notNull.
 *   - parseAdminActionCategoryEnum(): the real enum values from 0081.
 *   - parseExecuteRefundBody()    : the 0133 execute_refund function body
 *                                   (comments stripped) for SQL-structure
 *                                   assertions.
 *   - parseReauthorizeRefundBody(): the 0133 reauthorize_refund body.
 *   - parseExecuteRefundBody0127(): the 0127 execute_refund body (to assert
 *                                   signature parity).
 *   - stripSqlLineComments()      : shared `-- ...` stripper.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATIONS_DIR = resolve(__dirname, "../../../../supabase/migrations");
const M_0071 = resolve(MIGRATIONS_DIR, "0071_phase14_critical_schema_rls_fixes.sql");
const M_0081 = resolve(MIGRATIONS_DIR, "0081_admin_action_approvals.sql");
const M_0127 = resolve(MIGRATIONS_DIR, "0127_refund_lifecycle_execution.sql");
const M_0133 = resolve(MIGRATIONS_DIR, "0133_b1_refund_approval_execution_integrity.sql");

export interface RefundColumnSpec {
  name: string;
  type: string;
  notNull: boolean;
  /** which migration first declared this column */
  source: "0071" | "0127" | "0133";
}

/** Strip `-- ...` line comments (these migrations have no `--` inside string
 *  literals, so this is safe for structural inspection). */
export function stripSqlLineComments(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("--");
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join("\n");
}

/** Read a migration file raw. */
function readMigration(p: string): string {
  return readFileSync(p, "utf8");
}

/**
 * Parse the public.refunds CREATE TABLE body from 0071 into column specs.
 * Each column line: `<name> <type> [NOT NULL] [REFERENCES ...] [DEFAULT ...],`
 */
function parseRefundsCreateTable(src: string, source: "0071"): RefundColumnSpec[] {
  const start = src.search(/create\s+table\s+if\s+not\s+exists\s+public\.refunds\s*\(/i);
  if (start === -1) throw new Error("0071: refunds CREATE TABLE not found");
  const openParen = src.indexOf("(", start);
  // The CREATE TABLE body ends at the first `\n);` at column 0.
  const closeParen = src.indexOf("\n);", openParen);
  if (closeParen === -1) throw new Error("0071: refunds CREATE TABLE body end not found");
  const body = src.slice(openParen + 1, closeParen);
  return parseColumnBody(body, source);
}

/** Parse `alter table ... add column if not exists <name> <type> ...` lines
 *  (used by 0127 + 0133 to extend refunds). */
function parseRefundsAlterAddColumns(
  src: string,
  source: "0127" | "0133",
): RefundColumnSpec[] {
  const cols: RefundColumnSpec[] = [];
  // Match: add column if not exists <name> <type-rest-up-to-newline-or-comma>
  const re = /add\s+column\s+if\s+not\s+exists\s+(\w+)\s+([^,\n]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const name = m[1];
    const rest = m[2].trim().toLowerCase();
    // The type is the leading token(s) until a keyword (references/default/not).
    const typeMatch = m[2].trim().match(/^([a-z]+(?:\s*\([^)]*\))?)/i);
    const type = typeMatch ? typeMatch[1].trim().toLowerCase() : m[2].trim().toLowerCase();
    const notNull = /\bnot null\b/.test(rest);
    cols.push({ name, type, notNull, source });
  }
  return cols;
}

/** Parse a comma-separated column body into specs. */
function parseColumnBody(body: string, source: "0071"): RefundColumnSpec[] {
  const cols: RefundColumnSpec[] = [];
  for (const raw of body.split("\n")) {
    const line = raw.trim().replace(/,$/, "").trim();
    if (!line || line.startsWith("--")) continue;
    if (/^(constraint|primary\s+key|check|unique|foreign\s+key)\b/i.test(line)) continue;
    const m = line.match(/^(\w+)\s+(.+)$/);
    if (!m) continue;
    const name = m[1];
    const rest = m[2].toLowerCase();
    const typeMatch = m[2].trim().match(/^([a-z]+(?:\s*\([^)]*\))?)/i);
    const type = typeMatch ? typeMatch[1].trim().toLowerCase() : "unknown";
    cols.push({ name, type, notNull: /\bnot null\b/.test(rest), source });
  }
  return cols;
}

/**
 * All refunds columns across 0071 (base) + 0127 (execution cols) + 0133
 * (B-1 cols). Later migrations override earlier ones on name collisions
 * (e.g. if a type were changed) — but for B-1 the new names are unique.
 */
export function parseRefundsColumns(): RefundColumnSpec[] {
  const base = parseRefundsCreateTable(readMigration(M_0071), "0071");
  const from0127 = parseRefundsAlterAddColumns(readMigration(M_0127), "0127");
  const from0133 = parseRefundsAlterAddColumns(readMigration(M_0133), "0133");
  // Merge: later sources win on name collision.
  const byName = new Map<string, RefundColumnSpec>();
  for (const c of [...base, ...from0127, ...from0133]) byName.set(c.name, c);
  return Array.from(byName.values());
}

/** The real admin_action_category enum values from 0081. */
export function parseAdminActionCategoryEnum(): string[] {
  const src = readMigration(M_0081);
  const m = src.match(
    /CREATE TYPE public\.admin_action_category AS ENUM\s*\(([\s\S]*?)\)\s*;/,
  );
  if (!m) throw new Error("0081: admin_action_category enum not found");
  return m[1]
    .split(",")
    .map((s) => s.trim().replace(/^'|'$/g, ""))
    .filter(Boolean);
}

/** Extract a `create or replace function public.<name>(...) ... as $$ ... $$;`
 *  body (comments stripped) from a migration source. */
function extractFunctionBody(src: string, funcName: string): string {
  const nc = stripSqlLineComments(src);
  // Match from `create or replace function public.<name>` to the closing `$$;`
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+public\\.${funcName}\\s*\\([^)]*\\)[\\s\\S]*?as\\s+\\$\\$([\\s\\S]*?)\\$\\$\\s*;`,
    "i",
  );
  const m = nc.match(re);
  if (!m) throw new Error(`function body not found: ${funcName}`);
  return m[1];
}

export function parseExecuteRefundBody(): string {
  return extractFunctionBody(readMigration(M_0133), "execute_refund");
}

export function parseReauthorizeRefundBody(): string {
  return extractFunctionBody(readMigration(M_0133), "reauthorize_refund");
}

export function parseExecuteRefundBody0127(): string {
  return extractFunctionBody(readMigration(M_0127), "execute_refund");
}

export function parseReauthorizeRefundBody0127(): string {
  return extractFunctionBody(readMigration(M_0127), "reauthorize_refund");
}

/** The full 0133 migration source (raw, with comments) — for cross-cutting
 *  assertions (grants, index DDL, no-secrets scan). */
export function readMigration0133Raw(): string {
  return readMigration(M_0133);
}

/** The full 0133 migration source with comments stripped. */
export function readMigration0133NoComments(): string {
  return stripSqlLineComments(readMigration(M_0133));
}

export const MIGRATION_PATHS = { M_0071, M_0081, M_0127, M_0133 } as const;
