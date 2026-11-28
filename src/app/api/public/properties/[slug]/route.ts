/**
 * GET /api/public/properties/[slug] — public property detail.
 * ===========================================================================
 * Returns a single published property by slug. RLS hides unpublished/suspended/
 * rejected/draft/unpublished/archived properties from anonymous readers —
 * those cases surface as 404 here (concealed, same response as "not found").
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { getPublicPropertyBySlug } from "@/lib/public/property-queries";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return withErrorHandling(async () => {
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous scraping protection).
    const rl = await enforceRateLimit(`ip:${getClientIp(_request)}:public:properties:detail`, "read");
    if (rl) return rl;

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
