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
 *   ?limit=20       — max 50
 *
 * RLS: notifications_select_self (user_id = self_profile_id()).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.notifications.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:notifications:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const filter = url.searchParams.get("filter");
    const page = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(Math.max(1, parseInt(url.searchParams.get("per_page") ?? "20", 10) || 20), 50);
    const offset = (page - 1) * limit;

    const supabase = await createTypedClient();
    let query = supabase
      .from("notifications")
      .select("id, type, title, body, data, read_at, created_at", { count: "exact" })
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (filter === "unread") {
      query = query.is("read_at", null);
    }

    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load notifications");

    const { count: unreadCount, error: unreadError } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", profileId)
      .is("read_at", null);
    if (unreadError) return fail("internal_error", "Could not load notification counts");
    const total = count || 0;
    const returned = data ? data.length : 0;
    return ok(data || [], {
      pagination: { page, perPage: limit, total, hasMore: offset + returned < total },
      unread_count: unreadCount || 0,
    });
  });
}
