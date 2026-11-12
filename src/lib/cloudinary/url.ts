/**
 * Cloudinary public-asset URL builder.
 * ===========================================================================
 * Public Cloudinary assets (property_images, unit_images) live under the
 * "netlodge/properties" and "netlodge/rooms" folder prefixes with
 * publicRead: true. Their delivery URLs do NOT need signing — anyone with
 * the URL can fetch the asset.
 *
 * URL format:
 *   https://res.cloudinary.com/{cloud_name}/image/upload/{transformations}/{public_id}.{format}
 *
 * This module is safe for both server-side and client-side use. It reads
 * only NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME (browser-safe).
 *
 * If CLOUDINARY_CLOUD_NAME is also set (server-side alias), it is used as a
 * fallback. If neither is set, an empty string is returned — callers should
 * treat this as "no image available" and use the fallback presentation.
 */
import type { ImageTransform } from "@/lib/cloudinary/types";

const CLOUD_NAME =
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
  process.env.CLOUDINARY_CLOUD_NAME ||
  "";

/**
 * Build a Cloudinary delivery URL for a public asset.
 *
 * @param publicId - the asset's public_id (e.g. "netlodge/properties/abc/123-photo")
 * @param transform - optional transformations (width, height, crop, quality, format)
 * @returns the full https URL, or "" if cloud name is not configured or publicId is empty
 */
export function buildCloudinaryUrl(
  publicId: string | null | undefined,
  transform?: ImageTransform,
): string {
  if (!publicId || !CLOUD_NAME) return "";

  const parts: string[] = [];
  if (transform?.width) parts.push(`w_${transform.width}`);
  if (transform?.height) parts.push(`h_${transform.height}`);
  if (transform?.crop) parts.push(`c_${transform.crop}`);
  parts.push(`q_${transform?.quality ?? "auto"}`);
  parts.push(`f_${transform?.format ?? "auto"}`);

  const transformSegment = parts.length > 0 ? parts.join(",") + "/" : "";
  // If publicId ends with a known format extension, don't append another.
  const hasExtension = /\.(jpe?g|png|webp|gif|avif|svg)$/i.test(publicId);
  const suffix = hasExtension ? "" : "";

  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${transformSegment}${publicId}${suffix}`;
}

/**
 * Build a responsive srcset for a Cloudinary public asset.
 * Returns a string suitable for the `srcset` attribute of an <img>.
 *
 * @param publicId - the asset's public_id
 * @param widths - the widths to generate (e.g. [400, 800, 1200])
 * @param height - optional height for fixed-aspect crops
 * @returns the srcset string, or "" if not configurable
 */
export function buildCloudinarySrcSet(
  publicId: string | null | undefined,
  widths: number[],
  height?: number,
): string {
  if (!publicId || !CLOUD_NAME || widths.length === 0) return "";
  return widths
    .map(
      (w) =>
        `${buildCloudinaryUrl(publicId, { width: w, height, crop: "fill" })} ${w}w`,
    )
    .join(", ");
}
