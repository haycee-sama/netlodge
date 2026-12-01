/**
 * NetLodge API — Request validation (Zod).
 * ===========================================================================
 * Reusable schemas. Never trust frontend validation alone. Money is in kobo
 * (integer) at the DB/API boundary — naira↔kobo conversion is an explicit
 * display concern, never mixed silently.
 */
import { z } from "zod";

export const uuidSchema = z.string().uuid("invalid uuid");
export const uuidParam = z.object({ id: uuidSchema });

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Query-string pagination schema that accepts the legacy snake_case `per_page`
 * alias (L-1 consistency) alongside the canonical `perPage` (max 100). Older
 * list routes exposed `?per_page=` to clients; this keeps that contract while
 * routing every route through one bounded schema.
 *
 * This is a PLAIN ZodObject (no `.transform()`), so routes can `.extend()`,
 * `.merge()` and `.strict()` on it. After parsing, resolve the page size with
 * `parsed.data.per_page ?? parsed.data.perPage` (the alias wins if present, so
 * an explicit `?per_page=5` is honored even though `perPage` has a default).
 * A value larger than 100 is rejected (not silently clamped).
 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  per_page: z.coerce.number().int().min(1).max(100).optional(),
});

export const sortSchema = z
  .enum(["asc", "desc"])
  .default("asc")
  .catch("asc");

/** Kobo amount — non-negative integer (naira × 100). */
export const koboAmount = z
  .number()
  .int("money must be an integer (kobo)")
  .min(0, "money cannot be negative");

/** Naira amount (display) — converted to kobo via nairaToKobo. */
export const nairaAmount = z
  .number()
  .min(0, "money cannot be negative")
  .max(1_000_000_000, "amount too large");

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira)) throw new Error("non-finite money value");
  return Math.round(naira * 100);
}

export function koboToNaira(kobo: number): number {
  return kobo / 100;
}

export const propertyTypeSchema = z.enum([
  "hostel_block", "apartment_building", "terrace_house", "detached_house",
  "self_contain_block", "shared_house",
]);

export const unitTypeSchema = z.enum([
  "single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio",
]);

/**
 * Sanitize a free-text search string for safe interpolation into a PostgREST
 * `.or(`col.ilike.%${s}%,...`)` / `.ilike(col, `%${s}%`)` filter.
 * ===========================================================================
 * PostgREST filters are NOT SQL parameters — the whole filter string is parsed
 * by PostgREST's own grammar, where `,` separates OR/AND terms, `.` separates
 * `column.operator.value`, and `()` nest expressions. A raw user value can
 * therefore break out of its intended `col.ilike.%value%` term and inject an
 * arbitrary filter clause (e.g. `search=foo,id.eq.ROOT`).
 *
 * Additionally, SQL `ILIKE` treats `%` and `_` as wildcards, so an unsanitized
 * value can match far more rows than intended.
 *
 * This helper escapes all five PostgREST filter metacharacters (`,`, `.`, `(`,
 * `)`, `\`) with a leading backslash, and escapes the two ILIKE wildcards
 * (`%`, `_`) using PostgREST's documented backslash escape. The result is safe
 * to interpolate into a `.ilike()` / `.or()` filter value as a literal
 * substring.
 *
 * Callers MUST still bound the length (e.g. via a Zod `.max(N)`) before
 * calling this — escaping does not limit size.
 */
export function sanitizePostgrestIlike(value: string): string {
  // Escape PostgREST filter-grammar metacharacters first (so the value cannot
  // start a new filter term), then escape ILIKE wildcards.
  return value
    .replace(/[\\,().]/g, (c) => `\\${c}`)
    .replace(/[%_]/g, (c) => `\\${c}`);
}

/** Common search-string schema: trimmed, non-empty-after-trim, bounded length. */
export const searchSchema = z
  .string()
  .trim()
  .min(1, "search must not be empty")
  .max(100, "search too long")
  .optional();
