"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Calendar, MessageSquare, Star, Bell, Heart, CreditCard, Share2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";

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
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{(s || "status unavailable").replace(/_/g, " ")}</Badge>;
}

export default function StudentDashboardPage() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);

    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/v1/student/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!active) return;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else if (json?.data && typeof json.data === "object") {
          const raw = json.data as Overview;
          const safeNumber = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
          setData({
            ...raw,
            profile: {
              name: raw.profile?.name ?? null,
              email: raw.profile?.email ?? null,
              account_status: raw.profile?.account_status ?? null,
              email_verified: Boolean(raw.profile?.email_verified),
            },
            student_profile: raw.student_profile ?? null,
            stats: {
              ...raw.stats,
              favourites_count: safeNumber(raw.stats?.favourites_count),
              profile_completeness_pct: Math.max(0, Math.min(100, safeNumber(raw.stats?.profile_completeness_pct))),
              payments_count: safeNumber(raw.stats?.payments_count),
              conversations_count: safeNumber(raw.stats?.conversations_count),
              reviews_count: safeNumber(raw.stats?.reviews_count),
              support_tickets_count: safeNumber(raw.stats?.support_tickets_count),
              unread_notifications: safeNumber(raw.stats?.unread_notifications),
              bookings: {
                total: safeNumber(raw.stats?.bookings?.total),
                active: safeNumber(raw.stats?.bookings?.active),
                completed: safeNumber(raw.stats?.bookings?.completed),
                pending: safeNumber(raw.stats?.bookings?.pending),
                cancelled: safeNumber(raw.stats?.bookings?.cancelled),
              },
            },
            recent_bookings: Array.isArray(raw.recent_bookings) ? raw.recent_bookings : [],
            upcoming_bookings: Array.isArray(raw.upcoming_bookings) ? raw.upcoming_bookings : [],
          });
        } else setError("The dashboard response was incomplete. Please try again.");
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error && cause.name === "AbortError"
          ? "The dashboard took too long to load."
          : "Could not connect to NetLodge. Check your connection and try again.");
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [reloadKey]);

  if (loading && !data) return <WorkspaceLoadingScreen fullPage={false} message="Loading your dashboard" />;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero eyebrow="Student workspace" title="Your next stay, in one place" description="Manage your bookings, payments and account." onRefresh={() => setReloadKey(value => value + 1)} refreshing={loading} action={<div className="flex flex-wrap gap-2"><Link href="/search" className="inline-flex h-10 items-center rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">Explore stays</Link><Link href="/student/referrals" className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5"><Share2 className="h-4 w-4" aria-hidden />Refer friends</Link></div>} />

      {error && !data ? (
        <Card className="border-destructive/20"><CardContent className="flex flex-col items-start gap-3 p-6 text-sm text-destructive sm:flex-row sm:items-center"><span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)} disabled={loading}>Try again</Button></CardContent></Card>
      ) : data ? (
        <>
          {error ? <Card className="border-destructive/20"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role="alert"><span>{`Showing your last successful dashboard data. ${error}`}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Retry</Button></CardContent></Card> : null}
          {/* Profile summary + verification */}
          <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="text-sm font-semibold">Profile</p>
                <p className="font-display text-2xl font-semibold tracking-tight">{data.profile.name?.trim() || "Welcome"}</p>
                <p className="text-sm text-muted-foreground">{data.profile.email || "Email unavailable"}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Badge variant={data.profile.account_status === "active" ? "default" : "secondary"}>{data.profile.account_status ? data.profile.account_status.replace(/_/g, " ") : "Status unavailable"}</Badge>
                  {data.profile.account_status !== "active" && (
                    <p className="text-xs text-muted-foreground">Some features may be limited until your account is activated.</p>
                  )}
                  {data.student_profile?.verification_status ? (
                    <Badge variant={data.student_profile.verification_status === "approved" ? "default" : "secondary"}>
                      KYC: {data.student_profile.verification_status.replace(/_/g, " ")}
                    </Badge>
                  ) : <Badge variant="outline">Verification: not started</Badge>}
                </div>
                <div className="space-y-2 pt-2"><div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Profile completeness</span><span className="font-semibold tabular-nums">{data.stats.profile_completeness_pct}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(0, Math.min(100, data.stats.profile_completeness_pct))}%` }} /></div></div>
              </CardContent>
            </Card>

            {/* Quick stats grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatCard icon={<Calendar className="h-4 w-4" aria-hidden />} label="Bookings" value={data.stats.bookings.total} href="/student/bookings" />
              <StatCard icon={<CreditCard className="h-4 w-4" aria-hidden />} label="Payments" value={data.stats.payments_count} href="/student/payments" />
              <StatCard icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Messages" value={data.stats.conversations_count} href="/student/messages" />
              <StatCard icon={<Star className="h-4 w-4" aria-hidden />} label="Reviews" value={data.stats.reviews_count} href="/student/reviews" />
              <StatCard icon={<Heart className="h-4 w-4" aria-hidden />} label="Favourites" value={data.stats.favourites_count} href="/student/favourites" />
              <StatCard icon={<Bell className="h-4 w-4" aria-hidden />} label="Notifications" value={data.stats.unread_notifications} href="/student/notifications" />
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
                        <p className="text-sm font-medium">{b.reference || "Booking reference unavailable"}</p>
                        <p className="text-xs text-muted-foreground">{b.check_in_date || "Date unavailable"} to {b.check_out_date || "Date unavailable"}</p>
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

