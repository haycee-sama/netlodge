/**
 * GET /api/v1/landlord/finance/payouts — list own payout requests.
 * POST /api/v1/landlord/finance/payouts — request a payout.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:payouts:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data, error } = await supabase.from("payout_requests").select("id,amount_kobo,currency,status,party_type,bank_account_ref,notes,created_at,reviewed_at,rejection_reason,cancellation_reason,transfer_status,transfer_error,executed_at")
      .eq("request_user_id", profileId).eq("party_type", "landlord")
      .order("created_at", { ascending: false });
    if (error) return fail("internal_error", "Could not load payout history");
    // No matching rows is a successful empty history, not a service failure.
    return ok(data ?? []);
  });
}

const req = z.object({ amount_kobo: z.number().int().positive(), bank_account_ref: z.string().uuid(), notes: z.string().max(500).optional() }).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.finance.payout.request");
    const rl = await enforceRateLimit(`${profileId}:landlord:payouts:request`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = req.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });
    const supabase = await createTypedClient();
    const { data: bankAccount, error: bankAccountError } = await supabase.from("bank_accounts")
      .select("id").eq("id", p.data.bank_account_ref).eq("user_id", profileId)
      .eq("is_verified", true).maybeSingle();
    if (bankAccountError || !bankAccount) {
      return fail("validation_failed", "Choose a verified bank account saved to your NetLodge profile.");
    }

    // D-10: Verification gate — payouts must be enabled (verification approved)
    // before a landlord can request a payout.
    const { data: lp } = await supabase
      .from("landlord_profiles")
      .select("payouts_enabled, verification_status")
      .eq("user_id", profileId)
      .maybeSingle();
    if (!lp?.payouts_enabled) {
      return fail("unauthorized", `Payouts are not enabled for your account. Your verification status is '${lp?.verification_status ?? "not_submitted"}'. Complete verification to enable payouts.`);
    }

    const { data, error } = await supabase.rpc("request_payout", {
      p_amount_kobo: p.data.amount_kobo, p_party_type: "landlord",
      p_bank_account_ref: bankAccount.id, p_notes: p.data.notes ?? undefined,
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
