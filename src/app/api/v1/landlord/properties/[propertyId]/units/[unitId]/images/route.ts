import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { generateSignedUploadParams } from "@/lib/cloudinary/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ALLOWED_FORMATS = ["jpg", "png", "webp"];
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_IMAGES_PER_UNIT = 30;

const uploadAuthSchema = z.object({
  content_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  file_size: z.number().int().min(1).max(MAX_FILE_SIZE),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/units/[unitId]/images — list unit images. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit_images:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Verify unit belongs to this property
    const { data: unit } = await supabase.from("units").select("id").eq("id", unitId).eq("property_id", propertyId).maybeSingle();
    if (!unit) return fail("not_found", "Unit not found in this property");
    const { data } = await supabase
      .from("unit_images")
      .select("id, media_type, cloudinary_public_id, is_cover, display_order, format, width, height, bytes, created_at")
      .eq("unit_id", unitId)
      .eq("deletion_status", "active")
      .order("display_order", { ascending: true });
    return ok(data ?? []);
  });
}

/** POST — request upload authorization for a unit image. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit_images:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = uploadAuthSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    // Verify unit belongs to this property
    const { data: unit } = await supabase.from("units").select("id").eq("id", unitId).eq("property_id", propertyId).maybeSingle();
    if (!unit) return fail("not_found", "Unit not found in this property");
    // Max image count
    const { count } = await supabase.from("unit_images").select("*", { count: "exact", head: true }).eq("unit_id", unitId).eq("deletion_status", "active");
    if ((count ?? 0) >= MAX_IMAGES_PER_UNIT) return fail("conflict", `Maximum ${MAX_IMAGES_PER_UNIT} images per unit`);
    // Generate server-controlled Cloudinary path
    const fileId = randomUUID();
    const folder = `netlodge/units/${unitId}`;
    const publicId = `${folder}/${fileId}`;
    const signedParams = generateSignedUploadParams(folder, publicId, { allowedFormats: ALLOWED_FORMATS });
    return ok({ ...signedParams, instructions: "POST file as multipart/form-data to upload_url with all returned params + file" });
  });
}
