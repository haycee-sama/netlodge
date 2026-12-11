import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("enabled", [
  z.object({
    enabled: z.literal(true),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
  }).strict().refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    message: "Placement end must be after its start",
    path: ["endsAt"],
  }),
  z.object({ enabled: z.literal(false) }).strict(),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf("admin.properties.manage_all");
    const rateLimit = await enforceRateLimit(`${profileId}:admin:property-premium:update`, "mutation");
    if (rateLimit) return rateLimit;

    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");

    const raw = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return fail("validation_failed", "Invalid premium placement details", {
        details: parsed.error.issues,
      });
    }

    const supabase = await createTypedClient();
    const { data: property, error: readError } = await supabase
      .from("properties")
      .select("id, status, verification_status")
      .eq("id", parsedId.data)
      .maybeSingle();

    if (readError) return fail("internal_error", "Could not load property");
    if (!property) return fail("not_found", "Property not found");

    if (parsed.data.enabled && (
      property.status !== "published" || property.verification_status !== "approved"
    )) {
      return fail("conflict", "Only published, approved properties can receive premium placement");
    }

    const promotionClient = supabase as any;
    if (parsed.data.enabled) {
      const { error: pauseError } = await promotionClient
        .from("property_promotions")
        .update({ status: "paused", updated_at: new Date().toISOString() })
        .eq("property_id", parsedId.data)
        .eq("placement", "homepage_sponsored")
        .eq("status", "active");
      if (pauseError) return fail("internal_error", "Could not replace the current premium placement");

      const { data: promotion, error: insertError } = await promotionClient
        .from("property_promotions")
        .insert({
          property_id: parsedId.data,
          placement: "homepage_sponsored",
          status: "active",
          starts_at: parsed.data.startsAt,
          ends_at: parsed.data.endsAt,
          created_by: profileId,
          approved_by: profileId,
          approved_at: new Date().toISOString(),
        })
        .select("id, property_id, status, starts_at, ends_at")
        .single();
      if (insertError) {
        if (insertError.code === "42501") return fail("missing_permission", "You cannot manage premium placements");
        return fail("internal_error", "Could not activate premium placement");
      }
      return ok({ propertyId: parsedId.data, is_premium: true, premium_placement_starts_at: promotion.starts_at, premium_placement_ends_at: promotion.ends_at });
    }

    const { error: pauseError } = await promotionClient
      .from("property_promotions")
      .update({ status: "paused", updated_at: new Date().toISOString() })
      .eq("property_id", parsedId.data)
      .eq("placement", "homepage_sponsored")
      .eq("status", "active");
    if (pauseError) {
      if (pauseError.code === "42501") return fail("missing_permission", "You cannot manage premium placements");
      return fail("internal_error", "Could not remove premium placement");
    }

    return ok({ propertyId: parsedId.data, is_premium: false, premium_placement_starts_at: null, premium_placement_ends_at: null });
  });
}
