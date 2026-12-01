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
import { paginationQuerySchema, uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

// L-1: reuse paginationQuerySchema (accepts legacy per_page, max 100) instead
// of inline per_page (max 50).
const listQuerySchema = paginationQuerySchema.extend({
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
  rental_period: z.enum(["annual", "quarterly", "semester", "monthly"]).default("annual"),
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
    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;

    const supabase = await createTypedClient();
    const from = (page - 1) * perPage;
    const to = from + perPage - 1;

    // RLS: bookings_select_own_or_manager — student sees only own rows.
    let query = supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, updated_at, cancelled_at,
        property_id,
        properties!inner ( id, name, slug ),
        booking_items ( unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( total_kobo, currency )
      `, { count: "exact" })
      .eq("student_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (parsed.data.status) query = query.eq("status", parsed.data.status);

    const { data, error, count } = await query;
    if (error) {
      // The `properties!inner` join can fail when a booking references a
      // missing/deleted property row, breaking the whole list. Retry with
      // a LEFT join so the student still sees their bookings (property
      // will simply be null). Surface the underlying message in dev so
      // debugging is possible without server logs.
      const fallbackQuery = supabase
        .from("bookings")
        .select(`
          id, reference, status, check_in_date, check_out_date, rental_period,
          hold_expires_at, created_at, updated_at, cancelled_at,
          property_id,
          properties ( id, name, slug ),
          booking_items ( unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
          booking_cost_breakdowns ( total_kobo, currency )
        `, { count: "exact" })
        .eq("student_id", profileId)
        .order("created_at", { ascending: false })
        .range(from, to);
      if (parsed.data.status) fallbackQuery.eq("status", parsed.data.status);
      const fb = await fallbackQuery;
      if (fb.error) {
        console.error("[student/bookings] list fallback lookup failed", { code: fb.error.code, message: fb.error.message });
        return fail("internal_error", "Lookup failed");
      }
      const fallbackItems = (fb.data ?? []).map((b: any) => ({
        id: b.id,
        reference: b.reference,
        status: b.status,
        check_in_date: b.check_in_date,
        check_out_date: b.check_out_date,
        rental_period: b.rental_period,
        hold_expires_at: b.hold_expires_at,
        created_at: b.created_at,
        cancelled_at: b.cancelled_at,
        property: b.properties ? { id: b.properties.id, name: b.properties.name, slug: b.properties.slug } : null,
        unit: b.booking_items?.[0] ?? null,
        cost: b.booking_cost_breakdowns?.[0]
          ? { total_kobo: b.booking_cost_breakdowns[0].total_kobo, currency: b.booking_cost_breakdowns[0].currency }
          : null,
      }));
      return ok(fallbackItems, {
        pagination: { page: page, perPage: perPage, total: fb.count ?? 0 },
      });
    }

    const items = (data ?? []).map((b: any) => ({
      id: b.id,
      reference: b.reference,
      status: b.status,
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      rental_period: b.rental_period,
      hold_expires_at: b.hold_expires_at,
      created_at: b.created_at,
      cancelled_at: b.cancelled_at,
      property: b.properties ? { id: b.properties.id, name: b.properties.name, slug: b.properties.slug } : null,
      unit: b.booking_items?.[0] ?? null,
      cost: b.booking_cost_breakdowns?.[0]
        ? { total_kobo: b.booking_cost_breakdowns[0].total_kobo, currency: b.booking_cost_breakdowns[0].currency }
        : null,
    }));

    return ok(items, {
      pagination: { page: page, perPage: perPage, total: count ?? 0 },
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
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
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
      // GAP-F3: the defense-in-depth KYC trigger (migration 0074,
      // bookings_verify_student_before_insert) rejects bookings from students
      // who are not KYC-approved by raising a P0001 with the message
      // 'Student verification required before booking...'. That is an
      // EXPECTED database rejection, not an internal error — map it to a
      // stable 403 verification_required instead of the generic 500 fallback.
      // Match P0001 AND the known KYC message together; do NOT map every
      // P0001 indiscriminately (other P0001 RAISEs, e.g. 'Unit is not
      // available for the requested dates', must keep their own mappings).
      if (
        error.code === "P0001" &&
        /Student verification required before booking/i.test(msg)
      ) {
        return fail(
          "verification_required",
          "Student verification required before booking. Please complete your KYC verification.",
        );
      }
      // GAP-F3 Part 1: capture the raw RPC error for server-side diagnosis
      // without leaking internal details to the client. The Postgres SQLSTATE
      // code (e.g. P0001, 42703, 23503) is opaque and safe to surface — it
      // lets an operator correlate the client's report with this log entry
      // via the shared correlationId. The message, details, hint, and any
      // payload are logged server-side ONLY.
      const cid = randomUUID();
      console.error("[bookings.create] RPC failed", {
        correlationId: cid,
        rpc_error_code: error.code ?? "unknown",
        rpc_error_message: error.message ?? null,
        rpc_error_details: error.details ?? null,
        rpc_error_hint: error.hint ?? null,
        payload: {
          unit_id: parsed.data.unit_id,
          property_id: parsed.data.property_id,
          check_in: parsed.data.check_in,
          check_out: parsed.data.check_out,
          rental_period: parsed.data.rental_period,
          hold_minutes: holdMinutes,
        },
      });
      return fail("internal_error", "Booking creation failed", {
        correlationId: cid,
        details: { rpc_error_code: error.code ?? "unknown" },
      });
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

    // PostgREST collapses a 1-to-many relation to a single object (not an
    // array) when exactly one row matches, and to an array otherwise. The
    // previous code assumed `booking_items`/`booking_cost_breakdowns` were
    // always arrays and read `?.[0]`, which returned undefined for the
    // single-row case — so a freshly-created booking's response reported
    // `unit: null, cost: null` even though both rows persisted correctly.
    // Normalize both shapes so the create response always includes the
    // just-created unit snapshot and cost breakdown.
    const firstItem = <T>(v: T[] | T | null | undefined): T | null =>
      Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

    return ok({
      booking_id: data,
      reference: booking?.reference,
      status: booking?.status,
      check_in_date: booking?.check_in_date,
      check_out_date: booking?.check_out_date,
      hold_expires_at: booking?.hold_expires_at,
      property: booking?.properties,
      unit: firstItem((booking as any)?.booking_items) ?? null,
      cost: firstItem((booking as any)?.booking_cost_breakdowns) ?? null,
    });
  });
}
