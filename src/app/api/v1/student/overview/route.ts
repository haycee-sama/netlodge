/** GET /api/v1/student/overview — comprehensive student dashboard data. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:overview:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Profile
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("first_name, last_name, email, account_status, email_verified_at")
      .eq("id", profileId)
      .maybeSingle();
    const { data: student, error: studentError } = await supabase
      .from("student_profiles")
      .select("university_id, matric_number, department, faculty, level, verification_status, verified_at")
      .eq("user_id", profileId)
      .maybeSingle();

    // Favourites count
    const { count: favCount, error: favError } = await supabase
      .from("favourites")
      .select("*", { count: "exact", head: true })
      .eq("user_id", profileId);

    // Bookings summary
    const { data: bookings, error: bookingsError } = await supabase
      .from("bookings")
      .select("id, reference, status, property_id, check_in_date, check_out_date, created_at")
      .eq("student_id", profileId)
      .order("created_at", { ascending: false })
      .limit(10);
    const bookingStatuses = (bookings ?? []).map((b: { status: string }) => b.status);
    const bookingCounts = {
      total: bookings?.length ?? 0,
      active: bookingStatuses.filter(s => ["confirmed", "checked_in", "occupied"].includes(s)).length,
      completed: bookingStatuses.filter(s => ["completed", "checked_out"].includes(s)).length,
      pending: bookingStatuses.filter(s => ["pending_payment", "payment_processing"].includes(s)).length,
      cancelled: bookingStatuses.filter(s => s === "cancelled").length,
    };

    // Payments summary
    const { count: paymentCount, error: paymentError } = await supabase
      .from("payment_attempts")
      .select("*", { count: "exact", head: true })
      .eq("student_id", profileId);

    // Conversations count
    const { count: convCount, error: convError } = await supabase
      .from("conversations")
      .select("*", { count: "exact", head: true })
      .eq("student_id", profileId);

    // Reviews count
    const { count: reviewCount, error: reviewError } = await supabase
      .from("reviews")
      .select("*", { count: "exact", head: true })
      .eq("student_id", profileId);

    // Support tickets count
    const { count: ticketCount, error: ticketError } = await supabase
      .from("support_tickets")
      .select("*", { count: "exact", head: true })
      .eq("requester_id", profileId);

    // Unread notifications count
    const { count: unreadNotifs, error: notificationError } = await supabase
      .from("notifications")
      .select("*", { count: "exact", head: true })
      .eq("user_id", profileId)
      .is("read_at", null);

    const queryErrors = [
      profileError, studentError, favError, bookingsError, paymentError,
      convError, reviewError, ticketError, notificationError,
    ];
    if (queryErrors.some(Boolean)) {
      return fail("internal_error", "Could not load student dashboard");
    }

    // Profile completeness
    const fields = [profile?.first_name, profile?.last_name, profile?.email, student?.matric_number, student?.department, student?.university_id];
    const completeness = Math.round((fields.filter(Boolean).length / fields.length) * 100);

    // Upcoming bookings (check-in date in future, confirmed+)
    const upcoming = (bookings ?? []).filter((b: { status: string; check_in_date: string }) =>
      ["confirmed", "checked_in", "occupied"].includes(b.status) &&
      new Date(b.check_in_date) >= new Date()
    );

    return ok({
      profile: {
        name: `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim() || null,
        email: profile?.email ?? null,
        account_status: profile?.account_status ?? null,
        email_verified: Boolean(profile?.email_verified_at),
      },
      student_profile: student ?? null,
      stats: {
        favourites_count: favCount ?? 0,
        profile_completeness_pct: completeness,
        bookings: bookingCounts,
        payments_count: paymentCount ?? 0,
        conversations_count: convCount ?? 0,
        reviews_count: reviewCount ?? 0,
        support_tickets_count: ticketCount ?? 0,
        unread_notifications: unreadNotifs ?? 0,
      },
      recent_bookings: bookings ?? [],
      upcoming_bookings: upcoming,
    });
  });
}
