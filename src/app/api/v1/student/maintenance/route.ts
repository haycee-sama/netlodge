/**
 * GET /api/v1/student/maintenance — list the caller's maintenance requests.
 * POST /api/v1/student/maintenance — create a request against the caller's booking.
 *
 * The property and unit are derived from the booking under the caller's RLS
 * context. The client cannot nominate another tenant, property or unit.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const dbClient = (client: Awaited<ReturnType<typeof createTypedClient>>) =>
  client as unknown as SupabaseClient;

const querySchema = z.object({
  per_page: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

const createSchema = z.object({
  booking_id: uuidSchema,
  category: z.enum([
    "plumbing", "electrical", "appliance", "structural", "cleaning",
    "pest_control", "security", "internet", "other",
  ]),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(8000),
  requested_access_start: z.string().datetime().optional(),
  requested_access_end: z.string().datetime().optional(),
}).strict().refine(
  (value) => !value.requested_access_start || !value.requested_access_end
    || new Date(value.requested_access_end) > new Date(value.requested_access_start),
  { message: "Access end must be after access start", path: ["requested_access_end"] },
);

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:maintenance:list`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }

    const supabase = dbClient(await createTypedClient());
    const { data, error } = await supabase
      .from("maintenance_requests")
      .select(`
        id, booking_id, property_id, unit_id, category, priority, title,
        description, status, requested_access_start, requested_access_end,
        created_at, updated_at,
        maintenance_work_updates(id, visibility, update_type, message, created_at)
      `)
      .eq("requester_profile_id", profileId)
      .order("created_at", { ascending: false })
      .limit(parsed.data.per_page);

    if (error) return fail("internal_error", "Could not load maintenance requests");
    return ok(data ?? []);
  });
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:maintenance:create`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    }

    const supabase = dbClient(await createTypedClient());
    const { data: booking, error: bookingError } = await supabase
      .from("bookings")
      .select("id, property_id, status, booking_items(unit_id)")
      .eq("id", parsed.data.booking_id)
      .eq("student_id", profileId)
      .maybeSingle();

    if (bookingError) return fail("internal_error", "Could not verify booking");
    if (!booking) return fail("not_found", "Booking not found");
    if (!["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(booking.status)) {
      return fail("conflict", "Maintenance requests require a confirmed or previously occupied booking");
    }

    const unitId = booking.booking_items?.[0]?.unit_id ?? null;
    const { data, error } = await supabase
      .from("maintenance_requests")
      .insert({
        property_id: booking.property_id,
        unit_id: unitId,
        booking_id: booking.id,
        requester_profile_id: profileId,
        created_by: profileId,
        category: parsed.data.category,
        priority: parsed.data.priority,
        title: parsed.data.title,
        description: parsed.data.description,
        requested_access_start: parsed.data.requested_access_start ?? null,
        requested_access_end: parsed.data.requested_access_end ?? null,
      })
      .select("id, property_id, unit_id, category, priority, title, status, created_at")
      .single();

    if (error) {
      if (error.code === "42501" || /row-level security|not authorized/i.test(error.message)) {
        return fail("unauthorized", "Not authorized to create this maintenance request");
      }
      return fail("internal_error", "Could not create maintenance request");
    }

    return ok(data);
  });
}
