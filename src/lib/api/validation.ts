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
