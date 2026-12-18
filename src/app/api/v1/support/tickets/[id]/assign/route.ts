/** POST /api/v1/support/tickets/[id]/assign — assign/reassign a ticket. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const assignSchema = z.object({
  assigned_to: uuidSchema,
  reason: z.string().max(1000).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.assign");
    const rl = await enforceRateLimit(`${profileId}:support:assign`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = assignSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("assign_ticket", {
      p_ticket_id: parsed.data,
      p_assigned_to: p.data.assigned_to,
      p_reason: p.data.reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to assign tickets");
      if (/already assigned to this user/i.test(m)) return fail("conflict", "Ticket already assigned to this user");
      if (/not authorized to reassign/i.test(m)) return fail("unauthorized", "Not authorized on this ticket");
      if (/assignee must be an active support staff member/i.test(m)) return fail("validation_failed", "Assignee must be an active support staff member");
      if (/ticket not found/i.test(m)) return fail("not_found", "Ticket not available");
      if (/too long/i.test(m)) return fail("validation_failed", "Reason too long");
      return fail("internal_error", "Could not assign ticket");
    }
    return ok({ assigned: true });
  });
}
