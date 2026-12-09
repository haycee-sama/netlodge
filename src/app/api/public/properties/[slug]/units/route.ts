/**
 * GET /api/public/properties/[slug]/units — public units for a property.
 * ===========================================================================
 * Returns public unit information for the specified PUBLISHED property.
 * If the property does not exist or is not published, returns 404 (concealed).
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

    // RLS hides unpublished properties from anon readers — both "not found"
    // and "not published" surface as 404.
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
