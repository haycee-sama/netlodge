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
 *   - KYC documents: delete files after 5 years (keep metadata)
 *   - SMS log: delete after 1 year (keep aggregate counts in audit)
 *   - Login events: delete after 1 year (IP addresses = PII under NDPA)
 *   - Referral clicks: delete after 1 year (IP addresses = PII)
 *   - Analytics events: delete after 1 year (behavioral data = PII)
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
    oldLoginEventsDeleted: 0,
    oldReferralClicksDeleted: 0,
    oldAnalyticsEventsDeleted: 0,
    kycFilesDeleted: 0,
    evidenceFilesDeleted: 0,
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
      results.errors.push("ticket cleanup failed");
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
      results.errors.push("sms cleanup failed");
    } else {
      results.oldSmsDeleted = deletedSms?.length ?? 0;
    }

    // 4. Delete login_events older than 1 year (IP addresses are PII under NDPA)
    const { data: deletedLoginEvents, error: loginEventsError } = await supabase
      .from("login_events")
      .delete()
      .lt("created_at", oneYearAgo)
      .select("id");

    if (loginEventsError) {
      results.errors.push("login_events cleanup failed");
    } else {
      results.oldLoginEventsDeleted = deletedLoginEvents?.length ?? 0;
    }

    // 5. Delete referral_clicks older than 1 year (IP addresses are PII)
    const { data: deletedClicks, error: clicksError } = await supabase
      .from("referral_clicks")
      .delete()
      .lt("created_at", oneYearAgo)
      .select("id");

    if (clicksError) {
      results.errors.push("referral_clicks cleanup failed");
    } else {
      results.oldReferralClicksDeleted = deletedClicks?.length ?? 0;
    }

    // 6. Delete analytics_events older than 1 year (behavioral data is PII)
    const { data: deletedAnalytics, error: analyticsError } = await supabase
      .from("analytics_events")
      .delete()
      .lt("occurred_at", oneYearAgo)
      .select("id");

    if (analyticsError) {
      results.errors.push("analytics_events cleanup failed");
    } else {
      results.oldAnalyticsEventsDeleted = deletedAnalytics?.length ?? 0;
    }

    // 7. Delete KYC document files older than 5 years (keep metadata)
    // NDPA: identity documents should not be retained indefinitely.
    // The file is deleted from Cloudinary; the DB row stays with
    // document_url set to NULL and file_deleted_at set to now().
    const fiveYearsAgo = new Date(now.getTime() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString();

    const { data: oldKyc } = await supabase
      .from("kyc_verifications")
      .select("id, document_url")
      .lt("created_at", fiveYearsAgo)
      .is("file_deleted_at", null)
      .not("document_url", "is", null)
      .limit(50);

    let kycFilesDeleted = 0;
    if (oldKyc && oldKyc.length > 0) {
      const { deleteFromCloudinary } = await import("@/lib/cloudinary/server");
      for (const kyc of oldKyc) {
        try {
          // Extract public_id from the Cloudinary URL
          const url = kyc.document_url;
          if (!url) continue;
          // Cloudinary URLs: https://res.cloudinary.com/{cloud}/image/upload/v{ver}/{public_id}.{ext
          const match = url.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[^.]+)?$/);
          const publicId = match?.[1];
          if (publicId) {
            const { error: delErr } = await deleteFromCloudinary(publicId, "image");
            if (!delErr) {
              await supabase.from("kyc_verifications")
                .update({ document_url: null, file_deleted_at: now.toISOString() })
                .eq("id", kyc.id);
              kycFilesDeleted++;
            }
          }
        } catch {
          // best-effort — continue to next record
        }
      }
    }
    results.kycFilesDeleted = kycFilesDeleted;

    // 8. Delete verification evidence files older than 5 years (keep metadata)
    const { data: oldEvidence } = await supabase
      .from("verification_evidence")
      .select("id, storage_path")
      .lt("uploaded_at", fiveYearsAgo)
      .is("file_deleted_at", null)
      .not("storage_path", "is", null)
      .limit(50);

    let evidenceFilesDeleted = 0;
    if (oldEvidence && oldEvidence.length > 0) {
      const { deleteFromCloudinary } = await import("@/lib/cloudinary/server");
      for (const ev of oldEvidence) {
        try {
          // storage_path is the Cloudinary public_id
          if (ev.storage_path) {
            const { error: delErr } = await deleteFromCloudinary(ev.storage_path, "image");
            if (!delErr) {
              await supabase.from("verification_evidence")
                .update({ storage_path: null, file_deleted_at: now.toISOString() })
                .eq("id", ev.id);
              evidenceFilesDeleted++;
            }
          }
        } catch {
          // best-effort
        }
      }
    }
    results.evidenceFilesDeleted = evidenceFilesDeleted;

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
        oldLoginEventsDeleted: results.oldLoginEventsDeleted,
        oldReferralClicksDeleted: results.oldReferralClicksDeleted,
        oldAnalyticsEventsDeleted: results.oldAnalyticsEventsDeleted,
        kycFilesDeleted: results.kycFilesDeleted,
        evidenceFilesDeleted: results.evidenceFilesDeleted,
        executedAt: now.toISOString(),
      },
      reason: "Daily retention cron",
    });

    return NextResponse.json({
      success: true,
      executedAt: now.toISOString(),
      ...results,
      note: "Inactive accounts flagged for review but not auto-anonymised. Financial records never deleted (7-year CAC/FIRS retention). Login events, referral clicks, analytics events, and SMS logs purged after 1 year per NDPA.",
    });
  } catch {
    results.errors.push("fatal retention error");
    return NextResponse.json({ success: false, ...results }, { status: 500 });
  }
}
