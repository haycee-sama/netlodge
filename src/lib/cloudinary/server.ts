/**
 * Cloudinary server-side service — upload, delete, signed URLs.
 *
 * Replaces the Supabase Storage upload path. All upload API routes call
 * storage-service.ts → which delegates here.
 *
 * Cloudinary gives us:
 *  - Automatic format conversion (f_auto → WebP/AVIF where supported)
 *  - Automatic quality compression (q_auto)
 *  - On-the-fly resizing via URL params (w_800,h_600,c_fill)
 *  - Global CDN delivery (no need for a separate CDN)
 *  - No Sharp preprocessing needed — upload the original, transform on read
 *
 * Folder structure (maps from Supabase bucket names):
 *  property-images   → netlodge/properties/{propertyId}/{file}
 *  room-photos       → netlodge/rooms/{roomId}/{file}
 *  verification-evidence → netlodge/evidence/{userId}/{caseId}/{file}  (private)
 *  ticket-attachments    → netlodge/tickets/{ticketId}/{file}           (private)
 *
 * Private assets (evidence, tickets) use signed URLs with expiration,
 * matching the prior Supabase Storage signed-URL behavior.
 *
 * Server-only. Never import from a client component.
 */

import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME ?? "",
  api_key: process.env.CLOUDINARY_API_KEY ?? "",
  api_secret: process.env.CLOUDINARY_API_SECRET ?? "",
  secure: true,
});

export { cloudinary };

// ---------------------------------------------------------------------------
// Bucket → folder mapping + access control
// ---------------------------------------------------------------------------

interface BucketConfig {
  folderPrefix: string;
  publicRead: boolean;
  maxSizeBytes: number;
  allowedMimeTypes: string[];
  resourceType: "image" | "raw" | "auto";
}

export type { BucketConfig };

export const BUCKET_CONFIG: Record<string, BucketConfig> = {
  "property-images": {
    folderPrefix: "netlodge/properties",
    publicRead: true,
    maxSizeBytes: 5 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    resourceType: "image",
  },
  "room-photos": {
    folderPrefix: "netlodge/rooms",
    publicRead: true,
    maxSizeBytes: 5 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    resourceType: "image",
  },
  "verification-evidence": {
    folderPrefix: "netlodge/evidence",
    publicRead: false,
    maxSizeBytes: 10 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "application/pdf", "image/webp"],
    resourceType: "auto",
  },
  "ticket-attachments": {
    folderPrefix: "netlodge/tickets",
    publicRead: false,
    maxSizeBytes: 10 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "application/pdf", "image/webp", "text/plain"],
    resourceType: "auto",
  },
  // Migration 0070 — review images are public (visible on published reviews).
  // Stored as Cloudinary public_id in review_images.cloudinary_public_id.
  "review-images": {
    folderPrefix: "netlodge/review-images",
    publicRead: true,
    maxSizeBytes: 5 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    resourceType: "image",
  },
  // Migration 0070 — message attachments are private (only conversation
  // participants may retrieve). Stored as Cloudinary public_id (authenticated
  // access mode) in message_attachments.storage_path.
  "maintenance-attachments": {
    folderPrefix: "netlodge/maintenance",
    publicRead: false,
    maxSizeBytes: 10 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain"],
    resourceType: "auto",
  },
  "message-attachments": {
    folderPrefix: "netlodge/message-attachments",
    publicRead: false,
    maxSizeBytes: 10 * 1024 * 1024,
    allowedMimeTypes: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "text/plain",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    resourceType: "auto",
  },
};

export function validateFile(bucket: string, file: { size: number; type: string }): string | null {
  const cfg = BUCKET_CONFIG[bucket];
  if (!cfg) return `Unknown bucket: ${bucket}`;
  if (file.size > cfg.maxSizeBytes) return `File too large: ${file.size} bytes (max ${cfg.maxSizeBytes})`;
  if (!cfg.allowedMimeTypes.includes(file.type)) return `File type not allowed: ${file.type} (allowed: ${cfg.allowedMimeTypes.join(", ")})`;
  return null;
}

function sanitizeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9.\-_/]/g, "-").replace(/-+/g, "-").slice(0, 100);
}

