"use client";

import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

interface LogoProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Visual variant: full includes the tagline; mark renders only the icon. */
  variant?: "full" | "default" | "mark";
  /** Mark height in px. Wordmark and tagline scale relative to it. */
  size?: "sm" | "md" | "lg";
  /** Override the wordmark tone. */
  tone?: "auto" | "light" | "dark";
  /** QA-only override to preview the festive treatment outside its annual window. */
  seasonalPreview?: boolean;
  className?: string;
}

/** The annual window is inclusive: 1 December through 6 January, Lagos time. */
function isChristmasSeason(): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  return (month === 12 && day >= 1) || (month === 1 && day <= 6);
}

function SeasonalMark({
  size,
  seasonal,
  alt = true,
}: {
  size: number;
  seasonal: boolean;
  alt?: boolean;
}) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <Image
        src="/netlodge-mark.svg"
        alt={alt ? "NetLodge" : ""}
        aria-hidden={!alt}
        width={size}
        height={size}
        priority
        className="h-auto w-auto"
        style={{ width: size, height: size }}
      />
      {seasonal && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible">
          {/* A small, deliberately understated Santa cap. */}
          <span className="absolute -right-[2px] -top-[5px] z-10 h-[11px] w-[15px] rotate-[24deg]">
            <span className="absolute bottom-[2px] left-[2px] h-[8px] w-[11px] rounded-t-[8px] rounded-br-[2px] bg-[#D94B4B]" />
            <span className="absolute bottom-0 left-0 h-[3px] w-[15px] rounded-full bg-white shadow-sm" />
            <span className="absolute right-0 top-0 h-[4px] w-[4px] rounded-full bg-white" />
          </span>
          {/* Warm festive pin-lights, kept outside the mark's artwork. */}
          <span className="absolute -right-[4px] top-[12px] h-[3px] w-[3px] rounded-full bg-amber-300 shadow-[0_0_5px_rgba(252,211,77,0.9)] motion-safe:animate-pulse" />
          <span className="absolute right-[1px] -bottom-[1px] h-[3px] w-[3px] rounded-full bg-emerald-300 shadow-[0_0_5px_rgba(110,231,183,0.9)] motion-safe:animate-pulse [animation-delay:500ms]" />
          <span className="absolute -left-[3px] top-[5px] text-[9px] leading-none text-sky-300/90 motion-safe:animate-pulse">✳</span>
        </span>
      )}
    </span>
  );
}

/**
 * NetLodge brand lockup. The source SVG remains untouched; the seasonal layer
 * is a lightweight decoration around the mark and disappears automatically.
 */
export function Logo({
  variant = "default",
  size = "md",
  tone = "auto",
  seasonalPreview = false,
  className,
  ...props
}: LogoProps) {
  const [inSeason, setInSeason] = React.useState(false);
  React.useEffect(() => {
    setInSeason(isChristmasSeason());
  }, []);

  const seasonal = seasonalPreview || inSeason;
  const isFull = variant === "full";
  const isMark = variant === "mark";
  const markHeight = size === "sm" ? 28 : size === "lg" ? 44 : 32;
  const wordmarkSize = size === "sm" ? "text-base" : size === "lg" ? "text-2xl" : "text-lg";
  const taglineSize = size === "sm" ? "text-[8px]" : size === "lg" ? "text-[11px]" : "text-[9px]";
  const netTone =
    tone === "light"
      ? "text-white"
      : tone === "dark"
        ? "text-foreground"
        : "text-foreground dark:text-foreground";

  if (isMark) {
    return (
      <span
        className={cn("inline-flex items-center select-none", className)}
        aria-label="NetLodge"
        data-seasonal={seasonal ? "christmas" : undefined}
        {...props}
      >
        <SeasonalMark size={markHeight} seasonal={seasonal} />
      </span>
    );
  }

  return (
    <span
      className={cn("inline-flex items-center gap-2 select-none", className)}
      aria-label="NetLodge"
      data-seasonal={seasonal ? "christmas" : undefined}
      {...props}
    >
      <SeasonalMark size={markHeight} seasonal={seasonal} alt={false} />
      <span className="flex flex-col leading-none">
        <span className={cn("font-display font-extrabold tracking-tight", wordmarkSize, netTone)}>
          Net<span className="text-primary">Lodge</span>
        </span>
        {isFull && (
          <span
            className={cn(
              "mt-1 font-medium uppercase tracking-[0.22em]",
              taglineSize,
              tone === "light" ? "text-white/70" : "text-muted-foreground",
            )}
          >
            Student Accommodation, Simplified.
          </span>
        )}
      </span>
    </span>
  );
}
