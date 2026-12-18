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
    const { data, error } = await supabase.rpc("set_property_homepage_promotion", {
      p_property_id: parsedId.data,
      p_enabled: parsed.data.enabled,
      p_starts_at: parsed.data.enabled ? parsed.data.startsAt : null,
      p_ends_at: parsed.data.enabled ? parsed.data.endsAt : null,
      p_priority: 100,
    });

    if (error) {
      if (error.code === "42501") return fail("missing_permission", "You cannot manage premium placements");
      if (error.code === "P0002") return fail("not_found", "Property not found");
      if (error.code === "23514") return fail("conflict", "Only published, approved properties can receive premium placement");
      if (error.code === "22023") return fail("validation_failed", "Invalid premium placement schedule");
      return fail("internal_error", "Could not update premium placement");
    }

    return ok({ propertyId: parsedId.data, enabled: parsed.data.enabled, promotionId: data });
  });
}
