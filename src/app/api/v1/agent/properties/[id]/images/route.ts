/**
 * GET  /api/v1/agent/properties/[id]/images — list property images.
 * POST /api/v1/agent/properties/[id]/images — request upload authorization (Cloudinary signed params).
 *   POST requires agent.properties.media.manage_assigned on this property.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment, requireAgentAssignmentPermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { generateSignedUploadParams } from "@/lib/cloudinary/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ALLOWED_FORMATS = ["jpg", "png", "webp"];
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const MAX_IMAGES = 50;

const uploadAuthSchema = z.object({
  content_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  file_size: z.number().int().min(1).max(MAX_FILE_SIZE),
}).strict();

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");
    const propertyId = parsedId.data;
    const { profileId } = await requireAgentAssignmentPermission(propertyId, "agent.properties.media.manage_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:images:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("property_images")
      .select("id, cloudinary_public_id, is_cover, format, width, height, bytes, created_at")
      .eq("property_id", propertyId)
      .order("display_order", { ascending: true });
    return ok(data ?? []);
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");
    const propertyId = parsedId.data;
    const { profileId } = await requireAgentAssignmentPermission(propertyId, "agent.properties.media.manage_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:images:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = uploadAuthSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { count } = await supabase.from("property_images").select("*", { count: "exact", head: true }).eq("property_id", propertyId);
    if ((count ?? 0) >= MAX_IMAGES) return fail("conflict", `Maximum ${MAX_IMAGES} images per property`);
    const fileId = randomUUID();
    const folder = `netlodge/properties/${propertyId}`;
    const publicId = `${folder}/${fileId}`;
    const signedParams = generateSignedUploadParams(folder, publicId, { allowedFormats: ALLOWED_FORMATS, maxBytes: MAX_FILE_SIZE });
    return ok({ ...signedParams, instructions: "POST file as multipart/form-data to upload_url" });
  });
}
