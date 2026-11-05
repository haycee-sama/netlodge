"use client";

import * as React from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatCard, SectionHeading } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatNgn } from "@/lib/utils/format";
import {
  Users, Building2, DoorOpen, CalendarCheck, BadgeCheck, Ticket, Wallet,
  AlertTriangle, Loader2, Activity, ShieldCheck, ShieldAlert, Megaphone,
  Plug, FileText, ScrollText, TrendingUp, Banknote, LifeBuoy, KeyRound,
  UserCog, BarChart3, Settings,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";

interface Metrics {
  users: Record<string, number>;
  users_by_status: Record<string, number>;
  properties: { by_status: Record<string, number>; by_verification: Record<string, number>; total: number };
  rentable_units: { by_status: Record<string, number>; total: number };
  bookings: { by_status: Record<string, number>; total: number };
  payments: { by_status: Record<string, number>; total_kobo: number; count: number };
  verification_cases: { by_status: Record<string, number>; total: number };
  support_tickets: { open: number; total: number };
}

export default function SuperAdminOverviewPage() {
  const { session } = useAuth();
  const [m, setM] = React.useState<Metrics | null>(null);
  const [security, setSecurity] = React.useState<{
    login_events: number; login_alerts: number; unresolved_alerts: number;
    fraud_signals: number; open_fraud: number; integration_summary: { total: number; operational: number; degraded: number; outage: number };
    rate_limiter_mode: string;
  } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isAuth) { setLoading(false); return; }
    Promise.all([
      fetch("/api/admin/metrics", { credentials: "include" }).then(r => r.json()),
      fetch("/api/admin/security", { credentials: "include" }).then(r => r.json()).catch(() => null),
    ]).then(([metricsData, securityData]) => {
      if (metricsData.error) setError(metricsData.error);
      else setM(metricsData);
      if (securityData && !securityData.error) setSecurity(securityData);
      setLoading(false);
    }).catch((e) => { setError(e instanceof Error ? e.message : "Network error"); setLoading(false); });
  }, [isAuth]);

  if (!isAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Platform control center" title="Platform overview" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Sign in with a real Super Admin account to view platform metrics.
        </CardContent></Card>
      </div>
    );
  }

  const totalUsers = m ? Object.values(m.users ?? {}).reduce((a: number, b: any) => a + Number(b), 0) : 0;
  const totalRevenue = m?.payments?.total_kobo ?? 0;
  const successRate = m?.payments?.count ? Math.round(((m.payments.by_status?.successful ?? 0) / m.payments.count) * 100) : 0;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <AdminPageHeader
        eyebrow="Platform control center"
        title="Platform overview"
        description="Real-time visibility into NetLodge's marketplace, operations, and system health."
      />

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : m ? (
        <>
          {/* ─── Hero stats (4 key numbers) ─── */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="bg-gradient-to-br from-primary/10 to-card">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <Users className="h-5 w-5 text-primary" />
                  <Badge variant="outline" className="text-xs">{m.users_by_status?.active ?? 0} active</Badge>
                </div>
                <p className="mt-3 text-3xl font-bold">{totalUsers}</p>
                <p className="text-xs text-muted-foreground">Total users</p>
              </CardContent>
            </Card>
            <Card className="bg-gradient-to-br from-blue-500/10 to-card">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <Building2 className="h-5 w-5 text-blue-500" />
                  <Badge variant="outline" className="text-xs">{m.properties?.by_verification?.approved ?? 0} verified</Badge>
                </div>
                <p className="mt-3 text-3xl font-bold">{m.properties?.total ?? 0}</p>
                <p className="text-xs text-muted-foreground">Properties</p>
              </CardContent>
            </Card>
            <Card className="bg-gradient-to-br from-amber-500/10 to-card">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <Wallet className="h-5 w-5 text-amber-500" />
                  <Badge variant="outline" className="text-xs">{successRate}% success</Badge>
                </div>
                <p className="mt-3 text-3xl font-bold">{formatNgn(totalRevenue)}</p>
                <p className="text-xs text-muted-foreground">Total revenue</p>
              </CardContent>
            </Card>
            <Card className="bg-gradient-to-br from-green-500/10 to-card">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <CalendarCheck className="h-5 w-5 text-green-500" />
                  <Badge variant="outline" className="text-xs">{m.bookings?.total ?? 0} total</Badge>
                </div>
                <p className="mt-3 text-3xl font-bold">{(m.bookings?.by_status?.confirmed ?? 0) + (m.bookings?.by_status?.active ?? 0)}</p>
                <p className="text-xs text-muted-foreground">Active bookings</p>
              </CardContent>
            </Card>
          </div>

          {/* ─── Security overview ─── */}
          <section>
            <div className="flex items-center justify-between">
              <SectionHeading title="Trust & security" />
              <Link href="/admin/security" className="text-xs text-primary hover:underline">View all →</Link>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Login events" value={security?.login_events ?? 0} icon={<Activity className="h-4 w-4" />} hint="Total recorded" />
              <StatCard label="Login alerts" value={security?.login_alerts ?? 0} icon={<ShieldAlert className="h-4 w-4" />}
                hint={`${security?.unresolved_alerts ?? 0} unresolved`}
              />
              <StatCard label="Fraud signals" value={security?.fraud_signals ?? 0} icon={<AlertTriangle className="h-4 w-4" />}
                hint={`${security?.open_fraud ?? 0} open`}
              />
              <StatCard label="Integrations" value={security?.integration_summary?.operational ?? 0} icon={<Plug className="h-4 w-4" />}
                hint={`${security?.integration_summary?.total ?? 0} total, ${security?.integration_summary?.degraded ?? 0} degraded`}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <Link href="/admin/security/login-events"><Badge variant="outline" className="cursor-pointer hover:bg-muted">Login events →</Badge></Link>
              <Link href="/admin/security/login-alerts"><Badge variant="outline" className="cursor-pointer hover:bg-muted">Login alerts →</Badge></Link>
              <Link href="/admin/security/fraud"><Badge variant="outline" className="cursor-pointer hover:bg-muted">Fraud signals →</Badge></Link>
              <Link href="/admin/integrations"><Badge variant="outline" className="cursor-pointer hover:bg-muted">Integrations →</Badge></Link>
              <Link href="/admin/system-health"><Badge variant="outline" className="cursor-pointer hover:bg-muted">System health →</Badge></Link>
              <Badge variant="outline" className="text-xs">
                Rate limiter: {security?.rate_limiter_mode === "distributed" ? "Distributed (Upstash)" : "Process-local"}
              </Badge>
            </div>
          </section>

          {/* ─── User breakdown ─── */}
          <section>
            <div className="flex items-center justify-between">
              <SectionHeading title="User breakdown" />
              <Link href="/admin/users" className="text-xs text-primary hover:underline">Manage users →</Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(ROLE_LABELS).map(([role, label]) => (
                <StatCard key={role} label={label} value={m.users?.[role] ?? 0} icon={<Users className="h-4 w-4" />} />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {Object.entries(m.users_by_status ?? {}).map(([status, count]) => (
                <Badge key={status} variant="outline" className={status === "suspended" ? "border-destructive/30 text-destructive" : "text-success"}>
                  {status}: {count}
                </Badge>
              ))}
            </div>
          </section>

          {/* ─── Marketplace + Finance (side by side on large screens) ─── */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <div className="flex items-center justify-between">
                <SectionHeading title="Marketplace" />
                <Link href="/admin/properties" className="text-xs text-primary hover:underline">View properties →</Link>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <StatCard label="Properties" value={m.properties?.total ?? 0} icon={<Building2 className="h-4 w-4" />} />
                <StatCard label="Units" value={m.rentable_units?.total ?? 0} hint={`${m.rentable_units?.by_status?.available ?? 0} available`} icon={<DoorOpen className="h-4 w-4" />} />
                <StatCard label="Bookings" value={m.bookings?.total ?? 0} hint={`${(m.bookings?.by_status?.confirmed ?? 0) + (m.bookings?.by_status?.active ?? 0)} active`} icon={<CalendarCheck className="h-4 w-4" />} />
                <StatCard label="Pending KYC" value={m.verification_cases?.by_status?.pending ?? 0} hint={`${m.verification_cases?.total ?? 0} total cases`} icon={<BadgeCheck className="h-4 w-4" />} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(m.properties?.by_verification ?? {}).map(([status, count]) => (
                  <Badge key={status} variant="outline" className={status === "approved" ? "text-success" : status === "rejected" ? "text-destructive" : ""}>
                    {status}: {count}
                  </Badge>
                ))}
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between">
                <SectionHeading title="Finance & operations" />
                <Link href="/admin/finance" className="text-xs text-primary hover:underline">Finance dashboard →</Link>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <StatCard label="Payments" value={m.payments?.by_status?.successful ?? 0} hint={`${m.payments?.count ?? 0} total`} icon={<Wallet className="h-4 w-4" />} />
                <StatCard label="Revenue" value={formatNgn(m.payments?.total_kobo ?? 0)} icon={<Banknote className="h-4 w-4" />} />
                <StatCard label="Open tickets" value={m.support_tickets?.open ?? 0} hint={`${m.support_tickets?.total ?? 0} total`} icon={<Ticket className="h-4 w-4" />} />
                <StatCard label="Success rate" value={`${successRate}%`} icon={<TrendingUp className="h-4 w-4" />} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(m.payments?.by_status ?? {}).map(([status, count]) => (
                  <Badge key={status} variant="outline" className={status === "successful" ? "text-success" : status === "failed" ? "text-destructive" : ""}>
                    {status}: {count}
                  </Badge>
                ))}
              </div>
            </section>
          </div>

          {/* ─── Quick links (organized by function) ─── */}
          <section>
            <SectionHeading title="Quick links" />
            <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { href: "/admin/users", icon: Users, label: "Users" },
                { href: "/admin/verification/queue", icon: BadgeCheck, label: "Verifications" },
                { href: "/admin/support/tickets", icon: LifeBuoy, label: "Support" },
                { href: "/admin/finance/payments", icon: Wallet, label: "Payments" },
                { href: "/admin/security", icon: ShieldCheck, label: "Security" },
                { href: "/admin/announcements", icon: Megaphone, label: "Announcements" },
                { href: "/admin/reports/funnel", icon: BarChart3, label: "Analytics" },
                { href: "/admin/dsar", icon: FileText, label: "DSAR requests" },
                { href: "/admin/integrations", icon: Plug, label: "Integrations" },
                { href: "/admin/system-health", icon: Activity, label: "System health" },
                { href: "/admin/settings", icon: Settings, label: "Settings" },
                { href: "/admin/staff", icon: UserCog, label: "Staff" },
              ].map((q) => (
                <Link key={q.href} href={q.href}>
                  <Card className="h-full transition-all hover:shadow-md hover:-translate-y-0.5">
                    <CardContent className="flex flex-col items-center gap-2 p-4 text-center">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <q.icon className="h-5 w-5" />
                      </div>
                      <p className="text-xs font-medium">{q.label}</p>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

const ROLE_LABELS: Record<string, string> = {
  student: "Students",
  landlord: "Landlords",
  manager: "Managers",
  agent: "Agents",
  verification_officer: "Verification Officers",
  support_staff: "Support Staff",
  finance_admin: "Finance Admins",
  super_admin: "Super Admins",
};
