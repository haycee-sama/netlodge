/**
 * POST /api/webhooks/paystack — Paystack webhook handler.
 * ===========================================================================
 * Phase 7 §8. This is the ONLY path that can transition a booking to
 * 'confirmed'. The flow:
 *
 *   1. Read the raw request body (NOT parsed JSON — needed for signature).
 *   2. Verify the Paystack signature (HMAC-SHA512, timing-safe comparison).
 *   3. Parse the verified payload.
 *   4. Validate the event type (process 'charge.success', 'charge.failed',
 *      'refund.processed', 'refund.failed'; ignore others).
 *   5. Look up the payment_attempt by reference (charge.* events) OR the
 *      refund row by provider_refund_reference (refund.* events).
 *   6. Record the webhook event (idempotent — unique on (event_type, reference)).
 *   7. For 'charge.success':
 *      a. Late-success-after-cancellation guard: if the booking was already
 *         cancelled, mark the attempt success and auto-create a `pending`
 *         refund request (T2.5, business decision #1) for finance approval.
 *      b. Otherwise: Call Paystack verifyTransaction to independently verify.
 *      c. Call process_verified_payment RPC with the verified provider data.
 *         The RPC verifies amount, currency, booking ownership, hold validity,
 *         and unit availability inside a single transaction, then transitions
 *         the booking to 'confirmed' AND calls allocate_booking_finances in
 *         the same transaction (migration 0126) so every confirmed booking
 *         has a balanced ledger.
 *   8. For 'charge.failed': Call record_payment_failure RPC.
 *   9. For 'refund.processed': Call mark_refund_processed RPC, which reverses
 *      the ledger (migration 0127) in the same transaction.
 *  10. For 'refund.failed': Call mark_refund_failed RPC (no ledger reversal;
 *      the refund can be reauthorized).
 *  11. Return 200 OK (Paystack expects 200 to stop retrying).
 *
 * Security:
 *   - The signature is verified using timing-safe comparison.
 *   - The webhook payload is NEVER trusted — we re-verify the transaction
 *     against Paystack's server-side verify endpoint.
 *   - The amount is verified against the immutable booking_cost_breakdowns
 *     snapshot inside the process_verified_payment RPC.
 *   - Idempotency: webhook_events has UNIQUE(event_type, reference). Duplicate
 *     deliveries are recorded as 'duplicate' and not re-processed.
 *   - The process_verified_payment RPC is granted to service_role ONLY — no
 *     student/landlord/agent can call it.
 */
