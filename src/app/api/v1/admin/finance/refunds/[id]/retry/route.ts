/** Retry a Paystack needs-attention refund with the student's verified bank destination. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { retryRefundWithCustomerDetails } from "@/lib/paystack/server";
import { decryptRefundAccountNumber } from "@/lib/finance/refund-destination-crypto";
import { getRequestContext } from "@/lib/api/request-context";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";
const schema = z.object({ confirm: z.literal(true) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid refund id");

    const { profileId } = await requirePermission("finance.refunds.initiate");
    const limited = await enforceRateLimit(`${profileId}:finance:refund:retry`, "mutation");
    if (limited) return limited;

    const body = await request.json().catch(() => null);
    if (!schema.safeParse(body).success) {
      return fail("validation_failed", "Explicit confirmation is required before retrying a refund");
    }

    const svc = serviceClient() as any;
    const ctx = getRequestContext(request);
    const { data: claimRows, error: claimError } = await svc.rpc("claim_paystack_refund_retry", {
      p_refund_id: parsedId.data,
      p_actor_id: profileId,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });
    if (claimError) {
      const message = claimError.message || "";
      if (/not found/i.test(message)) return fail("not_found", "Refund request not found");
      if (/not awaiting customer bank details|missing or unsupported/i.test(message)) {
        return fail("conflict", "This refund is not awaiting a verified bank-details retry");
      }
      if (/missing permission|not authorized/i.test(message)) return fail("missing_permission", "Refund initiation is not permitted");
      if (/account not active/i.test(message)) return fail("account_suspended", "Account not active");
      console.error("[refund/retry] claim failed", { code: claimError.code });
      return fail("internal_error", "Could not claim refund retry");
    }

    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim?.refund_id || !claim?.provider_refund_id || !claim?.support_ticket_id) {
      return fail("internal_error", "Refund retry claim returned incomplete details");
    }

    const { data: destination, error: destinationError } = await svc.from("refund_destinations")
      .select("provider_bank_id, account_number_ciphertext, account_number_nonce, account_number_auth_tag")
      .eq("support_ticket_id", claim.support_ticket_id)
      .maybeSingle();
    if (destinationError || !destination?.provider_bank_id) {
      await svc.rpc("record_paystack_refund_submission", {
        p_refund_id: parsedId.data,
        p_provider_refund_id: String(claim.provider_refund_id),
        p_provider_refund_reference: null,
        p_provider_status: "needs-attention",
        p_provider_response: { message: "Verified refund bank details could not be loaded for retry" },
      });
      return fail("internal_error", "Verified refund bank details are unavailable");
    }

    let accountNumber: string;
    try {
      accountNumber = decryptRefundAccountNumber({
        ciphertext: destination.account_number_ciphertext,
        nonce: destination.account_number_nonce,
        authTag: destination.account_number_auth_tag,
      });
    } catch {
      await svc.rpc("record_paystack_refund_submission", {
        p_refund_id: parsedId.data,
        p_provider_refund_id: String(claim.provider_refund_id),
        p_provider_refund_reference: null,
        p_provider_status: "needs-attention",
        p_provider_response: { message: "Stored refund destination could not be decrypted" },
      });
      return fail("internal_error", "Refund destination could not be securely decrypted");
    }

    const result = await retryRefundWithCustomerDetails({
      refundId: String(claim.provider_refund_id),
      accountNumber,
      bankId: String(destination.provider_bank_id),
    });

    if (!result.success) {
      if (result.outcomeUnknown) {
        const { error } = await svc.rpc("mark_paystack_refund_submission_unknown", {
          p_refund_id: parsedId.data,
          p_failure_reason: result.error || "Paystack refund retry outcome is unknown",
        });
        if (error) return fail("internal_error", "Refund retry outcome is unknown and needs manual reconciliation");
        return fail(
          "internal_error",
          "Paystack may have accepted the refund retry, but the response was not confirmed. Do not retry again until reconciled.",
          { status: 503, details: { refund_id: parsedId.data, provider_status: "submission_unknown" } },
        );
      }

      const { error } = await svc.rpc("record_paystack_refund_submission", {
        p_refund_id: parsedId.data,
        p_provider_refund_id: String(claim.provider_refund_id),
        p_provider_refund_reference: null,
        p_provider_status: "needs-attention",
        p_provider_response: { message: result.error || "Paystack could not retry this refund" },
      });
      if (error) return fail("internal_error", "Paystack retry failed and the result could not be saved");
      return fail("internal_error", "Paystack could not retry this refund. Review the destination and provider response.", { status: 502 });
    }

    const { error: recordError } = await svc.rpc("record_paystack_refund_submission", {
      p_refund_id: parsedId.data,
      p_provider_refund_id: result.refundId ?? String(claim.provider_refund_id),
      p_provider_refund_reference: null,
      p_provider_status: result.refundStatus ?? "processing",
      p_provider_response: {
        id: result.refundId ?? String(claim.provider_refund_id),
        status: result.refundStatus ?? "processing",
      },
    });
    if (recordError) {
      await svc.rpc("mark_paystack_refund_submission_unknown", {
        p_refund_id: parsedId.data,
        p_failure_reason: "Paystack accepted refund retry but NetLodge could not persist the response",
      });
      return fail("internal_error", "Paystack accepted the retry, but NetLodge could not save its status. Reconcile before retrying.", { status: 503 });
    }

    return ok({
      refund_id: parsedId.data,
      provider_refund_id: result.refundId ?? String(claim.provider_refund_id),
      provider_status: result.refundStatus ?? "processing",
      retried: true,
    });
  });
}
