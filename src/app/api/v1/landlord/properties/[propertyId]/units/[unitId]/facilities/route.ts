/**
 * GET   /api/v1/landlord/properties/[propertyId]/units/[unitId]/facilities
 * POST  /api/v1/landlord/properties/[propertyId]/units/[unitId]/facilities
 * DELETE /api/v1/landlord/properties/[propertyId]/units/[unitId]/facilities?facility=wifi
 *
 * Mirrors the property-facilities endpoint pattern.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, noContent, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const facilitySchema = z.object({ facility: z.string().min(1).max(100) }).strict();

export async function GET(_req: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit-facilities:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("unit_facilities")
      .select("facility")
      .eq("unit_id", unitId)
      .order("facility");
    return ok((data ?? []).map(f => f.facility));
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit-facilities:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = facilitySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase
      .from("unit_facilities")
      .insert({ unit_id: unitId, facility: parsed.data.facility })
      .select("facility")
      .single();
    if (error) {
      if (error.code === "23505") return fail("duplicate", "Facility already exists", { status: 409 });
      return fail("internal_error", "Add facility failed");
    }
    return created({ facility: parsed.data.facility });
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit-facilities:delete`, "mutation"); if (rl) return rl;
    const facility = new URL(request.url).searchParams.get("facility");
    if (!facility) return fail("invalid_request", "Missing 'facility' query parameter");
    const supabase = await createTypedClient();
    const { error, count } = await supabase
      .from("unit_facilities")
      .delete({ count: "exact" })
      .eq("unit_id", unitId)
      .eq("facility", facility);
    if (error) return fail("internal_error", "Delete facility failed");
    if (count === 0) return fail("not_found", "Facility not found");
    return noContent();
  });
}
