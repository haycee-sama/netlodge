import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const db = (client: Awaited<ReturnType<typeof createTypedClient>>) => client as unknown as SupabaseClient;
const createSchema = z.object({
  booking_id: uuidSchema,
  category: z.enum(["noise","cleanliness","safety","utilities","staff_conduct","billing_query","neighbor_dispute","other"]),
  priority: z.enum(["low","normal","high","urgent"]).default("normal"),
  subject: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(8000),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(profileId + ":student:complaints:list", "read");
    if (rl) return rl;
    const params = new URL(request.url).searchParams;
    const perPage = Math.min(50, Math.max(1, Number(params.get("per_page") ?? 20) || 20));
    const supabase = db(await createTypedClient());
    const { data, error } = await supabase.from("tenant_complaints")
      .select("id,booking_id,property_id,unit_id,category,priority,subject,description,status,created_at,updated_at,tenant_complaint_updates(id,visibility,update_type,message,created_at)")
      .eq("requester_profile_id", profileId).order("created_at", { ascending: false }).limit(perPage);
    if (error) return fail("internal_error", "Could not load complaints");
    return ok(data ?? []);
  });
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(profileId + ":student:complaints:create", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = db(await createTypedClient());
    const { data: booking, error: bookingError } = await supabase.from("bookings")
      .select("id,property_id,booking_items(unit_id)").eq("id", parsed.data.booking_id)
      .eq("student_id", profileId).maybeSingle();
    if (bookingError) return fail("internal_error", "Could not verify booking");
    if (!booking) return fail("not_found", "Booking not found");
    const unitId = booking.booking_items?.[0]?.unit_id ?? null;
    const { data, error } = await supabase.from("tenant_complaints").insert({
      property_id: booking.property_id, unit_id: unitId, booking_id: booking.id,
      requester_profile_id: profileId, category: parsed.data.category, priority: parsed.data.priority,
      subject: parsed.data.subject, description: parsed.data.description,
    }).select("id,property_id,unit_id,booking_id,category,priority,subject,status,created_at").single();
    if (error) return fail(error.code === "42501" ? "unauthorized" : "internal_error", "Could not submit complaint");
    return ok(data);
  });
}
