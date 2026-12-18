import { withErrorHandling, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/**
 * Blanket case rejection is retired for Student, Landlord and Agent KYC.
 * Reviewers must reject the specific document and explain the correction
 * required. The case can proceed after that evidence is replaced.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid case id");
    const { profileId } = await requireAuth();
    const rateLimit = await enforceRateLimit(`${profileId}:verification:retired-case-action`, "mutation");
    if (rateLimit) return rateLimit;
    return fail(
      "conflict",
      "Reject the specific document that has an issue and provide its correction reason. The applicant will only need to replace that document.",
    );
  });
}
