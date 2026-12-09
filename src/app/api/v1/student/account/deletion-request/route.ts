/** POST /api/v1/student/account/deletion-request — request account deletion.
 * GET — inspect the caller's latest request.
 * DELETE — cancel the caller's pending request.
 *
 * This is a user-scoped workflow. It deliberately uses the session client,
 * never service_role, so the RPC derives identity from auth.uid().
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:account:deletion:request`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Reason must be 10 to 1000 characters", { details: parsed.error.issues });

    const supabase: any = await createTypedClient();
    const { data: requestId, error } = await supabase.rpc("request_account_deletion", {
      p_reason: parsed.data.reason,
    });
    if (error) {
      if (error.code === "23505" || /already pending/i.test(error.message || "")) {
        return fail("conflict", "A deletion request is already pending");
      }
      if (error.code === "42501") return fail("unauthorized", "An active account is required");
      if (error.code === "22023") return fail("validation_failed", "Invalid deletion reason");
      return fail("internal_error", "Could not submit deletion request");
    }

    const { data: deletionRequest, error: readError } = await supabase
      .from("account_deletion_requests")
      .select("id, scheduled_deletion_at, status, requested_at")
      .eq("id", requestId)
      .maybeSingle();
    if (readError || !deletionRequest) {
      return fail("internal_error", "Request was submitted but its confirmation could not be loaded");
    }

    return ok({
      request_id: deletionRequest.id,
      scheduled_deletion_at: deletionRequest.scheduled_deletion_at,
      status: deletionRequest.status,
      requested_at: deletionRequest.requested_at,
      requires_review: true,
    });
  });
}

export async function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:account:deletion:read`, "read");
    if (rl) return rl;

    const supabase: any = await createTypedClient();
    const { data, error } = await supabase
      .from("account_deletion_requests")
      .select("id, reason, status, scheduled_deletion_at, requested_at, reviewed_at, cancelled_at, created_at")
      .eq("user_id", profileId)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return fail("internal_error", "Could not load deletion request");
    return ok(data ?? null);
  });
}

export async function DELETE() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:account:deletion:cancel`, "mutation");
    if (rl) return rl;

    const supabase: any = await createTypedClient();
    const { data: requestId, error } = await supabase.rpc("cancel_account_deletion", {
      p_cancelled_reason: "Cancelled by account owner",
    });
    if (error) {
      if (error.code === "P0002" || /no pending/i.test(error.message || "")) {
        return fail("not_found", "No pending deletion request");
      }
      if (error.code === "42501") return fail("unauthorized", "An active account is required");
      return fail("internal_error", "Could not cancel deletion request");
    }
    return ok({ cancelled: true, request_id: requestId });
  });
}
