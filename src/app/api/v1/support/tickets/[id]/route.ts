/** GET /api/v1/support/tickets/[id] — staff ticket detail with messages, history, assignments, attachments. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { checkPermission, requirePermission } from "@/lib/auth/authorization";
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

    const canManageAll = await checkPermission("support.tickets.manage_all");
    const supabase = await createTypedClient();
    const baseTicketQuery = supabase
      .from("support_tickets")
      .select(`*, properties(id, name, slug)`)
      .eq("id", parsed.data);
    const scopedTicketQuery = canManageAll
      ? baseTicketQuery
      : baseTicketQuery.eq("assigned_to", profileId);
    const { data: ticket, error } = await scopedTicketQuery.maybeSingle();
    if (error) return fail("internal_error", "Could not load support ticket");
    if (!ticket) return fail("not_found", "Ticket not available");

    // The parent ticket is scope-checked above. Related messages, attachments,
    // history and assignments are returned only after that direct-ID check.
    const { data: messages, error: messagesError } = await supabase
      .from("ticket_messages")
      .select(`id, sender_id, body, visibility, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });
    if (messagesError) return fail("internal_error", "Could not load ticket messages");

    const { data: attachments, error: attachmentsError } = await supabase
      .from("ticket_attachments")
      .select(`id, uploaded_by, storage_path, file_name, content_type, size_bytes, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });
    if (attachmentsError) return fail("internal_error", "Could not load ticket attachments");

    const { data: history, error: historyError } = await supabase
      .from("ticket_status_history")
      .select(`id, from_status, to_status, changed_by, reason, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });
    if (historyError) return fail("internal_error", "Could not load ticket history");

    const { data: assignments, error: assignmentsError } = await supabase
      .from("ticket_assignments")
      .select(`id, assigned_by, assigned_to, reason, created_at`)
      .eq("ticket_id", parsed.data)
      .order("created_at", { ascending: true });
    if (assignmentsError) return fail("internal_error", "Could not load ticket assignments");

    // Audit history for this ticket (service client — audit_logs RLS may restrict)
    const svc = serviceClient();
    const { data: auditRows, error: auditError } = await svc
      .from("audit_logs")
      .select(`actor_user_id, new_value, created_at, severity`)
      .eq("resource_type", "support_ticket")
      .eq("resource_id", parsed.data)
      .order("created_at", { ascending: false });
    if (auditError) return fail("internal_error", "Could not load ticket audit history");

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
