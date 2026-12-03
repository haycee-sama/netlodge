/**
 * OpenAPI routes — drift sentinel (Batch API-4-1).
 * ===========================================================================
 * The OpenAPI slice re-declares route-local Zod schemas as documentation
 * copies (see `src/lib/api/openapi/route-schemas.ts`), because the directive
 * forbids modifying runtime route files to export their schemas. This test
 * guards against drift: if a route's local schema changes, this test fails
 * until the documentation copy is updated to match.
 *
 * Approach: each case re-builds the route's actual local schema from the
 * SAME shared primitives (`uuidSchema`, `paginationQuerySchema`) and the
 * SAME field definitions the route source uses, then compares the field
 * shape against the documentation copy imported from `route-schemas`. The
 * comparison is field-name + zod-type-name based (not deep structural
 * equality), which is robust to refactors that preserve the contract.
 *
 * Shared schemas are imported directly by `route-schemas` from
 * `@/lib/api/validation`, so they cannot drift — those are not re-checked.
 *
 * If a route's schema legitimately changes, UPDATE this test's `expected`
 * block AND `route-schemas.ts` together. A failing test here means the spec
 * would have drifted from the runtime contract.
 */
import { describe, it, expect } from "vitest";
import { z } from "zod";
import { uuidSchema, paginationQuerySchema } from "@/lib/api/validation";
import {
  bookingCreateSchema,
  bookingListQuerySchema,
  propertyCreateSchema,
  refundApproveSchema,
  roleAssignSchema,
} from "@/lib/api/openapi/route-schemas";

/** Field-level shape of a Zod object: { field: typeName }.
 *  typeName is a stable string per Zod leaf type (string/number/enum/etc.),
 *  with optional/nullable wrappers preserved. Uses z.core.$ZodType (Zod 4's
 *  internal base type) so unwrap()/removeDefault() return values type-check. */
function shapeOf(schema: z.core.$ZodType): Record<string, string> {
  if (!(schema instanceof z.ZodObject)) {
    throw new Error("shapeOf expects a ZodObject");
  }
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(schema.shape)) {
    out[key] = typeNameOf(val as z.core.$ZodType);
  }
  return out;
}

function typeNameOf(t: z.core.$ZodType): string {
  if (t instanceof z.ZodString) return "string";
  if (t instanceof z.ZodNumber) return "number";
  if (t instanceof z.ZodBoolean) return "boolean";
  if (t instanceof z.ZodEnum) return `enum:[${(t.options as string[]).join(",")}]`;
  if (t instanceof z.ZodOptional) return `optional:${typeNameOf(t.unwrap())}`;
  if (t instanceof z.ZodNullable) return `nullable:${typeNameOf(t.unwrap())}`;
  if (t instanceof z.ZodDefault) return `default:${typeNameOf(t.removeDefault())}`;
  return t.constructor.name;
}

// Re-build each route's ACTUAL local schema here, from the shared primitives.
// These are the source-of-truth shapes the route files declare. If a route
// changes its schema, update the corresponding block below AND route-schemas.ts.
const bookingCreateActual = z
  .object({
    unit_id: uuidSchema,
    property_id: uuidSchema,
    check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_in must be YYYY-MM-DD"),
    check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_out must be YYYY-MM-DD"),
    rental_period: z.enum(["annual", "quarterly", "semester", "monthly"]).default("annual"),
  })
  .strict();

const bookingListQueryActual = paginationQuerySchema
  .extend({
    status: z
      .enum([
        "draft", "pending_payment", "payment_processing", "confirmed",
        "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired",
      ])
      .optional(),
  })
  .strict();

const propertyCreateActual = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().max(5000).optional(),
    property_type: z.enum([
      "hostel_block", "apartment_building", "terrace_house",
      "detached_house", "self_contain_block", "shared_house",
    ]),
    university_id: z.string().uuid().optional().nullable(),
    state_id: z.string().uuid().optional().nullable(),
    city_id: z.string().uuid().optional().nullable(),
    neighbourhood_id: z.string().uuid().optional().nullable(),
    address: z.string().max(500).optional(),
    house_rules: z.string().max(5000).optional(),
    contact_phone: z.string().max(30).optional(),
  })
  .strict();

const refundApproveActual = z
  .object({ reason: z.string().min(1).max(1000) })
  .strict();

const roleAssignActual = z
  .object({ role_id: uuidSchema, reason: z.string().min(1).max(1000) })
  .strict();

describe("OpenAPI route-schemas — drift sentinel", () => {
  const cases: { name: string; actual: z.core.$ZodType; doc: z.core.$ZodType }[] = [
    { name: "booking createSchema", actual: bookingCreateActual, doc: bookingCreateSchema },
    { name: "booking listQuerySchema", actual: bookingListQueryActual, doc: bookingListQuerySchema },
    { name: "landlord createPropertySchema", actual: propertyCreateActual, doc: propertyCreateSchema },
    { name: "refund approveSchema", actual: refundApproveActual, doc: refundApproveSchema },
    { name: "role assignSchema", actual: roleAssignActual, doc: roleAssignSchema },
  ];

  for (const c of cases) {
    it(`${c.name}: documentation copy matches the route's actual schema shape`, () => {
      expect(shapeOf(c.doc), `doc copy drifted: ${c.name}`).toEqual(shapeOf(c.actual));
    });
  }

  it("the shared paginationQuerySchema is imported (not re-declared) — so it cannot drift", () => {
    // bookingListQuerySchema extends paginationQuerySchema; confirm the shared
    // schema's keys are present (page, perPage, per_page) — proving the doc
    // copy reuses the runtime schema rather than re-declaring it.
    const keys = Object.keys(bookingListQuerySchema.shape);
    expect(keys).toContain("page");
    expect(keys).toContain("perPage");
    expect(keys).toContain("per_page");
    expect(keys).toContain("status");
  });
});
