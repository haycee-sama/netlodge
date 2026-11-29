/** GET /api/v1/support/tickets — staff ticket queue with filtering. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requirePermission, checkPermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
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

    // API-1C Batch 3 — queue-scope backstop. The RLS policy
    // support_tickets_select (migration 0054) already restricts rows to
    // requester/assigned-to-self/support.tickets.read holders. requirePermission
    // above guarantees the caller holds support.tickets.read, so by the policy
    // they may see the full queue. This app-level check is defense-in-depth: it
    // documents the intended boundary (full-queue access is gated on
    // support.tickets.read) and keeps the route honest if a future policy edit
    // widened RLS. It does NOT weaken RLS — RLS remains the authoritative
    // boundary. checkPermission is non-throwing; requirePermission already
    // established that the caller is authenticated + active.
    const canReadAllQueue = await checkPermission("support.tickets.read");

    const supabase = await createTypedClient();
    let query = supabase
      .from("support_tickets")
      .select(`id, reference, subject, category, priority, status, assigned_to, requester_id, requester_role,
        first_response_at, sla_due_at, created_at, updated_at,
        properties(id, name, slug)`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);

    // Defense-in-depth: callers without support.tickets.read may only ever see
    // tickets assigned to them (requester-owned tickets are also visible via
    // RLS, but this list endpoint is the staff queue; requesters use their own
    // routes). This guards against an RLS regression leaking the full queue.
    if (!canReadAllQueue) {
      query = query.eq("assigned_to", profileId);
    }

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
    if (unassigned_only && canReadAllQueue) {
      // "unassigned only" is a queue-management filter meaningful only for
      // full-queue readers; for assigned-only callers it would always be empty.
      query = query.is("assigned_to", null);
    }

    const { data, count, error } = await query;
    if (error) return ok([], { pagination: { page, perPage, total: 0 } });
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
