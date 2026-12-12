import * as React from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, eyebrow, actions, className }: PageHeaderProps) {
  return (
    <section className={cn("relative isolate overflow-hidden rounded-[1.55rem] border border-emerald-950/10 bg-[radial-gradient(ellipse_at_88%_12%,rgba(225,177,94,.24),transparent_28%),linear-gradient(118deg,#102b27_0%,#17483c_52%,#1d3b34_100%)] px-5 py-7 text-white shadow-[0_18px_50px_-30px_rgba(8,38,31,.65)] sm:px-8 sm:py-8", className)}>
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-28 h-64 w-64 rounded-full border border-white/10" />
      <div aria-hidden className="pointer-events-none absolute bottom-0 right-1/3 h-24 w-40 rounded-full bg-amber-300/10 blur-3xl" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-3">
          {eyebrow ? <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-emerald-50"><Sparkles className="h-3.5 w-3.5 text-amber-200" aria-hidden />{eyebrow}</p> : null}
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl">{title}</h1>
            {description ? <p className="max-w-2xl text-sm leading-6 text-emerald-50/75 sm:text-base">{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="relative flex shrink-0 flex-wrap items-center gap-2 [&_a]:border-white/20 [&_a]:bg-white [&_a]:text-emerald-950 [&_a:hover]:bg-emerald-50 [&_button]:border-white/20">{actions}<ArrowUpRight className="hidden h-4 w-4 text-amber-200 sm:block" aria-hidden /></div> : null}
      </div>
    </section>
  );
}

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: EmptyStateProps) {
  return (
    <Card className={cn("border-dashed", className)}>
      <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
        {icon && (
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            {icon}
          </div>
        )}
        <div className="space-y-1">
          <p className="font-medium">{title}</p>
          {description && (
            <p className="mx-auto max-w-md text-sm text-muted-foreground text-pretty">
              {description}
            </p>
          )}
        </div>
        {action && <div className="mt-2">{action}</div>}
      </CardContent>
    </Card>
  );
}

interface SectionHeadingProps {
  title: string;
  /** Optional eyebrow label rendered above the title. */
  eyebrow?: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function SectionHeading({
  title,
  eyebrow,
  description,
  action,
  className,
}: SectionHeadingProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="space-y-1">
        {eyebrow && (
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
        )}
        <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-muted-foreground text-pretty">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  trend?: { value: string; positive?: boolean };
  className?: string;
}

export function StatCard({ label, value, hint, icon, trend, className }: StatCardProps) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardDescription className="text-xs font-medium uppercase tracking-wider">
          {label}
        </CardDescription>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </CardHeader>
      <CardContent className="space-y-1">
        <div className="font-display text-2xl font-bold tracking-tight tabular-nums">{value}</div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        {trend && (
          <p
            className={cn(
              "text-xs font-medium",
              trend.positive ? "text-success" : "text-destructive",
            )}
          >
            {trend.value}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
