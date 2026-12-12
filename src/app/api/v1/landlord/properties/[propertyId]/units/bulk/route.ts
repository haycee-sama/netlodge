import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, created, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { notify } from "@/lib/notifications/notify";
import { z } from "zod";

export const dynamic = "force-dynamic";

const unitSchema = z.object({
  name: z.string().trim().min(1).max(200),
  unit_type: z.enum(["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"]),
  capacity: z.number().int().min(1).max(20).default(1),
  rent_kobo: z.number().int().min(1).max(9_000_000_000_000),
  caution_fee_kobo: z.number().int().min(0).max(9_000_000_000_000).default(0),
  legal_fee_kobo: z.number().int().min(0).max(9_000_000_000_000).default(0),
  available_from: z.string().date().nullable().optional(),
}).strict();

const floorSchema = z.object({
  label: z.string().trim().min(1).max(80),
  level: z.number().int().min(-5).max(100),
  description: z.string().max(500).nullable().optional(),
  position: z.number().int().min(0).max(100).optional(),
  units: z.array(unitSchema).min(1).max(100),
}).strict();

const bulkSchema = z.object({
  floors: z.array(floorSchema).min(1).max(20),
}).strict().superRefine((value, ctx) => {
  const total = value.floors.reduce((sum, floor) => sum + floor.units.length, 0);
  if (total > 500) ctx.addIssue({ code: "custom", message: "A bulk upload can contain at most 500 rooms." });
  const levels = value.floors.map(floor => floor.level);
  if (new Set(levels).size !== levels.length) ctx.addIssue({ code: "custom", message: "Floor levels must be unique." });
  const names = value.floors.flatMap(floor => floor.units.map(unit => unit.name.toLocaleLowerCase()));
  if (new Set(names).size !== names.length) ctx.addIssue({ code: "custom", message: "Room names must be unique across this upload." });
});

/** POST /api/v1/landlord/properties/:propertyId/units/bulk — atomically create floors and rooms. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:units:bulk`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bulkSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Check the floor and room details.", {
        details: parsed.error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })),
      });
    }

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("bulk_create_property_inventory", {
      p_property_id: propertyId,
      p_floors: parsed.data.floors,
    });
    if (error) {
      if (error.code === "23505") return fail("conflict", error.message);
      if (error.code === "42501") return fail("missing_permission", "You no longer have permission to add rooms to this property.");
      if (error.code === "22023" || error.code === "22P02") return fail("validation_failed", error.message);
      console.error("[landlord/units/bulk] inventory generation failed", { propertyId, code: error.code, message: error.message });
      return fail("internal_error", "Rooms could not be created. No partial inventory was saved.");
    }
    await notify({
      recipientIds: [profileId],
      type: "property_update",
      title: "Room inventory updated",
      body: "Your floor and room inventory upload was saved successfully.",
      href: `/landlord/properties/${propertyId}/inventory`,
      category: "informational",
      entityType: "property",
      entityId: propertyId,
    });
    return created(data);
  });
}
