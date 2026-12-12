import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { resolveBankAccount } from "@/lib/paystack/server";
import { z } from "zod";

export const dynamic = "force-dynamic";
const schema = z.object({ account_number: z.string().regex(/^\d{10}$/), bank_code: z.string().regex(/^\d{2,6}$/) }).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.refunds.read_own");
    const limited = await enforceRateLimit(profileId + ":student:refund-account-resolve", "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Enter a valid 10-digit account number and bank");
    const result = await resolveBankAccount({ accountNumber: parsed.data.account_number, bankCode: parsed.data.bank_code });
    if (result.error || !result.data) return fail("validation_failed", "Paystack could not verify this bank account");
    return ok({ account_name: result.data.accountName, account_number_last4: result.data.accountNumber.slice(-4) });
  });
}
