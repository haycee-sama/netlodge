/** POST /api/v1/student/payments/[id]/retry — retry a failed payment. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payment id");
    const { profileId } = await requirePermission("student.bookings.create");
    const rl = await enforceRateLimit(`${profileId}:student:payment:retry`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify the payment belongs to the student and is failed
    const { data: payment, error } = await supabase
      .from("payment_attempts")
      .select("id, status, booking_id, amount_kobo, reference")
      .eq("id", parsed.data)
      .eq("student_id", profileId)
      .maybeSingle();
    if (error || !payment) return fail("not_found", "Payment not available");
    if (payment.status !== "failed") return fail("conflict", "Only failed payments can be retried");
    // Check booking is still pending payment
    const { data: booking, error: bookingError } = await supabase
      .from("bookings")
      .select("status")
      .eq("id", payment.booking_id)
      .maybeSingle();
    if (bookingError) {
      console.error("[student/payments/retry] booking status lookup failed", { code: bookingError.code, message: bookingError.message });
      return fail("internal_error", "Could not verify booking payment status. Please try again.");
    }
    if (!booking || !["pending_payment", "payment_processing"].includes(booking.status)) {
      return fail("conflict", "Booking is not pending payment");
    }
    // Initialize a new payment attempt via the existing payment init flow
    // The student should call POST /api/v1/student/bookings/[id]/payment instead
    // This endpoint is a preflight check only. The frontend initializes the
    // replacement attempt through the booking payment endpoint, whose RPC
    // enforces the payment state and idempotency rules.
    return ok({
      retryable: true,
      booking_id: payment.booking_id,
      amount_kobo: payment.amount_kobo,
      message: "Call POST /api/v1/student/bookings/{booking_id}/payment to initialize a new payment attempt.",
    });
  });
}
