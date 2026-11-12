/** GET /api/v1/support/tickets/[id] — staff ticket detail with messages, history, assignments, attachments. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.read");
    const rl = await enforceRateLimit(`${profileId}:support:detail`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: ticket, error } = await supabase
      .from("support_tickets")
      .select(`*, properties(id, name, slug)`)
      .eq("id", parsed.data)
      .maybeSingle();
    if (error || !ticket) return fail("not_found", "Ticket not available");

    // Messages — staff sees ALL messages including internal notes (RLS allows
    // support.tickets.read permission holders to see all messages).
    const { data: messages } = await supabase
      .from("ticket_messages")
      .select(`id, sender_id, body, visibility, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    const { data: attachments } = await supabase
      .from("ticket_attachments")
      .select(`id, uploaded_by, storage_path, file_name, content_type, size_bytes, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    const { data: history } = await supabase
      .from("ticket_status_history")
      .select(`id, from_status, to_status, changed_by, reason, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    const { data: assignments } = await supabase
      .from("ticket_assignments")
      .select(`id, assigned_by, assigned_to, reason, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });

    // Audit history for this ticket (service client — audit_logs RLS may restrict)
    const svc = serviceClient();
    const { data: auditRows } = await svc
      .from("audit_logs")
      .select(`actor_user_id, new_value, created_at, severity`)
      .eq("resource_type", "support_ticket")
      .eq("resource_id", parsed.data)
      .order("created_at", { ascending: false });

    return ok({
      ticket,
      messages: messages ?? [],
      attachments: attachments ?? [],
      status_history: history ?? [],
      assignments: assignments ?? [],
      audit_history: auditRows ?? [],
    });
  });
}
