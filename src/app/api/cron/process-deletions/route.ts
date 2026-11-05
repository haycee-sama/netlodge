import { timingSafeEqual } from "@/lib/security/timing-safe";
import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/cron/process-deletions
 *
 * Daily cron that processes account deletion requests past their 14-day
 * cooling-off period. Calls the process_account_deletion() RPC which:
 *   - Anonymises PII (name, email, phone)
 *   - NEVER deletes financial records (bookings, payments, ledger)
 *   - Disables the auth.users account
 *
 * Also processes:
 *   - Expired DSAR requests (marks as rejected if SLA breached)
 *   - Expired booking modifications (marks as expired if 48h passed)
 *
 * Security: CRON_SECRET gated (Upstash cron passes this as a header).
 */

export async function GET(request: NextRequest) {
  const cronSecret = request.headers.get("x-cron-secret") ?? request.nextUrl.searchParams.get("secret") ?? "";
  if (!timingSafeEqual(cronSecret, process.env.CRON_SECRET || "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = {
    deletionsProcessed: 0,
    dsarsExpired: 0,
    modificationsExpired: 0,
    errors: [] as string[],
  };

  try {
    const supabase = await createServerClient();

    // 1. Process account deletions
    const { data: deletionCount, error: deletionError } = await supabase.rpc("process_account_deletion");
    if (deletionError) {
      results.errors.push(`deletions: ${deletionError.message}`);
    } else {
      results.deletionsProcessed = (deletionCount as number) ?? 0;
    }

    // 2. Expire DSAR requests past SLA
    const { data: expiredDsars, error: dsarError } = await supabase
      .from("dsar_requests")
      .update({
        status: "rejected",
        rejection_reason: "SLA breached (30 days elapsed without fulfillment)",
        fulfilled_at: new Date().toISOString(),
      })
      .in("status", ["pending", "processing"])
      .lt("sla_deadline", new Date().toISOString())
      .select("id");

    if (dsarError) {
      results.errors.push(`dsars: ${dsarError.message}`);
    } else {
      results.dsarsExpired = expiredDsars?.length ?? 0;
    }

    // 3. Expire booking modifications past 48h
    const { data: expiredMods, error: modError } = await supabase
      .from("booking_modifications")
      .update({
        status: "expired",
        responded_at: new Date().toISOString(),
      })
      .eq("status", "pending_landlord_approval")
      .lt("expires_at", new Date().toISOString())
      .select("id");

    if (modError) {
      results.errors.push(`modifications: ${modError.message}`);
    } else {
      results.modificationsExpired = expiredMods?.length ?? 0;
    }

    return NextResponse.json({
      success: true,
      processedAt: new Date().toISOString(),
      ...results,
    });
  } catch (err) {
    results.errors.push(`fatal: ${err instanceof Error ? err.message : String(err)}`);
    return NextResponse.json({ success: false, ...results }, { status: 500 });
  }
}
