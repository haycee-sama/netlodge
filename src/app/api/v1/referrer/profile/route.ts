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
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    // L-5: requireAccountActive() instead of the weaker requireAuth(). It calls
    // requireAuth() internally and additionally enforces account_status =
    // 'active' (suspended/disabled accounts cannot act on their referrer
    // profile). No referrer.profile.* permission exists in the migrations, so
    // this is the strongest applicable gate; RLS still scopes referral_codes/
    // referrals to user_id = self.
    const { profileId } = await requireAccountActive();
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
      // Auto-create: NL- + first 8 chars of profileId uppercased.
      // API-1C Batch 2: the referral_codes_insert_self RLS policy
      // (WITH CHECK user_id = self_profile_id()) allows this self-insert on
      // the typed client; the earlier service-role fallback was unnecessary
      // and silently bypassed RLS on insert failure. Surface the error now.
      const code = "NL-" + profileId.replace(/-/g, "").substring(0, 8).toUpperCase();
      const { data: newCode, error: codeErr } = await supabase
        .from("referral_codes")
        .insert({ user_id: profileId, code })
        .select("id, code, created_at")
        .single();
      if (codeErr) {
        // 23505 = unique violation → another request raced to create it; re-read.
        if (codeErr.code === "23505") {
          const { data: raceRow } = await supabase
            .from("referral_codes")
            .select("id, code, created_at")
            .eq("user_id", profileId)
            .maybeSingle();
          if (raceRow) { codeRow = raceRow; }
          else return fail("internal_error", "Could not create referral code");
        } else {
          return fail("internal_error", "Could not create referral code");
        }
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
