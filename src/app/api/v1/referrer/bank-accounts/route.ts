import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { listOwnBankAccounts, verifyAndSaveOwnBankAccount } from "@/lib/finance/bank-account-service";
import { listBanks } from "@/lib/paystack/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.read_own");
    const limited = await enforceRateLimit(`${profileId}:referrer:bank-accounts:list`, "read");
    if (limited) return limited;
    if (new URL(request.url).searchParams.get("directory") === "true") {
      const banks = await listBanks();
      if (banks.error || !banks.data) return fail("internal_error", "Bank directory is temporarily unavailable.");
      return ok(banks.data.filter(bank => bank.active).map(bank => ({
        name: bank.longname || bank.name,
        code: bank.code,
      })));
    }
    const result = await listOwnBankAccounts(profileId);
    if (result.error) return fail("internal_error", result.error);
    return ok(result.data ?? []);
  });
}

const bankAccountSchema = z.object({
  account_number: z.string().regex(/^\d{10}$/, "Enter a 10-digit account number"),
  bank_code: z.string().regex(/^\d{2,6}$/, "Select a valid bank"),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("referrer.finance.payout.request");
    const limited = await enforceRateLimit(`${profileId}:referrer:bank-accounts:verify`, "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    const parsed = bankAccountSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Enter a valid bank account and bank.", { details: parsed.error.issues });
    const result = await verifyAndSaveOwnBankAccount(profileId, parsed.data);
    if (result.error || !result.data) return fail("validation_failed", result.error ?? "Bank account verification failed.");
    return ok(result.data);
  });
}
