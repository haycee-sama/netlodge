import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { listBanks } from "@/lib/paystack/server";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(profileId + ":student:refund-banks", "read");
    if (limited) return limited;
    const result = await listBanks();
    if (result.error || !result.data) return fail("service_unavailable", "Bank directory is temporarily unavailable");
    return ok(result.data.filter(bank => bank.active).map(bank => ({ name: bank.name, code: bank.code, longname: bank.longname })));
  });
}
