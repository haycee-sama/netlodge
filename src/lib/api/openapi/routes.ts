/**
 * OpenAPI — registered route slice (Batch API-4-1).
 * ===========================================================================
 * Wires seven representative existing routes (9 HTTP operations) into the
 * OpenAPI registry. Each registration documents a real route implementation;
 * the `sourceFile` field points at the route handler under test.
 *
 * Selection spans the categories the API-4 directive cares about:
 *   - Identity (self):                 GET /api/v1/me
 *   - Student financial/booking:       GET+POST /api/v1/student/bookings
 *   - Landlord resource ownership:     GET+POST /api/v1/landlord/properties
 *   - Admin financial (maker-checker): POST /api/v1/admin/finance/refunds/{id}/approve
 *   - Admin RBAC + MFA:                POST /api/v1/admin/users/{id}/roles
 *   - Webhook (HMAC, no session):      POST /api/webhooks/paystack
 *   - Cron (bearer, no session):       GET /api/cron/reconciliation
 *
 * That is 7 distinct OpenAPI paths / 9 registered HTTP operations
 * (bookings + properties each expose 2 methods) across 7 source files.
 *
 * Schema sourcing (single source of truth — zero drift possible):
 *   - `uuidSchema`, `paginationQuerySchema` are imported from
 *     `@/lib/api/validation` (the same modules routes validate with).
 *   - The five route-local schemas (`bookingCreateSchema`,
 *     `bookingListQuerySchema`, `propertyCreateSchema`, `refundApproveSchema`,
 *     `roleAssignSchema`) are imported from `@/lib/api/route-schemas`, the
 *     SAME module the runtime route handlers import from. The registry and
 *     the routes receive the exact same Zod object reference, so the
 *     documented contract cannot drift from the runtime validation.
 *   - The identity regression test in `routes.test.ts` asserts reference
 *     equality between each route's schema and the registry's schema.
 *
 * NO runtime route code is imported or executed here. This module only
 * references Zod schemas (already-constructed objects) + metadata and calls
 * `registerRoute`.
 */
import "./extend";
import { z } from "zod";
import { registerRoute } from "./registry";
import { uuidSchema, paginationQuerySchema } from "@/lib/api/validation";
import { API_ERROR_CODES } from "@/lib/api/errors";
import {
  bookingCreateSchema,
  bookingListQuerySchema,
  propertyCreateSchema,
  refundApproveSchema,
  roleAssignSchema,
} from "./route-schemas";

// A helper for the error-code sets commonly used by mutation RPCs.
const MUTATION_ERRORS = [
  API_ERROR_CODES.UNAUTHENTICATED,
  API_ERROR_CODES.ACCOUNT_NOT_PROVISIONED,
  API_ERROR_CODES.ACCOUNT_SUSPENDED,
  API_ERROR_CODES.MISSING_PERMISSION,
  API_ERROR_CODES.VALIDATION_FAILED,
  API_ERROR_CODES.INVALID_UUID,
  API_ERROR_CODES.NOT_FOUND,
  API_ERROR_CODES.CONFLICT,
  API_ERROR_CODES.RATE_LIMITED,
  API_ERROR_CODES.INTERNAL,
] as const;

const READ_ERRORS = [
  API_ERROR_CODES.UNAUTHENTICATED,
  API_ERROR_CODES.ACCOUNT_NOT_PROVISIONED,
  API_ERROR_CODES.ACCOUNT_SUSPENDED,
  API_ERROR_CODES.MISSING_PERMISSION,
  API_ERROR_CODES.NOT_FOUND,
  API_ERROR_CODES.RATE_LIMITED,
  API_ERROR_CODES.INTERNAL,
] as const;

// ---------------------------------------------------------------------------
// Route-local request schemas are imported from `./route-schemas`, which
// re-exports the single source of truth in `@/lib/api/route-schemas` — the
// SAME module the runtime route handlers import from. The registry and the
// routes receive the exact same Zod object reference, so the documented
// contract cannot drift from the runtime validation. Shared schemas
// (`uuidSchema`, `paginationQuerySchema`) are imported directly from
// `@/lib/api/validation` — also zero drift possible.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Response data schemas (documentation-grade). These describe the `data`
// field of the success envelope for each operation. They are NOT exported
// from the route files (runtime types are inferred inline), so they are
// documented here from the route's `ok(...)` call shape.
// ---------------------------------------------------------------------------

