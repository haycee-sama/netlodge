/** GET /api/v1/landlord/support/tickets/[id] — view own ticket + messages + history. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:support:detail`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // RLS ensures the requester only sees their own tickets.
    const { data: ticket, error } = await supabase
      .from("support_tickets")
      .select(`id, reference, subject, description, category, priority, status, assigned_to,
        requester_id, requester_role, booking_id, payment_attempt_id, property_id, review_id, verification_case_id,
        first_response_at, resolved_at, closed_at, sla_due_at, resolution_note, created_at, updated_at,
        properties(id, name, slug)`)
      .eq("id", parsed.data)
      .maybeSingle();
    if (error || !ticket) return fail("not_found", "Ticket not available");

    // Messages — RLS filters internal notes automatically for requesters.
    const { data: messages } = await supabase
      .from("ticket_messages")
      .select(`id, sender_id, body, visibility, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    // Attachments
    const { data: attachments } = await supabase
      .from("ticket_attachments")
      .select(`id, uploaded_by, storage_path, file_name, content_type, size_bytes, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    // Status history
    const { data: history } = await supabase
      .from("ticket_status_history")
      .select(`id, from_status, to_status, changed_by, reason, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    return ok({
      ticket,
      messages: messages ?? [],
      attachments: attachments ?? [],
      status_history: history ?? [],
    });
  });
}
