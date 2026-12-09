import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(100).refine(
    (value) => ![",", "(", ")", "%", "*", String.fromCharCode(92), '"'].some((character) => value.includes(character)),
    "Search contains unsupported characters",
  ).optional(),
  account_status: z.enum(["pending_verification", "active", "suspended", "deactivated", "banned"]).optional(),
}).strict();

/** GET /api/v1/admin/users — list users (admin only). */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.users.read_all");
    const rl = await enforceRateLimit(`${profileId}:admin:users:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid user filters", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("profiles")
      .select("id, email, first_name, last_name, account_status, email_verified_at, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.account_status) query = query.eq("account_status", parsed.data.account_status);
    if (parsed.data.search) {
      const search = parsed.data.search;
      query = query.or(`email.ilike.%${search}%,first_name.ilike.%${search}%,last_name.ilike.%${search}%`);
    }
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load users");
    return ok(data ?? [], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } });
  });
}
