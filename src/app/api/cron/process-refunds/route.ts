/**
 * GET /api/cron/process-refunds — automated refund execution worker (T2.6).
 * ===========================================================================
 * Picks up refund rows in `approved` state that have not yet been executed
 * and submits them to Paystack. This is the cron half of business decision
 * #3 (refund execution trigger = admin + cron); the admin half is
 * POST /api/v1/admin/finance/refunds/[id]/execute.
 *
 * Flow per approved refund:
 *   1. execute_refund RPC: approved → processing (idempotent via unique index).
 *   2. Read the originating payment_attempt reference.
 *   3. Call Paystack refundTransaction (test-mode-gated).
 *   4. On success: store provider_refund_reference; the refund.processed
 *      webhook will call mark_refund_processed to reverse the ledger.
 *   5. On failure: mark_refund_failed RPC → processing→failed.
 *
 * Safety:
 *   - Authenticated via CRON_SECRET (authenticateCronRequest).
 *   - The execute_refund unique index prevents double-execution if the cron
 *     overlaps with an admin trigger.
 *   - Service-role only; no user session.
 *   - Each refund is processed independently — one failure does not abort
 *     the batch.
 *   - A refund stuck in `processing` for >24h (business decision #6,
 *     refund.timed_out threshold) is flagged with a critical audit event
 *     for manual intervention (the provider webhook may have been lost).
 */
import { serviceClient } from "@/lib/api/service-client";
import { refundTransaction } from "@/lib/paystack/server";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { authenticateCronRequest } from "@/lib/security/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const STUCK_PROCESSING_THRESHOLD_HOURS = 24;

export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const logger = createJobLogger("cron/process-refunds", request.headers.get(CORRELATION_ID_HEADER));
  const svc: any = serviceClient();
  const results = { executed: 0, failed: 0, stuck_flagged: 0, errors: [] as string[] };

  // 1. Flag refunds stuck in `processing` for > threshold (lost webhook).
  const stuckCutoff = new Date(Date.now() - STUCK_PROCESSING_THRESHOLD_HOURS * 60 * 60 * 1000).toISOString();
  const { data: stuck, error: stuckErr } = await svc.from("refunds")
    .select("id, amount_kobo, booking_id, executed_at")
    .eq("status", "processing")
    .lt("executed_at", stuckCutoff);

  if (stuckErr) {
    logger.error("cron.process_refunds.stuck_query_failed", { err: stuckErr });
    results.errors.push(`stuck query: ${stuckErr.message}`);
  } else if (stuck && stuck.length > 0) {
    for (const r of stuck) {
      await svc.from("audit_logs").insert({
        action: "refund.failed",
        actor_user_id: null,
        resource_type: "refund",
        resource_id: r.id,
        severity: "critical",
        new_value: {
          reason: `Refund stuck in processing for >${STUCK_PROCESSING_THRESHOLD_HOURS}h; provider webhook may be lost. Manual intervention required.`,
          amount_kobo: r.amount_kobo,
          booking_id: r.booking_id,
          executed_at: r.executed_at,
        },
      });
      results.stuck_flagged += 1;
    }
  }

  // 2. Fetch approved-not-executed refunds.
  const { data: approved, error: approvedErr } = await svc.from("refunds")
    .select("id, amount_kobo, booking_id, originating_payment_attempt_id")
    .eq("status", "approved")
    .order("approved_at", { ascending: true })
    .limit(50);

  if (approvedErr) {
    logger.error("cron.process_refunds.approved_query_failed", { err: approvedErr });
    return NextResponse.json(
      { status: "error", error: "approved query failed", detail: approvedErr.message, correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  if (!approved || approved.length === 0) {
    return NextResponse.json(
      { status: "ok", processed: 0, ...results, correlationId: logger.correlationId },
      { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }

  // 3. Process each approved refund.
  for (const refund of approved) {
    try {
      // 3a. execute_refund: approved → processing.
      const { error: execErr } = await svc.rpc("execute_refund", {
        p_refund_id: refund.id,
        p_idempotency_key: `cron-${refund.id}-${Date.now()}`,
      });

      if (execErr) {
        // Common: a concurrent admin trigger already moved it to processing.
        // That's not an error — skip.
        if (/not approved/i.test(execErr.message)) {
          logger.info("cron.process_refunds.skip_not_approved", { refund_id: refund.id });
          continue;
        }
        results.errors.push(`execute_refund ${refund.id}: ${execErr.message}`);
        continue;
      }

      // 3b. Read back to get the originating payment reference.
      const { data: refundRow } = await svc.from("refunds")
        .select("originating_payment_attempt_id, amount_kobo")
        .eq("id", refund.id)
        .maybeSingle();

      if (!refundRow || !refundRow.originating_payment_attempt_id) {
        await svc.rpc("mark_refund_failed", {
          p_refund_id: refund.id,
          p_reason: "Cron: originating payment attempt not set after execute_refund",
        });
        results.failed += 1;
        continue;
      }

      const { data: attemptRow } = await svc.from("payment_attempts")
        .select("reference")
        .eq("id", refundRow.originating_payment_attempt_id)
        .maybeSingle();

      if (!attemptRow || !attemptRow.reference) {
        await svc.rpc("mark_refund_failed", {
          p_refund_id: refund.id,
          p_reason: "Cron: originating payment reference not found",
        });
        results.failed += 1;
        continue;
      }

      // 3c. Call Paystack (test-mode-gated).
      const refundResult = await refundTransaction(attemptRow.reference, refundRow.amount_kobo);

      if (!refundResult.success) {
        await svc.rpc("mark_refund_failed", {
          p_refund_id: refund.id,
          p_reason: `Cron: ${refundResult.error || "Paystack refund failed"}`,
        });
        await svc.from("audit_logs").insert({
          action: "refund.failed",
          actor_user_id: null,
          resource_type: "refund",
          resource_id: refund.id,
          severity: "critical",
          new_value: { reason: refundResult.error, source: "cron", payment_reference: attemptRow.reference },
        });
        results.failed += 1;
        continue;
      }

      // 3d. Provider accepted. Store the reference; await refund.processed webhook.
      await svc.from("refunds")
        .update({
          provider_refund_reference: refundResult.refundReference || null,
          provider_response: { refundId: refundResult.refundId, refundStatus: refundResult.refundStatus, refundReference: refundResult.refundReference, source: "cron" },
          updated_at: new Date().toISOString(),
        })
        .eq("id", refund.id);

      results.executed += 1;
    } catch (e: any) {
      results.errors.push(`refund ${refund.id}: ${e?.message || "unknown"}`);
      // Best-effort: mark failed so it doesn't get stuck in processing.
      try {
        await svc.rpc("mark_refund_failed", {
          p_refund_id: refund.id,
          p_reason: `Cron exception: ${e?.message || "unknown"}`,
        });
        results.failed += 1;
      } catch {
        // swallow — already logged in errors[]
      }
    }
  }

  logger.info("cron.process_refunds.completed", results);

  return NextResponse.json(
    { status: "ok", ...results, correlationId: logger.correlationId },
    { status: 200, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
