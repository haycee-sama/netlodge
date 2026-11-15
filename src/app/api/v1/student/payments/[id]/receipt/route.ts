/**
 * GET /api/v1/student/payments/[id]/receipt — return receipt data for a single
 * payment attempt, in the PaymentWithBooking shape that the client-side jsPDF
 * generator (src/lib/utils/receipt-pdf.ts) consumes.
 *
 * Mirrors /api/v1/student/bookings/[id]/receipt but keyed on the payment id.
 * RLS on `payment_attempts` restricts reads to the owning student, so this
 * endpoint is safe even without an explicit `student_id` filter (the filter
 * is added anyway as defence-in-depth).
 *
 * Returns JSON (not a PDF file): jsPDF runs client-side and the Vercel
 * serverless function should not need to ship puppeteer.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { fetchStudentPaymentById } from "@/lib/supabase/payment-service";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payment id");

    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:payment:receipt`, "read");
    if (rl) return rl;

    const { data, error } = await fetchStudentPaymentById(parsed.data);
    if (error || !data) return fail("not_found", error ?? "Payment not found");

    // Defence-in-depth: ensure the fetched payment actually belongs to the
    // requesting student. RLS already enforces this, but a mismatch here
    // would indicate an RLS regression worth surfacing as a hard error.
    if (data.student_id && data.student_id !== profileId) {
      return fail("unauthorized", "Payment does not belong to the requesting student");
    }

    // Only generate receipts for successful payments — failed / abandoned /
    // pending attempts have no money to receipt.
    const successStates = ["success", "successful", "confirmed"];
    if (!successStates.includes(data.status)) {
      return fail("conflict", "Receipt only available for successful payments");
    }

    return ok(data);
  });
}
