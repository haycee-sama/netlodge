import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, noContent, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { deleteFromCloudinary } from "@/lib/cloudinary/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  is_cover: z.boolean().optional(),
  display_order: z.number().int().min(0).max(9999).optional(),
}).strict();

/** PATCH /api/v1/landlord/properties/[propertyId]/images/[imageId] — update metadata. */
export async function PATCH(request: Request, { params }: { params: Promise<{ propertyId: string; imageId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, imageId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:image:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    if (parsed.data.is_cover === true) {
      await supabase.from("property_images").update({ is_cover: false }).eq("property_id", propertyId).eq("is_cover", true);
    }
    const { error } = await supabase
      .from("property_images")
      .update(parsed.data)
      .eq("id", imageId)
      .eq("property_id", propertyId);
    if (error) return fail("internal_error", "Update failed");
    return ok({ updated: true });
  });
}

/** DELETE — reliable deletion: mark pending → delete Cloudinary → delete DB row. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ propertyId: string; imageId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, imageId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:image:delete`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Fetch the image
    const { data: img } = await supabase
      .from("property_images")
      .select("cloudinary_public_id, is_cover, deletion_status")
      .eq("id", imageId).eq("property_id", propertyId)
      .maybeSingle();
    if (!img) return noContent(); // idempotent: already deleted or not found
    // Idempotent: if already pending deletion, return 204
    if (img.deletion_status === "pending_deletion") return noContent();
    // Step 1: Mark as pending deletion (durable state)
    const { error: markErr } = await supabase.from("property_images").update({ deletion_status: "pending_deletion" }).eq("id", imageId).eq("property_id", propertyId);
    if (markErr) return fail("internal_error", "Failed to mark image for deletion");
    // Step 2: Delete the Cloudinary asset
    if (img.cloudinary_public_id) {
      try {
        const { error: cdnErr } = await deleteFromCloudinary(img.cloudinary_public_id, "image");
        if (cdnErr) {
          // Cloudinary deletion failed — leave as pending_deletion (retryable)
          console.warn(`Property image Cloudinary deletion pending: ${img.cloudinary_public_id} — ${cdnErr}`);
          return noContent();
        }
      } catch {
        return noContent();
      }
    }
    // Step 3: Cloudinary deletion succeeded — delete the DB row
    await supabase.from("property_images").delete().eq("id", imageId).eq("property_id", propertyId);
    // Step 4: Reassign cover if needed
    if (img.is_cover) {
      const { data: next } = await supabase.from("property_images").select("id").eq("property_id", propertyId).eq("deletion_status", "active").order("display_order", { ascending: true }).limit(1).maybeSingle();
      if (next) await supabase.from("property_images").update({ is_cover: true }).eq("id", next.id);
    }
    return noContent();
  });
}
