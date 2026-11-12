"use client";

import * as React from "react";
import Image, { ImageProps } from "next/image";

/**
 * SafeImage — a drop-in replacement for next/image that doesn't crash
 * when the hostname is not configured in next.config.ts remotePatterns.
 *
 * For external URLs (https://...), uses a regular <img> tag which doesn't
 * require hostname configuration. For local/relative paths, uses next/image
 * with all its optimization benefits.
 *
 * Also includes an onError fallback that shows a placeholder instead of
 * crashing the page when an image fails to load (e.g., Unsplash 404).
 */

interface SafeImageProps {
  src?: string | null;
  alt: string;
  fill?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
  className?: string;
  priority?: boolean;
}

export function SafeImage({
  src,
  alt,
  fill,
  width,
  height,
  sizes,
  className,
  priority,
}: SafeImageProps) {
  const [errored, setErrored] = React.useState(false);

  // No src or errored — show placeholder
  if (!src || errored) {
    return (
      <div
        className={`flex items-center justify-center bg-muted text-muted-foreground ${className ?? ""}`}
        style={fill ? { position: "absolute", inset: 0 } : { width, height }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="32"
          height="32"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
        </svg>
      </div>
    );
  }

  // External URL — use regular <img> with crossorigin="anonymous" to
  // prevent CORB (Cross-Origin Read Blocking) warnings. Both Unsplash
  // and Cloudinary return Access-Control-Allow-Origin: *, so the CORS
  // handshake succeeds and Chrome treats the response as CORS-validated.
  // Without crossorigin, Chrome may block 404 HTML responses from <img>
  // context and log CORB warnings in the console.
  if (src.startsWith("http://") || src.startsWith("https://")) {
    if (fill) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          crossOrigin="anonymous"
          className={`object-cover ${className ?? ""}`}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          onError={() => setErrored(true)}
          loading={priority ? "eager" : "lazy"}
        />
      );
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        crossOrigin="anonymous"
        width={width}
        height={height}
        className={className}
        onError={() => setErrored(true)}
        loading={priority ? "eager" : "lazy"}
      />
    );
  }

  // Local/relative path — use next/image with optimization
  if (fill) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        className={className}
        priority={priority}
        onError={() => setErrored(true)}
      />
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      width={width ?? 400}
      height={height ?? 300}
      className={className}
      priority={priority}
      onError={() => setErrored(true)}
    />
  );
}