import { verifyTransaction, verifyWebhookSignature } from "@/lib/paystack/server";
import { serviceClient, serviceClientUntyped } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // API-3 Workstream A2: one correlation id per webhook delivery. Paystack
  // sends no correlation header, so a fresh server id is generated. It is
  // bound into every structured log line and echoed in the response header.
  const logger = createJobLogger("webhook/paystack", request.headers.get(CORRELATION_ID_HEADER));
  // 1. Read the raw body.
  const rawBody = await request.text();

  // 2. Get the signature header.
  const signature = request.headers.get("x-paystack-signature") || "";
  if (!signature) {
    // No signature — reject. But return 200 so Paystack doesn't retry
    // (a malicious actor without the secret can't forge a valid signature,
    // and we don't want Paystack to keep retrying invalid deliveries).
    logger.warn("webhook.no_signature", { outcome: "ignored" });
    return NextResponse.json(
      { status: "ignored", reason: "no signature", correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // 3. Verify the signature using the Paystack secret key.
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!secret) {
    logger.error("webhook.server_misconfigured", { outcome: "error" });
    return NextResponse.json(
      { status: "error", reason: "server misconfigured", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  const signatureValid = verifyWebhookSignature(rawBody, signature, secret);
  if (!signatureValid) {
    logger.warn("webhook.invalid_signature", { outcome: "ignored" });
    return NextResponse.json(
      { status: "ignored", reason: "invalid signature", correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // 4. Parse the verified payload.
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    logger.warn("webhook.invalid_json", { outcome: "ignored" });
    return NextResponse.json(
      { status: "ignored", reason: "invalid JSON", correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  const eventType: string = payload?.event || "";
  const txRef: string = payload?.data?.reference || "";

  if (!eventType || !txRef) {
    logger.warn("webhook.missing_fields", { outcome: "ignored" });
    return NextResponse.json(
      { status: "ignored", reason: "missing fields", correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  const svc = serviceClient();
  // FZ-10: `refunds` (and referral_attribution_snapshots) are absent from the
  // generated database.types.ts, so the typed client rejects from("refunds").
  // We use the untyped client for refunds touchpoints only (matching the
  // convention in admin/finance/refunds/route.ts). Lazily initialized so the
  // many webhook tests that only mock `serviceClient` (charge.success /
  // charge.failed paths) never trigger it. T6 will regenerate the types so
  // this workaround can be removed.
  let _usvc: any = null;
  const usvc = () => (_usvc ??= serviceClientUntyped());

  // 5. Record the webhook event (idempotent).
  //    If a row with the same (event_type, reference) already exists, this
  //    insert will fail with a unique violation — we catch it and treat the
  //    delivery as a duplicate.
  let webhookId: string = "";
  let isDuplicate = false;
  try {
    const { data: wh, error: whErr } = await svc.from("webhook_events").insert({
      event_type: eventType,
      reference: txRef,
      raw_payload: payload,
      signature_valid: true,
    }).select("id").single();
    if (whErr) {
      if (whErr.code === "23505") {
        // Unique violation — duplicate delivery.
        isDuplicate = true;
      } else {
        throw whErr;
      }
    } else {
      webhookId = wh.id;
    }
  } catch (e: any) {
    // If it's a unique violation, treat as duplicate.
    if (e?.code === "23505" || /duplicate/i.test(e?.message || "")) {
      isDuplicate = true;
    } else {
      // API-3 A2: structured log (safely serialized) instead of console.error.
      logger.error("webhook.insert_failed", { err: e, eventType, reference: txRef });
      return NextResponse.json(
        { status: "error", correlationId: logger.correlationId },
        { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
      );
    }
  }

  if (isDuplicate) {
    // Mark the existing webhook event as duplicate delivery.
    await svc.from("webhook_events")
      .update({ processing_result: "duplicate" })
      .eq("event_type", eventType)
      .eq("reference", txRef);
    logger.info("webhook.duplicate", { outcome: "duplicate", eventType, reference: txRef });
    return NextResponse.json(
      { status: "duplicate", correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // 6. Dispatch refund events BEFORE the payment_attempts lookup. Refund
  //    events carry a refund reference (not a charge reference), so the
  //    payment_attempts lookup below would return null and the event would
  //    be wrongly rejected as "unknown reference". Refund events are looked
  //    up by provider_refund_reference on the refunds table instead.
  if (eventType === "refund.processed" || eventType === "refund.failed") {
    const refundReference: string = payload?.data?.reference || txRef;

    const { data: refundRow } = await usvc().from("refunds")
      .select("id, status, amount_kobo, booking_id")
      .eq("provider_refund_reference", refundReference)
      .maybeSingle();

    if (!refundRow) {
      // Unknown refund reference — could be a refund initiated outside
      // NetLodge (e.g. Paystack dashboard). Record + flag for review.
      await svc.from("audit_logs").insert({
        action: "refund.unknown_reference",
        actor_user_id: null,
        resource_type: "webhook_event",
        resource_id: webhookId,
        severity: "warning",
        new_value: { event: eventType, refund_reference: refundReference, reason: "No matching refund row" },
      });
      await svc.from("webhook_events")
        .update({ processing_result: "ignored", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      return NextResponse.json({ status: "ignored" }, { status: 200 });
    }

    if (eventType === "refund.processed") {
      // If already processed, idempotent no-op.
      if (refundRow.status === "processed") {
        await svc.from("webhook_events")
          .update({ processing_result: "duplicate", processed_at: new Date().toISOString() })
          .eq("id", webhookId);
        return NextResponse.json({ status: "ok" }, { status: 200 });
      }

      if (refundRow.status !== "processing") {
        await svc.from("audit_logs").insert({
          action: "refund.unexpected_state",
          actor_user_id: null,
          resource_type: "refund",
          resource_id: refundRow.id,
          severity: "critical",
          new_value: { event: eventType, refund_reference: refundReference, status: refundRow.status, expected: "processing" },
        });
        await svc.from("webhook_events")
          .update({ processing_result: "error", processed_at: new Date().toISOString() })
          .eq("id", webhookId);
        return NextResponse.json({ status: "error" }, { status: 200 });
      }

      // Mark processed — this reverses the ledger in the same tx (migration 0127).
      const { error: markErr } = await usvc().rpc("mark_refund_processed", {
        p_refund_id: refundRow.id,
        p_provider_refund_reference: refundReference,
        p_provider_response: payload?.data ?? null,
      });

      if (markErr) {
        logger.error("webhook.refund_processed_failed", { err: markErr, refund_id: refundRow.id });
        await svc.from("audit_logs").insert({
          action: "refund.processed_error",
          actor_user_id: null,
          resource_type: "refund",
          resource_id: refundRow.id,
          severity: "critical",
          new_value: { refund_reference: refundReference, error: markErr.message },
        });
        await svc.from("webhook_events")
          .update({ processing_result: "error", processed_at: new Date().toISOString() })
          .eq("id", webhookId);
        return NextResponse.json({ status: "error" }, { status: 200 });
      }

      await svc.from("webhook_events")
        .update({ processing_result: "success", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      return NextResponse.json({ status: "ok" }, { status: 200 });
    }

    // eventType === "refund.failed"
    if (refundRow.status !== "processing") {
      await svc.from("audit_logs").insert({
        action: "refund.unexpected_state",
        actor_user_id: null,
        resource_type: "refund",
        resource_id: refundRow.id,
        severity: "critical",
        new_value: { event: eventType, refund_reference: refundReference, status: refundRow.status, expected: "processing" },
      });
      await svc.from("webhook_events")
        .update({ processing_result: "error", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      return NextResponse.json({ status: "error" }, { status: 200 });
    }

    const failureReason: string = payload?.data?.failure_reason
      || payload?.data?.gateway_response
      || "Paystack reported refund.failed";
    const { error: failErr } = await usvc().rpc("mark_refund_failed", {
      p_refund_id: refundRow.id,
      p_reason: failureReason,
    });

    if (failErr) {
      logger.error("webhook.refund_failed_mark_error", { err: failErr, refund_id: refundRow.id });
    }

    await svc.from("webhook_events")
      .update({ processing_result: "failed", processed_at: new Date().toISOString() })
      .eq("id", webhookId);
    return NextResponse.json({ status: "failed" }, { status: 200 });
  }

  // 7. Look up the payment attempt by reference, joined with the booking
  //    status so we can detect the late-success-after-cancellation case
  //    before we call process_verified_payment (which would otherwise
  //    resurrect a cancelled booking back to 'confirmed').
  const { data: attempt } = await svc.from("payment_attempts")
    .select(`
      id, booking_id, status, amount_kobo, currency, student_id,
      bookings ( id, status, reference )
    `)
    .eq("reference", txRef)
    .maybeSingle();

  if (!attempt) {
    // Unknown reference — record + flag for reconciliation.
    await svc.from("webhook_events")
      .update({ processing_result: "rejected", processed_at: new Date().toISOString() })
      .eq("id", webhookId);
    await svc.from("audit_logs").insert({
      action: "payment.mismatch",
      actor_user_id: null,
      resource_type: "webhook_event",
      resource_id: webhookId,
      severity: "warning",
      new_value: { reference: txRef, reason: "unknown reference" },
    });
    return NextResponse.json({ status: "unknown_reference" }, { status: 200 });
  }

  // Link the webhook event to the payment attempt.
  await svc.from("webhook_events")
    .update({ payment_attempt_id: attempt.id })
    .eq("id", webhookId);

  // 7. Process the event.
  if (eventType === "charge.success") {
    // If the attempt is already 'success', no-op (idempotency).
    if (attempt.status === "success") {
      await svc.from("webhook_events")
        .update({ processing_result: "success", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      return NextResponse.json({ status: "ok" }, { status: 200 });
    }

    // ─── Late-success-after-cancellation guard ───────────────────────────
    // If the booking was already cancelled (e.g., the student gave up
    // waiting and cancelled during 'pending_payment', but Paystack later
    // sent a successful charge), we MUST NOT resurrect the booking back to
    // 'confirmed'. The student's intent was to cancel.
    //
    // Instead: mark the payment attempt as 'success' (the money really was
    // charged — we owe the student a refund), flag the booking for manual
    // refund review via a critical audit event, and short-circuit before
    // calling process_verified_payment.
    //
    // The support team manually issues a refund via Paystack's dashboard
    // or via the admin refunds panel.
    const bookingRow: any = attempt.bookings;
    if (bookingRow && bookingRow.status === "cancelled") {
      // Mark the attempt as success (the payment did go through).
      await svc.from("payment_attempts")
        .update({
          status: "success",
          provider_verified_at: new Date().toISOString(),
          provider_response: payload?.data ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", attempt.id);

      // ─── System-generated refund creation (B-0.2 — fail-closed) ─────────
      // The previous version of this branch auto-created a `pending` refund
      // row with `requested_by = NULL` (system-initiated). That INSERT
      // violates `refunds.requested_by NOT NULL` (migration 0071), and even
      // if it succeeded, the refund could not be approved: the
      // approve_refund_request RPC (migration 0132, B-0.2) refuses to approve
      // a refund with a NULL requester because the two-person separation
      // (approver != requester) is vacuous when the requester is NULL, and
      // `admin_action_approvals.requester_user_id` is itself NOT NULL (0081).
      //
      // The system-refund approval policy — human-approval vs auto-approval
      // vs a distinct senior-finance approval, AND sentinel-system-user vs
      // nullable requested_by — is an unresolved business decision (D-7 in
      // the T2 Financial Blocker Remediation Design). It must NOT be silently
      // chosen here. So this branch is FAIL-CLOSED: it does NOT create a
      // refund row. It emits a critical audit event so finance can create
      // the refund manually (with a real human requester) and approve it
      // through the normal two-person path.
      //
      // This is non-fatal: the payment is still marked success above. The
      // audit event below is the signal for manual intervention.
      await svc.from("audit_logs").insert({
        action: "refund.system_refund_blocked",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: {
          reference: txRef,
          booking_id: attempt.booking_id,
          booking_reference: bookingRow.reference,
          amount_kobo: attempt.amount_kobo,
          currency: attempt.currency,
          student_id: attempt.student_id,
          reason:
            "Paystack reported charge.success after the booking was cancelled. " +
            "A refund is owed but could not be auto-created: the system-refund " +
            "approval policy is undecided (D-7). Finance must create the refund " +
            "manually with a human requester and approve it via the two-person path.",
          auto_refund_created: false,
          blocked_reason: "system_refund_policy_undecided_D7",
        },
      });

      // Critical audit event for the late-success (kept for existing
      // observability; the refund.system_refund_blocked event above is the
      // actionable one).
      await svc.from("audit_logs").insert({
        action: "payment.late_success_after_cancellation",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: {
          reference: txRef,
          booking_id: attempt.booking_id,
          booking_reference: bookingRow.reference,
          amount_kobo: attempt.amount_kobo,
          currency: attempt.currency,
          student_id: attempt.student_id,
          reason:
            "Paystack reported charge.success after the booking was cancelled. " +
            "A refund is owed; manual refund creation is required (see the " +
            "refund.system_refund_blocked audit event).",
          auto_refund_created: false,
        },
      });

      // Notify the student that their cancellation triggered a refund queue.
      try {
        const { notify } = await import("@/lib/notifications/notify");
        if (attempt.student_id) {
          await notify({
            user_id: attempt.student_id,
            type: "payment_late_success" as any,
            title: "Payment received after cancellation",
            message: `Your payment of ₦${Number(attempt.amount_kobo) / 100} was confirmed by Paystack after you cancelled booking ${bookingRow.reference}. We will process a refund within 3 business days.`,
            metadata: { booking_id: attempt.booking_id, reference: txRef, refund_required: true },
          } as any);
        }
      } catch {
        // Notification failure is non-critical.
      }

      await svc.from("webhook_events")
        .update({
          processing_result: "late_success_after_cancellation",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookId);
      return NextResponse.json({ status: "late_success_after_cancellation" }, { status: 200 });
    }
    // ─── End late-success guard ─────────────────────────────────────────

    // a. Independently verify the transaction with Paystack.
    const verifyResult = await verifyTransaction(txRef);
    if (!verifyResult.success || !verifyResult.data) {
      // Provider verification failed — record + flag.
      await svc.from("webhook_events")
        .update({ processing_result: "error", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      await svc.from("audit_logs").insert({
        action: "payment.mismatch",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: { reference: txRef, reason: "provider verification failed", error: verifyResult.error },
      });
      return NextResponse.json({ status: "verification_failed" }, { status: 200 });
    }

    // b. Check provider status.
    if (verifyResult.data.status !== "success") {
      // Not actually successful — treat as failure.
      await svc.rpc("record_payment_failure", {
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
      await svc.from("webhook_events")
        .update({ processing_result: "failed", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      return NextResponse.json({ status: "failed" }, { status: 200 });
    }

    // c. Call process_verified_payment RPC — the ONLY path to 'confirmed'.
    //    §5: Use requested_amount ONLY (not amount which includes fees).
    //    If requested_amount is missing/null/0, fail closed — do NOT confirm.
    const requestedAmount = verifyResult.data.requested_amount;
    if (!requestedAmount || typeof requestedAmount !== 'number' || requestedAmount <= 0) {
      await svc.rpc("record_payment_failure", {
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
      await svc.from("webhook_events")
        .update({ processing_result: "error", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      await svc.from("audit_logs").insert({
        action: "payment.mismatch", actor_user_id: null,
        resource_type: "payment_attempt", resource_id: attempt.id, severity: "critical",
        new_value: { reference: txRef, reason: "missing requested_amount", requested_amount: requestedAmount ?? null },
      });
      return NextResponse.json({ status: "amount_verification_failed" }, { status: 200 });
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
      await svc.from("webhook_events")
        .update({ processing_result: "error", processed_at: new Date().toISOString() })
        .eq("id", webhookId);
      await svc.from("audit_logs").insert({
        action: "payment.failed",
        actor_user_id: null,
        resource_type: "payment_attempt",
        resource_id: attempt.id,
        severity: "critical",
        new_value: { reference: txRef, reason: procErr.message },
      });
      return NextResponse.json({ status: "error" }, { status: 200 });
    }

    await svc.from("webhook_events")
      .update({ processing_result: "success", processed_at: new Date().toISOString() })
      .eq("id", webhookId);

    // d. Send a notification (best-effort — don't fail the webhook if it errors).
    try {
      const { notify } = await import("@/lib/notifications/notify");
      const { data: bookingRow } = await svc.from("bookings").select("student_id").eq("id", attempt.booking_id).maybeSingle();
      if (bookingRow?.student_id) {
        await notify({
          user_id: bookingRow.student_id,
          type: "payment_success" as any,
          title: "Payment successful",
          message: `Your payment of ₦${Number(attempt.amount_kobo) / 100} for booking ${attempt.booking_id} has been confirmed.`,
          metadata: { booking_id: attempt.booking_id, reference: txRef },
        } as any);
      }
    } catch {
      // Notification failure is non-critical.
    }

    return NextResponse.json({ status: "ok" }, { status: 200 });
  }

  if (eventType === "charge.failed") {
    await svc.rpc("record_payment_failure", {
      p_attempt_id: attempt.id,
      p_failure_reason: "Paystack reported charge.failed",
      p_provider_data: payload?.data as any,
    });
    await svc.from("webhook_events")
      .update({ processing_result: "failed", processed_at: new Date().toISOString() })
      .eq("id", webhookId);
    return NextResponse.json({ status: "failed" }, { status: 200 });
  }

  // Unhandled event type — acknowledge so Paystack doesn't retry.
  // (refund.processed and refund.failed are handled earlier, before the
  // payment_attempts lookup, because their reference is a refund ref.)
  await svc.from("webhook_events")
    .update({ processing_result: "ignored", processed_at: new Date().toISOString() })
    .eq("id", webhookId);
  return NextResponse.json({ status: "ignored" }, { status: 200 });
}
