/** GET /api/v1/student/refunds — list the student's refund-related support tickets.
 *
 *  Phase 2: student refund tracking. Rather than creating a separate refunds
 *  table, this endpoint queries support_tickets with category='refund_enquiry'
 *  that belong to the authenticated student. This reuses the existing support
 *  infrastructure (RLS, audit, SLA, ticket lifecycle) while giving students
 *  a dedicated refund tracking view.
 *
 *  Each "refund" entry is a support ticket with:
 *    - reference (NL-SUP-XXXXXX)
 *    - subject (the refund request title)
 *    - description (the refund details)
 *    - status (open/in_progress/resolved/closed etc.)
 *    - booking_id + booking reference (if linked)
 *    - created_at + resolved_at
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:refunds:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    const { data, error } = await supabase
      .from("support_tickets")
      .select(`
        id, reference, subject, description, status, priority,
        booking_id, created_at, resolved_at, closed_at,
        bookings!inner(reference, status)
      `)
      .eq("requester_id", profileId)
      .eq("category", "refund_enquiry")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[student/refunds] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }

    return ok((data ?? []).map((t: any) => ({
      id: t.id,
      reference: t.reference,
      subject: t.subject,
      description: t.description,
      status: t.status,
      priority: t.priority,
      booking_id: t.booking_id,
      booking_reference: t.bookings?.reference ?? null,
      booking_status: t.bookings?.status ?? null,
      created_at: t.created_at,
      resolved_at: t.resolved_at,
      closed_at: t.closed_at,
    })));
  });
}
