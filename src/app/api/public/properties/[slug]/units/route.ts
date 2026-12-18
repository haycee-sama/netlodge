/**
 * GET /api/public/properties/[slug]/units — public units for a property.
 * ===========================================================================
 * Returns public unit information only for a PUBLISHED, APPROVED property.
 * If the property does not exist, is unpublished or is not approved, returns 404 (concealed).
 *
 * Each returned unit belongs to the requested property — never another.
 * Unit status (available / held / occupied / maintenance / off_market) is
 * exposed for accurate availability display.
 *
 * Never exposed:
 *   - tenant identity
 *   - booking records
 *   - internal unit notes
 *   - landlord-only data
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";
import {
  getPublicPropertyBySlug,
  listPublicUnitsForProperty,
} from "@/lib/public/property-queries";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return withErrorHandling(async () => {
    const rateLimit = await enforceRateLimit(`public:${getClientIp(request)}:properties:units`, "read", { failClosed: true });
    if (rateLimit) return rateLimit;
    const { slug } = await params;
    if (!slug || slug.length > 200) {
      return fail("invalid_uuid", "Invalid slug");
    }

    // The shared public lookup requires both published status and approved
    // verification. Unverified properties are concealed as 404.
    const property = await getPublicPropertyBySlug(slug);
    if (!property) {
      return fail("not_found", "Resource not available");
    }

    const units = await listPublicUnitsForProperty(property.id);
    return ok({
      property: {
        id: property.id,
        slug: property.slug,
        name: property.name,
      },
      units,
      total: units.length,
    });
  });
}
