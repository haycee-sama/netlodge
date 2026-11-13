/**
 * POST /api/v1/student/reviews/images/upload-auth
 * ===========================================================================
 * Migration 0070 — Review image upload (Phase 3 partial completion).
 *
 * The previous POST /api/v1/student/reviews only accepted pre-uploaded
 * `image_paths` from the client, with no server-side validation that the
 * asset actually existed or belonged to the caller. This endpoint closes
 * that gap by following the same pattern as the landlord property-images
 * flow:
 *
 *   1. Client calls this endpoint with the intended content_type + file_size.
 *   2. Server authenticates the student, validates the file shape, and
 *      generates a Cloudinary signed-upload payload with a SERVER-CONTROLLED
 *      public_id of the form:
 *          netlodge/review-images/{profileId}/{uuid}
 *      The client cannot override the folder or public_id — the signature
 *      is bound to them.
 *   3. Client uploads the file bytes directly to Cloudinary using the
 *      returned params (saves a round-trip through our server).
 *   4. Client calls POST /api/v1/student/reviews with the resulting
 *      cloudinary_public_id(s). The reviews route verifies each public_id
 *      matches the caller's folder AND that the asset exists via the
 *      Cloudinary Admin API before inserting into review_images.
 *
 * Max 5 images per review (enforced at review submit, not here — this
 * endpoint only authenticates a single upload).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { generateSignedUploadParams } from "@/lib/cloudinary/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ALLOWED_FORMATS = ["jpg", "png", "webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB — matches BUCKET_CONFIG["review-images"]

const uploadAuthSchema = z.object({
  content_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  file_size: z.number().int().min(1).max(MAX_FILE_SIZE),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.reviews.submit");
    const rl = await enforceRateLimit(`${profileId}:student:reviews:image-upload-auth`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = uploadAuthSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });

    // Generate server-controlled Cloudinary path: netlodge/review-images/{profileId}/{uuid}
    // The profileId in the folder is what lets the reviews POST route verify
    // ownership — only the caller's own profileId is accepted there.
    const fileId = randomUUID();
    const folder = `netlodge/review-images/${profileId}`;
    const publicId = `${folder}/${fileId}`;
    const signedParams = generateSignedUploadParams(folder, publicId, {
      allowedFormats: ALLOWED_FORMATS,
      maxBytes: MAX_FILE_SIZE,
      resourceType: "image",
    });
    return ok({
      ...signedParams,
      instructions: "POST file as multipart/form-data to upload_url with api_key, timestamp, public_id, folder, signature, allowed_formats, and file fields. Then send the resulting public_id as cloudinary_public_id in POST /api/v1/student/reviews.",
    });
  });
}
