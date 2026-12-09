"use client";

import * as React from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

interface WorkspaceHeroProps {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
  note?: string;
  className?: string;
}

/**
 * Shared workspace masthead. Role-specific copy and actions keep each portal
 * distinct while the visual language, contrast and responsive behaviour stay
 * consistent across the product.
 */
export function WorkspaceHero({
  eyebrow,
  title,
  description,
  action,
  note,
  className,
}: WorkspaceHeroProps) {
  return (
    <section
      className={cn(
        "relative isolate overflow-hidden rounded-2xl border border-emerald-950/10 bg-[radial-gradient(ellipse_at_85%_15%,rgba(214,170,91,0.22),transparent_34%),linear-gradient(118deg,#102f29_0%,#17483b_54%,#172f2b_100%)] px-5 py-7 text-white shadow-sm sm:px-8 sm:py-9",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute -right-2 -top-10 h-48 w-48 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute bottom-0 right-24 h-28 w-28 rounded-full bg-amber-300/10 blur-2xl" />
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-50/90">
            <Sparkles className="h-3.5 w-3.5 text-amber-200" aria-hidden />
            {eyebrow}
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h1>
            <p className="max-w-xl text-sm leading-6 text-emerald-50/75 sm:text-base">{description}</p>
          </div>
          {note ? <p className="text-xs font-medium text-amber-100/90">{note}</p> : null}
        </div>
        {action ? (
          <div className="relative flex shrink-0 items-center gap-2 [&_a]:border-white/20 [&_a]:bg-white [&_a]:text-emerald-950 [&_a:hover]:bg-emerald-50 [&_button]:border-white/20">
            {action}
            <ArrowUpRight className="hidden h-4 w-4 text-amber-200 sm:block" aria-hidden />
          </div>
        ) : null}
      </div>
    </section>
  );
}
