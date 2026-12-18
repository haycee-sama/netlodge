/**
 * POST /api/v1/student/avatar — upload or replace the student's profile photo.
 * ===========================================================================
 * Phase 2 implementation.
 *
 * Accepts multipart/form-data with a single `file` field.
 * Validates file type (jpeg/png/webp) and size (max 5 MB) server-side.
 * Uploads to the `avatars` Supabase Storage bucket at path:
 *   {profileId}/{uuid}.{ext}
 * The path is generated server-side from the authenticated profile id,
 * preventing path traversal and ownership spoofing. The storage RLS policy
 * `avatars_insert_owner` enforces that the path's first folder segment
 * matches `self_profile_id()`.
 *
 * After a successful upload, `profiles.avatar_url` is updated to the
 * object's public URL. If the profile previously had an avatar at a
 * different path, the old object is deleted (best-effort cleanup).
 *
 * Returns: { avatar_url: string }
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { isSupportedAvatarSignature } from "@/lib/security/image-signature";

export const dynamic = "force-dynamic";

const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_SIZE = 2 * 1024 * 1024; // 2 MiB — matches the avatars storage bucket limit
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:avatar:upload`, "mutation");
    if (rl) return rl;

    const formData = await request.formData().catch(() => null);
    if (!formData) return fail("invalid_request", "Expected multipart/form-data");
    const file = formData.get("file");
    if (!(file instanceof File)) return fail("invalid_request", "No file provided");
    if (file.size === 0) return fail("validation_failed", "File is empty");
    if (file.size > MAX_SIZE) return fail("validation_failed", "File exceeds 2 MB limit");
    const mime = file.type;
    if (!ALLOWED_MIME.includes(mime as typeof ALLOWED_MIME[number])) {
      return fail("validation_failed", "Unsupported file type. Accepted: JPEG, PNG, WebP.");
    }
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (!isSupportedAvatarSignature(header, mime)) {
      return fail("validation_failed", "File content does not match its declared image type.");
    }
    const ext = EXT_BY_MIME[mime];

    // Read the existing avatar_url (if any) for cleanup after the new upload.
    const typed = await createTypedClient();
    const { data: profile, error: profileError } = await typed
      .from("profiles")
      .select("avatar_url")
      .eq("id", profileId)
      .maybeSingle();
    if (profileError) return fail("internal_error", "Could not load the current profile image.");
    const previousAvatarUrl = profile?.avatar_url ?? null;

    // Generate a server-controlled storage path.
    const fileId = crypto.randomUUID();
    const storagePath = `${profileId}/${fileId}.${ext}`;

    // The avatar bucket already has owner-folder INSERT/DELETE/UPDATE policies.
    // Use the caller's session so this upload does not need service_role.
    const { error: upErr } = await typed.storage
      .from("avatars")
      .upload(storagePath, file, {
        contentType: mime,
        cacheControl: "3600",
        upsert: false,
      });
    if (upErr) {
      return fail("internal_error", "Upload failed.");
    }

    // Build the public URL.
    const { data: pub } = typed.storage.from("avatars").getPublicUrl(storagePath);
    const publicUrl = pub.publicUrl;

    // Update the profile.
    const { error: updErr } = await typed
      .from("profiles")
      .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
      .eq("id", profileId);
    if (updErr) {
      try { await typed.storage.from("avatars").remove([storagePath]); } catch {}
      return fail("internal_error", "Failed to update profile");
    }

    // Best-effort cleanup of the previous avatar (if it was in our bucket
    // and at a different path). Never throw on cleanup failure.
    if (previousAvatarUrl && previousAvatarUrl !== publicUrl) {
      try {
        const match = previousAvatarUrl.match(/\/object\/public\/avatars\/(.+)$/);
        if (match) {
          const oldPath = match[1];
          if (oldPath.startsWith(`${profileId}/`)) {
            await typed.storage.from("avatars").remove([oldPath]);
          }
        }
      } catch {
        // Orphaned object — can be reconciled later.
      }
    }

    await typed.rpc("log_audit_event", {
      p_action: "user.avatar_update",
      p_resource_type: "profile",
      p_resource_id: profileId,
      p_severity: "info",
      p_actor_user_id: profileId,
    });

    return ok({ avatar_url: publicUrl });
  });
}
