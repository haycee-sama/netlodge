import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, noContent, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { deleteFromCloudinary } from "@/lib/cloudinary/server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  is_cover: z.boolean().optional(),
  display_order: z.number().int().min(0).max(9999).optional(),
}).strict();

async function verifyNestedIds(propertyId: string, unitId: string, imageId: string) {
  const property = uuidSchema.safeParse(propertyId);
  const unit = uuidSchema.safeParse(unitId);
  const image = uuidSchema.safeParse(imageId);
  if (!property.success || !unit.success || !image.success) {
    return fail("invalid_uuid", "Invalid property, unit or image id");
  }

  const supabase = await createTypedClient();
  const { data, error } = await supabase
    .from("units")
    .select("id")
    .eq("id", unit.data)
    .eq("property_id", property.data)
    .maybeSingle();
  if (error) return fail("internal_error", "Could not verify unit");
  if (!data) return fail("not_found", "Resource not available");
  return null;
}

/** PATCH — update unit image metadata (cover/order). */
export async function PATCH(request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string; imageId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId, imageId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const nestedError = await verifyNestedIds(propertyId, unitId, imageId);
    if (nestedError) return nestedError;
    const rl = await enforceRateLimit(`${profileId}:landlord:unit_image:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    if (parsed.data.is_cover === true) {
      await supabase.from("unit_images").update({ is_cover: false }).eq("unit_id", unitId).eq("is_cover", true);
    }
    const { error } = await supabase.from("unit_images").update(parsed.data).eq("id", imageId).eq("unit_id", unitId);
    if (error) return fail("internal_error", "Update failed");
    return ok({ updated: true });
  });
}

/** DELETE — reliable deletion: mark pending → delete Cloudinary → delete DB row. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string; imageId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId, imageId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const nestedError = await verifyNestedIds(propertyId, unitId, imageId);
    if (nestedError) return nestedError;
    const rl = await enforceRateLimit(`${profileId}:landlord:unit_image:delete`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Fetch the image
    const { data: img } = await supabase
      .from("unit_images")
      .select("cloudinary_public_id, is_cover, deletion_status")
      .eq("id", imageId).eq("unit_id", unitId)
      .maybeSingle();
    if (!img) return noContent(); // idempotent: already deleted or not found
    // If already pending deletion, return 204 (idempotent)
    if (img.deletion_status === "pending_deletion") return noContent();
    // Step 1: Mark as pending deletion (durable state)
    const { error: markErr } = await supabase.from("unit_images").update({ deletion_status: "pending_deletion" }).eq("id", imageId).eq("unit_id", unitId);
    if (markErr) return fail("internal_error", "Failed to mark image for deletion");
    // Step 2: Delete the Cloudinary asset
    if (img.cloudinary_public_id) {
      try {
        const { error: cdnErr } = await deleteFromCloudinary(img.cloudinary_public_id, "image");
        if (cdnErr) {
          // Cloudinary deletion failed — leave as pending_deletion (retryable)
          console.warn(`Unit image Cloudinary deletion pending: ${img.cloudinary_public_id} — ${cdnErr}`);
          return noContent(); // 204 — the DB row is marked pending; reconciliation will retry
        }
      } catch {
        // Same — leave as pending_deletion
        return noContent();
      }
    }
    // Step 3: Cloudinary deletion succeeded — delete the DB row
    await supabase.from("unit_images").delete().eq("id", imageId).eq("unit_id", unitId);
    // Step 4: Reassign cover if needed
    if (img.is_cover) {
      const { data: next } = await supabase.from("unit_images").select("id").eq("unit_id", unitId).eq("deletion_status", "active").order("display_order", { ascending: true }).limit(1).maybeSingle();
      if (next) await supabase.from("unit_images").update({ is_cover: true }).eq("id", next.id);
    }
    return noContent();
  });
}
