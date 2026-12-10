/** Reconcile an uncertain refund submission by its deterministic Paystack reference. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { getRefundByReference } from "@/lib/paystack/server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid refund id");

    const { profileId } = await requirePermission("finance.refunds.initiate");
    const limited = await enforceRateLimit(`${profileId}:finance:refund:reconcile`, "mutation");
    if (limited) return limited;

    const svc = serviceClient() as any;
    const { data: refund, error: refundError } = await svc.from("refunds")
      .select("id, payment_attempt_id, amount_kobo, currency, status, provider_status, provider_refund_reference, processing_started_at")
      .eq("id", parsedId.data)
      .maybeSingle();
    if (refundError) return fail("internal_error", "Could not load refund reconciliation details");
    if (!refund) return fail("not_found", "Refund request not found");
    if (refund.status !== "approved" || !refund.provider_refund_reference) {
      return fail("conflict", "This refund does not have a provider submission to reconcile");
    }
    if (refund.provider_status === "submitting") {
      const { error: staleError } = await svc.rpc("mark_stale_paystack_refund_submission_unknown", {
        p_refund_id: parsedId.data,
      });
      if (staleError) {
        return fail("conflict", "Refund submission is still active. Wait at least five minutes before reconciling it.");
      }
    } else if (refund.provider_status !== "submission_unknown") {
      return fail("conflict", "This refund does not have an uncertain provider submission to reconcile");
    }

    const { data: payment, error: paymentError } = await svc.from("payment_attempts")
      .select("reference")
      .eq("id", refund.payment_attempt_id)
      .maybeSingle();
    if (paymentError || !payment?.reference) return fail("internal_error", "Could not load original payment reference");

    const provider = await getRefundByReference(payment.reference, refund.provider_refund_reference);
    if (!provider.success) {
      if (provider.notFound) {
        return fail(
          "conflict",
          "Paystack has not returned a refund record for this reference yet. The submission remains blocked; do not create another refund.",
          { details: { provider_status: "submission_unknown", provider_refund_reference: refund.provider_refund_reference } },
        );
      }
      return fail("internal_error", "Could not verify the refund with Paystack. Try reconciliation again later.", { status: 503 });
    }

    // The unique refund reference is the provider-side idempotency key and
    // already binds this record to the original payment. If Paystack's list
    // response includes a transaction reference, it must also match.
    if (provider.refundReference !== refund.provider_refund_reference ||
        (provider.transactionReference && provider.transactionReference !== payment.reference) ||
        provider.amountKobo !== Number(refund.amount_kobo) ||
        provider.currency?.toUpperCase() !== String(refund.currency).toUpperCase()) {
      await svc.from("audit_logs").insert({
        action: "finance.reconciliation_exception",
        actor_user_id: profileId,
        resource_type: "refund",
        resource_id: parsedId.data,
        severity: "critical",
        new_value: {
          event: "paystack_refund_reference_mismatch",
          expected_reference: refund.provider_refund_reference,
          provider_reference: provider.refundReference ?? null,
          expected_transaction_reference: payment.reference,
          provider_transaction_reference: provider.transactionReference ?? null,
          expected_amount_kobo: refund.amount_kobo,
          provider_amount_kobo: provider.amountKobo ?? null,
          expected_currency: refund.currency,
          provider_currency: provider.currency ?? null,
        },
      });
      return fail("conflict", "Paystack returned a refund record that does not match this payment. Manual finance review is required.");
    }

    const { error: recordError } = await svc.rpc("record_paystack_refund_submission", {
      p_refund_id: parsedId.data,
      p_provider_refund_id: provider.refundId,
      p_provider_refund_reference: provider.refundReference,
      p_provider_status: provider.refundStatus,
      p_provider_response: {
        id: provider.refundId,
        reference: provider.refundReference,
        transaction_reference: provider.transactionReference,
        amount: provider.amountKobo,
        currency: provider.currency,
        status: provider.refundStatus,
      },
    });
    if (recordError) {
      console.error("[refund/reconcile] could not persist provider record", { code: recordError.code });
      return fail("internal_error", "Paystack refund was found but NetLodge could not save the reconciliation result");
    }

    return ok({
      refund_id: parsedId.data,
      provider_refund_id: provider.refundId,
      provider_refund_reference: provider.refundReference,
      provider_status: provider.refundStatus,
      reconciled: true,
    });
  });
}
