import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, noContent, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const facilitySchema = z.object({ facility: z.string().min(1).max(100) }).strict();

/** GET /api/v1/landlord/properties/[propertyId]/facilities — list property facilities. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:facilities:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("property_facilities")
      .select("facility")
      .eq("property_id", propertyId)
      .order("facility");
    return ok((data ?? []).map((f) => f.facility));
  });
}

/** POST /api/v1/landlord/properties/[propertyId]/facilities — add a facility. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:facilities:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = facilitySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase
      .from("property_facilities")
      .insert({ property_id: propertyId, facility: parsed.data.facility })
      .select("facility")
      .single();
    if (error) {
      if (error.code === "23505") return fail("duplicate", "Facility already exists", { status: 409 });
      return fail("internal_error", "Add facility failed");
    }
    return created({ facility: parsed.data.facility });
  });
}

/** DELETE /api/v1/landlord/properties/[propertyId]/facilities?facility=wifi — remove a facility. */
export async function DELETE(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:facilities:delete`, "mutation"); if (rl) return rl;
    const facility = new URL(request.url).searchParams.get("facility");
    if (!facility) return fail("invalid_request", "Missing 'facility' query parameter");
    const supabase = await createTypedClient();
    const { error, count } = await supabase
      .from("property_facilities")
      .delete({ count: "exact" })
      .eq("property_id", propertyId)
      .eq("facility", facility);
    if (error) return fail("internal_error", "Delete facility failed");
    if (count === 0) return fail("not_found", "Facility not found");
    return noContent();
  });
}
