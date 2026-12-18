/**
 * POST /api/webhooks/paystack — Paystack webhook handler.
 * ===========================================================================
 * Phase 7 §8. This is the ONLY path that can transition a booking to
 * 'confirmed'. The flow:
 *
 *   1. Read the raw request body (NOT parsed JSON — needed for signature).
 *   2. Verify the Paystack signature (HMAC-SHA512, timing-safe comparison).
 *   3. Parse the verified payload.
 *   4. Validate supported charge and refund lifecycle event types.
 *   5. Look up the payment_attempt by reference.
 *   6. Record the webhook event (idempotent — unique on (event_type, reference)).
 *   7. For 'charge.success':
 *      a. Call Paystack verifyTransaction to independently verify the payment.
 *      b. Call process_verified_payment RPC with the verified provider data.
 *         The RPC verifies amount, currency, booking ownership, hold validity,
 *         and unit availability inside a single transaction. It transitions
 *         the booking to 'confirmed' only if all checks pass.
 *   8. For 'charge.failed':
 *      a. Call record_payment_failure RPC.
 *   9. Return 200 only after the event outcome is durably finalized.
 *
 * Security:
 *   - The signature is verified using timing-safe comparison.
 *   - The webhook payload is NEVER trusted — we re-verify the transaction
 *     against Paystack's server-side verify endpoint.
 *   - The amount is verified against the immutable booking_cost_breakdowns
 *     snapshot inside the process_verified_payment RPC.
 *   - Idempotency: an atomic five-minute claim lease serializes deliveries.
 *     Completed duplicates are acknowledged; in-flight/abandoned deliveries
 *     remain retryable until the lease can be recovered.
 *   - The process_verified_payment RPC is granted to service_role ONLY — no
 *     student/landlord/agent can call it.
 */
import { isPaystackTestKey, verifyTransaction, verifyTransfer, verifyWebhookSignature } from "@/lib/paystack/server";
import { serviceClient } from "@/lib/api/service-client";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type WebhookEventUpdate = {
  processing_result?: string | null;
  processed_at?: string | null;
  last_processing_error?: string | null;
};

async function updateWebhookEvent(
  svc: ReturnType<typeof serviceClient>,
  webhookId: string,
  values: WebhookEventUpdate,
): Promise<boolean> {
  const { error } = await svc.from("webhook_events").update(values).eq("id", webhookId);
  if (error) {
    console.error("webhook event update failed", { code: error.code, webhookId });
    return false;
  }
  return true;
}

