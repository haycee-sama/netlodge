/** GET /api/v1/student/reviews — list own reviews. POST — submit a review. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.reviews.read");
    const rl = await enforceRateLimit(`${profileId}:student:reviews:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("reviews").select("id, property_id, rating, title, body, status, created_at")
      .eq("student_id", profileId).order("created_at", { ascending: false }).limit(50);
    return ok(data ?? []);
  });
}

const reviewSchema = z.object({
  property_id: uuidSchema, booking_id: uuidSchema,
  rating: z.number().int().min(1).max(5),
  title: z.string().max(200).optional(), body: z.string().max(5000).optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.reviews.submit");
    const rl = await enforceRateLimit(`${profileId}:student:reviews:submit`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = reviewSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("submit_review", {
      p_property_id: p.data.property_id, p_booking_id: p.data.booking_id,
      p_rating: p.data.rating, p_title: p.data.title ?? undefined, p_body: p.data.body ?? undefined,
    });
    if (error) {
      const m = error.message || "";
      if (/not your booking/i.test(m)) return fail("unauthorized", "Not your booking");
      if (/must be completed/i.test(m)) return fail("conflict", "Booking must be completed to review");
      if (/already exists/i.test(m)) return fail("conflict", "Review already exists for this booking");
      if (/does not match/i.test(m)) return fail("conflict", "Booking does not match property");
      if (/rating must be/i.test(m)) return fail("validation_failed", "Rating must be 1-5");
      return fail("internal_error", "Could not submit review");
    }
    return ok({ review_id: data });
  });
}
