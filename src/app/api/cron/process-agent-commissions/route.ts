import { timingSafeEqual } from "@/lib/security/timing-safe";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/cron/process-agent-commissions
 *
 * Monthly cron that processes accumulated agent commissions.
 * For each agent with earned commissions:
 *   1. Sum all commissions with status='earned' or 'pending'
 *   2. Create a payout record (status='scheduled')
 *   3. Mark commissions as 'paid'
 *   4. Audit-log the payout
 *
 * Security: CRON_SECRET gated.
 * Related: NL-J-REF-003
 */

export async function GET(request: NextRequest) {
  const cronSecret = request.headers.get("x-cron-secret") ?? request.nextUrl.searchParams.get("secret") ?? "";
  if (!timingSafeEqual(cronSecret, process.env.CRON_SECRET || "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = {
    agentsProcessed: 0,
    totalCommissionKobo: 0,
    payoutsCreated: 0,
    errors: [] as string[],
  };

  try {
    const admin = createAdminClient();

    // Check if commissions table exists
    const { error: tableCheck } = await admin
      .from("commissions")
      .select("id", { count: "exact", head: true })
      .limit(1);

    if (tableCheck) {
      return NextResponse.json({
        success: true,
        message: "Commissions table not available — skipping",
        ...results,
      });
    }

    // Find all agents with earned/pending commissions
    const { data: commissions, error: commissionsError } = await admin
      .from("commissions")
      .select("id, agent_id, amount_kobo, status")
      .in("status", ["earned", "pending"]);

    if (commissionsError) {
      results.errors.push("Failed to fetch commissions: " + commissionsError.message);
      return NextResponse.json({ success: false, ...results }, { status: 500 });
    }

    if (!commissions || commissions.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No pending agent commissions to process",
        ...results,
      });
    }

    // Group commissions by agent_id using a plain object (avoids Map generic issues)
    const grouped: Record<string, { total: number; ids: string[] }> = {};
    for (const c of commissions) {
      if (!grouped[c.agent_id]) {
        grouped[c.agent_id] = { total: 0, ids: [] };
      }
      grouped[c.agent_id].total += c.amount_kobo ?? 0;
      grouped[c.agent_id].ids.push(c.id);
    }

    // Process each agent
    for (const agentId of Object.keys(grouped)) {
      const data = grouped[agentId];
      try {
        // Get agent profile
        const { data: profile } = await admin
          .from("profiles")
          .select("first_name, last_name")
          .eq("id", agentId)
          .single();

        // Create payout record
        const payoutRef = "AGTPAY-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 8).toUpperCase();

        const { data: payout, error: payoutError } = await admin
          .from("payouts")
          .insert({
            reference: payoutRef,
            landlord_id: agentId,
            gross_kobo: data.total,
            platform_fee_kobo: 0,
            net_kobo: data.total,
            status: "scheduled",
            scheduled_for: new Date().toISOString(),
          })
          .select("id")
          .single();

        if (payoutError || !payout) {
          results.errors.push("Failed to create payout for agent " + agentId + ": " + (payoutError?.message ?? "unknown"));
          continue;
        }

        // Mark commissions as paid
        const { error: markError } = await admin
          .from("commissions")
          .update({ status: "paid", paid_at: new Date().toISOString() })
          .in("id", data.ids);

        if (markError) {
          results.errors.push("Failed to mark commissions as paid for agent " + agentId);
          continue;
        }

        // Audit log
        await admin.from("audit_logs").insert({
          actor_id: null,
          action: "agent_commission_payout_created",
          target_type: "payout",
          target_id: payout.id,
          after_state: {
            agent_id: agentId,
            agent_name: profile ? (profile.first_name + " " + profile.last_name) : "Unknown",
            total_commission_kobo: data.total,
            commission_count: data.ids.length,
            payout_reference: payoutRef,
          },
          reason: "Monthly agent commission payout",
        });

        results.agentsProcessed++;
        results.totalCommissionKobo += data.total;
        results.payoutsCreated++;
      } catch (err) {
        results.errors.push("Error processing agent " + agentId + ": " + (err instanceof Error ? err.message : String(err)));
      }
    }

    return NextResponse.json({
      success: true,
      processedAt: new Date().toISOString(),
      ...results,
    });
  } catch (err) {
    results.errors.push("Fatal: " + (err instanceof Error ? err.message : String(err)));
    return NextResponse.json({ success: false, ...results }, { status: 500 });
  }
}
