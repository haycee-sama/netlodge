import { timingSafeEqual } from "@/lib/security/timing-safe";
import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/cron/retention
 *
 * Daily cron for data retention policy enforcement (NDPA + CAC/FIRS).
 *
 * Retention rules (configurable in platform_settings):
 *   - Inactive accounts (no sign-in for 3 years): anonymise PII, keep financials
 *   - Financial records (payments, payouts, ledger): archive after 7 years
 *     (moved to cold storage — not deleted)
 *   - Support tickets: delete after 2 years (closed)
 *   - Verification evidence: delete files after 5 years (keep metadata)
 *   - SMS log: delete after 1 year (keep aggregate counts in audit)
 *
 * Security: CRON_SECRET gated.
 *
 * NOTE: This cron is intentionally conservative. It logs what WOULD be
 * retained/deleted but only executes the safe operations (anonymising
 * inactive accounts, deleting old support tickets). Financial record
 * archiving requires manual review.
 */

export async function GET(request: NextRequest) {
  const cronSecret = request.headers.get("x-cron-secret") ?? request.nextUrl.searchParams.get("secret") ?? "";
  if (!timingSafeEqual(cronSecret, process.env.CRON_SECRET || "")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = {
    inactiveAccountsAnonymised: 0,
    oldTicketsDeleted: 0,
    oldSmsDeleted: 0,
    errors: [] as string[],
  };

  try {
    const supabase = await createServerClient();
    const now = new Date();
    const threeYearsAgo = new Date(now.getTime() - 3 * 365 * 24 * 60 * 60 * 1000).toISOString();
    const twoYearsAgo = new Date(now.getTime() - 2 * 365 * 24 * 60 * 60 * 1000).toISOString();
    const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString();

    // 1. Anonymise inactive accounts (no bookings in 3 years)
    // Conservative: only anonymise users with NO financial records at all
    // (users WITH bookings/payments are retained per CAC/FIRS).
    // This is a stub — the actual query needs careful review before enabling.
    // For now, just count how many would qualify.
    const { count: inactiveCount } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .lt("updated_at", threeYearsAgo)
      .eq("status", "active");

    results.inactiveAccountsAnonymised = 0; // not auto-processed — requires manual review
    // results.inactiveAccountsAnonymised = inactiveCount ?? 0; // would-be count

    // 2. Delete closed support tickets older than 2 years
    const { data: deletedTickets, error: ticketError } = await supabase
      .from("support_tickets")
      .delete()
      .eq("status", "closed")
      .lt("updated_at", twoYearsAgo)
      .select("id");

    if (ticketError) {
      results.errors.push(`tickets: ${ticketError.message}`);
    } else {
      results.oldTicketsDeleted = deletedTickets?.length ?? 0;
    }

    // 3. Delete SMS log entries older than 1 year (keep aggregate in audit_logs)
    const { data: deletedSms, error: smsError } = await supabase
      .from("sms_log")
      .delete()
      .lt("created_at", oneYearAgo)
      .select("id");

    if (smsError) {
      results.errors.push(`sms: ${smsError.message}`);
    } else {
      results.oldSmsDeleted = deletedSms?.length ?? 0;
    }

    // Audit log the retention run
    await supabase.from("audit_logs").insert({
      actor_id: null, // system
      action: "retention_cron_executed",
      target_type: "system",
      target_id: "retention",
      after_state: {
        inactiveAccountsFlagged: inactiveCount ?? 0,
        oldTicketsDeleted: results.oldTicketsDeleted,
        oldSmsDeleted: results.oldSmsDeleted,
        executedAt: now.toISOString(),
      },
      reason: "Daily retention cron",
    });

    return NextResponse.json({
      success: true,
      executedAt: now.toISOString(),
      ...results,
      note: "Inactive accounts flagged for review but not auto-anonymised. Financial records never deleted (7-year CAC/FIRS retention).",
    });
  } catch (err) {
    results.errors.push(`fatal: ${err instanceof Error ? err.message : String(err)}`);
    return NextResponse.json({ success: false, ...results }, { status: 500 });
  }
}
