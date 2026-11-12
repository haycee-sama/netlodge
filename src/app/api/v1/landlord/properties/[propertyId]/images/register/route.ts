import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, created, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { verifyCloudinaryAsset } from "@/lib/cloudinary/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  cloudinary_public_id: z.string().min(1).max(500),
  is_cover: z.boolean().default(false),
}).strict();

/** POST /api/v1/landlord/properties/[propertyId]/images/register — confirm upload.
 *  Verifies the asset exists in Cloudinary via the Admin API, validates the
 *  public_id matches the expected server-generated path, and inserts metadata. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:images:register`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    // Validate the public_id starts with the expected folder for this property
    const expectedFolder = `netlodge/properties/${propertyId}`;
    if (!parsed.data.cloudinary_public_id.startsWith(`${expectedFolder}/`)) {
      return fail("validation_failed", "Cloudinary public_id does not match this property");
    }
    // Verify the asset exists in Cloudinary (Admin API — server-side)
    const { data: asset, error: assetErr } = await verifyCloudinaryAsset(parsed.data.cloudinary_public_id);
    if (assetErr || !asset) {
      return fail("not_found", "Uploaded asset not found in Cloudinary");
    }
    // Check for duplicate registration (same cloudinary_public_id)
    const supabase = await createTypedClient();
    const { data: existing } = await supabase
      .from("property_images")
      .select("id")
      .eq("cloudinary_public_id", parsed.data.cloudinary_public_id)
      .maybeSingle();
    if (existing) return fail("duplicate", "Asset already registered", { status: 409 });
    // If is_cover, unset other covers first
    if (parsed.data.is_cover) {
      await supabase.from("property_images").update({ is_cover: false }).eq("property_id", propertyId).eq("is_cover", true);
    }
    // Insert metadata (RLS: owner/agent can manage property images)
    const { data, error } = await supabase
      .from("property_images")
      .insert({
        property_id: propertyId,
        media_type: "image",
        cloudinary_public_id: asset.public_id,
        cloudinary_asset_id: asset.asset_id,
        format: asset.format,
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
        is_cover: parsed.data.is_cover,
        display_order: 0,
        uploaded_by: profileId,
      })
      .select("id, property_id, cloudinary_public_id, is_cover, display_order, format, width, height, bytes, created_at")
      .single();
    if (error) return fail("internal_error", "Image metadata registration failed");
    // Audit via service-role (trusted)
    const svc = serviceClient();
    await svc.rpc("log_audit_event", {
      p_action: "property.updated",
      p_resource_type: "property_image",
      p_resource_id: data.id,
      p_severity: "info",
      p_actor_user_id: profileId,
    });
    return created(data);
  });
}