const meResponseSchema = z
  .object({
    id: z.string().uuid(),
    profile: z
      .object({
        id: z.string().uuid(),
        email: z.string().email(),
        first_name: z.string().nullable(),
        last_name: z.string().nullable(),
        avatar_url: z.string().nullable(),
        account_status: z.string(),
        email_verified_at: z.string().nullable(),
        phone_verified_at: z.string().nullable(),
        created_at: z.string(),
      })
      .nullable(),
  })
  .openapi("MeData");

const bookingListItemSchema = z
  .object({
    id: z.string().uuid(),
    reference: z.string(),
    status: z.string(),
    check_in_date: z.string(),
    check_out_date: z.string(),
    rental_period: z.string(),
    hold_expires_at: z.string().nullable(),
    created_at: z.string(),
    cancelled_at: z.string().nullable(),
    property: z
      .object({
        id: z.string().uuid(),
        name: z.string(),
        slug: z.string(),
      })
      .nullable(),
    unit: z
      .object({
        unit_id: z.string().uuid(),
        unit_name_snapshot: z.string().nullable(),
        unit_type_snapshot: z.string().nullable(),
        rent_kobo_snapshot: z.number().int().nullable(),
      })
      .nullable(),
    cost: z
      .object({
        total_kobo: z.number().int(),
        currency: z.string(),
      })
      .nullable(),
  })
  .openapi("BookingListItem");

const bookingCreateResponseSchema = z
  .object({
    booking_id: z.string().uuid(),
    reference: z.string(),
    status: z.string(),
    check_in_date: z.string(),
    check_out_date: z.string(),
    hold_expires_at: z.string().nullable(),
    property: z
      .object({ id: z.string().uuid(), name: z.string(), slug: z.string() })
      .nullable(),
    unit: z
      .object({
        unit_id: z.string().uuid(),
        unit_name_snapshot: z.string().nullable(),
        unit_type_snapshot: z.string().nullable(),
        rent_kobo_snapshot: z.number().int().nullable(),
      })
      .nullable(),
    cost: z
      .object({
        rent_kobo: z.number().int(),
        service_fee_kobo: z.number().int(),
        finding_fee_kobo: z.number().int(),
        legal_fee_kobo: z.number().int(),
        caution_fee_kobo: z.number().int(),
        total_kobo: z.number().int(),
        currency: z.string(),
        referrer_user_id: z.string().uuid().nullable(),
      })
      .nullable(),
  })
  .openapi("BookingCreateData");

const propertyListItemSchema = z
  .object({
    property_id: z.string().uuid(),
    ownership_share: z.number(),
    is_primary_owner: z.boolean(),
    property: z
      .object({
        id: z.string().uuid(),
        name: z.string(),
        property_type: z.string(),
        status: z.string(),
        published_at: z.string().nullable(),
        address: z.string().nullable(),
      })
      .nullable(),
  })
  .openapi("PropertyOwnershipItem");

const propertyCreateResponseSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    property_type: z.string(),
    status: z.string(),
    created_at: z.string(),
  })
  .openapi("PropertyCreateData");

const refundApproveResponseSchema = z
  .object({
    refund_id: z.string().uuid(),
    status: z.string(),
  })
  .openapi("RefundApproveData");

const roleAssignResponseSchema = z
  .object({
    assignment_id: z.string().uuid(),
    assigned: z.boolean(),
  })
  .openapi("RoleAssignData");

/** Path-param schema for routes with [id]. */
const idParamSchema = z.object({ id: uuidSchema });

// ---------------------------------------------------------------------------
// Registrations
// ---------------------------------------------------------------------------

