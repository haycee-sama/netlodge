/**
 * NetLodge API — route-local Zod schemas (single source of truth).
 * ===========================================================================
 * The canonical Zod request-validation schemas for the routes documented in
 * the API-4 OpenAPI slice. Both the runtime route handlers AND the OpenAPI
 * registry import these EXACT objects — there is no documentation copy and no
 * second declaration, so the spec and the runtime cannot drift apart.
 *
 * Why a dedicated module (not inline in each route)?
 *   The API-4-1 acceptance audit proved that keeping a documentation copy of
 *   each route-local schema (even one compared by a test) cannot reliably
 *   detect runtime schema changes, because the test compared two hand-written
 *   definitions instead of the route's actual schema. Sharing ONE object
 *   reference between runtime and OpenAPI removes the drift surface entirely:
 *   if the schema changes, the spec changes in the same edit.
 *
 * This module is PURE Zod. It imports only `z` and the shared primitives from
 * `@/lib/api/validation`. It does NOT import the OpenAPI toolchain (no
 * `extend`, no `.openapi()`), so importing it into a runtime route handler
 * adds zero build-time-only dependency weight to the client/runtime bundle.
 *
 * Constraints preserved (do not relax):
 *   - All field names and constraints match the original route-local schemas.
 *   - `.strict()` is preserved on every object (no extra client fields).
 *   - `.default()` behaviour is preserved (defaulted fields are not `required`
 *     in the OpenAPI document, which matches Zod semantics).
 *   - NO client-controlled cost, rent, fee, payout, or financial value is
 *     accepted. Booking cost is computed server-side inside the create_booking
 *     RPC; the request body only carries the booking inputs.
 */
import { z } from "zod";
import { uuidSchema, paginationQuerySchema } from "@/lib/api/validation";

/**
 * Create-booking request body — POST /api/v1/student/bookings.
 *
 * @source src/app/api/v1/student/bookings/route.ts (POST handler)
 *
 * The `student_id` is NEVER accepted from the body — the create_booking RPC
 * derives it from the session via `self_profile_id()`. Cost is computed
 * server-side; the client cannot override rent, fees, or total.
 */
export const bookingCreateSchema = z
  .object({
    unit_id: uuidSchema,
    property_id: uuidSchema,
    check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_in must be YYYY-MM-DD"),
    check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_out must be YYYY-MM-DD"),
    rental_period: z.enum(["annual", "quarterly", "semester", "monthly"]).default("annual"),
  })
  .strict();

/**
 * List-bookings query — GET /api/v1/student/bookings.
 *
 * @source src/app/api/v1/student/bookings/route.ts (GET handler)
 *
 * Extends the shared `paginationQuerySchema` (which accepts the legacy
 * `per_page` alias) with an optional `status` filter.
 */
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

/**
 * Create-property request body — POST /api/v1/landlord/properties.
 *
 * @source src/app/api/v1/landlord/properties/route.ts (POST handler)
 *
 * The `landlord_user_id` is derived from the session inside the
 * `create_property_with_ownership` SECURITY DEFINER RPC; the client cannot
 * set ownership.
 */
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

/**
 * Refund-approve request body — POST /api/v1/admin/finance/refunds/{id}/approve.
 *
 * @source src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts (POST handler)
 *
 * The actor + correlation id are derived from the request context, never the
 * body. The RPC enforces no-self-approval at the DB layer.
 */
export const refundApproveSchema = z
  .object({ reason: z.string().min(1).max(1000) })
  .strict();

/**
 * Role-assign request body — POST /api/v1/admin/users/{id}/roles.
 *
 * @source src/app/api/v1/admin/users/[id]/roles/route.ts (POST handler)
 *
 * The actor is derived from the session inside the assign_role RPC (never the
 * body). If the target role is `root_admin`, the server enforces MFA early
 * (`requireMfaForRootAdminTarget`) as defense-in-depth before the RPC
 * re-checks it.
 */
export const roleAssignSchema = z
  .object({ role_id: uuidSchema, reason: z.string().min(1).max(1000) })
  .strict();
