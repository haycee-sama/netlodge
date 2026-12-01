/** GET /api/v1/student/reviews/eligible — bookings the student may review (completed/checked_out without a review). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.reviews.submit");
    const rl = await enforceRateLimit(`${profileId}:student:reviews:eligible`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Eligible bookings: this student's completed/checked_out bookings that have no review row yet.
    const { data, error } = await supabase
      .from("bookings")
      .select(`id, reference, property_id, status, check_in_date, check_out_date,
        properties!inner(id, name, slug)`)
      .eq("student_id", profileId)
      .in("status", ["completed", "checked_out"])
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      console.error("[student/reviews/eligible] bookings query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    // Filter out bookings that already have a review.
    const bookings = data ?? [];
    if (bookings.length === 0) return ok([]);
    const bookingIds = bookings.map((b: { id: string }) => b.id);
    const { data: reviewed, error: reviewedErr } = await supabase
      .from("reviews")
      .select("booking_id")
      .in("booking_id", bookingIds);
    if (reviewedErr) {
      console.error("[student/reviews/eligible] reviews lookup query failed", { code: reviewedErr.code, message: reviewedErr.message });
      return fail("internal_error", "Lookup failed");
    }
    const reviewedSet = new Set((reviewed ?? []).map((r: { booking_id: string }) => r.booking_id));
    const eligible = bookings.filter((b: { id: string }) => !reviewedSet.has(b.id));
    return ok(eligible);
  });
}
