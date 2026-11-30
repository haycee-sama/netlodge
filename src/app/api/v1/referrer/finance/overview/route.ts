/** GET /api/v1/referrer/finance/overview — referrer earnings overview. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:referrer:finance:overview`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("get_user_balance", {
      p_user_id: profileId, p_party_type: "referrer",
    });
    // M-S3: a DB/RPC error must NOT be reported as a zero balance. A referrer
    // who sees {gross_allocated_kobo:0, available_kobo:0} on a failed lookup
    // could act on a false "no earnings" signal. Fail with a stable code.
    if (error) {
      console.error("[referrer/finance/overview] get_user_balance failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Balance unavailable");
    }
    const row = Array.isArray(data) ? data[0] : data;
    return ok({
      gross_allocated_kobo: Number(row?.gross_allocated_kobo ?? 0),
      pending_payout_kobo: Number(row?.pending_payout_kobo ?? 0),
      approved_payout_kobo: Number(row?.approved_payout_kobo ?? 0),
      paid_kobo: Number(row?.paid_kobo ?? 0),
      available_kobo: Number(row?.available_kobo ?? 0),
    });
  });
}
