import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature, verifyTransaction } from "@/lib/paystack/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/paystack/webhook
 *
 * Handles Paystack webhook events.
 *
 * Security:
 * - Verifies the webhook signature using HMAC-SHA512 (the same
 *   PAYSTACK_SECRET_KEY used for API calls) with a timing-safe comparison
 * - Rejects invalid signatures with 401
 * - For 'charge.success': re-verifies the transaction with Paystack's verify
 *   API (defense in depth), validates amount + currency, then calls the
 *   `confirm_payment` RPC for atomic, idempotent booking confirmation.
 * - For 'charge.failed': records the failure
 * - Returns 200 for processed events (including duplicates and unknown events)
 *   so Paystack doesn't retry indefinitely
 *
 * The webhook URL must be configured in the Paystack Dashboard:
 * Settings → API Keys & Webhooks → Add Webhook URL
 * URL: https://your-domain.com/api/paystack/webhook
 */

export async function POST(request: NextRequest) {
  try {
    // Get the raw body and signature
    const rawBody = await request.text();
    const signature = request.headers.get("x-paystack-signature") ?? "";

    if (!signature) {
      return NextResponse.json({ error: "Missing signature" }, { status: 401 });
    }

    // Verify the signature
    const webhookSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!webhookSecret) {
      console.error("[paystack/webhook] PAYSTACK_SECRET_KEY not configured");
      return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
    }

    const isValid = verifyWebhookSignature(rawBody, signature, webhookSecret);
    if (!isValid) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    // Parse the event
    const event = JSON.parse(rawBody);
    const eventType = event.event;
    const txnData = event.data;

    if (!txnData || !txnData.reference) {
      return NextResponse.json({ error: "Invalid event data" }, { status: 400 });
    }

    const adminClient = createAdminClient();

    // Find the payment record by reference
    const { data: payment, error: paymentError } = await adminClient
      .from("payments")
      .select("id, reference, booking_id, student_id, amount_kobo, currency, status, confirmed_by_backend")
      .eq("reference", txnData.reference)
      .single();

    if (paymentError || !payment) {
      // Payment not found — could be a test webhook or from another system
      console.log(`[paystack/webhook] Payment not found for reference: ${txnData.reference}`);
      return NextResponse.json({ status: "ok", message: "Payment not found" }, { status: 200 });
    }

    // IDEMPOTENCY: If payment is already confirmed as successful, skip
    if (payment.status === "successful" && payment.confirmed_by_backend) {
      console.log(`[paystack/webhook] Payment ${txnData.reference} already confirmed — skipping (idempotent)`);
      return NextResponse.json({ status: "ok", message: "Already processed" }, { status: 200 });
    }

    // Handle different event types
    if (eventType === "charge.success") {
      // Verify the transaction with Paystack's API (defense in depth)
      const verifyResult = await verifyTransaction(txnData.reference);

      if (!verifyResult.success || !verifyResult.data) {
        console.error(`[paystack/webhook] Verification failed for ${txnData.reference}:`, verifyResult.error);
        // Don't update state — wait for the next webhook or manual verification
        return NextResponse.json({ status: "ok", message: "Verification pending" }, { status: 200 });
      }

      const verified = verifyResult.data;

      // Validate amount — Paystack's `amount` includes fees; `requested_amount` is what we sent
      const verifiedAmount = Number(verified.amount);
      const verifiedRequested = Number((verified as any).requested_amount ?? verifiedAmount);
      const expectedAmount = Number(payment.amount_kobo);

      if (verifiedAmount !== expectedAmount && verifiedRequested !== expectedAmount) {
        console.error(`[paystack/webhook] Amount mismatch: expected ${expectedAmount}, got amount=${verifiedAmount}, requested_amount=${verifiedRequested}`);
        await adminClient.from("payments").update({
          status: "failed",
          failure_reason: "Amount mismatch during webhook verification",
        }).eq("id", payment.id);
        return NextResponse.json({ status: "ok", message: "Amount mismatch" }, { status: 200 });
      }

      // Validate currency
      if (verified.currency !== payment.currency) {
        console.error(`[paystack/webhook] Currency mismatch: expected ${payment.currency}, got ${verified.currency}`);
        await adminClient.from("payments").update({
          status: "failed",
          failure_reason: "Currency mismatch during webhook verification",
        }).eq("id", payment.id);
        return NextResponse.json({ status: "ok", message: "Currency mismatch" }, { status: 200 });
      }

      // Atomic, idempotent confirmation via RPC. The function locks both the
      // payment and booking rows FOR UPDATE, prevents duplicate ledger entries
      // via the unique (entry_type, reference) constraint, records an audit
      // log, and handles all edge cases (cancelled bookings, already-confirmed
      // bookings, etc.) safely.
      const { data: rpcResult, error: rpcError } = await adminClient.rpc("confirm_payment", {
        p_payment_id: payment.id,
        p_gateway_reference: verified.reference,
        p_actor_email: "system@netlodge.test",
      });

      if (rpcError) {
        console.error("[paystack/webhook] confirm_payment RPC failed:", rpcError.message);
        return NextResponse.json({ error: "Database error" }, { status: 500 });
      }

      const result = String(rpcResult ?? "");
      console.log(`[paystack/webhook] confirm_payment returned: ${result} for ${txnData.reference}`);

      // Send a notification to the student (deduped via create_notification RPC)
      if (result === "confirmed") {
        const { sendEmailNotification } = await import("@/lib/notifications/email");
        const { notifyLandlordOfBookingConfirmation } = await import("@/lib/notifications/landlord-notifications");

        // Student notification (in-app + email)
        await adminClient.rpc("create_notification", {
          p_user_id: payment.student_id,
          p_type: "payment_update",
          p_title: "Payment confirmed",
          p_body: `Your payment ${payment.reference} has been confirmed. Your booking is now active.`,
          p_href: `/student/bookings/${payment.booking_id}`,
        });
        sendEmailNotification({
          userId: payment.student_id,
          type: "payment_update",
          title: "Payment confirmed",
          body: `Your payment ${payment.reference} has been confirmed. Your booking is now active.`,
          href: `/student/bookings/${payment.booking_id}`,
        });

        // Landlord notification (in-app + email + SMS) — fire-and-forget
        notifyLandlordOfBookingConfirmation(payment.booking_id);
      } else if (result === "needs_reconciliation") {
        const { sendEmailNotification } = await import("@/lib/notifications/email");
        await adminClient.rpc("create_notification", {
          p_user_id: payment.student_id,
          p_type: "payment_update",
          p_title: "Payment received — under review",
          p_body: `Your payment ${payment.reference} was received but your booking needs manual review. Our team will contact you.`,
          p_href: `/student/bookings/${payment.booking_id}`,
        });
        // Fire-and-forget email
        sendEmailNotification({
          userId: payment.student_id,
          type: "payment_update",
          title: "Payment received — under review",
          body: `Your payment ${payment.reference} was received but your booking needs manual review. Our team will contact you.`,
          href: `/student/bookings/${payment.booking_id}`,
        });
      }

      return NextResponse.json({ status: "ok", result }, { status: 200 });
    }

    if (eventType === "charge.failed") {
      await adminClient.from("payments").update({
        status: "failed",
        failure_reason: txnData.gateway_response || "Payment failed",
      }).eq("id", payment.id);

      // ─── Notification: payment failed ───
      try {
        const { notify } = await import("@/lib/notifications/notify");
        notify({
          recipientIds: [payment.student_id], type: "payment_update",
          title: "Payment failed", body: `Your payment ${payment.reference} failed. Reason: ${txnData.gateway_response || "Payment was not successful."}. Please try again.`,
          href: `/student/bookings/${payment.booking_id}`, category: "critical",
          entityType: "payment", entityId: payment.id });
      } catch { /* Non-fatal */ }

      console.log(`[paystack/webhook] Recorded charge.failed for ${txnData.reference}`);
      return NextResponse.json({ status: "ok" }, { status: 200 });
    }

    // Phase 2A: Handle refund events
    if (eventType === "refund.processed" || eventType === "refund.failed") {
      const refundRef = (txnData as any).reference || (txnData as any).refund_reference;
      const providerRef = (txnData as any).integration_reference || (txnData as any).id || refundRef;
      if (!refundRef) {
        return NextResponse.json({ status: "ok", message: "Missing refund reference" }, { status: 200 });
      }
      const providerStatus = eventType === "refund.processed" ? "success" : "failed";
      const { data: refundResult, error: refundError } = await adminClient.rpc(
        "mark_refund_completed_webhook",
        { p_refund_reference: refundRef, p_provider_reference: String(providerRef), p_provider_status: providerStatus },
      );
      if (refundError) {
        console.error(`[paystack/webhook] mark_refund_completed_webhook failed for ${refundRef}:`, refundError.message);
      } else {
        console.log(`[paystack/webhook] refund ${refundRef} marked as ${refundResult}`);
      }
      // Notify student
      try {
        const { data: refundRow } = await adminClient.from("refunds")
          .select("booking_id, amount_kobo, student_id").eq("reference", refundRef).single();
        if (refundRow) {
          const { notify } = await import("@/lib/notifications/notify");
          notify({
            recipientIds: [refundRow.student_id], type: "payment_update",
            title: eventType === "refund.processed" ? "Refund completed" : "Refund failed",
            body: eventType === "refund.processed"
              ? `Your refund of ₦${Math.floor((refundRow.amount_kobo ?? 0) / 100).toLocaleString()} has been completed.`
              : `Your refund could not be processed. Please contact support.`,
            href: `/student/bookings/${refundRow.booking_id}`,
            category: eventType === "refund.processed" ? "informational" : "critical",
            entityType: "refund", entityId: refundRef,
          });
        }
      } catch { /* Non-fatal */ }
      return NextResponse.json({ status: "ok", result: refundResult }, { status: 200 });
    }

    // Phase 2A: Handle transfer events (landlord payouts)
    if (eventType === "transfer.success" || eventType === "transfer.failed") {
      const payoutRef = (txnData as any).reference;
      const providerRef = (txnData as any).integration_reference || (txnData as any).transfer_code || payoutRef;
      if (!payoutRef) {
        return NextResponse.json({ status: "ok", message: "Missing payout reference" }, { status: 200 });
      }
      if (eventType === "transfer.success") {
        const transferCode = String((txnData as any).transfer_code ?? "");
        const { data: payoutResult, error: payoutError } = await adminClient.rpc(
          "mark_payout_transfer_succeeded",
          { p_payout_reference: payoutRef, p_provider_reference: String(providerRef), p_transfer_code: transferCode },
        );
        if (payoutError) console.error(`[paystack/webhook] mark_payout_transfer_succeeded failed:`, payoutError.message);
        else console.log(`[paystack/webhook] payout ${payoutRef} marked as ${payoutResult}`);
      } else {
        const failureReason = (txnData as any).reason || "Transfer failed by bank";
        const { data: payoutResult, error: payoutError } = await adminClient.rpc(
          "mark_payout_transfer_failed",
          { p_payout_reference: payoutRef, p_provider_reference: String(providerRef), p_failure_reason: String(failureReason) },
        );
        if (payoutError) console.error(`[paystack/webhook] mark_payout_transfer_failed failed:`, payoutError.message);
        else console.log(`[paystack/webhook] payout ${payoutRef} marked as ${payoutResult}`);
      }
      return NextResponse.json({ status: "ok" }, { status: 200 });
    }

    // Unhandled event type — acknowledge but don't process
    return NextResponse.json({ status: "ok", message: `Event ${eventType} not handled` }, { status: 200 });
  } catch (err) {
    console.error("[paystack/webhook] Error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
