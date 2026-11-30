/** GET /api/v1/support/tickets — staff ticket queue with filtering. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // This route requires support.tickets.read. requirePermission() throws
    // AuthError(403) when the permission is absent, so every caller who reaches
    // the query below is a full-queue reader by definition. There is therefore
    // NO application-level assigned-only branch on this route: such a branch
    // could never execute (it would depend on a permission the preceding
    // requirePermission call already proved the caller holds).
    //
    // Ticket-row visibility is enforced by the database, not by application
    // logic. The RLS policy `support_tickets_select` (migration 0054) scopes
    // every SELECT on support_tickets to rows where the caller is the
    // requester, the assigned staff member, or a holder of
    // support.tickets.read. Because createTypedClient() carries the caller's
    // cookie session, auth.uid() resolves inside that policy and RLS is
    // enforced. RLS is the authoritative boundary.
    //
    // (An earlier Batch 3 draft added a non-throwing checkPermission() call
    // here as "defense-in-depth" and branched on it; that branch was
    // structurally unreachable because requirePermission() had already
    // established the permission. It was removed as dead code; no access was
    // widened and no RLS protection was weakened.)
    const { profileId } = await requirePermission("support.tickets.read");
    const rl = await enforceRateLimit(`${profileId}:support:queue`, "read"); if (rl) return rl;

    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const priority = url.searchParams.get("priority");
    const category = url.searchParams.get("category");
    const assigned_only = url.searchParams.get("assigned_only") === "true";
    const unassigned_only = url.searchParams.get("unassigned_only") === "true";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? "20")));

    const supabase = await createTypedClient();
    let query = supabase
      .from("support_tickets")
      .select(`id, reference, subject, category, priority, status, assigned_to, requester_id, requester_role,
        first_response_at, sla_due_at, created_at, updated_at,
        properties(id, name, slug)`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);

    if (status) {
      const validStatuses = ["open", "assigned", "in_progress", "waiting_for_user", "escalated", "resolved", "closed", "reopened"];
      if (validStatuses.includes(status)) {
        query = query.eq("status", status as "open" | "assigned" | "in_progress" | "waiting_for_user" | "escalated" | "resolved" | "closed" | "reopened");
      }
    }
    if (priority) {
      const validPriorities = ["low", "normal", "high", "urgent"];
      if (validPriorities.includes(priority)) {
        query = query.eq("priority", priority as "low" | "normal" | "high" | "urgent");
      }
    }
    if (category) {
      const validCategories = ["account_access", "property_listing", "booking_reservation", "payment_enquiry", "refund_enquiry", "verification", "safety_urgent", "technical_issue", "general_enquiry"];
      if (validCategories.includes(category)) {
        query = query.eq("category", category as "account_access" | "property_listing" | "booking_reservation" | "payment_enquiry" | "refund_enquiry" | "verification" | "safety_urgent" | "technical_issue" | "general_enquiry");
      }
    }
    if (assigned_only) {
      query = query.eq("assigned_to", profileId);
    }
    if (unassigned_only) {
      // Every caller holds support.tickets.read (enforced above by
      // requirePermission), so "unassigned only" is a meaningful queue filter
      // for all callers of this staff endpoint.
      query = query.is("assigned_to", null);
    }

    const { data, count, error } = await query;
    // M-S2: a DB error must NOT be reported as an empty success (the staff
    // queue would silently appear empty). Fail with a stable code instead.
    if (error) {
      console.error("[support/tickets] queue query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
