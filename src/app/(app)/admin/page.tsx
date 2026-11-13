"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Users, Building2, ShieldCheck, Banknote, Bell, Settings, FileCheck, BarChart3, Wrench } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";

interface Overview {
  total_users?: number;
  total_students?: number;
  total_landlords?: number;
  total_agents?: number;
  total_properties?: number;
  published_properties?: number;
  total_bookings?: number;
  pending_verifications?: number;
  pending_payouts?: number;
  open_tickets?: number;
  open_risk_flags?: number;
}

export default function AdminDashboardPage() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const stats = [
    { label: "Users", value: data?.total_users ?? 0, icon: <Users className="h-4 w-4" aria-hidden />, href: "/admin/users" },
    { label: "Properties", value: data?.total_properties ?? 0, icon: <Building2 className="h-4 w-4" aria-hidden /> },
    { label: "Bookings", value: data?.total_bookings ?? 0, icon: <BarChart3 className="h-4 w-4" aria-hidden /> },
    { label: "Pending verifications", value: data?.pending_verifications ?? 0, icon: <FileCheck className="h-4 w-4" aria-hidden />, href: "/admin/verification/queue" },
    { label: "Pending payouts", value: data?.pending_payouts ?? 0, icon: <Banknote className="h-4 w-4" aria-hidden />, href: "/admin/finance" },
    { label: "Open tickets", value: data?.open_tickets ?? 0, icon: <Bell className="h-4 w-4" aria-hidden />, href: "/admin/support/tickets" },
    { label: "Risk flags", value: data?.open_risk_flags ?? 0, icon: <ShieldCheck className="h-4 w-4" aria-hidden />, href: "/admin/risk" },
  ];

  const links = [
    { label: "Verification queue", href: "/admin/verification/queue", icon: <FileCheck className="h-4 w-4" aria-hidden /> },
    { label: "Finance dashboard", href: "/admin/finance", icon: <Banknote className="h-4 w-4" aria-hidden /> },
    { label: "Support tickets", href: "/admin/support/tickets", icon: <Bell className="h-4 w-4" aria-hidden /> },
    { label: "Review moderation", href: "/admin/reviews", icon: <BarChart3 className="h-4 w-4" aria-hidden /> },
    { label: "Risk flags", href: "/admin/risk", icon: <ShieldCheck className="h-4 w-4" aria-hidden /> },
    { label: "Operations", href: "/admin/operations", icon: <Wrench className="h-4 w-4" aria-hidden /> },
    { label: "Platform config", href: "/admin/config", icon: <Settings className="h-4 w-4" aria-hidden /> },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Admin" title="Platform dashboard" description="NetLodge administration overview." />
      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {stats.map(s => (
              <Card key={s.label}>
                <CardContent className="p-3">
                  <div className="flex items-center gap-1.5 text-muted-foreground">{s.icon}<span className="text-xs">{s.label}</span></div>
                  <p className="mt-1 text-lg font-bold">{s.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {links.map(l => (
              <Link key={l.href} href={l.href}>
                <Card className="transition-colors hover:bg-muted/30">
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">{l.icon}</div>
                    <span className="text-sm font-medium">{l.label}</span>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
