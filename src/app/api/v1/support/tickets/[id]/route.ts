/** GET /api/v1/support/tickets/[id] — staff ticket detail with messages, history, assignments, attachments. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, checkPermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    const { profileId } = await requirePermission("support.tickets.read");
    const rl = await enforceRateLimit(`${profileId}:support:detail`, "read"); if (rl) return rl;

    // API-1C Batch 3 — queue-scope backstop (detail). The RLS policy
    // support_tickets_select (migration 0054) already restricts SELECT to
    // requester / assigned-to-self / support.tickets.read holders. This
    // app-level pre-check is defense-in-depth: callers without
    // support.tickets.read are explicitly limited to tickets assigned to them
    // (or that they requested), and out-of-scope access returns 404
    // (concealment). RLS remains the authoritative boundary.
    const canReadAllQueue = await checkPermission("support.tickets.read");

    const supabase = await createTypedClient();
    let ticketQuery = supabase
      .from("support_tickets")
      .select(`*, properties(id, name, slug)`)
      .eq("id", parsed.data);
    if (!canReadAllQueue) {
      // Assigned-only scope: requester OR assigned-to-self. RLS enforces this
      // too; the explicit OR keeps the route honest if RLS regresses.
      ticketQuery = ticketQuery.or(`requester_id.eq.${profileId},assigned_to.eq.${profileId}`);
    }
    const { data: ticket, error } = await ticketQuery.maybeSingle();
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

    // Audit history for this ticket. API-1C Batch 2: use the RLS-respecting
    // typed client. audit_logs has FORCE ROW LEVEL SECURITY (migration 0105)
    // and the audit_logs_select_admin policy (admin.audit.read OR
    // actor_user_id = self_profile_id()) applies equally to service_role and
    // authenticated — so serviceClient provided no bypass here.
    const { data: auditRows } = await supabase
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