export function generatePublicId(bucket: string, userId: string, fileName: string, contextId?: string): string {
  const cfg = BUCKET_CONFIG[bucket];
  const safeName = sanitizeFileName(fileName);
  const timestamp = Date.now();
  const random = Math.random().toString(36).slice(2, 8);
  const parts: string[] = [cfg.folderPrefix];

  if (bucket === "ticket-attachments" && contextId) parts.push(contextId);
  else if (bucket === "verification-evidence") { parts.push(userId); if (contextId) parts.push(contextId); }
  else if (bucket === "property-images" && contextId) parts.push(contextId);
  else if (bucket === "room-photos" && contextId) parts.push(contextId);
  else if (bucket === "review-images") parts.push(userId);
  else if (bucket === "message-attachments") { parts.push(userId); if (contextId) parts.push(contextId); }
  else if (bucket === "maintenance-attachments" && contextId) { parts.push(contextId); parts.push(userId); }
  else parts.push(userId);

  parts.push(`${timestamp}-${random}-${safeName}`);
  return parts.join("/");
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export interface CloudinaryUploadResult {
  publicId: string;
  secureUrl: string;
  path: string;
  signedUrl: string | null;
  width?: number;
  height?: number;
  bytes: number;
  resourceType: string;
}

export async function uploadToCloudinary(
  bucket: string,
  file: { name: string; size: number; type: string; buffer: ArrayBuffer },
  contextId: string | undefined,
  userId: string,
): Promise<{ data: CloudinaryUploadResult | null; error: string | null }> {
  const cfg = BUCKET_CONFIG[bucket];
  if (!cfg) return { data: null, error: `Unknown bucket: ${bucket}` };

  const validationError = validateFile(bucket, { size: file.size, type: file.type });
  if (validationError) return { data: null, error: validationError };

  const publicId = generatePublicId(bucket, userId, file.name, contextId);

  try {
    const result = await cloudinary.uploader.upload(
      `data:${file.type};base64,${Buffer.from(file.buffer).toString("base64")}`,
      {
        public_id: publicId,
        resource_type: cfg.resourceType,
        overwrite: false,
        tags: [bucket, "netlodge"],
        // For private buckets, use authenticated access mode so the asset
        // requires a signed URL to view.
        ...(cfg.publicRead ? {} : { access_mode: "authenticated", type: "authenticated" }),
      },
    );

    return {
      data: {
        publicId: result.public_id,
        secureUrl: result.secure_url,
        path: result.public_id,
        signedUrl: cfg.publicRead ? null : generateSignedUrl(result.public_id, cfg.resourceType === "raw" ? "raw" : "image"),
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        resourceType: result.resource_type,
      },
      error: null,
    };
  } catch (e: any) {
    return { data: null, error: `Cloudinary upload failed: ${e.message}` };
  }
}

// ---------------------------------------------------------------------------
// Signed URLs (private buckets)
// ---------------------------------------------------------------------------

export function generateSignedUrl(
  publicId: string,
  resourceType: "image" | "raw" = "image",
  expiresIn: number = 3600,
  deliveryType?: "upload" | "authenticated",
): string {
  // Cloudinary v2 SDK: use cloudinary.utils.url() with sign_url: true.
  // The sign_url flag appends a signature derived from the API secret,
  // and expires_at sets the URL expiration (Unix timestamp).
  return cloudinary.utils.url(publicId, {
    resource_type: resourceType,
    ...(deliveryType ? { type: deliveryType } : {}),
    sign_url: true,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    secure: true,
  });
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

export async function deleteFromCloudinary(
  publicId: string,
  resourceType: "image" | "raw" = "image",
  options: { deliveryType?: "upload" | "authenticated" } = {},
): Promise<{ error: string | null }> {
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      ...(options.deliveryType ? { type: options.deliveryType } : {}),
    });
    return { error: null };
  } catch (e: any) {
    return { error: `Cloudinary delete failed: ${e.message}` };
  }
}

// ---------------------------------------------------------------------------
// Transformed URL helper (thumbnails, responsive sizes)
// ---------------------------------------------------------------------------

