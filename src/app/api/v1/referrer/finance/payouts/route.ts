/**
 * GET /api/v1/referrer/finance/payouts — list own referrer payout requests.
 * POST /api/v1/referrer/finance/payouts — request a referrer payout.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:referrer:payouts:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase .from("payout_requests").select("id, amount_kobo, currency, status, party_type, notes, created_at, reviewed_at, rejection_reason, cancellation_reason")
      .eq("request_user_id", profileId).eq("party_type", "referrer")
      .order("created_at", { ascending: false });
    if (error) return fail("internal_error", "Could not load payout history");
    return ok(data ?? []);
  });
}

const req = z.object({ amount_kobo: z.number().int().positive(), notes: z.string().max(500).optional() }).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.payout.request");
    const rl = await enforceRateLimit(`${profileId}:referrer:payouts:request`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = req.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("request_payout", {
      p_amount_kobo: p.data.amount_kobo, p_party_type: "referrer",
      p_bank_account_ref: undefined, p_notes: p.data.notes ?? undefined,
    });
    if (error) {
      const m = error.message || "";
      if (/exceeds available balance/i.test(m)) return fail("conflict", "Payout exceeds available balance");
      if (/missing permission/i.test(m)) return fail("missing_permission", m);
      return fail("internal_error", "Payout request failed");
    }
    return ok({ payout_id: data, status: "pending" });
  });
}