export function registerOpenApiSlice(): void {
  // 1. GET /api/v1/me — identity (apiHandler, session, no permission)
  registerRoute({
    sourceFile: "src/app/api/v1/me/route.ts",
    method: "get",
    path: "/api/v1/me",
    summary: "Current authenticated user + profile.",
    description:
      "Returns the caller's auth user id and their profile row. " +
      "Authenticated via the Supabase SSR session cookie (no permission " +
      "code — only a valid session is required). Implemented with the " +
      "`apiHandler` wrapper.",
    auth: { kind: "session" },
    responseSchema: meResponseSchema,
    successDescription: "The authenticated user's id and profile.",
    errorCodes: [API_ERROR_CODES.UNAUTHENTICATED, API_ERROR_CODES.INTERNAL],
  });

  // 2. GET /api/v1/student/bookings — list own bookings
  registerRoute({
    sourceFile: "src/app/api/v1/student/bookings/route.ts",
    method: "get",
    path: "/api/v1/student/bookings",
    summary: "List the authenticated student's bookings.",
    description:
      "Returns the caller's bookings (RLS scopes to own rows), paginated. " +
      "Accepts the shared `paginationQuerySchema` (page, perPage, legacy " +
      "per_page) plus an optional `status` filter. Cost is server-side " +
      "from `booking_cost_breakdowns` (kobo integer).",
    auth: { kind: "session", permission: "student.bookings.read_own", accountActive: true },
    querySchema: bookingListQuerySchema,
    responseSchema: z.array(bookingListItemSchema).openapi("StudentBookingsList"),
    successDescription: "Paginated list of the student's bookings.",
    rateLimitTier: "read",
    errorCodes: READ_ERRORS,
  });

  // 3. POST /api/v1/student/bookings — create booking (atomic, idempotent)
  registerRoute({
    sourceFile: "src/app/api/v1/student/bookings/route.ts",
    method: "post",
    path: "/api/v1/student/bookings",
    summary: "Create a booking (atomic, idempotent).",
    description:
      "Creates a booking via the `create_booking` SECURITY DEFINER RPC. " +
      "The student_id is derived from the session (never the body). Cost is " +
      "computed server-side inside the RPC; the client cannot override rent, " +
      "fees, or total. An optional `Idempotency-Key` header enables safe " +
      "replay (request-hash conflict detection). A P0001 KYC rejection is " +
      "mapped to 403 `verification_required`.",
    auth: { kind: "session", permission: "student.bookings.create", accountActive: true },
    bodySchema: bookingCreateSchema,
    responseSchema: bookingCreateResponseSchema,
    successStatus: 200,
    successDescription: "The created (or replayed) booking with its cost breakdown.",
    rateLimitTier: "mutation",
    requestHeaders: [
      {
        name: "Idempotency-Key",
        description: "Optional. Enables safe replay of identical create requests.",
        schema: { type: "string" } as never,
      },
    ],
    errorCodes: [
      ...MUTATION_ERRORS,
      API_ERROR_CODES.VERIFICATION_REQUIRED,
      API_ERROR_CODES.INVALID_REQUEST,
    ],
  });

  // 4. GET /api/v1/landlord/properties — list own properties (apiHandler pilot)
  registerRoute({
    sourceFile: "src/app/api/v1/landlord/properties/route.ts",
    method: "get",
    path: "/api/v1/landlord/properties",
    summary: "List the landlord's own properties.",
    description:
      "Returns the caller's property ownerships (RLS-scoped), paginated. " +
      "Implemented with the `apiHandler` wrapper pilot. Uses the shared " +
      "`paginationQuerySchema`.",
    auth: { kind: "session", permission: "landlord.properties.read_own", accountActive: true },
    querySchema: paginationQuerySchema,
    responseSchema: z.array(propertyListItemSchema).openapi("LandlordPropertiesList"),
    successDescription: "Paginated list of the landlord's property ownerships.",
    rateLimitTier: "read",
    errorCodes: READ_ERRORS,
  });

  // 5. POST /api/v1/landlord/properties — create property + ownership (atomic RPC)
  registerRoute({
    sourceFile: "src/app/api/v1/landlord/properties/route.ts",
    method: "post",
    path: "/api/v1/landlord/properties",
    summary: "Create a property + ownership atomically.",
    description:
      "Creates a draft property and its ownership via the " +
      "`create_property_with_ownership` SECURITY DEFINER RPC (transactional). " +
      "The landlord_user_id is derived from the session inside the RPC. " +
      "Returns the created property (RLS: owner can read own draft).",
    auth: { kind: "session", permission: "landlord.properties.create", accountActive: true },
    bodySchema: propertyCreateSchema,
    responseSchema: propertyCreateResponseSchema,
    successStatus: 201,
    successDescription: "The created draft property.",
    rateLimitTier: "mutation",
    errorCodes: [...MUTATION_ERRORS, API_ERROR_CODES.INVALID_REQUEST],
  });

  // 6. POST /api/v1/admin/finance/refunds/{id}/approve — maker-checker refund approval
  registerRoute({
    sourceFile: "src/app/api/v1/admin/finance/refunds/[id]/approve/route.ts",
    method: "post",
    path: "/api/v1/admin/finance/refunds/{id}/approve",
    summary: "Approve a refund request (maker-checker).",
    description:
      "Approves a pending refund via the `approve_refund_request` SECURITY " +
      "DEFINER RPC. The RPC enforces no-self-approval at the DB layer. " +
      "Returns the approved refund id. Actor + correlation id are derived " +
      "from the request context, never the body.",
    auth: { kind: "session", permission: "finance.refunds.approve", accountActive: true },
    paramsSchema: idParamSchema,
    bodySchema: refundApproveSchema,
    responseSchema: refundApproveResponseSchema,
    successDescription: "The approved refund id and status.",
    rateLimitTier: "mutation",
    errorCodes: MUTATION_ERRORS,
  });

  // 7. POST /api/v1/admin/users/{id}/roles — assign role (RBAC + root_admin MFA)
  registerRoute({
    sourceFile: "src/app/api/v1/admin/users/[id]/roles/route.ts",
    method: "post",
    path: "/api/v1/admin/users/{id}/roles",
    summary: "Assign a role to a user (RBAC; root_admin requires MFA).",
    description:
      "Resolves the role_id to a role name, then calls the `assign_role` " +
      "SECURITY DEFINER RPC. The actor is derived from the session inside " +
      "the RPC (never the body). If the target role is `root_admin`, the " +
      "server enforces MFA early (`requireMfaForRootAdminTarget`) as " +
      "defense-in-depth before the RPC re-checks it. Authorization: " +
      "`admin.roles.assign` OR `admin.roles.assign_root`.",
    auth: {
      kind: "session",
      permission: ["admin.roles.assign", "admin.roles.assign_root"],
      mfaForRootAdmin: true,
      accountActive: true,
    },
    paramsSchema: idParamSchema,
    bodySchema: roleAssignSchema,
    responseSchema: roleAssignResponseSchema,
    successDescription: "The created role assignment id.",
    rateLimitTier: "mutation",
    errorCodes: [...MUTATION_ERRORS, API_ERROR_CODES.INVALID_REQUEST],
  });

  // 8. POST /api/webhooks/paystack — Paystack webhook (HMAC, no session)
  registerRoute({
    sourceFile: "src/app/api/webhooks/paystack/route.ts",
    method: "post",
    path: "/api/webhooks/paystack",
    summary: "Paystack webhook (HMAC-verified, no session).",
    description:
      "Receives a Paystack event. The `x-paystack-signature` header is an " +
      "HMAC-SHA512 of the raw body with PAYSTACK_SECRET_KEY; the server " +
      "verifies it (timing-safe), then independently re-verifies the " +
      "transaction via Paystack's verify endpoint before any state " +
      "transition. The webhook body is NOT validated with Zod (the raw body " +
      "is needed for signature verification); event type is checked inline. " +
      "Always returns 200 so Paystack does not retry. The response uses a " +
      "custom `{ status, correlationId }` shape, NOT the standard envelope.",
    auth: { kind: "webhook-hmac" },
    // No bodySchema: the raw body is verified as text then JSON.parsed inline.
    responseSchema: z
      .object({
        status: z.string(),
        correlationId: z.string().optional(),
      })
      .openapi("WebhookAck"),
    successDescription:
      "Always 200 with `{ status, correlationId? }`. `status` is one of: " +
      "ok, ignored, duplicate, unknown_reference, verification_failed, " +
      "failed, late_success_after_cancellation, error.",
    errorCodes: [API_ERROR_CODES.INTERNAL],
  });

  // 9. GET /api/cron/reconciliation — daily reconciliation (CRON_SECRET bearer)
  registerRoute({
    sourceFile: "src/app/api/cron/reconciliation/route.ts",
    method: "get",
    path: "/api/cron/reconciliation",
    summary: "Daily financial reconciliation scan (cron, no session).",
    description:
      "Scheduled reconciliation scan. Authenticated via a shared " +
      "CRON_SECRET sent in `x-vercel-cron-auth` or `Authorization: Bearer`. " +
      "No session, no permission. Runs service-role queries against " +
      "bookings/payments/ledger; returns a custom summary envelope, NOT the " +
      "standard `{data}` envelope. A failed supporting query returns 500 " +
      "`reconciliation_query_failed` with a correlation id (the route never " +
      "reports `completed` after a failed query). No financial records are " +
      "altered.",
    auth: { kind: "cron-bearer" },
    responseSchema: z
      .object({
        status: z.string(),
        correlationId: z.string().optional(),
      })
      .openapi("CronReconciliationResult"),
    successDescription:
      "200 with a reconciliation summary (custom envelope). 401 on a bad/missing secret; 500 `reconciliation_query_failed` on a supporting-query error.",
    errorCodes: [API_ERROR_CODES.INTERNAL],
  });
}
