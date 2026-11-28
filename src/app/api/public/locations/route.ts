/**
 * GET /api/public/locations — public location hierarchy.
 * ===========================================================================
 * Returns states, cities, and/or neighbourhoods based on the requested scope.
 *
 * Query params:
 *   type    — "state" | "city" | "neighbourhood" (omit for all)
 *   stateId — when type=city, filter cities by state
 *   cityId  — when type=neighbourhood, filter neighbourhoods by city
 *
 * The hierarchy is: state → city → neighbourhood. The response is a flat
 * array of nodes with `type` and `parent_id` for client-side tree-building.
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { listPublicLocations } from "@/lib/public/property-queries";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  type: z.enum(["state", "city", "neighbourhood"]).optional(),
  stateId: z.string().uuid().optional(),
  cityId: z.string().uuid().optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous scraping protection).
    const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:locations`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", {
        details: parsed.error.issues,
      });
    }

    const nodes = await listPublicLocations({
      type: parsed.data.type,
      stateId: parsed.data.stateId,
      cityId: parsed.data.cityId,
    });

    return ok(nodes);
  });
}
