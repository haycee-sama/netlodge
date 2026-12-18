/**
 * GET /api/v1/landlord/referrals — the landlord's referral code, referred
 * students, and commission history.
 *
 * Returns:
 *  - referral_code: the landlord's unique code (from referral_codes table)
 *  - referred_users: list of users attributed to this landlord
 *  - stats: counts (total referred, qualified, pending)
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:referrals:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Fetch or create the landlord's referral code
    let { data: codeRow } = await supabase
      .from("referral_codes")
      .select("id, code, created_at")
      .eq("user_id", profileId)
      .maybeSingle();

    if (!codeRow) {
      // Generate a referral code from the profile ID hash
      const code = `NL-${profileId.slice(0, 8).toUpperCase()}`;
      const { data: created } = await supabase
        .from("referral_codes")
        .insert({ user_id: profileId, code })
        .select("id, code, created_at")
        .single();
      codeRow = created;
    }

    // Fetch referred users attributed to this landlord
    const { data: referrals } = await supabase
      .from("referrals")
      .select(`
        id, status, attribution_source, attributed_at, created_at,
        referred_user:profiles!referrals_referred_user_id_fkey ( first_name, last_name, email, created_at )
      `)
      .eq("referrer_user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(50);

    const all = referrals ?? [];
    const referralIds = all.map(r => r.id);
    const firstBookingByReferral = new Map<string, string>();
    if (referralIds.length > 0) {
      const { data: events } = await supabase.from("referral_first_booking_events")
        .select("referral_id, first_successful_at").in("referral_id", referralIds);
      for (const event of events ?? []) firstBookingByReferral.set(event.referral_id, event.first_successful_at);
    }
    const stats = {
      total: all.length,
      qualified: all.filter(r => r.status === "qualified" || r.status === "locked").length,
      pending: all.filter(r => r.status === "pending").length,
      disqualified: all.filter(r => r.status === "disqualified").length,
    };

    return ok({
      referral_code: codeRow?.code ?? null,
      referral_code_id: codeRow?.id ?? null,
      stats,
      referred_users: all.map(r => ({
        id: r.id,
        status: r.status,
        attributed_at: r.attributed_at,
        created_at: r.created_at,
        name: [r.referred_user?.first_name, r.referred_user?.last_name].filter(Boolean).join(" ") || "Unknown",
        email: r.referred_user?.email ?? null,
        joined_at: r.referred_user?.created_at ?? null,
        first_booking_at: firstBookingByReferral.get(r.id) ?? null,
      })),
    });
  });
}
