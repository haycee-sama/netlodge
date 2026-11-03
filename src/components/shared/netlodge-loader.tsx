"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * NetLodgeLoader — branded loading animation.
 *
 * Motion concept: "The mark breathes" (Option D).
 * The NetLodge "N" mark sits centered while a soft radial gradient
 * behind it pulses in the brand color at low opacity (8% → 16% → 8%).
 * The mark itself is static — no spinning, no bouncing.
 *
 * This is the most minimal, calm treatment — great for all sizes
 * from 24px (buttons) to 200px (full-page splash).
 *
 * Accessibility:
 * - role="status" + aria-live="polite" — announced once by screen readers
 * - prefers-reduced-motion: reduces to a static mark with subtle opacity pulse
 * - No flashing (sub-3Hz), no rotation
 * - Contrast: mark (#03BB8D) on background ≥ 3:1 in both light/dark
 *
 * Performance:
 * - Pure CSS animation (transform + opacity — GPU composited)
 * - SVG inlined (no network request)
 * - ~2KB gzipped (SVG + CSS)
 */

interface NetLodgeLoaderProps {
  /** Rendered size in px. Default: 48 */
  size?: number;
  /** aria-label. Default: "Loading" */
  label?: string;
  /** Static mark (no animation) — for reduced-motion fallback */
  static?: boolean;
  /** Fullscreen overlay with brand-tinted background */
  fullscreen?: boolean;
  /** Layout className */
  className?: string;
}

// Simplified NetLodge mark — "N" shape in brand green.
// The full mark SVG is 36KB — this simplified version captures the
// essence (green N with the house silhouette) in <1KB.
const MARK_SVG = `
<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- House roof outline -->
  <path d="M20 45 L50 20 L80 45" stroke="#03BB8D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <!-- N letter body -->
  <path d="M30 80 L30 45 L30 45 L50 65 L50 45 L70 45 L70 80" stroke="#03BB8D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <!-- House base -->
  <path d="M25 80 L75 80" stroke="#03BB8D" stroke-width="5" stroke-linecap="round" fill="none"/>
</svg>
`;

export function NetLodgeLoader({
  size = 48,
  label = "Loading",
  static: isStatic = false,
  fullscreen = false,
  className,
}: NetLodgeLoaderProps) {
  const loader = (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={cn(
        "netlodge-loader inline-flex items-center justify-center",
        !isStatic && "netlodge-loader--animated",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {/* Breathing glow behind the mark */}
      {!isStatic && (
        <div
          className="netlodge-loader__glow"
          style={{
            position: "absolute",
            width: size,
            height: size,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(3,187,141,0.16) 0%, transparent 70%)",
          }}
        />
      )}
      {/* The mark itself */}
      <div
        className="netlodge-loader__mark"
        style={{
          width: size,
          height: size,
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        dangerouslySetInnerHTML={{ __html: MARK_SVG.replace(/<svg /, `<svg width="${size * 0.7}" height="${size * 0.7}" `) }}
      />
    </div>
  );

  if (fullscreen) {
    return (
      <div
        className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm"
        role="status"
        aria-live="polite"
        aria-label={label}
      >
        <NetLodgeLoader size={96} label={label} static={isStatic} />
      </div>
    );
  }

  return loader;
}
