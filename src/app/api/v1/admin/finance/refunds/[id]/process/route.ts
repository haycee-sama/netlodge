/** Submit an approved refund to Paystack TEST mode exactly once. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { refundTransaction } from "@/lib/paystack/server";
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
    const limited = await enforceRateLimit(`${profileId}:finance:refund:process`, "mutation");
    if (limited) return limited;

    const body = await request.json().catch(() => null);
    const parsedBody = schema.safeParse(body);
    if (!parsedBody.success) {
      return fail("validation_failed", "Explicit confirmation is required before submitting a refund");
    }

    const svc = serviceClient() as any;
    const ctx = getRequestContext(request);
    const { data: claimRows, error: claimError } = await svc.rpc("claim_paystack_refund_initiation", {
      p_refund_id: parsedId.data,
      p_actor_id: profileId,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });
    if (claimError) {
      const message = claimError.message || "";
      if (/not found/i.test(message)) return fail("not_found", "Refund request not found");
      if (/must be approved|already been submitted|requires reconciliation|not currently claimed|provider refund failed/i.test(message)) {
        return fail("conflict", "This refund is not eligible for another Paystack submission");
      }
      if (/missing permission|not authorized/i.test(message)) return fail("missing_permission", "Refund initiation is not permitted");
      if (/account not active/i.test(message)) return fail("account_suspended", "Account not active");
      console.error("[refund/process] claim failed", { code: claimError.code });
      return fail("internal_error", "Could not claim refund for processing");
    }

    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim?.refund_id || !claim?.payment_reference ||
        !/^[A-Za-z0-9_-]{8,64}$/.test(String(claim.provider_refund_reference ?? "")) ||
        !Number.isSafeInteger(Number(claim.amount_kobo)) ||
        Number(claim.amount_kobo) <= 0 || claim.currency !== "NGN") {
      return fail("internal_error", "Refund processing claim returned invalid payment details");
    }

    const result = await refundTransaction(
      claim.payment_reference,
      Number(claim.amount_kobo),
      String(claim.provider_refund_reference),
    );
    if (!result.success) {
      if (result.outcomeUnknown) {
        const { error } = await svc.rpc("mark_paystack_refund_submission_unknown", {
          p_refund_id: parsedId.data,
          p_failure_reason: result.error || "Paystack refund submission outcome is unknown",
        });
        if (error) {
          console.error("[refund/process] could not persist unknown submission", { code: error.code });
          return fail("internal_error", "Refund outcome is unknown and needs manual reconciliation");
        }
        return fail(
          "internal_error",
          "Paystack may have accepted this refund, but the response was not confirmed. Do not retry it; reconcile the provider refund first.",
          { status: 503, details: { refund_id: parsedId.data, provider_status: "submission_unknown" } },
        );
      }

      const { error } = await svc.rpc("record_paystack_refund_submission", {
        p_refund_id: parsedId.data,
        p_provider_refund_id: null,
        p_provider_refund_reference: null,
        p_provider_status: "failed",
        p_provider_response: { message: result.error || "Paystack rejected the refund request" },
      });
      if (error) {
        console.error("[refund/process] definitive rejection could not be persisted", { code: error.code });
        return fail("internal_error", "Paystack rejected the refund and the result could not be saved");
      }
      return fail("internal_error", "Paystack rejected the refund request. Review the provider response before retrying.", { status: 502 });
    }

    const { error: recordError } = await svc.rpc("record_paystack_refund_submission", {
      p_refund_id: parsedId.data,
      p_provider_refund_id: result.refundId ?? null,
      p_provider_refund_reference: result.refundReference ?? String(claim.provider_refund_reference),
      p_provider_status: result.refundStatus ?? "pending",
      p_provider_response: {
        id: result.refundId ?? null,
        reference: result.refundReference ?? String(claim.provider_refund_reference),
        status: result.refundStatus ?? "pending",
        amount_kobo: result.amountKobo ?? null,
        currency: result.currency ?? null,
        transaction_reference: result.transactionReference ?? null,
      },
    });
    if (recordError) {
      // Best-effort transition out of "submitting". If this also fails, the
      // existing claim still blocks a duplicate external refund submission.
      await svc.rpc("mark_paystack_refund_submission_unknown", {
        p_refund_id: parsedId.data,
        p_failure_reason: "Paystack accepted the refund but its provider reference could not be saved",
      });
      console.error("[refund/process] provider accepted refund but local record failed", { code: recordError.code });
      return fail(
        "internal_error",
        "Paystack accepted the refund, but NetLodge could not save the provider reference. Do not submit it again; reconcile the refund.",
        { status: 503, details: { refund_id: parsedId.data, provider_status: "submission_unknown" } },
      );
    }

    return ok({
      refund_id: parsedId.data,
      provider_refund_id: result.refundId,
      provider_refund_reference: result.refundReference ?? null,
      provider_status: result.refundStatus,
      submitted: true,
      settled: result.refundStatus === "processed",
    });
  });
}
