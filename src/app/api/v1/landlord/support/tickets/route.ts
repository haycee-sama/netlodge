/** GET /api/v1/landlord/support/tickets — list own support tickets. POST — create. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:support:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("support_tickets")
      .select(`id, reference, subject, category, priority, status, assigned_to, created_at, updated_at, sla_due_at,
        properties(id, name, slug)`)
      .eq("requester_id", profileId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      console.error("[landlord/support/tickets] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? []);
  });
}

const categoryEnum = z.enum([
  "account_access", "property_listing", "booking_reservation",
  "payment_enquiry", "refund_enquiry", "verification",
  "safety_urgent", "technical_issue", "general_enquiry",
]);
const priorityEnum = z.enum(["low", "normal", "high", "urgent"]);

const createSchema = z.object({
  subject: z.string().min(3).max(200),
  description: z.string().min(10).max(5000),
  category: categoryEnum,
  priority: priorityEnum.default("normal"),
  booking_id: uuidSchema.optional(),
  payment_attempt_id: uuidSchema.optional(),
  property_id: uuidSchema.optional(),
  review_id: uuidSchema.optional(),
  verification_case_id: uuidSchema.optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("support.tickets.create");
    const rl = await enforceRateLimit(`${profileId}:landlord:support:create`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = createSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("create_ticket", {
      p_subject: p.data.subject,
      p_description: p.data.description,
      p_category: p.data.category,
      p_priority: p.data.priority,
      p_requester_role: "landlord",
      p_booking_id: p.data.booking_id,
      p_payment_attempt_id: p.data.payment_attempt_id,
      p_property_id: p.data.property_id,
      p_review_id: p.data.review_id,
      p_verification_case_id: p.data.verification_case_id,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to create tickets");
      if (/subject required|description required/i.test(m)) return fail("validation_failed", m);
      if (/too long/i.test(m)) return fail("validation_failed", m);
      if (/invalid requester_role/i.test(m)) return fail("validation_failed", "Invalid requester role");
      return fail("internal_error", "Could not create ticket");
    }
    return ok({ ticket_id: data });
  });
}
