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
    const { data, error } = await supabase.from("financial_ledger_entries").select("*")
      .eq("actor_user_id", profileId).order("created_at", { ascending: false }).limit(50);
    // M-S4: previously `error` was discarded and `ok(data ?? [])` returned an
    // empty array on failure. A failed ledger read must surface as an error,
    // not a silent empty list.
    if (error) {
      console.error("[referrer/finance/ledger] query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? []);
  });
}
