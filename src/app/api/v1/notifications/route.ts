/** Authenticated, role-independent notification inbox. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  filter: z.enum(["all", "unread"]).default("all"),
}).strict();

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const limited = await enforceRateLimit(`${profileId}:notifications:list`, "read");
    if (limited) return limited;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid notification filters");
    const { page, per_page: perPage, filter } = parsed.data;
    const unreadOnly = filter === "unread";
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
