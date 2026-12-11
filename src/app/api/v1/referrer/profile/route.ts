/**
 * GET /api/v1/referrer/profile — returns the authenticated user's referral
 * code, shareable link, referral history, and commission overview.
 *
 * Phase 6 implementation. Combines data from:
 *   - referral_codes table (the user's code)
 *   - referrals table (who they referred + status)
 *   - get_user_balance RPC (commission totals)
 *
 * If no referral_code exists for the user, one is auto-created (format:
 * NL- + first 8 chars of profile_id uppercased). The referral_codes RLS
 * policy `referral_codes_insert_self` allows users to insert their own row.
 *
 * The referral link format is: ${NEXT_PUBLIC_SITE_URL}/register?ref=${code}
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:referrer:profile`, "read");
    if (rl) return rl;
    const supabase = await createTypedClient();

    // 1. Get or create referral code
    let { data: codeRow, error: codeLookupError } = await supabase
      .from("referral_codes")
      .select("id, code, created_at")
      .eq("user_id", profileId)
      .maybeSingle();

    if (codeLookupError) return fail("internal_error", "Could not load referral code");
    if (!codeRow) {
      // Auto-create: NL- + first 8 chars of profileId uppercased
      const code = "NL-" + profileId.replace(/-/g, "").substring(0, 8).toUpperCase();
      const { data: newCode, error: codeErr } = await supabase
        .from("referral_codes")
        .insert({ user_id: profileId, code })
        .select("id, code, created_at")
        .single();
      if (codeErr) {
        // A concurrent request may have created the unique user code first.
        // Re-read under the same authenticated RLS context; never bypass RLS
        // with a service-role fallback for a user-owned referral code.
        if (codeErr.code === "23505") {
          const { data: concurrentCode, error: concurrentReadError } = await supabase
            .from("referral_codes")
            .select("id, code, created_at")
            .eq("user_id", profileId)
            .maybeSingle();
          if (concurrentReadError || !concurrentCode) {
            return fail("internal_error", "Could not create referral code");
          }
          codeRow = concurrentCode;
        } else {
          console.error("[referrer/profile] referral code insert failed", { code: codeErr.code, message: codeErr.message });
          return fail("internal_error", "Could not create referral code");
        }
      } else {
        codeRow = newCode;
      }
    }

    const referralCode = codeRow!.code;
    // Always return a complete, absolute URL. Prefer the canonical configured
    // site origin; fall back to this same-origin request for preview deployments
    // and environments where NEXT_PUBLIC_SITE_URL has not been configured.
    const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim()
      || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
    const requestOrigin = new URL(request.url).origin;
    const siteOrigin = (configuredSiteUrl || requestOrigin).replace(/\\/+$/, "");
    const referralLink = `${siteOrigin}/register?ref=${encodeURIComponent(referralCode)}`;

    // 2. Get referrals (who this user referred)
    const { data: referrals, error: referralsError } = await supabase
      .from("referrals")
      .select(`
        id, status, attribution_source, attributed_at, created_at,
        referred_user_id
      `)
      .eq("referrer_user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (referralsError) return fail("internal_error", "Could not load referral history");

    // 3. Read the one-time first successful booking event for each referral.
    const referralIds = (referrals ?? []).map((r: any) => r.id);
    const firstBookingByReferral = new Map<string, string>();
    if (referralIds.length > 0) {
      const { data: firstEvents, error: firstEventsError } = await supabase
        .from("referral_first_booking_events")
        .select("referral_id, first_successful_at")
        .in("referral_id", referralIds);
      if (firstEventsError) return fail("internal_error", "Could not load first-booking referral events");
      for (const event of firstEvents ?? []) firstBookingByReferral.set(event.referral_id, event.first_successful_at);
    }

    // 4. Get commission overview via RPC
    let commission = {
      gross_allocated_kobo: 0,
      pending_payout_kobo: 0,
      approved_payout_kobo: 0,
      paid_kobo: 0,
      available_kobo: 0,
    };
    const { data: balData, error: balanceError } = await supabase.rpc("get_user_balance", {
      p_user_id: profileId,
      p_party_type: "referrer",
    });
    if (balanceError) return fail("internal_error", "Could not load referral balance");
    const balRow = Array.isArray(balData) ? balData?.[0] : balData;
    if (balRow) {
      commission = {
        gross_allocated_kobo: Number(balRow.gross_allocated_kobo ?? 0),
        pending_payout_kobo: Number(balRow.pending_payout_kobo ?? 0),
        approved_payout_kobo: Number(balRow.approved_payout_kobo ?? 0),
        paid_kobo: Number(balRow.paid_kobo ?? 0),
        available_kobo: Number(balRow.available_kobo ?? 0),
      };
    }

    // 5. Compute stats
    const allReferrals = referrals ?? [];
    const qualified = allReferrals.filter((r: any) => r.status === "qualified" || r.status === "locked");
    const pending = allReferrals.filter((r: any) => r.status === "pending");

    return ok({
      referralCode,
      referralLink,
      referralCodeId: codeRow!.id,
      stats: {
        total_referrals: allReferrals.length,
        qualified: qualified.length,
        pending: pending.length,
        first_booked: allReferrals.filter((r: any) => firstBookingByReferral.has(r.id)).length,
      },
      commission,
      referrals: allReferrals.map((r: any) => ({
        id: r.id,
        status: r.status,
        attribution_source: r.attribution_source,
        attributed_at: r.attributed_at,
        created_at: r.created_at,
        // Don't expose the referred user's UUID directly — use a masked version
        referred_user_short: r.referred_user_id?.substring(0, 8) ?? null,
        first_booking_at: firstBookingByReferral.get(r.id) ?? null,
      })),
    });
  });
}
