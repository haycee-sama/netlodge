/**
 * OpenAPI — route-local documentation schemas (shared with drift tests).
 * ===========================================================================
 * The route-local Zod schemas re-declared for OpenAPI documentation. These
 * are extracted into their own module so BOTH the route registration
 * (`routes.ts`) and the drift-sentinel test (`routes.test.ts`) import the
 * SAME Zod instances. This removes any indirection: the test asserts the
 * exact schema the generator consumes.
 *
 * Each schema is annotated `@source` with the route file + variable it
 * mirrors. Shared schemas (`uuidSchema`, `paginationQuerySchema`) are
 * imported directly from `@/lib/api/validation` (zero drift possible).
 */
import "./extend";
import { z } from "zod";
import { uuidSchema, paginationQuerySchema } from "@/lib/api/validation";

/** @source src/app/api/v1/student/bookings/route.ts:43-49 (createSchema) */
export const bookingCreateSchema = z
  .object({
    unit_id: uuidSchema,
    property_id: uuidSchema,
    check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_in must be YYYY-MM-DD"),
    check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_out must be YYYY-MM-DD"),
    rental_period: z.enum(["annual", "quarterly", "semester", "monthly"]).default("annual"),
  })
  .strict();

/** @source src/app/api/v1/student/bookings/route.ts:36-41 (listQuerySchema) */
export const bookingListQuerySchema = paginationQuerySchema
  .extend({
    status: z
      .enum([
        "draft", "pending_payment", "payment_processing", "confirmed",
        "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired",
      ])
      .optional(),
  })
  .strict();

/** @source src/app/api/v1/landlord/properties/route.ts:11-22 (createPropertySchema) */
export const propertyCreateSchema = z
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

/** @source src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts:19 (approveSchema) */
export const refundApproveSchema = z
  .object({ reason: z.string().min(1).max(1000) })
  .strict();

/** @source src/app/api/v1/admin/users/[id]/roles/route.ts:26-29 (assignSchema) */
export const roleAssignSchema = z
  .object({ role_id: uuidSchema, reason: z.string().min(1).max(1000) })
  .strict();
