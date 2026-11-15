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
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:referrer:profile`, "read");
    if (rl) return rl;
    const supabase = await createTypedClient();

    // 1. Get or create referral code
    let { data: codeRow } = await supabase
      .from("referral_codes")
      .select("id, code, created_at")
      .eq("user_id", profileId)
      .maybeSingle();

    if (!codeRow) {
      // Auto-create: NL- + first 8 chars of profileId uppercased
      const code = "NL-" + profileId.replace(/-/g, "").substring(0, 8).toUpperCase();
      const { data: newCode, error: codeErr } = await supabase
        .from("referral_codes")
        .insert({ user_id: profileId, code })
        .select("id, code, created_at")
        .single();
      if (codeErr) {
        // Fallback: use service client (in case RLS blocks insert)
        const svc = serviceClient();
        const { data: svcCode, error: svcErr } = await svc
          .from("referral_codes")
          .upsert({ user_id: profileId, code }, { onConflict: "user_id" })
          .select("id, code, created_at")
          .single();
        if (svcErr) return fail("internal_error", "Could not create referral code");
        codeRow = svcCode;
      } else {
        codeRow = newCode;
      }
    }

    const referralCode = codeRow!.code;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
    const referralLink = `${siteUrl}/register?ref=${referralCode}`;

    // 2. Get referrals (who this user referred)
    const { data: referrals } = await supabase
      .from("referrals")
      .select(`
        id, status, attribution_source, attributed_at, created_at,
        referred_user_id
      `)
      .eq("referrer_user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(50);

    // 3. Get commission overview via RPC
    let commission = {
      gross_allocated_kobo: 0,
      pending_payout_kobo: 0,
      approved_payout_kobo: 0,
      paid_kobo: 0,
      available_kobo: 0,
    };
    const { data: balData } = await supabase.rpc("get_user_balance", {
      p_user_id: profileId,
      p_party_type: "referrer",
    });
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

    // 4. Compute stats
    const allReferrals = referrals ?? [];
    const qualified = allReferrals.filter((r: any) => r.status === "qualified");
    const pending = allReferrals.filter((r: any) => r.status === "pending");

    // 4a. Fetch commission allocations attributed to this referrer, so each
    // referral row can show its earned commission and payout status. The
    // booking_financial_allocations table records the finding_fee_kobo and
    // referrer_attributed flag for every booking payment.
    const { data: allocations } = await supabase
      .from("booking_financial_allocations")
      .select("booking_id, finding_fee_kobo, referrer_attributed, referrer_user_id, created_at")
      .eq("referrer_user_id", profileId)
      .order("created_at", { ascending: false });

    // Build a lookup of total finding_fee attributed to this referrer.
    // (booking_financial_allocations has no direct referral_id FK — we sum
    // all attributed allocations as the referrer's gross commission, and
    // use the count as the "completed/booked" commission-bearing bookings.)
    const attributedAllocations = (allocations ?? []).filter((a: any) => a.referrer_attributed);
    const totalCommissionKobo = attributedAllocations.reduce(
      (sum: number, a: any) => sum + Number(a.finding_fee_kobo ?? 0),
      0,
    );
    const attributedBookingIds = new Set(attributedAllocations.map((a: any) => a.booking_id));

    return ok({
      referralCode,
      referralLink,
      referralCodeId: codeRow!.id,
      stats: {
        total_referrals: allReferrals.length,
        qualified: qualified.length,
        pending: pending.length,
      },
      commission,
      commission_per_referral: totalCommissionKobo,
      attributed_bookings_count: attributedBookingIds.size,
      referrals: allReferrals.map((r: any) => ({
        id: r.id,
        status: r.status,
        attribution_source: r.attribution_source,
        attributed_at: r.attributed_at,
        created_at: r.created_at,
        // Don't expose the referred user's UUID directly — use a masked version
        referred_user_short: r.referred_user_id?.substring(0, 8) ?? null,
      })),
    });
  });
}
