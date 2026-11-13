/** POST /api/v1/student/account/deletion-request — request account deletion.
 *  GET — check if a deletion request is pending.
 *  DELETE — cancel a pending deletion request.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  reason: z.string().min(10).max(1000),
}).strict();

/** POST — request account deletion */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:student:deletion:request`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Reason must be at least 10 characters", { details: parsed.error.issues });

    const svc = serviceClient() as any;
    const { data, error } = await svc.rpc("request_account_deletion", {
      p_reason: parsed.data.reason,
    });
    if (error) {
      const msg = error.message || "";
      if (/already pending/i.test(msg)) return fail("conflict", "A deletion request is already pending");
      return fail("internal_error", "Could not submit deletion request");
    }

    const { data: reqData } = await svc
      .from("account_deletion_requests")
      .select("id, scheduled_deletion_at, status")
      .eq("id", data as string)
      .maybeSingle();

    return ok({
      request_id: data,
      scheduled_deletion_at: reqData?.scheduled_deletion_at ?? null,
      status: reqData?.status ?? "pending",
    });
  });
}

/** GET — check pending deletion request */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const svc = serviceClient() as any;
    const { data } = await svc
      .from("account_deletion_requests")
      .select("id, reason, status, scheduled_deletion_at, created_at")
      .eq("user_id", profileId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return ok(data ?? null);
  });
}

/** DELETE — cancel pending deletion request */
export function DELETE() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:student:deletion:cancel`, "mutation"); if (rl) return rl;
    const svc = serviceClient() as any;
    const { error } = await svc.rpc("cancel_account_deletion", {
      p_cancelled_reason: null,
    });
    if (error) {
      const msg = error.message || "";
      if (/no pending/i.test(msg)) return fail("not_found", "No pending deletion request");
      return fail("internal_error", "Could not cancel deletion request");
    }
    return ok({ cancelled: true });
  });
}
