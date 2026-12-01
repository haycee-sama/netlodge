/**
 * GET /api/public/properties — public property listing.
 * ===========================================================================
 * Anonymous discovery. Paginated, filtered, sorted. Only returns properties
 * with status='published' (RLS-enforced).
 *
 * Query params:
 *   q              — search string (name, description, address)
 *   universityId   — filter by university
 *   neighbourhoodId
 *   stateId
 *   cityId
 *   propertyType   — one of: hostel_block, apartment_building, terrace_house,
 *                    detached_house, self_contain_block, shared_house
 *   minPriceKobo   — minimum starting price (integer kobo)
 *   maxPriceKobo   — maximum starting price (integer kobo)
 *   facilities     — comma-separated facility codes
 *   sortBy         — newest | price_asc | price_desc
 *   page           — 1-indexed page (default 1)
 *   pageSize       — items per page (default 20, max 50)
 */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { listPublicProperties } from "@/lib/public/property-queries";
import { randomUUID } from "node:crypto";
import { createRequestLogger } from "@/lib/api/logger";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().max(100).optional(),
  universityId: z.string().uuid().optional(),
  neighbourhoodId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  cityId: z.string().uuid().optional(),
  propertyType: z.enum([
    "hostel_block", "apartment_building", "terrace_house", "detached_house",
    "self_contain_block", "shared_house",
  ]).optional(),
  minPriceKobo: z.coerce.number().int().min(0).optional(),
  maxPriceKobo: z.coerce.number().int().min(0).optional(),
  facilities: z.string().max(500).optional(),
  sortBy: z.enum(["newest", "price_asc", "price_desc"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export function GET(request: Request) {
  // API-3 Batch 1: one correlationId for the (debug) request trace, any error
  // log, and the client error response. Anonymous public route → no profileId.
  const correlationId = randomUUID();
  const logger = createRequestLogger({ correlationId, route: "public/properties" });
  return withErrorHandling(
    async () => {
      // API-1C Batch 1: IP-keyed read rate-limit (anonymous scraping protection).
      // 60/min, fail-open (read tier) — rejects scrapers before any DB work.
      const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:properties:list`, "read");
      if (rl) return rl;

      const url = new URL(request.url);
      const rawParams = Object.fromEntries(url.searchParams.entries());
      const parsed = querySchema.safeParse(rawParams);
      if (!parsed.success) {
        return fail("validation_failed", "Invalid query parameters", {
          correlationId,
          details: parsed.error.issues,
        });
      }

      const facilities = parsed.data.facilities
        ? parsed.data.facilities.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;

      const result = await listPublicProperties({
        q: parsed.data.q,
        universityId: parsed.data.universityId,
        neighbourhoodId: parsed.data.neighbourhoodId,
        stateId: parsed.data.stateId,
        cityId: parsed.data.cityId,
        propertyType: parsed.data.propertyType,
        minPriceKobo: parsed.data.minPriceKobo,
        maxPriceKobo: parsed.data.maxPriceKobo,
        facilities,
        sortBy: parsed.data.sortBy,
        page: parsed.data.page,
        pageSize: parsed.data.pageSize,
      });

      logger.debug("public properties list served", {
        method: "GET",
        status: 200,
        page: parsed.data.page,
        pageSize: parsed.data.pageSize,
        total: result.total,
      });
      return ok(result.items, {
        pagination: {
          page: parsed.data.page,
          perPage: parsed.data.pageSize,
          total: result.total,
        },
      });
    },
    { correlationId },
  );
}
