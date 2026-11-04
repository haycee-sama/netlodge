import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { uploadToCloudinary } from "@/lib/cloudinary/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/uploads/room-media
 *
 * Uploads a video or 360 panorama for a rentable unit. Stored in Cloudinary
 * under the netlodge/rooms/{unitId}/ folder. A unit_images row is inserted
 * with the appropriate media_type, video_url/panorama_url.
 *
 * Body (multipart/form-data):
 *   - file: the video/panorama file (max 50MB for video, 20MB for panorama)
 *   - unitId: the rentable unit UUID
 *   - mediaType: "video" | "panorama"
 *   - altText: optional description
 *   - posterUrl: optional poster image URL (for video)
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "upload", { capacity: 3, refillPerSecond: 0.1, failClosed: true });
  if (sec) return sec;

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const unitId = formData.get("unitId") as string | null;
    const mediaType = formData.get("mediaType") as string | null;
    const altText = (formData.get("altText") as string | null) ?? "";
    const posterUrl = (formData.get("posterUrl") as string | null) ?? null;

    if (!file || !unitId || !mediaType) {
      return NextResponse.json({ error: "file, unitId, and mediaType are required" }, { status: 400 });
    }

    if (!["video", "panorama"].includes(mediaType)) {
      return NextResponse.json({ error: "mediaType must be 'video' or 'panorama'" }, { status: 400 });
    }

    // Size limits
    const maxBytes = mediaType === "video" ? 50 * 1024 * 1024 : 20 * 1024 * 1024;
    if (file.size > maxBytes) {
      return NextResponse.json({
        error: `File too large. Max ${mediaType === "video" ? "50MB" : "20MB"} for ${mediaType}.`,
      }, { status: 413 });
    }

    // Verify the user owns the property that contains this unit
    const { data: unit } = await supabase
      .from("rentable_units")
      .select("id, property_id, properties(landlord_id)")
      .eq("id", unitId)
      .single();

    if (!unit || (unit as any).properties?.landlord_id !== user.id) {
      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const isAdmin = (roles ?? []).some((r: any) => r.role === "super_admin");
      if (!isAdmin) {
        return NextResponse.json({ error: "Not authorized to upload media for this unit" }, { status: 403 });
      }
    }

    // Upload to Cloudinary (room-photos bucket → netlodge/rooms/{unitId}/ folder)
    const buffer = await file.arrayBuffer();
    const uploadResult = await uploadToCloudinary(
      "room-photos",
      {
        name: file.name,
        size: file.size,
        type: file.type || (mediaType === "video" ? "video/mp4" : "image/jpeg"),
        buffer,
      },
      unitId, // contextId → folder path includes the unitId
      user.id,
    );

    if (uploadResult.error || !uploadResult.data) {
      console.error("[uploads/room-media] Cloudinary error:", uploadResult.error);
      return NextResponse.json({ error: uploadResult.error ?? "Failed to upload file" }, { status: 500 });
    }

    const mediaUrl = uploadResult.data.secureUrl;
    const storagePath = uploadResult.data.publicId;

    // Insert unit_images row with media_type
    const insertData: Record<string, unknown> = {
      unit_id: unitId,
      storage_path: storagePath,
      public_url: posterUrl ?? (mediaType === "panorama" ? mediaUrl : null),
      alt_text: altText || `${mediaType} for unit`,
      position: 999, // appended to end
      media_type: mediaType,
    };

    if (mediaType === "video") {
      insertData.video_url = mediaUrl;
      if (posterUrl) insertData.public_url = posterUrl;
    } else {
      insertData.panorama_url = mediaUrl;
    }

    const { data: inserted, error: insertError } = await supabase
      .from("unit_images")
      .insert(insertData)
      .select("id, media_type, video_url, panorama_url, public_url")
      .single();

    if (insertError) {
      console.error("[uploads/room-media] Insert error:", insertError.message);
      return NextResponse.json({ error: "Failed to create media record" }, { status: 500 });
    }

    return NextResponse.json({ success: true, media: inserted });
  } catch (err) {
    console.error("[uploads/room-media] Error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
