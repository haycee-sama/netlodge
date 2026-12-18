import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { listBanks } from "@/lib/paystack/server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.refunds.read_own");
    const limited = await enforceRateLimit(profileId + ":student:refund-banks", "read");
    if (limited) return limited;
    const result = await listBanks();
    if (result.error || !result.data) return fail("internal_error", "Bank directory is temporarily unavailable");
    return ok(result.data.filter(bank => bank.active).map(bank => ({ name: bank.name, code: bank.code, longname: bank.longname })));
  });
}
