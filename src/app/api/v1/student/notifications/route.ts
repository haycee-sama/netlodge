/**
 * GET /api/v1/student/notifications — list own notifications.
 * ===========================================================================
 * Phase 4: closes the gap identified in the audit — notifications were
 * written by the worker but had no REST read endpoint. The notification
 * bell component queries via the Supabase client directly (PostgREST),
 * but this REST endpoint provides the spec-compliant API surface
 * (blueprint §17.B: GET /api/student/notifications) and fixes the
 * ID-mismatch bug in the bell (which queries user_id = auth.users.id
 * instead of user_id = profiles.id).
 *
 * Supports:
 *   ?filter=unread  — only unread notifications
 *   ?page=1         — 1-based page (default 1)
 *   ?perPage=20     — page size, max 100 (default 20)
 *   ?limit=20       — DEPRECATED alias for perPage (kept for backward compat;
 *                     the bell and older clients pass ?limit=). If both are
 *                     present, perPage wins.
 *
 * L-2 (Batch 6): standardized on page+perPage pagination (was limit-only with
 * no page). RLS: notifications_select_self (user_id = self_profile_id()).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { paginationQuerySchema } from "@/lib/api/validation";
import { randomUUID } from "node:crypto";
import { createRequestLogger } from "@/lib/api/logger";
import { z } from "zod";

export const dynamic = "force-dynamic";

// L-2: standard page+perPage pagination; `limit` is a deprecated alias.
const querySchema = z
  .object({
    filter: z.enum(["unread"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .merge(paginationQuerySchema);

export async function GET(request: Request) {
  // API-3 Batch 1: one correlationId shared between the (debug) request trace,
  // any error log, and the client error response.
  const correlationId = randomUUID();
  const logger = createRequestLogger({ correlationId, route: "student/notifications" });
  return withErrorHandling(
    async () => {
      const { profileId } = await requirePermission("student.notifications.read_own");
      const rl = await enforceRateLimit(`${profileId}:student:notifications:list`, "read"); if (rl) return rl;
      const url = new URL(request.url);
      const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
      if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { correlationId, details: parsed.error.issues });
      const q = parsed.data;
      // `limit` (deprecated) and `per_page` (legacy) both alias perPage;
      // explicit perPage wins over the default, alias wins over default.
      const perPage = q.limit ?? q.per_page ?? q.perPage;
      const page = q.page;

      const supabase = await createTypedClient();
      const from = (page - 1) * perPage;
      let query = supabase
        .from("notifications")
        .select("id, type, title, body, data, read_at, created_at", { count: "exact" })
        .eq("user_id", profileId)
        .order("created_at", { ascending: false })
        .range(from, from + perPage - 1);

      if (q.filter === "unread") {
        query = query.is("read_at", null);
      }

      const { data, count, error } = await query;
      // M-S3: distinguish a genuinely empty result from a failed query. A DB
      // error must NOT be reported as an empty success (false "no notifications").
      if (error) {
        // API-3 Batch 1: structured log via the shared logger. The err object
        // is serialized safely (opaque SQLSTATE code only; no raw message).
        logger.error("notifications list query failed", { err: error, profileId });
        return fail("internal_error", "Lookup failed", { correlationId });
      }

      const unreadCount = (data ?? []).filter((n: any) => n.read_at === null).length;

      return ok(data ?? [], {
        pagination: { page: page, perPage, total: count ?? 0 },
        unread_count: unreadCount,
      });
    },
    { correlationId },
  );
}
