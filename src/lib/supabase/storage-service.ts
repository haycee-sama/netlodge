/**
 * Storage service — file uploads via Cloudinary.
 *
 * Previously used Supabase Storage; migrated to Cloudinary for:
 *  - Automatic format conversion (f_auto → WebP/AVIF)
 *  - Automatic quality compression (q_auto)
 *  - On-the-fly resizing via URL params
 *  - Global CDN delivery
 *  - No Sharp preprocessing needed
 *
 * Buckets (logical — Cloudinary uses folders, not buckets):
 *  - property-images (public read, authenticated upload, 5MB, images)
 *  - room-photos (public read, authenticated upload, 5MB, images)
 *  - verification-evidence (private, uploader+officer read, 10MB, image+PDF)
 *  - ticket-attachments (private, owner+staff read, 10MB, image+PDF+text)
 *
 * All functions:
 *  1. Require an authenticated Supabase session (for identity + authorization).
 *  2. Validate file size + MIME type against the bucket's allowed list.
 *  3. Delegate the actual upload to Cloudinary via src/lib/cloudinary/server.ts.
 *  4. Issue short-lived signed URLs for private buckets.
 *
 * The `path` returned is the Cloudinary public_id (e.g.,
 * "netlodge/properties/{id}/{timestamp}-{file}"). Store this in DB columns
 * named `storage_path`. The `publicUrl` is the Cloudinary CDN URL.
 *
 * Server-only. Never import from a client component.
 */

import { createClient as createServerClient } from "@/lib/supabase/server";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import type { User } from "@supabase/supabase-js";
import {
  uploadToCloudinary,
  generateSignedUrl as cloudinarySignedUrl,
  deleteFromCloudinary,
  BUCKET_CONFIG as CLOUDINARY_BUCKET_CONFIG,
  validateFile as cloudinaryValidateFile,
  type BucketConfig,
} from "@/lib/cloudinary/server";

export interface ServiceResult<T> {
  data: T | null;
  error: string | null;
  status: number;
}

function ok<T>(data: T): ServiceResult<T> { return { data, error: null, status: 200 }; }
function err<T>(error: string, status: number): ServiceResult<T> { return { data: null, error, status }; }

interface SupabaseUserClient {
  auth: {
    getUser(accessToken?: string): Promise<{ data: { user: User | null }; error: unknown }>;
  };
  from(table: string): any;
}

async function createUserClient(request?: Request): Promise<SupabaseUserClient> {
  const authHeader = request?.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Bearer ")) {
    const accessToken = authHeader.slice(7);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
    const client = createSupabaseJsClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    return client as unknown as SupabaseUserClient;
  }
  return (await createServerClient()) as unknown as SupabaseUserClient;
}

async function requireAuth(request?: Request): Promise<{ user: User; supabase: SupabaseUserClient; roles: string[] } | ServiceResult<never>> {
  const supabase = await createUserClient(request);
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return err("Not authenticated", 401);

  // Fetch the user's roles for authorization checks (private bucket access)
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const roles = (roleRows ?? []).map((r: any) => r.role as string);

  return { user, supabase, roles };
}

// Roles allowed to view private bucket evidence.
// verification-evidence: VOs + finance (for disputes) + super_admin
// ticket-attachments: support staff + super_admin
const PRIVATE_BUCKET_ROLES: Record<string, string[]> = {
  "verification-evidence": ["verification_officer", "finance_admin", "super_admin"],
  "ticket-attachments": ["support_staff", "super_admin"],
};

function canAccessPrivateBucket(bucket: string, roles: string[]): boolean {
  const allowed = PRIVATE_BUCKET_ROLES[bucket];
  if (!allowed) return false; // unknown private bucket → deny
  return roles.some(r => allowed.includes(r));
}

// Re-export bucket config for routes that reference it (e.g. signed-url validation).
export const BUCKET_CONFIG: Record<string, BucketConfig> = CLOUDINARY_BUCKET_CONFIG;

export function validateFile(bucket: string, file: { size: number; type: string }): string | null {
  return cloudinaryValidateFile(bucket, file);
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export interface UploadResult {
  /** Cloudinary public_id. Store this in DB as storage_path. */
  path: string;
  /** Cloudinary CDN URL (public buckets). null for private buckets. */
  publicUrl?: string;
  /** Signed URL (private buckets). null for public buckets. */
  signedUrl?: string;
}

export async function uploadFile(
  bucket: string,
  file: { name: string; size: number; type: string; buffer: ArrayBuffer },
  contextId: string | undefined,
  request?: Request,
): Promise<ServiceResult<UploadResult>> {
  const authResult = await requireAuth(request);
  if ("status" in authResult) return authResult;
  const { user } = authResult;

  // Delegate to Cloudinary
  const result = await uploadToCloudinary(bucket, file, contextId, user.id);
  if (result.error) return err(result.error, 500);
  if (!result.data) return err("Upload returned no data", 500);

  const data = result.data;
  const uploadResult: UploadResult = {
    path: data.path, // Cloudinary public_id
  };

  if (BUCKET_CONFIG[bucket]?.publicRead) {
    uploadResult.publicUrl = data.secureUrl;
  } else if (data.signedUrl) {
    uploadResult.signedUrl = data.signedUrl;
  }

  return ok(uploadResult);
}

// ---------------------------------------------------------------------------
// Signed URL generation (for viewing private files)
// ---------------------------------------------------------------------------

export async function getSignedUrl(
  bucket: string,
  path: string,
  expiresIn: number = 3600,
  request?: Request,
): Promise<ServiceResult<{ signedUrl: string }>> {
  const authResult = await requireAuth(request);
  if ("status" in authResult) return authResult;
  const { roles } = authResult;

  const cfg = BUCKET_CONFIG[bucket];
  if (!cfg) return err(`Unknown bucket: ${bucket}`, 400);

  // `path` is the Cloudinary public_id (stored in DB as storage_path).
  // For public buckets, return the CDN URL directly (no signing needed).
  if (cfg.publicRead) {
    // Build the public URL from the public_id
    const cloudinary = (await import("@/lib/cloudinary/server")).cloudinary;
    const url = cloudinary.utils.url(path, {
      resource_type: cfg.resourceType === "raw" ? "raw" : "image",
    });
    return ok({ signedUrl: url });
  }

  // Private bucket — verify the caller has an authorized role.
  // This prevents IDOR: a student can't request signed URLs for
  // another user's verification evidence or ticket attachments.
  if (!canAccessPrivateBucket(bucket, roles)) {
    return err("Forbidden: you do not have permission to view documents from this bucket", 403);
  }

  // Generate a signed URL with expiration
  const resourceType = cfg.resourceType === "raw" ? "raw" : "image";
  const signedUrl = cloudinarySignedUrl(path, resourceType, expiresIn);
  return ok({ signedUrl });
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

export async function deleteFile(
  bucket: string,
  path: string,
  request?: Request,
): Promise<ServiceResult<{ ok: true }>> {
  const authResult = await requireAuth(request);
  if ("status" in authResult) return authResult;

  const cfg = BUCKET_CONFIG[bucket];
  if (!cfg) return err(`Unknown bucket: ${bucket}`, 400);

  const resourceType = cfg.resourceType === "raw" ? "raw" : "image";
  const result = await deleteFromCloudinary(path, resourceType);
  if (result.error) return err(result.error, 500);
  return ok({ ok: true });
}
