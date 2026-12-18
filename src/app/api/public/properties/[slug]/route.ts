/**
 * GET /api/public/properties/[slug] — public property detail.
 * ===========================================================================
 * Returns a single approved, published property by slug. RLS hides unverified,
 * unpublished/suspended/rejected/draft/archived properties from public readers —
 * those cases surface as 404 here (concealed, same response as "not found").
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";
import { getPublicPropertyBySlug } from "@/lib/public/property-queries";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return withErrorHandling(async () => {
    const rateLimit = await enforceRateLimit(`public:${getClientIp(request)}:properties:detail`, "read", { failClosed: true });
    if (rateLimit) return rateLimit;
    const { slug } = await params;
    if (!slug || slug.length > 200) {
      return fail("invalid_uuid", "Invalid slug");
    }

    const property = await getPublicPropertyBySlug(slug);
    if (!property) {
      return fail("not_found", "Resource not available");
    }

    return ok(property);
  });
}
