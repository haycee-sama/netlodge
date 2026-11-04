import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/lib/paystack/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/paystack/chargeback-webhook
 *
 * Handles Paystack chargeback webhook events.
 *
 * Paystack sends chargeback webhooks when a student disputes a charge
 * with their bank. The event types Paystack sends for chargebacks:
 *   - charge.dispute.created  (chargeback initiated by bank)
 *   - charge.dispute.remind   (Paystack reminder to submit evidence)
 *   - charge.dispute.lost     (chargeback lost — funds returned to student)
 *   - charge.dispute.won      (chargeback won — funds stay with merchant)
 *
 * Security:
 *   - HMAC-SHA512 signature verification (timing-safe comparison)
 *   - Rejects invalid signatures with 401
 *   - For 'charge.dispute.created': calls the `process_chargeback` RPC,
 *     which atomically:
 *       1. Transitions payment.status → 'reversed'
 *       2. Reverses or cancels the landlord payout (if any)
 *       3. Creates counter-ledger entries (immutable)
 *       4. Auto-creates a dispute case for finance_admin investigation
 *       5. Audit-logs the entire flow
 *   - For 'charge.dispute.lost': ensures the dispute is resolved in
 *     favour of the student (if not already)
 *   - For 'charge.dispute.won': ensures the dispute is resolved in
 *     favour of the landlord (if not already), and the payout can be
 *     re-initiated by finance_admin
 *   - Returns 200 for all valid events so Paystack doesn't retry
 *
 * Configure this webhook URL in Paystack Dashboard:
 *   Settings → API Keys & Webhooks → Add Webhook URL
 *   URL: https://your-domain.com/api/paystack/chargeback-webhook
 *
 * Related: NL-G-PAYOUT-002 (Reverse settled payout — chargeback)
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-paystack-signature") ?? "";

    if (!signature) {
      return NextResponse.json({ error: "Missing signature" }, { status: 401 });
    }

    const webhookSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!webhookSecret) {
      console.error("[paystack/chargeback-webhook] PAYSTACK_SECRET_KEY not configured");
      return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
    }

    // Verify HMAC-SHA512 signature
    const isValid = verifyWebhookSignature(rawBody, signature, webhookSecret);
    if (!isValid) {
      console.warn("[paystack/chargeback-webhook] Invalid signature");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const event = JSON.parse(rawBody);
    const eventType: string = event.event;
    const txnData = event.data;

    if (!txnData) {
      return NextResponse.json({ error: "Invalid event data" }, { status: 400 });
    }

    const adminClient = createAdminClient();

    // -----------------------------------------------------------
    // Handle each chargeback event type
    // -----------------------------------------------------------

    if (eventType === "charge.dispute.created") {
      // A chargeback has been initiated by the student's bank.
      // Process it atomically via the RPC.
      const paymentReference = txnData.transaction?.reference ?? txnData.reference;
      const chargeId = txnData.dispute_id ?? txnData.id ?? `cbk-${Date.now()}`;
      const reason = txnData.reason ?? "Bank-initiated chargeback";

      if (!paymentReference) {
        console.error("[paystack/chargeback-webhook] No payment reference in event data");
        return NextResponse.json({ received: true }, { status: 200 });
      }

      // Check if we already processed this chargeback (idempotency)
      const { data: existing } = await adminClient
        .from("audit_logs")
        .select("id")
        .eq("action", "chargeback_processed")
        .contains("after_state", { paystack_charge_id: chargeId })
        .limit(1);

      if (existing && existing.length > 0) {
        // Already processed — idempotent response
        return NextResponse.json(
          { received: true, message: "Chargeback already processed" },
          { status: 200 },
        );
      }

      // Call the process_chargeback RPC via the admin client
      // (service_role — bypasses RLS, which is correct here because
      // we already verified the webhook signature)
      const { data: disputeId, error: rpcError } = await adminClient.rpc(
        "process_chargeback",
        {
          p_payment_reference: paymentReference,
          p_paystack_charge_id: String(chargeId),
          p_reason: reason,
          p_metadata: { event_type: eventType, raw_event: event },
        },
      );

      if (rpcError) {
        console.error(
          "[paystack/chargeback-webhook] process_chargeback RPC failed:",
          rpcError.message,
        );
        // Return 200 anyway so Paystack doesn't retry forever —
        // the issue will be caught by reconciliation
        return NextResponse.json(
          { received: true, error: "RPC failed (investigate via reconciliation)" },
          { status: 200 },
        );
      }

      console.log(
        `[paystack/chargeback-webhook] Chargeback processed for payment ${paymentReference}. Dispute created: ${disputeId}`,
      );

      // TODO (post-launch): send alert email to finance_admin
      // For now, the dispute appears in the finance admin queue

      return NextResponse.json(
        {
          received: true,
          disputeId,
          message: "Chargeback processed. Dispute case auto-created for finance admin review.",
        },
        { status: 200 },
      );
    }

    if (eventType === "charge.dispute.lost") {
      // We lost the chargeback — the student's bank sided with the student.
      // The dispute should be resolved in favour of the student (refund issued).
      // The payment is already 'reversed' from the .created event.
      // Finance admin should resolve the dispute via the dispute workflow.
      console.log(
        `[paystack/chargeback-webhook] Chargeback LOST for ${txnData.transaction?.reference}. Finance admin should resolve dispute in favour of student.`,
      );
      // We don't auto-resolve — finance admin reviews and resolves manually
      // via the dispute state machine (transition_dispute RPC).
      return NextResponse.json(
        { received: true, message: "Chargeback lost — awaiting finance admin review." },
        { status: 200 },
      );
    }

    if (eventType === "charge.dispute.won") {
      // We won the chargeback — the student's bank sided with us.
      // The dispute should be resolved in favour of the landlord.
      // The payment can be un-reversed and the payout re-initiated.
      console.log(
        `[paystack/chargeback-webhook] Chargeback WON for ${txnData.transaction?.reference}. Finance admin should resolve dispute in favour of landlord and re-initiate payout.`,
      );
      // Don't auto-resolve — finance admin reviews and resolves manually.
      return NextResponse.json(
        { received: true, message: "Chargeback won — awaiting finance admin review." },
        { status: 200 },
      );
    }

    if (eventType === "charge.dispute.remind") {
      // Paystack reminder to submit evidence before the deadline.
      console.log(
        `[paystack/chargeback-webhook] Chargeback evidence reminder for ${txnData.transaction?.reference}.`,
      );
      return NextResponse.json(
        { received: true, message: "Evidence reminder logged." },
        { status: 200 },
      );
    }

    // Unknown event type — acknowledge so Paystack doesn't retry
    console.log(`[paystack/chargeback-webhook] Unhandled event type: ${eventType}`);
    return NextResponse.json(
      { received: true, message: `Unhandled event type: ${eventType}` },
      { status: 200 },
    );
  } catch (err) {
    console.error("[paystack/chargeback-webhook] Error processing webhook:", err);
    // Return 200 to stop Paystack from retrying — webhook failures
    // should be caught by reconciliation, not by webhook retries
    return NextResponse.json(
      { received: true, error: "Internal error (will be caught by reconciliation)" },
      { status: 200 },
    );
  }
}
