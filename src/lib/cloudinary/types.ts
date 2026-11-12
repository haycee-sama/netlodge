/**
 * Cloudinary transform types shared by server and client URL builders.
 */
export interface ImageTransform {
  width?: number;
  height?: number;
  crop?: "fill" | "fit" | "limit" | "scale" | "thumb";
  quality?: "auto" | number;
  format?: "auto" | "webp" | "jpg" | "png" | "avif";
}
