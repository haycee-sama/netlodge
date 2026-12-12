/** Authenticated, role-independent notification inbox. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(`${profileId}:notifications:list`, "read");
    if (limited) return limited;

    const url = new URL(request.url);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const perPage = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get("per_page") ?? "20", 10) || 20));
    const unreadOnly = url.searchParams.get("filter") === "unread";
    const offset = (page - 1) * perPage;
    const db = await createTypedClient();

    let query = db.from("notifications")
      .select("id, type, title, body, data, read_at, created_at", { count: "exact" })
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .range(offset, offset + perPage - 1);
    if (unreadOnly) query = query.is("read_at", null);

    const [{ data, count, error }, unread] = await Promise.all([
      query,
      db.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", profileId).is("read_at", null),
    ]);
    if (error || unread.error) return fail("internal_error", "Could not load notifications.");
    const total = count ?? 0;
    return ok(data ?? [], {
      pagination: { page, perPage, total, hasMore: offset + (data?.length ?? 0) < total },
      unread_count: unread.count ?? 0,
    });
  });
}
