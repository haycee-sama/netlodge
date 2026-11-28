/**
 * GET /api/public/universities — public university listing.
 * ===========================================================================
 * Returns universities (all rows — RLS allows anon to read all universities
 * since the catalogue itself is not sensitive). Includes listing counts
 * (number of published properties per university).
 *
 * Query params:
 *   q        — search string (name, short_name)
 *   page     — default 1
 *   pageSize — default 50, max 100
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { listPublicUniversities } from "@/lib/public/property-queries";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous scraping protection).
    const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:universities`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", {
        details: parsed.error.issues,
      });
    }

    const result = await listPublicUniversities({
      q: parsed.data.q,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    });

    return ok(result.items, {
      pagination: {
        page: parsed.data.page,
        perPage: parsed.data.pageSize,
        total: result.total,
      },
    });
  });
}
