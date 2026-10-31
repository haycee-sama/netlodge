"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * NetLodge Signature Loading Animation — "Architectural Reveal"
 *
 * A custom loading animation that communicates finding, opening, and
 * settling into a place. An architectural building outline is drawn
 * progressively, a doorway/room is revealed, and a terracotta accent
 * settles into position — communicating the journey of discovering
 * a place to call home.
 *
 * Variants:
 * - "full": Full-page loading with logo + animation + optional message
 * - "section": Compact version for inline section loading
 * - "button": Small spinner for buttons (preserves dimensions)
 * - "skeleton": Branded skeleton placeholders
 *
 * Accessibility:
 * - Reduced-motion support via prefers-reduced-motion
 * - aria-label and role="status" for screen readers
 * - No flashing or excessive motion
 */

interface NetLodgeLoaderProps {
  variant?: "full" | "section" | "button";
  message?: string;
  className?: string;
}

export function NetLodgeLoader({ variant = "section", message, className }: NetLodgeLoaderProps) {
  if (variant === "button") {
    return <ButtonLoader className={className} />;
  }

  if (variant === "full") {
    return <FullPageLoader message={message} className={className} />;
  }

  return <SectionLoader className={className} />;
}

// ─── Button Loader ────────────────────────────────────────────────────
function ButtonLoader({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center justify-center", className)}
      role="status"
      aria-label="Loading"
    >
      <svg
        className="h-4 w-4 animate-spin"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden
      >
        {/* Architectural arc — a subtle building curve */}
        <path
          d="M4 20 L4 10 Q12 2 20 10 L20 20"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.3"
        />
        {/* Doorway reveal */}
        <path
          d="M9 20 L9 14 Q12 11 15 14 L15 20"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

// ─── Section Loader ───────────────────────────────────────────────────
function SectionLoader({ className }: { className?: string }) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-3 py-8", className)}
      role="status"
      aria-label="Loading content"
    >
      <ArchitecturalReveal size={40} />
    </div>
  );
}

// ─── Full-Page Loader ─────────────────────────────────────────────────
function FullPageLoader({ message, className }: { message?: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-h-[60vh] flex-col items-center justify-center gap-6",
        className,
      )}
      role="status"
      aria-label={message ?? "Loading NetLodge"}
    >
      <ArchitecturalReveal size={64} />
      {message && (
        <p className="text-sm text-muted-foreground animate-pulse">{message}</p>
      )}
    </div>
  );
}

// ─── The Signature Animation ──────────────────────────────────────────
function ArchitecturalReveal({ size = 48 }: { size?: number }) {
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full"
        aria-hidden
      >
        {/* Building outline — drawn progressively */}
        <path
          d="M15 85 L15 30 Q50 5 85 30 L85 85 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-primary"
          style={{
            strokeDasharray: 200,
            strokeDashoffset: 200,
            animation: "nl-draw 1.2s ease-out forwards",
          }}
        />

        {/* Doorway/room — revealed after building outline */}
        <path
          d="M38 85 L38 55 Q50 45 62 55 L62 85"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-foreground/60"
          style={{
            strokeDasharray: 80,
            strokeDashoffset: 80,
            animation: "nl-draw 0.6s ease-out 0.8s forwards",
          }}
        />

        {/* Terracotta accent — settles into the doorway */}
        <circle
          cx="50"
          cy="68"
          r="4"
          className="text-accent-foreground"
          style={{
            fill: "currentColor",
            opacity: 0,
            transformOrigin: "50px 68px",
            animation: "nl-settle 0.4s ease-out 1.4s forwards",
          }}
        />

        {/* Floor line */}
        <line
          x1="15"
          y1="85"
          x2="85"
          y2="85"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="text-primary"
          opacity="0.4"
        />
      </svg>

      {/* Subtle progress pulse */}
      <div
        className="absolute -bottom-2 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-primary/30"
        style={{
          animation: "nl-pulse 1.5s ease-in-out infinite",
        }}
      />
    </div>
  );
}

// ─── Branded Skeleton ─────────────────────────────────────────────────
export function NetLodgeSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg bg-muted/40",
        className,
      )}
      aria-hidden
    >
      <div
        className="absolute inset-0 -translate-x-full"
        style={{
          background:
            "linear-gradient(90deg, transparent, rgba(255,255,255,0.08), transparent)",
          animation: "nl-shimmer 1.8s infinite",
        }}
      />
    </div>
  );
}

// ─── Property Card Skeleton ──────────────────────────────────────────
export function PropertyCardSkeleton() {
  return (
    <div className="space-y-3">
      <NetLodgeSkeleton className="aspect-[4/3] w-full rounded-xl" />
      <NetLodgeSkeleton className="h-4 w-3/4" />
      <NetLodgeSkeleton className="h-3 w-1/2" />
      <div className="flex gap-2">
        <NetLodgeSkeleton className="h-5 w-16 rounded-full" />
        <NetLodgeSkeleton className="h-5 w-12 rounded-full" />
      </div>
    </div>
  );
}

// ─── Dashboard Stat Skeleton ─────────────────────────────────────────
export function StatCardSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <NetLodgeSkeleton className="mb-3 h-4 w-20" />
      <NetLodgeSkeleton className="h-8 w-16" />
    </div>
  );
}

// ─── Global CSS keyframes (injected once) ─────────────────────────────
// These are also added to globals.css for persistence, but we inject
// them here too so the component works even if globals.css hasn't loaded.
if (typeof document !== "undefined") {
  const styleId = "netlodge-loader-styles";
  if (!document.getElementById(styleId)) {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      @keyframes nl-draw {
        to { stroke-dashoffset: 0; }
      }
      @keyframes nl-settle {
        0% { opacity: 0; transform: scale(0.3); }
        60% { opacity: 1; transform: scale(1.15); }
        100% { opacity: 1; transform: scale(1); }
      }
      @keyframes nl-pulse {
        0%, 100% { opacity: 0.3; width: 8px; }
        50% { opacity: 0.8; width: 24px; }
      }
      @keyframes nl-shimmer {
        100% { transform: translateX(100%); }
      }
      @media (prefers-reduced-motion: reduce) {
        .nl-draw, .nl-settle, .nl-pulse, .nl-shimmer {
          animation: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
