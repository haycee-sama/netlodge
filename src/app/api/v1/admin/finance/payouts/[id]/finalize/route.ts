/** POST /api/v1/admin/finance/payouts/[id]/finalize — finalize Paystack transfer OTP. */
import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { finalizeTransfer, isPaystackTestKey, verifyTransfer } from "@/lib/paystack/server";

export const dynamic = "force-dynamic";
const bodySchema = z.object({ otp: z.string().regex(/^\d{4,8}$/) }).strict();

function normalizeStatus(status: string): "pending" | "success" | "failed" | "reversed" | "unknown" {
  if (["pending", "success", "failed", "reversed"].includes(status)) return status as "pending" | "success" | "failed" | "reversed";
  if (["otp", "blocked", "received"].includes(status)) return "pending";
  if (["rejected", "abandoned"].includes(status)) return "failed";
  return "unknown";
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid payout id");
    const { profileId } = await requirePermission("finance.payouts.approve");
    const limited = await enforceRateLimit(`${profileId}:admin:payout:finalize`, "mutation");
    if (limited) return limited;
    if (process.env.PAYOUTS_ENABLED !== "true" || !isPaystackTestKey(process.env.PAYSTACK_SECRET_KEY || "")) {
      return fail("unauthorized", "Payout OTP finalization is disabled until Paystack TEST reconciliation is approved.");
    }
    const body = await request.json().catch(() => null);
    const parsedBody = bodySchema.safeParse(body);
    if (!parsedBody.success) return fail("validation_failed", "Enter the OTP sent by Paystack.", { details: parsedBody.error.issues });

    const svc = serviceClient();
    const { data: payout, error: payoutError } = await svc.from("payout_requests")
      .select("id,status,transfer_status")
      .eq("id", parsedId.data).maybeSingle();
    if (payoutError || !payout) return fail("not_found", "Payout request not found.");
    if (payout.status !== "approved" || payout.transfer_status !== "pending") {
      return fail("conflict", "This payout is not awaiting transfer finalization.");
    }

    const { data: attempts, error: attemptError } = await svc.from("payout_transfer_attempts")
      .select("id,reference,transfer_code,amount_kobo,currency,provider_response,status")
      .eq("payout_id", parsedId.data)
      .order("attempt_number", { ascending: false })
      .limit(1);
    const attempt = attempts?.[0];
    if (attemptError || !attempt || attempt.status !== "pending" || !attempt.transfer_code ||
        (attempt.provider_response as Record<string, unknown> | null)?.status !== "otp") {
      return fail("conflict", "The latest Paystack transfer is not awaiting OTP approval.");
    }

    const finalized = await finalizeTransfer(attempt.transfer_code, parsedBody.data.otp);
    if (finalized.error && !finalized.outcomeUnknown) {
      return fail("validation_failed", finalized.error);
    }

    // Whether the finalize response timed out or succeeded, the provider's
    // verified transfer reference is the only source of the final state.
    const verified = await verifyTransfer(attempt.reference);
    if (!verified.success || !verified.data) {
      return fail("conflict", "Paystack has not confirmed the transfer outcome. The attempt remains pending; do not start another transfer.");
    }
    if (verified.data.status === "otp") {
      return fail("validation_failed", finalized.error ?? "Paystack still requires a valid OTP.");
    }

    const status = normalizeStatus(verified.data.status);
    const { data: outcome, error: recordError } = await (svc as any).rpc("record_payout_transfer_result", {
      p_attempt_id: attempt.id,
      p_provider_status: status,
      p_provider_data: {
        reference: verified.data.reference,
        amount: verified.data.amount,
        currency: verified.data.currency,
        status: verified.data.status,
        transfer_code: verified.data.transfer_code ?? attempt.transfer_code,
        id: verified.data.id ?? null,
      },
      p_actor_user_id: profileId,
    });
    if (recordError) return fail("internal_error", "Paystack status was verified but NetLodge could not reconcile the payout.");
    if (outcome === "mismatch") return fail("conflict", "Paystack's transfer details do not match the approved payout; reconciliation is required.");

    if (verified.data.status === "otp") {
      await svc.from("payout_requests").update({ transfer_error: "Paystack OTP required to finalize this transfer." }).eq("id", parsedId.data);
    }
    return ok({
      payout_id: parsedId.data,
      transfer_status: status,
      payout_status: outcome === "executed" || outcome === "already_executed" ? "executed" : "approved",
    });
  });
}
