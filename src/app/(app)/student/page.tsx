"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar, Home, MessageSquare, Star, Bell, Heart, LifeBuoy, CreditCard, ArrowUpRight, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/page-components";
import { WorkspaceHero } from "@/components/shared/workspace-hero";

interface Overview {
  profile: { name: string | null; email: string | null; account_status: string | null; email_verified: boolean };
  student_profile: { verification_status: string | null; verified_at: string | null; university_id: string | null; department: string | null; faculty: string | null; level: string | null; matric_number: string | null } | null;
  stats: {
    favourites_count: number;
    profile_completeness_pct: number;
    bookings: { total: number; active: number; completed: number; pending: number; cancelled: number };
    payments_count: number;
    conversations_count: number;
    reviews_count: number;
    support_tickets_count: number;
    unread_notifications: number;
  };
  recent_bookings: { id: string; reference: string; status: string; check_in_date: string; check_out_date: string }[];
  upcoming_bookings: { id: string; reference: string; status: string; check_in_date: string; check_out_date: string }[];
}

function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" ? "destructive" : s === "completed" || s === "checked_out" ? "outline" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function StudentDashboardPage() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/student/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="mx-auto max-w-7xl space-y-6"><WorkspaceHero eyebrow="Student workspace" title="Your next stay, in one place" description="Keep track of bookings, payments and the details that make a place feel like home." action={<Link href="/search" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold">Explore stays <ArrowUpRight className="h-4 w-4" /></Link>} /><div className="grid gap-4 md:grid-cols-3">{[1,2,3].map(i => <Card key={i} className="animate-pulse"><CardContent className="h-28 p-5"><div className="h-3 w-24 rounded bg-muted" /><div className="mt-5 h-7 w-16 rounded bg-muted" /></CardContent></Card>)}</div></div>;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero eyebrow="Student workspace" title="Your next stay, in one place" description="Keep track of bookings, payments and the details that make a place feel like home." action={<Link href="/search" className="inline-flex h-10 items-center rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">Explore stays</Link>} />

      {error ? (
        <Card className="border-destructive/20"><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : data ? (
        <>
          {/* Profile summary + verification */}
          <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="text-sm font-semibold">Profile</p>
                <p className="font-display text-2xl font-semibold tracking-tight">{data.profile.name ?? "Welcome"}</p>
                <p className="text-sm text-muted-foreground">{data.profile.email ?? "—"}</p>
                <div className="flex items-center gap-2 pt-1">
                  <Badge variant={data.profile.account_status === "active" ? "default" : "secondary"}>{data.profile.account_status?.replace(/_/g, " ")}</Badge>
                  {data.profile.account_status !== "active" && (
                    <p className="text-xs text-muted-foreground">Some features may be limited until your account is activated.</p>
                  )}
                  {data.student_profile?.verification_status ? (
                    <Badge variant={data.student_profile.verification_status === "approved" ? "default" : "secondary"}>
                      KYC: {data.student_profile.verification_status}
                    </Badge>
                  ) : <Badge variant="outline">KYC: not started</Badge>}
                </div>
                <div className="space-y-2 pt-2"><div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Profile completeness</span><span className="font-semibold tabular-nums">{data.stats.profile_completeness_pct}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(0, Math.min(100, data.stats.profile_completeness_pct))}%` }} /></div></div>
              </CardContent>
            </Card>

            {/* Quick stats grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatCard icon={<Calendar className="h-4 w-4" aria-hidden />} label="Bookings" value={data.stats.bookings.total} href="/student/bookings" />
              <StatCard icon={<CreditCard className="h-4 w-4" aria-hidden />} label="Payments" value={data.stats.payments_count} />
              <StatCard icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Messages" value={data.stats.conversations_count} href="/student/messages" />
              <StatCard icon={<Star className="h-4 w-4" aria-hidden />} label="Reviews" value={data.stats.reviews_count} href="/student/reviews" />
              <StatCard icon={<Heart className="h-4 w-4" aria-hidden />} label="Favourites" value={data.stats.favourites_count} />
              <StatCard icon={<Bell className="h-4 w-4" aria-hidden />} label="Notifications" value={data.stats.unread_notifications} />
            </div>
          </div>

          {/* Upcoming bookings */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Upcoming bookings</h2>
              <Button asChild variant="ghost" size="sm"><Link href="/student/bookings">View all</Link></Button>
            </div>
            {data.upcoming_bookings.length === 0 ? (
              <Card><CardContent className="p-4 text-center text-sm text-muted-foreground">No upcoming bookings. <Link href="/properties" className="text-primary underline">Browse properties</Link></CardContent></Card>
            ) : (
              <div className="space-y-2">
                {data.upcoming_bookings.map(b => (
                  <Card key={b.id}>
                    <CardContent className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
                      <div>
                        <p className="text-sm font-medium">{b.reference}</p>
                        <p className="text-xs text-muted-foreground">{b.check_in_date} to {b.check_out_date}</p>
                      </div>
                      {statusBadge(b.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Recent bookings */}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Recent bookings</h2>
            {data.recent_bookings.length === 0 ? (
              <Card><CardContent className="p-4 text-center text-sm text-muted-foreground">No bookings yet.</CardContent></Card>
            ) : (
              <div className="space-y-2">
                {data.recent_bookings.slice(0, 5).map(b => (
                  <Card key={b.id}>
                    <CardContent className="flex items-center justify-between p-3">
                      <div>
                        <p className="text-sm font-medium">{b.reference}</p>
                        <p className="text-xs text-muted-foreground">{b.check_in_date} to {b.check_out_date}</p>
                      </div>
                      {statusBadge(b.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Quick links */}
          <section className="space-y-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Shortcuts</p><h2 className="mt-1 font-display text-xl font-semibold tracking-tight">Everything you need</h2></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <QuickLink href="/student/profile" icon={<Home className="h-4 w-4" aria-hidden />} label="Profile" />
            <QuickLink href="/student/onboarding" icon={<Home className="h-4 w-4" aria-hidden />} label="Onboarding" />
            <QuickLink href="/student/kyc" icon={<Home className="h-4 w-4" aria-hidden />} label="Verification" />
            <QuickLink href="/student/security" icon={<ShieldCheck className="h-4 w-4" aria-hidden />} label="Security" />
            <QuickLink href="/student/maintenance" icon={<Home className="h-4 w-4" aria-hidden />} label="Maintenance" />
            <QuickLink href="/student/complaints" icon={<LifeBuoy className="h-4 w-4" aria-hidden />} label="Complaints" />
            <QuickLink href="/student/payments" icon={<CreditCard className="h-4 w-4" aria-hidden />} label="Payments" />
            <QuickLink href="/student/messages" icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Messages" />
            <QuickLink href="/student/reviews" icon={<Star className="h-4 w-4" aria-hidden />} label="Reviews" />
            <QuickLink href="/student/support" icon={<LifeBuoy className="h-4 w-4" aria-hidden />} label="Support" />
            <QuickLink href="/properties" icon={<Home className="h-4 w-4" aria-hidden />} label="Find accommodation" />
          </div></section>
        </>
      ) : null}
    </div>
  );
}

function StatCard({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: number; href?: string }) {
  const content = (
    <Card className="h-full rounded-2xl border-border/70 bg-card/95 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg"><CardContent className="p-4 space-y-2">
      <div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
      <p className="text-xl font-bold">{value}</p>
    </CardContent></Card>
  );
  return href ? <Link href={href} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{content}</Link> : content;
}

function QuickLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href}>
      <Card className="h-full border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
        <CardContent className="flex items-center gap-3 p-4 text-sm font-semibold">
          {icon} {label}
        </CardContent>
      </Card>
    </Link>
  );
}
