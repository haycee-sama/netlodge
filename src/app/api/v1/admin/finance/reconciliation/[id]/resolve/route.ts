/**
 * POST /api/v1/admin/finance/reconciliation/[id]/resolve — mark a payment
 * reconciliation exception as reviewed/resolved.
 * ===========================================================================
 * Phase 4: the existing GET /api/v1/admin/finance/reconciliation route
 * detects discrepancies (unallocated bookings, payment exceptions, payout
 * reviews) but there was no way to mark them resolved. Finance admins
 * had to investigate but couldn't record their resolution through the API.
 *
 * This endpoint:
 *   1. Requires finance.transactions.reconcile permission (added in
 *      Phase 3 migration 0073).
 *   2. Accepts body: { note: string (required, min 10 chars),
 *                      mark_resolved?: boolean (default true) }
 *   3. Calls the resolve_reconciliation_exception SECURITY DEFINER RPC
 *      (migration 0129), which re-checks the permission, verifies the
 *      attempt has a real exception, updates reconciliation_notes +
 *      optionally reconciliation_status='ok', and writes the audit row
 *      in the same transaction.
 *
 * The `id` path param is the payment_attempt_id.
 *
 * T3 / FZ-5 (migration 0129): previously this route did a direct service_role
 * UPDATE on payment_attempts (which has no authenticated UPDATE policy) +
 * a separate audit RPC. Both are now encapsulated in the SD RPC, making the
 * RPC the sole writer (RLS is the authoritative boundary) and removing the
 * audit-arg-name bug the prior code carried.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClientUntyped } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  note: z.string().min(10).max(2000),
  mark_resolved: z.boolean().default(true),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payment attempt id");
    const { profileId } = await requirePermission("finance.transactions.reconcile");
    const rl = await enforceRateLimit(`${profileId}:admin:finance:recon:resolve`, "mutation"); if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = resolveSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const svc = serviceClientUntyped();

    // T3 / FZ-5 (migration 0129): the RPC re-checks the permission, verifies
    // the attempt exists + has a real exception, updates notes/status, and
    // writes the audit row in the same transaction.
    const { error: rpcErr } = await svc.rpc("resolve_reconciliation_exception", {
      p_attempt_id: parsed.data,
      p_note: p.data.note,
      p_mark_resolved: p.data.mark_resolved,
      p_user_agent: null,
      p_correlation_id: null,
    });

    if (rpcErr) {
      const m = rpcErr.message || "";
      if (/not found/i.test(m)) return fail("not_found", "Payment attempt not found");
      if (/no reconciliation exception/i.test(m)) return fail("conflict", "Payment attempt has no reconciliation exception to resolve");
      if (/missing permission/i.test(m)) return fail("missing_permission", "Missing permission to resolve reconciliation exceptions");
      if (/Note is required|at least 10|exceeds 2000/i.test(m)) return fail("validation_failed", m);
      return fail("internal_error", "Could not resolve reconciliation record");
    }

    return ok({
      payment_attempt_id: parsed.data,
      resolved: p.data.mark_resolved,
      note: p.data.note,
    });
  });
}
