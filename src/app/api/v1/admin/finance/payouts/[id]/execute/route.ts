/** POST /api/v1/admin/finance/payouts/[id]/execute — execute an approved payout safely. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { getRequestContext } from "@/lib/api/request-context";
import { initiateTransfer, isPaystackTestKey, verifyTransfer } from "@/lib/paystack/server";

export const dynamic = "force-dynamic";

type PreparedTransfer = {
  attempt_id: string;
  transfer_reference: string;
  recipient_code: string;
  amount_kobo: number;
  currency: string;
  attempt_status: string;
};

function firstRow(value: unknown): PreparedTransfer | null {
  if (Array.isArray(value)) return (value[0] as PreparedTransfer | undefined) ?? null;
  return (value as PreparedTransfer | null) ?? null;
}

function normalizePaystackTransferStatus(status: string): "pending" | "success" | "failed" | "reversed" | "unknown" {
  if (status === "success" || status === "failed" || status === "reversed" || status === "pending") return status;
  if (["otp", "blocked", "received"].includes(status)) return "pending";
  if (["rejected", "abandoned"].includes(status)) return "failed";
  return "unknown";
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid payout id");

    const { profileId } = await requirePermission("finance.payouts.approve");
    const limited = await enforceRateLimit(`${profileId}:admin:payout:execute`, "mutation");
    if (limited) return limited;

    // Payout execution is deliberately disabled until the full TEST transfer,
    // webhook and reconciliation suite is approved.
    if (process.env.PAYOUTS_ENABLED !== "true") {
      return fail("unauthorized", "Payout execution is disabled while financial reconciliation is being validated.");
    }
    if (!isPaystackTestKey(process.env.PAYSTACK_SECRET_KEY || "")) {
      return fail("unauthorized", "Only a Paystack TEST secret key is permitted for payout execution.");
    }

    const svc = serviceClient();
    const { data: preparedData, error: prepareError } = await (svc as any).rpc("prepare_payout_transfer", {
      p_payout_id: parsed.data,
      p_actor_user_id: profileId,
    });
    if (prepareError) {
      const message = prepareError.message || "";
      if (/not approved|already succeeded|maker-checker|verified bank account/i.test(message)) {
        return fail("conflict", "The payout is not eligible for execution in its current state.");
      }
      if (/permission/i.test(message)) return fail("missing_permission", "Payout execution is not permitted.");
      console.error("[payout-execute] prepare failed", { code: prepareError.code });
      return fail("internal_error", "Could not prepare the payout transfer.");
    }

    const prepared = firstRow(preparedData);
    if (!prepared?.attempt_id || !prepared.transfer_reference || !prepared.recipient_code) {
      return fail("internal_error", "The payout transfer preparation returned incomplete data.");
    }

    // Only a brand-new attempt is initialized. Existing pending/unknown
    // references are verified, never initialized again.
    let verified = prepared.attempt_status === "initiating"
      ? null
      : await verifyTransfer(prepared.transfer_reference);

    if (prepared.attempt_status === "initiating") {
      const initialized = await initiateTransfer({
        amountKobo: Number(prepared.amount_kobo),
        recipientCode: prepared.recipient_code,
        reference: prepared.transfer_reference,
      });

      if (initialized.error && !initialized.outcomeUnknown) {
        const { error: recordError } = await (svc as any).rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "failed",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "failed",
            failure_reason: initialized.error,
          },
          p_actor_user_id: profileId,
        });
        if (recordError) return fail("internal_error", "Paystack rejected the transfer, but NetLodge could not record the rejection.");
        return fail("conflict", "Paystack rejected the transfer. The payout remains approved and can be reviewed before another attempt.");
      }

      // A timeout, duplicate reference, or incomplete provider response may
      // mean Paystack accepted the transfer. Verify the same reference.
      verified = await verifyTransfer(prepared.transfer_reference);
      if (initialized.error && initialized.outcomeUnknown && verified.notFound) {
        const { error: recordError } = await (svc as any).rpc("record_payout_transfer_result", {
          p_attempt_id: prepared.attempt_id,
          p_provider_status: "unknown",
          p_provider_data: {
            reference: prepared.transfer_reference,
            amount: Number(prepared.amount_kobo),
            currency: prepared.currency,
            status: "unknown",
            failure_reason: "Transfer initialization outcome was ambiguous and Paystack verification did not find the reference.",
          },
          p_actor_user_id: profileId,
        });
        if (recordError) return fail("internal_error", "Transfer status is uncertain and could not be saved.");
        return fail("conflict", "Paystack could not confirm the transfer reference. It has been held for manual reconciliation; do not initiate another transfer.");
      }
    }

    if (!verified || !verified.success || !verified.data) {
      const { error: recordError } = await (svc as any).rpc("record_payout_transfer_result", {
        p_attempt_id: prepared.attempt_id,
        p_provider_status: "unknown",
        p_provider_data: {
          reference: prepared.transfer_reference,
          amount: Number(prepared.amount_kobo),
          currency: prepared.currency,
          status: "unknown",
          failure_reason: verified?.error ?? "Paystack transfer verification is inconclusive.",
        },
        p_actor_user_id: profileId,
      });
      if (recordError) return fail("internal_error", "Transfer status is uncertain and could not be saved.");
      return fail("conflict", "The transfer status is uncertain. It has been held for reconciliation; do not retry or send another payout.");
    }

    const provider = verified.data;
    const normalizedStatus = normalizePaystackTransferStatus(provider.status);
    const { data: outcome, error: recordError } = await (svc as any).rpc("record_payout_transfer_result", {
      p_attempt_id: prepared.attempt_id,
      p_provider_status: normalizedStatus,
      p_provider_data: {
        reference: provider.reference,
        amount: provider.amount,
        currency: provider.currency,
        status: provider.status,
        transfer_code: provider.transfer_code ?? null,
        id: provider.id ?? null,
        fee_charged: provider.fee_charged ?? null,
        fees_breakdown: provider.fees_breakdown ?? null,
      },
      p_actor_user_id: profileId,
    });
    if (recordError) {
      console.error("[payout-execute] result persistence failed", { code: recordError.code, attemptId: prepared.attempt_id });
      return fail("internal_error", "Paystack returned a transfer status, but NetLodge could not reconcile it.");
    }

    if (provider.status === "otp") {
      await svc.from("payout_requests").update({
        transfer_error: "Paystack OTP required to finalize this transfer.",
      }).eq("id", parsed.data);
    }

    const ctx = getRequestContext(request);
    await svc.from("audit_logs").insert({
      action: "finance.payout_execution_checked",
      actor_user_id: profileId,
      resource_type: "payout_request",
      resource_id: parsed.data,
      severity: outcome === "mismatch" ? "critical" : "info",
      correlation_id: ctx.correlation_id,
      user_agent: ctx.user_agent,
      new_value: {
        attempt_id: prepared.attempt_id,
        reference: prepared.transfer_reference,
        provider_status: provider.status,
        normalized_status: normalizedStatus,
        outcome,
      },
    });

    if (outcome === "mismatch") {
      return fail("conflict", "Paystack's transfer details did not match the approved payout. The transfer has been held for investigation.");
    }
    return ok({
      payout_id: parsed.data,
      transfer_attempt_id: prepared.attempt_id,
      transfer_reference: prepared.transfer_reference,
      transfer_status: normalizedStatus,
      requires_otp: provider.status === "otp",
      payout_status: outcome === "executed" || outcome === "already_executed" ? "executed" : "approved",
    });
  });
}
