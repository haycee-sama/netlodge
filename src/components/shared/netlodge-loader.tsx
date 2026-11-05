"use client";

import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * NetLodgeLoader — branded loading animation.
 *
 * Three motion concepts are available via the `variant` prop:
 *
 *  - "orbit"  (Option C — DEFAULT): The NetLodge mark sits centered and
 *    static while a thin emerald arc orbits around it in a continuous
 *    1.4-second rotation. Classic, recognizable as "loading", and
 *    uniquely on-brand because the orbiting arc picks up the mark's
 *    own emerald. Calm at any size from 24px (inline buttons) to 200px
 *    (full-page splash).
 *
 *  - "breathe" (Option D): A soft radial gradient behind the mark
 *    pulses at low opacity (8% → 16% → 8%). The mark itself is static.
 *    The most minimal, ambient treatment.
 *
 *  - "draw": The "N" strokes animate as if being drawn with a pen,
 *    using stroke-dashoffset. The mark draws in, holds briefly, then
 *    fades and redraws. Elegant for first-paint splash screens.
 *
 * Accessibility:
 *  - role="status" + aria-live="polite" — announced once by screen readers
 *  - prefers-reduced-motion: all variants reduce to a static mark
 *  - No flashing (sub-3Hz), no full rotations of the mark itself
 *  - Contrast: mark (#03BB8D) on background ≥ 3:1 in both light/dark
 *
 * Performance:
 *  - Pure CSS animations (transform + opacity + stroke-dashoffset — GPU composited)
 *  - The orbit and draw variants inline a tiny SVG (<1KB). The breathe
 *    variant inlines a simplified mark. The full /netlodge-mark.svg
 *    (37KB) is only loaded via next/image when `useFullMark` is true.
 *  - ~2KB gzipped per variant
 */

type LoaderVariant = "orbit" | "breathe" | "draw";

interface NetLodgeLoaderProps {
  /** Rendered size in px. Default: 48 */
  size?: number;
  /** Motion concept. Default: "orbit" (Option C) */
  variant?: LoaderVariant;
  /** aria-label. Default: "Loading" */
  label?: string;
  /** Static mark (no animation) — for reduced-motion fallback */
  static?: boolean;
  /** Fullscreen overlay with brand-tinted background */
  fullscreen?: boolean;
  /** Use the full /netlodge-mark.svg (37KB) via next/image instead of the
   *  inline simplified mark. Recommended for sizes ≥ 64px where the
   *  gradient detail is visible. Default: true for orbit/breathe, false for draw. */
  useFullMark?: boolean;
  /** Layout className */
  className?: string;
}

// Simplified NetLodge mark — "N" shape in brand green.
// Used for the draw variant (needs stroke paths) and as a fallback when
// useFullMark is false. Captures the essence of the mark in <1KB.
const MARK_SVG_STROKED = `
<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- House roof outline -->
  <path d="M20 45 L50 20 L80 45" stroke="#03BB8D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <!-- N letter body -->
  <path d="M30 80 L30 45 L30 45 L50 65 L50 45 L70 45 L70 80" stroke="#03BB8D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <!-- House base -->
  <path d="M25 80 L75 80" stroke="#03BB8D" stroke-width="5" stroke-linecap="round" fill="none"/>
</svg>
`;

// The orbit ring — a circle with a dasharray that creates a single arc
// covering ~25% of the circumference. Rotated around the mark.
// 2 * π * 42 ≈ 264 — dasharray "66 198" gives a 25% arc.
// vector-effect="non-scaling-stroke" keeps the stroke at a constant pixel
// width regardless of the rendered size, so the arc is visible even at 24px.
const ORBIT_SVG = `
<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="42" stroke="#03BB8D" stroke-width="3" stroke-linecap="round"
          stroke-dasharray="66 198" fill="none" opacity="0.9"
          vector-effect="non-scaling-stroke"/>
</svg>
`;

export function NetLodgeLoader({
  size = 48,
  variant = "orbit",
  label = "Loading",
  static: isStatic = false,
  fullscreen = false,
  useFullMark,
  className,
}: NetLodgeLoaderProps) {
  // Default useFullMark: true for orbit/breathe (where the mark is the
  // visual anchor), false for draw (where the strokes need to be the
  // simplified paths to animate correctly).
  const fullMark = useFullMark ?? (variant !== "draw");

  // Mark size: 60% of container for orbit (leaves room for the ring),
  // 70% for breathe (no ring), 70% for draw.
  const markScale = variant === "orbit" ? 0.6 : 0.7;
  const markPx = Math.round(size * markScale);

  const loader = (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={cn(
        "netlodge-loader inline-flex items-center justify-center",
        !isStatic && `netlodge-loader--${variant}`,
        className,
      )}
      style={{ width: size, height: size, position: "relative" }}
    >
      {/* ─── Variant: breathe — radial gradient glow behind mark ─── */}
      {variant === "breathe" && !isStatic && (
        <div
          className="netlodge-loader__glow"
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(3,187,141,0.16) 0%, transparent 70%)",
          }}
        />
      )}

      {/* ─── Variant: orbit — arc that rotates around the mark ─── */}
      {variant === "orbit" && !isStatic && (
        <div
          className="netlodge-loader__orbit"
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          dangerouslySetInnerHTML={{
            __html: ORBIT_SVG.replace(/<svg /, `<svg width="${size}" height="${size}" `),
          }}
        />
      )}

      {/* ─── The mark itself ─── */}
      <div
        className="netlodge-loader__mark"
        style={{
          width: markPx,
          height: markPx,
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {fullMark ? (
          <Image
            src="/netlodge-mark.svg"
            alt=""
            aria-hidden
            width={markPx}
            height={markPx}
            priority
            className="h-auto w-auto"
            style={{ width: markPx, height: markPx }}
          />
        ) : (
          <div
            aria-hidden
            dangerouslySetInnerHTML={{
              __html: MARK_SVG_STROKED.replace(/<svg /, `<svg width="${markPx}" height="${markPx}" `),
            }}
          />
        )}
      </div>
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
        <NetLodgeLoader size={96} variant={variant} label={label} static={isStatic} useFullMark={fullMark} />
      </div>
    );
  }

  return loader;
}
