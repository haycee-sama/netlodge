/**
 * B-0 schema-fidelity helper.
 * ===========================================================================
 * Extracts the real admin_action_approvals schema (column names + NOT NULL
 * flags + the admin_action_category enum values) directly from migration
 * 0081's source text, and extracts the admin_action_approvals INSERT
 * statements from migration 0132. The B-0 test then asserts the 0132 INSERTs
 * reference only real columns, use real enum values, and supply every NOT
 * NULL column that has no default.
 *
 * This is NOT a live-SQL execution (no disposable PostgreSQL is available in
 * this sandbox — see the final report). It is schema-fidelity validation
 * against the real 0081 DDL source, so a schema change in 0081 would surface
 * here. A live-DB test (T7) remains required to prove the INSERT executes;
 * that is documented as a skipped/deferred scenario.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ColumnSpec {
  name: string;
  notNull: boolean;
  hasDefault: boolean;
}

export interface SchemaSpec {
  columns: ColumnSpec[];
  enumValues: string[];
}

const MIGRATION_0081 = resolve(
  __dirname,
  "../../../../supabase/migrations/0081_admin_action_approvals.sql",
);
const MIGRATION_0132 = resolve(
  __dirname,
  "../../../../supabase/migrations/0132_b0_admin_action_approvals_insert_fix.sql",
);

/**
 * Parse the admin_action_approvals CREATE TABLE block from 0081 into a list
 * of { name, notNull, hasDefault }. Each column line in the CREATE TABLE
 * body is of the form:
 *     <name>  <type>  [NOT NULL] [REFERENCES ...] [DEFAULT ...],
 * We extract by line, which is robust to the surrounding DO $$ ... $$ blocks
 * that defeat general SQL parsers.
 */
export function parseAdminActionApprovalsSchema(): SchemaSpec {
  const src = readFileSync(MIGRATION_0081, "utf8");
  // Grab the CREATE TABLE body (between the opening paren and the closing );).
  const start = src.indexOf("CREATE TABLE IF NOT EXISTS public.admin_action_approvals");
  if (start === -1) throw new Error("0081: admin_action_approvals CREATE TABLE not found");
  const openParen = src.indexOf("(", start);
  // Find the matching closing paren at the start of a line.
  const closeParen = src.indexOf("\n);", openParen);
  if (closeParen === -1) throw new Error("0081: admin_action_approvals CREATE TABLE body end not found");
  const body = src.slice(openParen + 1, closeParen);

  const columns: ColumnSpec[] = [];
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim().replace(/,$/, "");
    if (!line) continue;
    if (line.startsWith("--")) continue;
    // Skip constraint lines (they start with "constraint" or are CHECK/PRIMARY etc.)
    if (/^(constraint|primary key|check|unique)\b/i.test(line)) continue;
    // First token is the column name.
    const nameMatch = line.match(/^(\w+)\s+(.+)$/);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    const rest = nameMatch[2].toLowerCase();
    const notNull = /\bnot null\b/.test(rest);
    const hasDefault = /\bdefault\b/.test(rest);
    columns.push({ name, notNull, hasDefault });
  }

  // Extract the admin_action_category enum values from the CREATE TYPE block.
  const enumMatch = src.match(
    /CREATE TYPE public\.admin_action_category AS ENUM\s*\(([\s\S]*?)\)\s*;/,
  );
  if (!enumMatch) throw new Error("0081: admin_action_category enum not found");
  const enumValues = enumMatch[1]
    .split(",")
    .map((s) => s.trim().replace(/^'|'$/g, ""))
    .filter(Boolean);

  return { columns, enumValues };
}

/**
 * Extract each `insert into public.admin_action_approvals (...) values (...)`
 * statement from migration 0132. Returns one entry per INSERT with the
 * column list and the raw values text (for downstream assertions).
 */
export interface InsertSpec {
  columnList: string[];
  valuesText: string;
  categoryValue: string | null;
}

export function parseAdminActionApprovalsInsertsFrom0132(): InsertSpec[] {
  const src = readFileSync(MIGRATION_0132, "utf8");
  const results: InsertSpec[] = [];
  // Match: insert into public.admin_action_approvals ( cols ) values ( vals ) ;
  // The column list and values span multiple lines; use a non-greedy match
  // up to the closing paren of values.
  const re =
    /insert into public\.admin_action_approvals\s*\(([\s\S]*?)\)\s*values\s*\(([\s\S]*?)\);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const colsText = m[1];
    const valuesText = m[2];
    const columnList = colsText
      .split(",")
      .map((s) => s.trim().replace(/,$/, "").trim())
      .filter(Boolean);
    // The category value is the first value (matches the column order:
    // category, resource_type, resource_id, ...). It is of the form
    // 'refund_approval'::public.admin_action_category
    const catMatch = valuesText.match(/'([^']+)'/);
    results.push({
      columnList,
      valuesText,
      categoryValue: catMatch ? catMatch[1] : null,
    });
  }
  return results;
}

/** Migration file paths (for the test to assert they exist). */
export const MIGRATION_PATHS = { MIGRATION_0081, MIGRATION_0132 };
