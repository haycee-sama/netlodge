/** Student refund requests are linked to the finance refund queue and a support ticket. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.refunds.read_own");
    const rl = await enforceRateLimit(profileId + ":student:refunds:list", "read");
    if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await (supabase as any).from("refunds")
      .select(`
        id, booking_id, payment_attempt_id, support_ticket_id, amount_kobo,
        status, reason, created_at, processed_at, provider_status, provider_updated_at,
        bookings(reference, status),
        support_tickets(reference, subject, description, status, priority)
      `)
      .eq("requested_by", profileId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return fail("internal_error", "Could not load refund requests");
    return ok((data ?? []).map((refund: any) => ({
      id: refund.id,
      refund_id: refund.id,
      reference: refund.support_tickets?.reference ?? refund.id.slice(0, 8),
      subject: refund.support_tickets?.subject ?? "Refund request",
      description: refund.support_tickets?.description ?? null,
      status: refund.status,
      ticket_status: refund.support_tickets?.status ?? null,
      priority: refund.support_tickets?.priority ?? "normal",
      booking_id: refund.booking_id,
      booking_reference: refund.bookings?.reference ?? null,
      booking_status: refund.bookings?.status ?? null,
      payment_attempt_id: refund.payment_attempt_id,
      support_ticket_id: refund.support_ticket_id,
      amount_kobo: refund.amount_kobo,
      reason: refund.reason,
      created_at: refund.created_at,
      processed_at: refund.processed_at,
      provider_status: refund.provider_status,
      provider_updated_at: refund.provider_updated_at,
    })));
  });
}

const createSchema = z.object({
  booking_id: uuidSchema,
  payment_attempt_id: uuidSchema,
  reason: z.string().trim().min(3).max(80),
  details: z.string().trim().min(10).max(3000),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.refunds.request_own");
    const rl = await enforceRateLimit(profileId + ":student:refunds:create", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Check the booking, payment and refund details", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await (supabase as any).rpc("request_student_refund", {
      p_booking_id: parsed.data.booking_id,
      p_payment_attempt_id: parsed.data.payment_attempt_id,
      p_reason: parsed.data.reason,
      p_details: parsed.data.details,
    });
    if (error) {
      const message = error.message || "";
      if (/successful payment/i.test(message)) return fail("conflict", "Choose a successful payment for this booking");
      if (/already exists/i.test(message)) return fail("conflict", "A refund request already exists for this payment");
      if (/not authorized|missing permission/i.test(message)) return fail("unauthorized", "Not authorized to request a refund");
      if (/not authenticated/i.test(message)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(message)) return fail("account_suspended", "Account not active");
      if (/invalid refund reason|refund details/i.test(message)) return fail("validation_failed", "Check the refund reason and details");
      return fail("internal_error", "Could not create refund request");
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.refund_id || !row?.support_ticket_id) return fail("internal_error", "Refund request was not confirmed");
    return ok({ refund_id: row.refund_id, ticket_id: row.support_ticket_id, amount_kobo: Number(row.amount_kobo) });
  });
}
