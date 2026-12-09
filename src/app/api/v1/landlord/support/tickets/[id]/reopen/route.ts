/** POST /api/v1/landlord/support/tickets/[id]/reopen — requester reopens a resolved/closed ticket. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const reopenSchema = z.object({ reason: z.string().min(10).max(2000) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:support:reopen`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = reopenSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("change_ticket_status", {
      p_ticket_id: parsed.data,
      p_new_status: "reopened",
      p_reason: p.data.reason,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to reopen this ticket");
      if (/can only reopen/i.test(m)) return fail("conflict", "Can only reopen resolved or closed tickets");
      if (/already in requested status/i.test(m)) return fail("conflict", "Ticket already reopened");
      return fail("internal_error", "Could not reopen ticket");
    }
    return ok({ reopened: true });
  });
}
