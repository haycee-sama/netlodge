/**
 * GET /api/v1/student/bookings — list the authenticated student's bookings.
 * POST /api/v1/student/bookings — create a booking (atomic, idempotent).
 * ===========================================================================
 * Phase 6 §7. Authorization: student.bookings.read_own / student.bookings.create.
 *
 * POST body:
 *   {
 *     "unit_id": "<uuid>",
 *     "property_id": "<uuid>",
 *     "check_in": "YYYY-MM-DD",
 *     "check_out": "YYYY-MM-DD",
 *     "rental_period": "annual" | "quarterly" | "semester" | "monthly"
 *   }
 * Optional header: Idempotency-Key: <string>  (recommended for create)
 *
 * The actor is derived from the authenticated session. The student_id is
 * NEVER accepted from the request body — the create_booking RPC derives it
 * from self_profile_id().
 *
 * Cost is computed server-side inside the create_booking RPC. The client
 * cannot override rent, fees, or total.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import { createHash } from "node:crypto";

export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum([
    "draft", "pending_payment", "payment_processing", "confirmed",
    "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired",
  ]).optional(),
}).strict();

const createSchema = z.object({
  unit_id: uuidSchema,
  property_id: uuidSchema,
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_in must be YYYY-MM-DD"),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_out must be YYYY-MM-DD"),
  rental_period: z.enum(["annual", "biannual", "quarterly", "semester", "monthly"]).default("annual"),
}).strict();

/** GET /api/v1/student/bookings */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:bookings:list`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = listQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }

    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    const to = from + parsed.data.per_page - 1;

    // Query the student's bookings independently from their related records.
    // PostgREST embedded joins can fail as a whole when its relationship
    // cache is stale or one related table has a schema-cache issue. Separate
    // RLS-scoped reads keep the core booking list available and make failures
    // attributable to the exact table.
    let bookingsQuery = supabase
      .from("bookings")
      .select(
        "id, reference, status, check_in_date, check_out_date, rental_period, hold_expires_at, created_at, updated_at, cancelled_at, property_id",
        { count: "exact" },
      )
      .eq("student_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (parsed.data.status) bookingsQuery = bookingsQuery.eq("status", parsed.data.status);

    const { data: bookings, error: bookingsError, count } = await bookingsQuery;
    if (bookingsError) {
      console.error("[student/bookings] booking rows query failed", {
        code: bookingsError.code,
        message: bookingsError.message,
        details: bookingsError.details,
        hint: bookingsError.hint,
      });
      return fail("internal_error", "Could not load bookings. Please try again.");
    }

    const rows = bookings ?? [];
    if (rows.length === 0) {
      return ok([], {
        pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 },
      });
    }

    const bookingIds = rows.map((booking) => booking.id);
    const propertyIds = [...new Set(rows.map((booking) => booking.property_id).filter(Boolean))];

    const [propertiesResult, itemsResult, costsResult] = await Promise.all([
      propertyIds.length
        ? supabase.from("properties").select("id, name, slug").in("id", propertyIds)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("booking_items")
        .select("booking_id, unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot")
        .in("booking_id", bookingIds),
      supabase
        .from("booking_cost_breakdowns")
        .select("booking_id, total_kobo, currency")
        .in("booking_id", bookingIds),
    ]);

    const relatedError = propertiesResult.error ?? itemsResult.error ?? costsResult.error;
    if (relatedError) {
      console.error("[student/bookings] related booking data query failed", {
        code: relatedError.code,
        message: relatedError.message,
        details: relatedError.details,
        hint: relatedError.hint,
      });
      return fail("internal_error", "Could not load booking details. Please try again.");
    }

    const propertiesById = new Map(
      (propertiesResult.data ?? []).map((property: any) => [property.id, property]),
    );
    const itemsByBookingId = new Map<string, any>();
    for (const item of itemsResult.data ?? []) {
      if (!itemsByBookingId.has(item.booking_id)) itemsByBookingId.set(item.booking_id, item);
    }
    const costsByBookingId = new Map<string, any>();
    for (const cost of costsResult.data ?? []) {
      if (!costsByBookingId.has(cost.booking_id)) costsByBookingId.set(cost.booking_id, cost);
    }

    const items = rows.map((booking) => ({
      id: booking.id,
      reference: booking.reference,
      status: booking.status,
      check_in_date: booking.check_in_date,
      check_out_date: booking.check_out_date,
      rental_period: booking.rental_period,
      hold_expires_at: booking.hold_expires_at,
      created_at: booking.created_at,
      cancelled_at: booking.cancelled_at,
      property: booking.property_id ? propertiesById.get(booking.property_id) ?? null : null,
      unit: itemsByBookingId.get(booking.id) ?? null,
      cost: costsByBookingId.get(booking.id) ?? null,
    }));

    return ok(items, {
      pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 },
    });
  });
}

/** POST /api/v1/student/bookings */
export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.create");
    const rl = await enforceRateLimit(`${profileId}:student:bookings:create`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    }

    // Idempotency-Key header (optional but recommended).
    const idempotencyKey = request.headers.get("idempotency-key") || undefined;
    // Request hash for conflict detection on idempotent replay.
    const requestHash = createHash("sha256")
      .update(JSON.stringify(parsed.data))
      .digest("hex");

    const supabase = await createTypedClient();

    // Phase 4: read the configured hold duration from platform_config_versions
    // (booking.hold_duration_minutes = 45 in active config). Previously the
    // create_booking RPC defaulted to 30 minutes because p_hold_minutes was
    // not passed. Now we read the authoritative config value and pass it.
    let holdMinutes = 30; // safe fallback
    const { data: configVal } = await supabase.rpc("get_active_config_value", {
      p_config_key: "booking.hold_duration_minutes",
    });
    const configRow = Array.isArray(configVal) ? configVal?.[0] : configVal;
    if (configRow != null) {
      // get_active_config_value returns the jsonb value directly (not wrapped
      // in {value: ...}). It could be a number, string, or boolean.
      const numVal = typeof configRow === "object" ? (configRow as any)?.value : configRow;
      const parsed = Number(numVal);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1440) {
        holdMinutes = Math.round(parsed);
      }
    }

    // Call the atomic SECURITY DEFINER RPC.
    const { data, error } = await supabase.rpc("create_booking", {
      p_unit_id: parsed.data.unit_id,
      p_property_id: parsed.data.property_id,
      p_check_in: parsed.data.check_in,
      p_check_out: parsed.data.check_out,
      p_rental_period: parsed.data.rental_period,
      p_idempotency_key: idempotencyKey,
      p_request_hash: requestHash,
      p_hold_minutes: holdMinutes,
    } as any); // Generated Supabase RPC types omit the database-supported biannual value.

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/student verification required before booking|student.*verification required|complete your kyc verification/i.test(msg)) {
        return fail(
          "student_verification_required",
          "You need to complete and pass Student KYC verification before booking. Open Student Dashboard → Verification, submit your required details and documents, and wait for approval. You can return here to book once your verification is approved.",
          { details: { action: "complete_student_kyc", href: "/student/kyc" } },
        );
      }
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
      if (/student verification required before booking|complete your kyc verification/i.test(msg)) {
        return fail("student_verification_required", "Complete your student identity verification (KYC) before booking accommodation.");
      }
      if (/property not found/i.test(msg)) return fail("not_found", "Property not found");
      if (/property is not published/i.test(msg)) return fail("conflict", "Property is not bookable");
      if (/unit not found/i.test(msg)) return fail("not_found", "Unit not found");
      if (/does not belong to/i.test(msg)) return fail("conflict", "Unit does not belong to the specified property");
      if (/not bookable/i.test(msg)) return fail("conflict", msg);
      if (/not available/i.test(msg)) return fail("conflict", "Unit is not available for the requested dates");
      if (/check_in_date must be before/i.test(msg)) return fail("validation_failed", "check_in must be before check_out");
      if (/cannot be in the past/i.test(msg)) return fail("validation_failed", "check_in cannot be in the past");
      if (/idempotency key conflict/i.test(msg)) return fail("conflict", "Idempotency key conflict — different payload with same key");
      if (error.code === "23505") return fail("conflict", "Duplicate booking");
      return fail("internal_error", "Booking creation failed");
    }

    // Fetch the created/replayed booking for the response.
    const { data: booking } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at,
        properties!inner ( id, name, slug ),
        booking_items ( unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, referrer_user_id )
      `)
      .eq("id", data)
      .maybeSingle();

    return ok({
      booking_id: data,
      reference: booking?.reference,
      status: booking?.status,
      check_in_date: booking?.check_in_date,
      check_out_date: booking?.check_out_date,
      hold_expires_at: booking?.hold_expires_at,
      property: booking?.properties,
      unit: booking?.booking_items?.[0] ?? null,
      cost: booking?.booking_cost_breakdowns?.[0] ?? null,
    });
  });
}
