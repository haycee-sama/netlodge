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

/** Shared role-aware workspace masthead with a distinctive editorial identity. */
export function WorkspaceHero({ eyebrow, title, description, action, note, className }: WorkspaceHeroProps) {
  return (
    <section className={cn("relative isolate overflow-hidden rounded-[1.6rem] border border-emerald-950/10 bg-[radial-gradient(ellipse_at_88%_12%,rgba(225,177,94,.25),transparent_28%),linear-gradient(118deg,#102b27_0%,#17483c_52%,#1d3b34_100%)] px-5 py-7 text-white shadow-[0_18px_50px_-30px_rgba(8,38,31,.65)] sm:px-8 sm:py-9", className)}>
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute -right-4 -top-12 h-48 w-48 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute bottom-0 right-1/3 h-24 w-40 rounded-full bg-amber-300/10 blur-3xl" />
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-emerald-50"><Sparkles className="h-3.5 w-3.5 text-amber-200" aria-hidden />{eyebrow}</div>
          <div className="space-y-2"><h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1><p className="max-w-xl text-sm leading-6 text-emerald-50/75 sm:text-base">{description}</p></div>
          {note ? <p className="max-w-xl text-xs font-medium leading-5 text-amber-100/90">{note}</p> : null}
        </div>
        {action ? <div className="relative flex shrink-0 items-center gap-2 [&_a]:border-white/20 [&_a]:bg-white [&_a]:text-emerald-950 [&_a:hover]:bg-emerald-50 [&_button]:border-white/20">{action}<ArrowUpRight className="hidden h-4 w-4 text-amber-200 sm:block" aria-hidden /></div> : null}
      </div>
    </section>
  );
}
