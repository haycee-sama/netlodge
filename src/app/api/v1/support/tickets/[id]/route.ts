/** GET /api/v1/support/tickets/[id] — staff ticket detail with messages, history, assignments, attachments. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid ticket id");
    // This route requires support.tickets.read. requirePermission() throws
    // AuthError(403) when the permission is absent, so every caller who reaches
    // the query below is a full-queue reader by definition. There is therefore
    // NO application-level requester-or-assigned scope branch on this route:
    // such a branch could never execute (it would depend on a permission the
    // preceding requirePermission call already proved the caller holds).
    //
    // Ticket-row visibility is enforced by the database. The RLS policy
    // `support_tickets_select` (migration 0054) scopes every SELECT on
    // support_tickets to rows where the caller is the requester, the assigned
    // staff member, or a holder of support.tickets.read. Because
    // createTypedClient() carries the caller's cookie session, auth.uid()
    // resolves inside that policy and RLS is enforced. A ticket the caller may
    // not see is simply absent from the result set; the route maps that absence
    // to a 404 `not_found` (concealment), matching the existing contract. RLS
    // is the authoritative boundary.
    //
    // (An earlier Batch 3 draft added a non-throwing checkPermission() call
    // here as "defense-in-depth" and branched on it to append a
    // requester/assigned OR filter; that branch was structurally unreachable
    // because requirePermission() had already established the permission. It
    // was removed as dead code; no access was widened and no RLS protection was
    // weakened.)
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