export async function POST(request: Request) {
  // 1. Bound request size before parsing or persisting provider payloads.
  const MAX_WEBHOOK_BYTES = 256 * 1024;
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ status: "payload_too_large" }, { status: 413 });
  }
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ status: "payload_too_large" }, { status: 413 });
  }

  // 2. Require a configured TEST secret before accepting any webhook.
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!isPaystackTestKey(secret)) {
    return NextResponse.json({ status: "error", reason: "TEST secret key required" }, { status: 500 });
  }

  // 3. Paystack's legacy X-Paystack-Signature is signed with the API
  // secret key. The newer Paystack-Signature uses an optional, separately
  // generated dashboard signing secret. While the API secret key remains
  // active, Paystack can send BOTH headers. Prefer the modern header only
  // when its dedicated signing secret is configured; otherwise verify the
  // legacy header with PAYSTACK_SECRET_KEY instead of rejecting a valid
  // delivery just because this account has not enabled the newer feature.
  const modernSignature = request.headers.get("paystack-signature") || "";
  const legacySignature = request.headers.get("x-paystack-signature") || "";
  const modernSecrets = [
    process.env.PAYSTACK_WEBHOOK_SECRET,
    process.env.PAYSTACK_WEBHOOK_SECRET_PREVIOUS,
  ].filter((value): value is string => Boolean(value));

  if (!modernSignature && !legacySignature) {
    return NextResponse.json({ status: "unauthorized", reason: "missing signature" }, { status: 401 });
  }

  // 4. Verify the exact raw body. Paystack may send both headers while the
  // API secret key is active. Prefer the timestamped dashboard signature,
  // but accept the independently valid legacy HMAC when the modern secret
  // is stale/misconfigured during rotation. Both methods are timing-safe;
  // neither header is trusted unless its own HMAC validates.
  const modernSignatureValid = Boolean(
    modernSignature &&
    modernSecrets.length > 0 &&
    verifyWebhookSignature(rawBody, modernSignature, modernSecrets),
  );
  const legacySignatureValid = Boolean(
    legacySignature && verifyWebhookSignature(rawBody, legacySignature, secret),
  );
  const signatureValid = modernSignatureValid || legacySignatureValid;

  if (!signatureValid) {
    if (modernSignature && !legacySignature && modernSecrets.length === 0) {
      return NextResponse.json({ status: "error", reason: "Webhook signing secret is not configured for Paystack-Signature" }, { status: 500 });
    }
    return NextResponse.json({ status: "unauthorized", reason: "invalid signature" }, { status: 401 });
  }

  // 5. Parse the verified payload.
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ status: "invalid_payload" }, { status: 400 });
  }

  const eventType: string = payload?.event || "";
  const isRefundEvent = typeof eventType === "string" && eventType.startsWith("refund.");
  const isTransferEvent = typeof eventType === "string" && eventType.startsWith("transfer.");
  const txRef: string = isRefundEvent
    ? String(payload?.data?.transaction_reference || "")
    : String(payload?.data?.reference || "");

  if (!eventType || !txRef) {
    return NextResponse.json({ status: "ignored", reason: "missing fields" }, { status: 200 });
  }

  const supportedEvents = new Set([
    "charge.success",
    "charge.failed",
    "refund.pending",
    "refund.processing",
    "refund.needs-attention",
    "refund.failed",
    "refund.processed",
    "transfer.success",
    "transfer.failed",
    "transfer.reversed",
  ]);
  // Do not persist arbitrary signed event payloads into the financial ledger.
  if (!supportedEvents.has(eventType)) {
    return NextResponse.json({ status: "ignored", reason: "unsupported event" }, { status: 200 });
  }

  const svc = serviceClient();

  // 6. Atomically claim this event. The database lease prevents concurrent
  // deliveries from processing the same reference simultaneously, while an
  // abandoned/error claim can be retried after the five-minute lease expires.
  const { data: claimRows, error: claimError } = await (svc as any).rpc(
    "claim_paystack_webhook",
    {
      p_event_type: eventType,
      p_reference: txRef,
      p_raw_payload: payload,
    },
  );
  if (claimError) {
    console.error("webhook claim failed", { code: claimError.code });
    return NextResponse.json({ status: "error" }, { status: 500 });
  }

  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (!claim?.event_id) {
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
  if (!claim.claimed) {
    const { data: existingEvent, error: existingEventError } = await svc
      .from("webhook_events")
      .select("processed_at, processing_result")
      .eq("id", claim.event_id)
      .maybeSingle();
    if (existingEventError) {
      return NextResponse.json({ status: "retry" }, { status: 503 });
    }
    if (existingEvent?.processed_at) {
      // Fully processed duplicates are acknowledged; the original outcome
      // remains unchanged in the event ledger.
      return NextResponse.json({ status: "duplicate" }, { status: 200 });
    }
    // A live lease means another worker may be processing this event, or a
    // prior worker crashed. Return a retryable status so Paystack does not
    // stop delivery before the five-minute recovery lease expires.
    return NextResponse.json({ status: "processing_retry" }, { status: 503 });
  }
  const webhookId: string = claim.event_id;

  // Transfer webhooks are verified independently by reference before any
  // payout or ledger state is changed. The signed webhook is a notification,
  // not the source of truth for amount, currency or final transfer status.
  if (isTransferEvent) {
    const { data: transferAttempt, error: transferLookupError } = await svc
      .from("payout_transfer_attempts")
      .select("id,reference,payout_id,amount_kobo,currency,status")
      .eq("reference", txRef)
      .maybeSingle();

    if (transferLookupError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Payout transfer attempt lookup failed",
      });
      return NextResponse.json({ status: "retry" }, { status: 503 });
    }
    if (!transferAttempt) {
      const marked = await updateWebhookEvent(svc, webhookId, {
        processing_result: "ignored_unknown_transfer",
        processed_at: new Date().toISOString(),
        last_processing_error: "No NetLodge payout transfer attempt matches this reference",
      });
      return NextResponse.json({ status: marked ? "ignored_unknown_transfer" : "retry" }, { status: marked ? 200 : 500 });
    }

    const transferVerification = await verifyTransfer(txRef);
    const expectedStatus = eventType.slice("transfer.".length);
    if (
      !transferVerification.success ||
      !transferVerification.data ||
      transferVerification.data.reference !== txRef ||
      transferVerification.data.amount !== Number(transferAttempt.amount_kobo) ||
      transferVerification.data.currency !== String(transferAttempt.currency).toUpperCase() ||
      transferVerification.data.status !== expectedStatus
    ) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "verification_failed",
        processed_at: null,
        last_processing_error: "Paystack transfer verification did not match the signed event and payout snapshot",
      });
      return NextResponse.json({ status: "retry" }, { status: 503 });
    }

    const { data: transferResult, error: transferProcessError } = await (svc as any).rpc(
      "record_payout_transfer_result",
      {
        p_attempt_id: transferAttempt.id,
        p_provider_status: transferVerification.data.status,
        p_provider_data: {
          reference: transferVerification.data.reference,
          amount: transferVerification.data.amount,
          currency: transferVerification.data.currency,
          status: transferVerification.data.status,
          transfer_code: transferVerification.data.transfer_code ?? null,
          id: transferVerification.data.id ?? null,
          fee_charged: transferVerification.data.fee_charged ?? null,
          fees_breakdown: transferVerification.data.fees_breakdown ?? null,
          event: eventType,
        },
        p_actor_user_id: null,
      },
    );
    if (transferProcessError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Payout transfer state transition failed",
      });
      console.error("[paystack-webhook] payout transfer transition failed", {
        code: transferProcessError.code,
        attemptId: transferAttempt.id,
      });
      return NextResponse.json({ status: "retry" }, { status: 500 });
    }

    const transferOutcome = String(transferResult ?? "unknown");
    const transferMarked = await updateWebhookEvent(svc, webhookId, {
      processing_result: `payout_transfer_${transferOutcome}`,
      processed_at: new Date().toISOString(),
      last_processing_error: null,
    });
    return NextResponse.json(
      { status: transferMarked ? `payout_transfer_${transferOutcome}` : "retry" },
      { status: transferMarked ? 200 : 500 },
    );
  }

  // Refund webhooks identify the original charge by transaction_reference,
  // not data.reference. Resolve the exact payment attempt and its single
  // NetLodge refund before accepting the provider state transition.
  if (isRefundEvent) {
    const { data: payment, error: paymentError } = await svc
      .from("payment_attempts")
      .select("id, reference")
      .eq("reference", txRef)
      .maybeSingle();

    if (paymentError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Refund payment lookup failed",
      });
      return NextResponse.json({ status: "retry" }, { status: 500 });
    }

    if (!payment) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "ignored_unknown_refund",
        processed_at: new Date().toISOString(),
        last_processing_error: "No NetLodge payment matches the refund transaction reference",
      });
      return NextResponse.json({ status: "ignored_unknown_refund" }, { status: 200 });
    }

    const { data: refund, error: refundError } = await (svc as any)
      .from("refunds")
      .select("id, amount_kobo, currency")
      .eq("payment_attempt_id", payment.id)
      .maybeSingle();

    if (refundError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Refund request lookup failed",
      });
      return NextResponse.json({ status: "retry" }, { status: 500 });
    }

    if (!refund) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "ignored_unmanaged_refund",
        processed_at: new Date().toISOString(),
        last_processing_error: "No approved NetLodge refund exists for this payment",
      });
      return NextResponse.json({ status: "ignored_unmanaged_refund" }, { status: 200 });
    }

    const providerStatus = eventType.slice("refund.".length);
    const providerAmount = Number(payload?.data?.amount);
    const providerCurrency = String(payload?.data?.currency || "").toUpperCase();

    if (!Number.isSafeInteger(providerAmount) ||
        providerAmount !== Number(refund.amount_kobo) ||
        providerCurrency !== String(refund.currency || "NGN").toUpperCase()) {
      await svc.from("audit_logs").insert({
        action: "finance.reconciliation_exception",
        actor_user_id: null,
        resource_type: "refund",
        resource_id: refund.id,
        severity: "critical",
        new_value: {
          event: eventType,
          transaction_reference: txRef,
          expected_amount_kobo: refund.amount_kobo,
          provider_amount_kobo: Number.isFinite(providerAmount) ? providerAmount : null,
          expected_currency: refund.currency,
          provider_currency: providerCurrency,
        },
      });
      const marked = await updateWebhookEvent(svc, webhookId, {
        processing_result: "refund_mismatch",
        processed_at: new Date().toISOString(),
        last_processing_error: "Provider refund amount or currency did not match the approved refund",
      });
      return NextResponse.json(
        { status: marked ? "refund_mismatch" : "retry" },
        { status: marked ? 200 : 500 },
      );
    }

    const { error: refundProcessError } = await (svc as any).rpc("record_paystack_refund_webhook", {
      p_refund_id: refund.id,
      p_provider_status: providerStatus,
      p_provider_refund_id: payload?.data?.id == null ? null : String(payload.data.id),
      // Paystack may omit the refund reference on early lifecycle events.
      // When present, the database verifies it against our claimed unique reference.
      p_provider_refund_reference: typeof payload?.data?.refund_reference === "string"
        ? payload.data.refund_reference
        : null,
      p_amount_kobo: providerAmount,
      p_currency: providerCurrency,
      p_provider_payload: {
        event: eventType,
        status: payload?.data?.status ?? providerStatus,
        id: payload?.data?.id ?? null,
        refund_reference: payload?.data?.refund_reference ?? null,
        transaction_reference: txRef,
        amount: providerAmount,
        currency: providerCurrency,
        expected_at: payload?.data?.expected_at ?? null,
        refunded_at: payload?.data?.refunded_at ?? null,
      },
    });

    if (refundProcessError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Refund state transition failed",
      });
      console.error("[paystack-webhook] refund transition failed", {
        code: refundProcessError.code,
        refundId: refund.id,
      });
      return NextResponse.json({ status: "retry" }, { status: 500 });
    }

    const marked = await updateWebhookEvent(svc, webhookId, {
      processing_result: `refund_${providerStatus}`,
      processed_at: new Date().toISOString(),
      last_processing_error: null,
    });
    return NextResponse.json(
      { status: marked ? `refund_${providerStatus}` : "retry" },
      { status: marked ? 200 : 500 },
    );
  }

  // 7. Look up the payment attempt by reference, joined with the booking
  //    status so we can detect the late-success-after-cancellation case
  //    before we call process_verified_payment (which would otherwise
  //    resurrect a cancelled booking back to 'confirmed').
  const { data: attempt, error: attemptError } = await svc.from("payment_attempts")
    .select(`
      id, booking_id, status, amount_kobo, currency, student_id,
      bookings ( id, status, reference )
    `)
    .eq("reference", txRef)
    .maybeSingle();

  if (attemptError) {
    await updateWebhookEvent(svc, webhookId, {
      processing_result: "error",
      processed_at: null,
      last_processing_error: "Payment attempt lookup failed",
    });
    return NextResponse.json({ status: "retry" }, { status: 500 });
  }

  if (!attempt) {
    // A webhook may race the local transaction commit. Keep the claim retryable
    // rather than permanently rejecting an otherwise valid payment reference.
    const marked = await updateWebhookEvent(svc, webhookId, {
      processing_result: "error",
      processed_at: null,
      last_processing_error: "Payment attempt not visible yet for provider reference",
    });
    if (!marked) return NextResponse.json({ status: "error" }, { status: 500 });
    const { error: auditError } = await svc.from("audit_logs").insert({
      action: "payment.mismatch",
      actor_user_id: null,
      resource_type: "webhook_event",
      resource_id: webhookId,
      severity: "warning",
      new_value: { reference: txRef, reason: "unknown reference; retry required" },
    });
    if (auditError) return NextResponse.json({ status: "error" }, { status: 500 });
    return NextResponse.json({ status: "retry" }, { status: 500 });
  }

  // Link the webhook event to the payment attempt.
  const { error: linkError } = await svc.from("webhook_events")
    .update({ payment_attempt_id: attempt.id })
    .eq("id", webhookId);
  if (linkError) return NextResponse.json({ status: "error" }, { status: 500 });

  // 8. Process the event.
  if (eventType === "charge.success") {
    // If the attempt is already 'success', no-op (idempotency).
    if (attempt.status === "success") {
      const marked = await updateWebhookEvent(svc, webhookId, {
        processing_result: "success", processed_at: new Date().toISOString(), last_processing_error: null,
      });
      return NextResponse.json({ status: marked ? "ok" : "retry" }, { status: marked ? 200 : 500 });
    }

    // ─── Late-success-after-cancellation guard ───────────────────────────
    // If the booking was already cancelled (e.g., the student gave up
    // waiting and cancelled during 'pending_payment', but Paystack later
    // sent a successful charge), we MUST NOT resurrect the booking back to
    // 'confirmed'. The student's intent was to cancel.
    //
    // Instead: independently verify the charge, then use the locked payment
    // RPC to record late-payment reconciliation without confirming the booking.
    //
    // Any refund remains subject to the approved admin refund workflow.
    const bookingRow: any = attempt.bookings;
    if (bookingRow && bookingRow.status === "cancelled") {
      // A valid webhook HMAC proves origin, not settlement. Independently
      // verify with Paystack and bind the result to this exact attempt before
      // recording a late successful charge for manual refund reconciliation.
      const lateVerify = await verifyTransaction(txRef);
      const lateData = lateVerify.data;
      if (
        !lateVerify.success ||
        !lateData ||
        lateData.status !== "success" ||
        lateData.reference !== txRef ||
        lateData.currency !== attempt.currency ||
        typeof lateData.requested_amount !== "number" ||
        lateData.requested_amount !== Number(attempt.amount_kobo)
      ) {
        const marked = await updateWebhookEvent(svc, webhookId, {
          processing_result: "verification_failed",
          processed_at: null,
          last_processing_error: "Late payment provider verification or amount binding failed",
        });
        const { error: auditError } = await svc.from("audit_logs").insert({
          action: "payment.mismatch",
          actor_user_id: null,
          resource_type: "payment_attempt",
          resource_id: attempt.id,
          severity: "critical",
          new_value: {
            reference: txRef,
            reason: "late payment provider verification or amount binding failed",
            provider_status: lateData?.status ?? null,
            provider_reference: lateData?.reference ?? null,
            provider_currency: lateData?.currency ?? null,
            requested_amount: lateData?.requested_amount ?? null,
          },
        });
        if (!marked || auditError) return NextResponse.json({ status: "retry" }, { status: 500 });
        return NextResponse.json({ status: "verification_failed" }, { status: 500 });
      }

      // Delegate all financial state changes to the same locked, amount/reference-
      // bound database RPC used for ordinary success. The RPC sees the cancelled
      // booking and records late_payment without confirming/resurrecting it.
      const { error: lateProcessError } = await svc.rpc("process_verified_payment", {
        p_attempt_id: attempt.id,
        p_provider_data: {
          amount: lateData.requested_amount,
          currency: lateData.currency,
          status: lateData.status,
          reference: lateData.reference,
          gateway_response: lateData.gateway_response,
          paid_at: lateData.paid_at,
          channel: lateData.channel,
          fees: lateData.fees,
          total_charged: lateData.amount,
        } as any,
      });
      if (lateProcessError) {
        await updateWebhookEvent(svc, webhookId, {
          processing_result: "error",
          processed_at: null,
          last_processing_error: "Late payment reconciliation RPC failed",
        });
        console.error("late payment processing failed", { code: lateProcessError.code });
        return NextResponse.json({ status: "retry" }, { status: 500 });
      }

      const lateMarked = await updateWebhookEvent(svc, webhookId, {
        processing_result: "late_success_after_cancellation",
        processed_at: new Date().toISOString(),
        last_processing_error: null,
      });
      if (!lateMarked) return NextResponse.json({ status: "retry" }, { status: 500 });

      // Notify the student; do not promise an unapproved refund SLA.
      try {
        const { notify } = await import("@/lib/notifications/notify");
        if (attempt.student_id) {
          await notify({
            user_id: attempt.student_id,
            type: "payment_late_success",
            title: "Payment received after cancellation",
            message: `Paystack confirmed a payment after booking ${bookingRow.reference} was cancelled. Your payment has been flagged for refund review; we will contact you with the next steps.`,
            metadata: { booking_id: attempt.booking_id, reference: txRef, refund_required: true },
            category: "critical",
            entityType: "payment_attempt",
            entityId: attempt.id,
            href: "/student/payments",
          });
        }
      } catch {
        // Notification failure is non-critical.
      }
      return NextResponse.json({ status: "late_success_after_cancellation" }, { status: 200 });
    }
    // ─── End late-success guard ─────────────────────────────────────────

    // a. Independently verify the transaction with Paystack.
    const verifyResult = await verifyTransaction(txRef);
    if (!verifyResult.success || !verifyResult.data) {
      // Provider verification failed — record + flag.
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error", processed_at: null,
        last_processing_error: "Paystack provider verification failed",
      });
      const { error: auditError } = await svc.from("audit_logs").insert({
        action: "payment.mismatch",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: { reference: txRef, reason: "provider verification failed", error: verifyResult.error },
      });
      if (auditError) return NextResponse.json({ status: "retry" }, { status: 500 });
      return NextResponse.json({ status: "verification_failed" }, { status: 500 });
    }

    // b. Check provider status.
    if (verifyResult.data.status !== "success") {
      // Not actually successful — treat as failure.
      const { error: failureError } = await svc.rpc("record_payment_failure", {
        p_attempt_id: attempt.id,
        p_failure_reason: `Provider status: ${verifyResult.data.status}`,
        p_provider_data: {
          amount: verifyResult.data.amount,
          currency: verifyResult.data.currency,
          status: verifyResult.data.status,
          reference: verifyResult.data.reference,
          gateway_response: verifyResult.data.gateway_response,
        } as any,
      });
      if (failureError) {
        await updateWebhookEvent(svc, webhookId, {
          processing_result: "error", processed_at: null, last_processing_error: "Payment failure RPC failed",
        });
        return NextResponse.json({ status: "retry" }, { status: 500 });
      }
      const marked = await updateWebhookEvent(svc, webhookId, {
        processing_result: "failed", processed_at: new Date().toISOString(), last_processing_error: null,
      });
      return NextResponse.json({ status: marked ? "failed" : "retry" }, { status: marked ? 200 : 500 });
    }

    // c. Call process_verified_payment RPC — the ONLY path to 'confirmed'.
    //    §5: Use requested_amount ONLY (not amount which includes fees).
    //    If requested_amount is missing/null/0, fail closed — do NOT confirm.
    const requestedAmount = verifyResult.data.requested_amount;
    if (!requestedAmount || typeof requestedAmount !== 'number' || requestedAmount <= 0) {
      const { error: failureError } = await svc.rpc("record_payment_failure", {
        p_attempt_id: attempt.id,
        p_failure_reason: "Paystack verify response missing valid requested_amount",
        p_provider_data: {
          amount: verifyResult.data.amount,
          currency: verifyResult.data.currency,
          status: verifyResult.data.status,
          reference: verifyResult.data.reference,
          requested_amount: requestedAmount ?? null,
        } as any,
      });
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error", processed_at: null,
        last_processing_error: failureError ? "Payment failure RPC failed" : "Missing requested amount",
      });
      const { error: auditError } = await svc.from("audit_logs").insert({
        action: "payment.mismatch", actor_user_id: null,
        resource_type: "payment_attempt", resource_id: attempt.id, severity: "critical",
        new_value: { reference: txRef, reason: "missing requested_amount", requested_amount: requestedAmount ?? null },
      });
      if (failureError || auditError) return NextResponse.json({ status: "retry" }, { status: 500 });
      return NextResponse.json({ status: "amount_verification_failed" }, { status: 500 });
    }

    const providerData = {
      amount: requestedAmount,
      currency: verifyResult.data.currency,
      status: verifyResult.data.status,
      reference: verifyResult.data.reference,
      gateway_response: verifyResult.data.gateway_response,
      paid_at: verifyResult.data.paid_at,
      channel: verifyResult.data.channel,
      fees: verifyResult.data.fees,
      total_charged: verifyResult.data.amount,
    };

    const { error: procErr } = await svc.rpc("process_verified_payment", {
      p_attempt_id: attempt.id,
      p_provider_data: providerData as any,
    });

    if (procErr) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error", processed_at: null,
        last_processing_error: "Payment processing RPC failed",
      });
      const { error: auditError } = await svc.from("audit_logs").insert({
        action: "payment.failed",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: { reference: txRef, processing_error_code: procErr.code ?? "unknown" },
      });
      if (auditError) return NextResponse.json({ status: "retry" }, { status: 500 });
      return NextResponse.json({ status: "retry" }, { status: 500 });
    }

    const successMarked = await updateWebhookEvent(svc, webhookId, {
      processing_result: "success", processed_at: new Date().toISOString(), last_processing_error: null,
    });
    if (!successMarked) return NextResponse.json({ status: "retry" }, { status: 500 });

    // d. Send a notification (best-effort — don't fail the webhook if it errors).
    try {
      const { notify } = await import("@/lib/notifications/notify");
      const { data: bookingRow } = await svc.from("bookings").select("student_id").eq("id", attempt.booking_id).maybeSingle();
      if (bookingRow?.student_id) {
        await notify({
          user_id: bookingRow.student_id,
          type: "payment_success",
          title: "Payment successful",
          message: `Your payment of ₦${Number(attempt.amount_kobo) / 100} for booking ${attempt.booking_id} has been confirmed.`,
          metadata: { booking_id: attempt.booking_id, reference: txRef },
          category: "critical",
          entityType: "payment_attempt",
          entityId: attempt.id,
          href: "/student/payments",
        });
      }
    } catch {
      // Notification failure is non-critical.
    }

    return NextResponse.json({ status: "ok" }, { status: 200 });
  }

  if (eventType === "charge.failed") {
    const { error: failureError } = await svc.rpc("record_payment_failure", {
      p_attempt_id: attempt.id,
      p_failure_reason: "Paystack reported charge.failed",
      p_provider_data: payload?.data as any,
    });
    if (failureError) {
      await updateWebhookEvent(svc, webhookId, {
        processing_result: "error",
        processed_at: null,
        last_processing_error: "Payment failure RPC failed",
      });
      return NextResponse.json({ status: "error" }, { status: 500 });
    }
    const failedMarked = await updateWebhookEvent(svc, webhookId, {
      processing_result: "failed", processed_at: new Date().toISOString(), last_processing_error: null,
    });
    return NextResponse.json({ status: failedMarked ? "failed" : "retry" }, { status: failedMarked ? 200 : 500 });
  }

  return NextResponse.json({ status: "ignored" }, { status: 200 });
}
