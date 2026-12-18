/** GET /api/v1/support/tickets — staff ticket queue with filtering. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { z } from "zod";
import { checkPermission, requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.enum(["open", "assigned", "in_progress", "waiting_for_user", "escalated", "resolved", "closed", "reopened"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  category: z.enum(["account_access", "property_listing", "booking_reservation", "payment_enquiry", "refund_enquiry", "verification", "safety_urgent", "technical_issue", "general_enquiry"]).optional(),
  assigned_only: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  unassigned_only: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).superRefine((query, ctx) => {
  if (query.assigned_only && query.unassigned_only) {
    ctx.addIssue({
      code: "custom",
      path: ["unassigned_only"],
      message: "assigned_only and unassigned_only cannot both be true",
    });
  }
});

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf("support.tickets.read", "support.tickets.manage_all");
    const canManageAll = await checkPermission("support.tickets.manage_all");
    const rl = await enforceRateLimit(`${profileId}:support:queue`, "read"); if (rl) return rl;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid support queue filters", { details: parsed.error.issues });
    const { status, priority, category, assigned_only, unassigned_only, page, per_page: perPage } = parsed.data;
    if (!canManageAll && unassigned_only) {
      return fail("unauthorized", "You can only view tickets assigned to you");
    }

    const supabase = await createTypedClient();
    let query = supabase
      .from("support_tickets")
      .select(`id, reference, subject, category, priority, status, assigned_to, requester_id, requester_role,
        first_response_at, sla_due_at, created_at, updated_at,
        properties(id, name, slug)`,
        { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * perPage, page * perPage - 1);

    if (status) query = query.eq("status", status);
    if (priority) query = query.eq("priority", priority);
    if (category) query = query.eq("category", category);
    // Support staff may view only their own assigned tickets. Supervisors and
    // admins with manage_all can view the complete staff/supervisor queues.
    if (!canManageAll || assigned_only) {
      query = query.eq("assigned_to", profileId);
    }
    if (unassigned_only) {
      query = query.is("assigned_to", null);
    }

    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load support ticket queue");
    return ok(data ?? [], { pagination: { page, perPage, total: count ?? 0 } });
  });
}
