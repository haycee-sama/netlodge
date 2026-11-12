/** POST /api/v1/support/tickets/[id]/messages — staff reply (public or internal note). */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const msgSchema = z.object({
  body: z.string().min(1).max(5000),
  visibility: z.enum(["public", "internal"]).default("public"),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.read");
    const rl = await enforceRateLimit(`${profileId}:support:message`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = msgSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("add_ticket_message", {
      p_ticket_id: parsed.data,
      p_body: p.data.body,
      p_visibility: p.data.visibility,
    });
    if (error) {
      const m = error.message || "";
      if (/not authorized to add internal notes/i.test(m)) return fail("unauthorized", "Not authorized to add internal notes");
      if (/not authorized to message/i.test(m)) return fail("unauthorized", "Not authorized to message this ticket");
      if (/ticket is closed/i.test(m)) return fail("conflict", "Ticket is closed; reopen it first");
      if (/ticket not found/i.test(m)) return fail("not_found", "Ticket not available");
      if (/message body required|too long/i.test(m)) return fail("validation_failed", m);
      return fail("internal_error", "Could not send message");
    }
    return ok({ message_id: data });
  });
}
