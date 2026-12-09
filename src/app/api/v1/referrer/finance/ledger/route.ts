/** GET /api/v1/referrer/finance/ledger — referrer's attributed ledger entries. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:referrer:finance:ledger`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("get_referrer_ledger_entries", {
      p_limit: 50,
    });
    if (error) return fail("internal_error", "Could not load referral ledger");
    return ok(data ?? []);
  });
}
