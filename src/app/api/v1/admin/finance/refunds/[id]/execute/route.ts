/**
 * POST /api/v1/admin/finance/refunds/[id]/execute — trigger provider refund
 * execution for an approved refund (T2.6).
 * ===========================================================================
 * Closes audit finding FZ-2 / R-2 / R-4: approve_refund_request only flipped
 * status to 'approved' and never executed the provider refund or reversed
 * the ledger. This route is the missing execution trigger.
 *
 * Flow:
 *   1. requirePermission("finance.refunds.approve") — only finance admins
 *      (or root) can trigger execution. Maker-checker is already enforced
 *      at approval (approve_refund_request blocks self-approval); execution
 *      is a separate action by the same or another finance admin.
 *   2. Call execute_refund RPC (migration 0127): approved → processing,
 *      records the originating payment_attempt + ledger transaction_id.
 *      This is idempotent-via-unique-index: a concurrent double-execution
 *      is rejected by refunds_active_execution_idx.
 *   3. Call Paystack refundTransaction with the originating payment
 *      reference + refund amount. The Paystack lib is test-mode-gated
 *      (sk_test_* only) — live refunds require explicit production
 *      authorization.
 *   4. On provider success: the refund is now `processing`. Paystack will
 *      deliver a `refund.processed` webhook event (handled by the webhook
 *      route) which calls mark_refund_processed → reverses the ledger.
 *      We do NOT mark processed here — we wait for the provider webhook
 *      (single source of truth for money movement).
 *   5. On provider failure: call mark_refund_failed RPC → processing→failed.
 *      The refund can be reauthorized later.
 *
 * Security:
 *   - Service-role client is used ONLY for the RPC calls (execute_refund,
 *     mark_refund_failed) and the payment_attempts read — these are
 *     service_role-only RPCs. The permission check happens first.
 *   - The Paystack secret never reaches the browser; refundTransaction is
 *     server-only.
 *   - All paths write an audit log (via the RPCs and explicitly here).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { API_ERROR_CODES } from "@/lib/api/errors";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { refundTransaction } from "@/lib/paystack/server";
import { uuidSchema } from "@/lib/api/validation";
import { getRequestContext } from "@/lib/api/request-context";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid refund id");
    const { profileId } = await requirePermission("finance.refunds.approve");
    const rl = await enforceRateLimit(`${profileId}:finance:refund:execute`, "mutation");
    if (rl) return rl;

    const ctx = getRequestContext(request);
    const svc: any = serviceClient();

    // 1. execute_refund: approved → processing. Records originating payment
    //    + transaction to reverse.
    const { error: execErr } = await svc.rpc("execute_refund", {
      p_refund_id: parsed.data,
      p_idempotency_key: `admin-${profileId}-${Date.now()}`,
    });

    if (execErr) {
      const m = execErr.message || "";
      if (/not approved/i.test(m)) return fail("conflict", "Refund is not in approved state");
      if (/not found/i.test(m)) return fail("not_found", "Refund request not found");
      if (/No successful payment/i.test(m)) return fail("conflict", "No successful payment found for booking");
      if (/No financial allocation/i.test(m)) return fail("conflict", "Ledger not posted for booking");
      if (/missing permission/i.test(m)) return fail("missing_permission", "Missing permission to execute refunds");
      return fail("internal_error", "Could not execute refund");
    }

    // 2. Read the refund row to get the originating payment reference + amount.
    const { data: refundRow, error: refundErr } = await svc.from("refunds")
      .select("id, status, amount_kobo, booking_id, originating_payment_attempt_id")
      .eq("id", parsed.data)
      .maybeSingle();

    if (refundErr || !refundRow) {
      // execute_refund succeeded but we can't read back — flag critically.
      await svc.from("audit_logs").insert({
        action: "refund.executed",
        actor_user_id: profileId,
        resource_type: "refund",
        resource_id: parsed.data,
        severity: "critical",
        new_value: { reason: "execute_refund succeeded but refund row readback failed", error: refundErr?.message },
        user_agent: ctx.user_agent,
        correlation_id: ctx.correlation_id,
      });
      return fail("internal_error", "Refund executed but readback failed — see audit log");
    }

    // 3. Read the originating payment_attempt to get the Paystack reference.
    const { data: attemptRow, error: attemptErr } = await svc.from("payment_attempts")
      .select("reference, amount_kobo, currency")
      .eq("id", refundRow.originating_payment_attempt_id)
      .maybeSingle();

    if (attemptErr || !attemptRow) {
      // Roll back to failed: we can't call the provider without a reference.
      await svc.rpc("mark_refund_failed", {
        p_refund_id: parsed.data,
        p_reason: "Originating payment attempt not found during execution",
      });
      return fail("internal_error", "Originating payment reference not found; refund marked failed");
    }

    // 4. Call Paystack. test-mode-gated inside refundTransaction.
    const refundResult = await refundTransaction(attemptRow.reference, refundRow.amount_kobo);

    if (!refundResult.success) {
      // Provider rejected the refund. Mark failed so it can be reauthorized.
      await svc.rpc("mark_refund_failed", {
        p_refund_id: parsed.data,
        p_reason: refundResult.error || "Paystack refund failed",
      });
      await svc.from("audit_logs").insert({
        action: "refund.failed",
        actor_user_id: profileId,
        resource_type: "refund",
        resource_id: parsed.data,
        severity: "critical",
        new_value: { reason: refundResult.error, payment_reference: attemptRow.reference, amount_kobo: refundRow.amount_kobo },
        user_agent: ctx.user_agent,
        correlation_id: ctx.correlation_id,
      });
      return fail(API_ERROR_CODES.INTERNAL, refundResult.error || "Paystack refund failed");
    }

    // 5. Provider accepted. The refund is `processing`. Store the provider
    //    refund reference so the refund.processed webhook can match it.
    await svc.from("refunds")
      .update({
        provider_refund_reference: refundResult.refundReference || null,
        provider_response: { refundId: refundResult.refundId, refundStatus: refundResult.refundStatus, refundReference: refundResult.refundReference },
        updated_at: new Date().toISOString(),
      })
      .eq("id", parsed.data);

    await svc.from("audit_logs").insert({
      action: "refund.executed",
      actor_user_id: profileId,
      resource_type: "refund",
      resource_id: parsed.data,
      severity: "warning",
      new_value: {
        payment_reference: attemptRow.reference,
        amount_kobo: refundRow.amount_kobo,
        provider_refund_reference: refundResult.refundReference,
        provider_refund_status: refundResult.refundStatus,
        note: "Refund submitted to Paystack; awaiting refund.processed webhook to reverse ledger",
      },
      user_agent: ctx.user_agent,
      correlation_id: ctx.correlation_id,
    });

    return ok({
      refund_id: parsed.data,
      status: "processing",
      provider_refund_reference: refundResult.refundReference,
      provider_refund_status: refundResult.refundStatus,
      note: "Refund submitted to Paystack. Ledger will be reversed when the refund.processed webhook is received.",
    });
  });
}
