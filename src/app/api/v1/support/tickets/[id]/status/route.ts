/** POST /api/v1/support/tickets/[id]/status — change ticket status (staff transitions). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  new_status: z.enum(["assigned", "in_progress", "waiting_for_user", "escalated", "resolved", "closed", "reopened"]),
  reason: z.string().max(2000).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");

    // Staff with any operational permission can attempt status changes.
    // The RPC enforces fine-grained permission per transition.
    const { profileId } = await requirePermissionAnyOf(
      "support.tickets.assign",
      "support.tickets.escalate",
      "support.tickets.resolve",
      "support.tickets.close",
    );
    const rl = await enforceRateLimit(`${profileId}:support:status`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = statusSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("change_ticket_status", {
      p_ticket_id: parsed.data,
      p_new_status: p.data.new_status,
      p_reason: p.data.reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized to escalate/i.test(m)) return fail("unauthorized", "Not authorized to escalate tickets");
      if (/not authorized to resolve/i.test(m)) return fail("unauthorized", "Not authorized to resolve tickets");
      if (/not authorized to close/i.test(m)) return fail("unauthorized", "Not authorized to close tickets");
      if (/not authorized to change/i.test(m)) return fail("unauthorized", "Not authorized to change ticket status");
      if (/not authorized to change this ticket/i.test(m)) return fail("unauthorized", "Not authorized on this ticket");
      if (/resolution reason required/i.test(m)) return fail("validation_failed", "Resolution reason required");
      if (/can only reopen/i.test(m)) return fail("conflict", "Can only reopen resolved or closed tickets");
      if (/already in requested status/i.test(m)) return fail("conflict", "Ticket already in requested status");
      if (/requesters can only/i.test(m)) return fail("unauthorized", "Requesters can only reopen");
      if (/reason too long/i.test(m)) return fail("validation_failed", "Reason too long");
      if (/ticket not found/i.test(m)) return fail("not_found", "Ticket not available");
      return fail("internal_error", "Could not change ticket status");
    }
    return ok({ status_changed: true });
  });
}
