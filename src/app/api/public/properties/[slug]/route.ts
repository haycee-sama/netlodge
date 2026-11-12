/**
 * GET /api/public/properties/[slug] — public property detail.
 * ===========================================================================
 * Returns a single published property by slug. RLS hides unpublished/suspended/
 * rejected/draft/unpublished/archived properties from anonymous readers —
 * those cases surface as 404 here (concealed, same response as "not found").
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { getPublicPropertyBySlug } from "@/lib/public/property-queries";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return withErrorHandling(async () => {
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