export function buildTransformedUrl(
  publicIdOrUrl: string,
  transforms: { width?: number; height?: number; crop?: "fill" | "fit" | "limit" | "scale"; quality?: "auto" | number; format?: "auto" | "webp" | "jpg" } = {},
  options: { signUrl?: boolean; resourceType?: "image" | "raw" } = {},
): string {
  const t: string[] = [];
  if (transforms.width) t.push(`w_${transforms.width}`);
  if (transforms.height) t.push(`h_${transforms.height}`);
  if (transforms.crop) t.push(`c_${transforms.crop}`);
  t.push(`q_${transforms.quality ?? "auto"}`);
  t.push(`f_${transforms.format ?? "auto"}`);

  const publicId = publicIdOrUrl.includes("res.cloudinary.com")
    ? publicIdOrUrl.replace(/^https?:\/\/res\.cloudinary\.com\/[^/]+\/(image|raw)\/upload\/(v\d+\/)?/, "")
    : publicIdOrUrl;

  if (options.signUrl) {
    return cloudinary.utils.url(publicId, {
      resource_type: options.resourceType ?? "image",
      sign_url: true,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      transformation: t.join(","),
      secure: true,
    });
  }

  return cloudinary.utils.url(publicId, {
    resource_type: options.resourceType ?? "image",
    transformation: t.join(","),
    secure: true,
  });
}

// ---------------------------------------------------------------------------
// Signed direct upload (client uploads directly to Cloudinary)
// ---------------------------------------------------------------------------

export interface SignedUploadParams {
  upload_url: string;
  api_key: string;
  timestamp: number;
  public_id: string;
  folder: string;
  signature: string;
  expires_at: number;
  overwrite: string;
  allowed_formats?: string;
}

/**
 * Generate signed upload parameters for direct-to-Cloudinary upload.
 * The server controls the folder and public_id — the client cannot override them.
 * The signature is derived from the API secret; the client cannot forge it.
 * The client MUST send ALL returned params (except upload_url/expires_at) in the
 * upload request — Cloudinary validates the signature against the exact params sent.
 */
export function generateSignedUploadParams(
  folder: string,
  publicId: string,
  options: { allowedFormats?: string[]; maxBytes?: number; resourceType?: "image" | "raw" | "auto" } = {},
): SignedUploadParams {
  const timestamp = Math.floor(Date.now() / 1000);
  const expiresIn = 600; // 10 minutes
  const resourceType = options.resourceType ?? "image";

  const paramsToSign: Record<string, string> = {
    timestamp: String(timestamp),
    public_id: publicId,
    folder: folder,
    overwrite: "false",
  };
  if (options.allowedFormats) paramsToSign.allowed_formats = options.allowedFormats.join(",");

  const signature = cloudinary.utils.api_sign_request(
    paramsToSign,
    process.env.CLOUDINARY_API_SECRET ?? "",
  );

  // Cloudinary's upload endpoint is namespaced by resource type:
  //   /image/upload for images, /raw/upload for non-images (PDFs, docs, text),
  //   /auto/upload lets Cloudinary pick (used for mixed-content buckets like
  //   ticket-attachments and message-attachments).
  const endpoint = resourceType === "image" ? "image" : resourceType === "raw" ? "raw" : "auto";

  return {
    upload_url: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/${endpoint}/upload`,
    api_key: process.env.CLOUDINARY_API_KEY ?? "",
    timestamp,
    public_id: publicId,
    folder,
    signature,
    expires_at: timestamp + expiresIn,
    overwrite: "false",
    ...(options.allowedFormats ? { allowed_formats: options.allowedFormats.join(",") } : {}),
  };
}

// ---------------------------------------------------------------------------
// Asset verification (server-side Admin API)
// ---------------------------------------------------------------------------

export interface CloudinaryAssetInfo {
  public_id: string;
  asset_id: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  resource_type: string;
  secure_url: string;
}

/**
 * Verify a Cloudinary asset exists and retrieve its metadata via the Admin API.
 * Used by the register endpoint to confirm an upload actually succeeded.
 */
export async function verifyCloudinaryAsset(
  publicId: string,
  resourceType: "image" | "raw" = "image",
): Promise<{
  data: CloudinaryAssetInfo | null;
  error: string | null;
}> {
  try {
    const result = await cloudinary.api.resource(publicId, {
      resource_type: resourceType,
    });
    return {
      data: {
        public_id: result.public_id,
        asset_id: result.asset_id,
        format: result.format,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        resource_type: result.resource_type,
        secure_url: result.secure_url,
      },
      error: null,
    };
  } catch {
    return { data: null, error: `Asset not found: ${publicId}` };
  }
}
