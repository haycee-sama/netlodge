import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, Info, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

interface Breadcrumb { label: string; href?: string }
interface AdminPageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
  className?: string;
}

/** Consistent editorial masthead for privileged workspaces. */
export function AdminPageHeader({ title, description, eyebrow, breadcrumbs, actions, className }: AdminPageHeaderProps) {
  return (
    <div className={cn("space-y-4", className)}>
      {breadcrumbs?.length ? (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {breadcrumbs.map((crumb, i) => (
              <li key={`${crumb.label}-${i}`} className="flex items-center gap-1.5">
                {crumb.href ? <Link href={crumb.href} className="transition-colors hover:text-foreground">{crumb.label}</Link> : <span aria-current="page" className="font-medium text-foreground">{crumb.label}</span>}
                {i < breadcrumbs.length - 1 ? <ChevronRight className="h-3 w-3 opacity-50" aria-hidden /> : null}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <section className="relative isolate overflow-hidden rounded-[1.6rem] border border-emerald-950/10 bg-[radial-gradient(ellipse_at_88%_12%,rgba(225,177,94,.26),transparent_28%),linear-gradient(118deg,#102b27_0%,#17483c_52%,#1d3b34_100%)] px-5 py-7 text-white shadow-[0_18px_50px_-30px_rgba(8,38,31,.65)] sm:px-8 sm:py-9">
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border border-white/10" />
        <div aria-hidden className="pointer-events-none absolute -right-4 -top-12 h-48 w-48 rounded-full border border-white/10" />
        <div aria-hidden className="pointer-events-none absolute bottom-0 right-1/3 h-24 w-40 rounded-full bg-amber-300/10 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            {eyebrow ? <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-emerald-50"><Sparkles className="h-3.5 w-3.5 text-amber-200" aria-hidden />{eyebrow}</div> : null}
            <div className="space-y-2">
              <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1>
              {description ? <p className="max-w-xl text-sm leading-6 text-emerald-50/75 sm:text-base">{description}</p> : null}
            </div>
          </div>
          {actions ? <div className="relative flex shrink-0 flex-wrap items-center gap-2 [&_a]:border-white/20 [&_a]:bg-white [&_a]:text-emerald-950 [&_a:hover]:bg-emerald-50 [&_button]:border-white/20">{actions}<ArrowUpRight className="hidden h-4 w-4 text-amber-200 sm:block" aria-hidden /></div> : null}
        </div>
      </section>
    </div>
  );
}

/** Two-column detail layout: main content and contextual sidebar. */
export function DetailLayout({ children, sidebar, className }: { children: React.ReactNode; sidebar: React.ReactNode; className?: string }) {
  return <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]", className)}><div className="min-w-0 space-y-6">{children}</div><aside className="min-w-0 space-y-4">{sidebar}</aside></div>;
}

/** Shared, accessible loading surface for privileged pages. */
export function AdminPageLoading({ title, description }: { title: string; description: string }) {
  return <div className="mx-auto max-w-7xl space-y-7" aria-busy="true"><AdminPageHeader eyebrow="Workspace" title={title} description={description} /><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0,1,2,3].map((item) => <Card key={item} className="overflow-hidden"><CardContent className="space-y-4 p-5"><div className="h-3 w-24 animate-pulse rounded bg-muted" /><div className="h-8 w-20 animate-pulse rounded bg-muted" /><div className="h-3 w-32 animate-pulse rounded bg-muted" /></CardContent></Card>)}</div><div className="grid gap-4 lg:grid-cols-2">{[0,1].map((item) => <Card key={item}><CardContent className="h-48 animate-pulse bg-gradient-to-br from-muted/80 to-muted/20" /></Card>)}</div></div>;
}
