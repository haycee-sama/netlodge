import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { generateSignedUploadParams } from "@/lib/cloudinary/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ALLOWED_FORMATS = ["jpg", "png", "webp"];
const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8 MB
const MAX_IMAGES_PER_PROPERTY = 50;

const uploadAuthSchema = z.object({
  content_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  file_size: z.number().int().min(1).max(MAX_FILE_SIZE),
}).strict();

/** GET /api/v1/landlord/properties/[propertyId]/images — list property images. */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:images:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("property_images")
      .select("id, media_type, storage_path, cloudinary_public_id, is_cover, display_order, format, width, height, bytes, created_at")
      .eq("property_id", propertyId)
      .order("display_order", { ascending: true });
    return ok(data ?? []);
  });
}

/** POST /api/v1/landlord/properties/[propertyId]/images — request upload authorization.
 *  Server validates ownership + file type/size, generates a Cloudinary signed
 *  upload with a server-controlled public_id. Client uploads directly to Cloudinary. */
export async function POST(request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:images:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = uploadAuthSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    // Enforce max image count
    const { count } = await supabase
      .from("property_images")
      .select("*", { count: "exact", head: true })
      .eq("property_id", propertyId);
    if ((count ?? 0) >= MAX_IMAGES_PER_PROPERTY) {
      return fail("conflict", `Maximum ${MAX_IMAGES_PER_PROPERTY} images per property`);
    }
    // Generate server-controlled Cloudinary path: netlodge/properties/{propertyId}/{uuid}
    const fileId = randomUUID();
    const folder = `netlodge/properties/${propertyId}`;
    const publicId = `${folder}/${fileId}`;
    const signedParams = generateSignedUploadParams(folder, publicId, {
      allowedFormats: ALLOWED_FORMATS,
      maxBytes: MAX_FILE_SIZE,
    });
    return ok({
      ...signedParams,
      instructions: "POST file as multipart/form-data to upload_url with api_key, timestamp, public_id, folder, signature, and file fields",
    });
  });
}
