"use client";
import * as React from "react";
import { Loader2, AlertCircle, TrendingUp, Building2, CalendarCheck, Banknote, Users, Star, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";

interface OverviewData {
  properties?: { total?: number; published?: number; draft?: number; pending_verification?: number };
  units?: { total?: number };
  bookings?: { total?: number; active?: number; completed?: number; pending?: number };
  agents?: { active?: number };
  conversations?: { total?: number };
  reviews?: { total?: number };
  notifications?: { unread?: number };
  support_tickets?: { open?: number };
  verification_status?: string;
  payouts_enabled?: boolean;
  available_balance_kobo?: number;
  pending_payouts?: number;
  recent_bookings?: { id: string; reference: string; status: string }[];
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

export default function LandlordReportsPage() {
  const [data, setData] = React.useState<OverviewData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: OverviewData; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Reports" title="Performance overview" description="Your marketplace activity at a glance." />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : data ? (
        <>
          {/* Financial */}
          <div>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Financial</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Available balance" value={koboToNaira(data.available_balance_kobo ?? 0)} />
              <StatCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Pending payouts" value={String(data.pending_payouts ?? 0)} />
              <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Payouts enabled" value={data.payouts_enabled ? "Yes" : "No"} />
            </div>
          </div>

          {/* Properties & Units */}
          <div>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Properties & units</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Total properties" value={String(data.properties?.total ?? 0)} />
              <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Published" value={String(data.properties?.published ?? 0)} />
              <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Drafts" value={String(data.properties?.draft ?? 0)} />
              <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Units" value={String(data.units?.total ?? 0)} />
            </div>
          </div>

          {/* Bookings */}
          <div>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Bookings</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard icon={<CalendarCheck className="h-4 w-4" aria-hidden />} label="Total" value={String(data.bookings?.total ?? 0)} />
              <StatCard icon={<CalendarCheck className="h-4 w-4" aria-hidden />} label="Active" value={String(data.bookings?.active ?? 0)} />
              <StatCard icon={<CalendarCheck className="h-4 w-4" aria-hidden />} label="Completed" value={String(data.bookings?.completed ?? 0)} />
              <StatCard icon={<CalendarCheck className="h-4 w-4" aria-hidden />} label="Pending" value={String(data.bookings?.pending ?? 0)} />
            </div>
          </div>

          {/* Engagement */}
          <div>
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Engagement</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard icon={<Users className="h-4 w-4" aria-hidden />} label="Active agents" value={String(data.agents?.active ?? 0)} />
              <StatCard icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Conversations" value={String(data.conversations?.total ?? 0)} />
              <StatCard icon={<Star className="h-4 w-4" aria-hidden />} label="Reviews" value={String(data.reviews?.total ?? 0)} />
              <StatCard icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Unread notifications" value={String(data.notifications?.unread ?? 0)} />
            </div>
          </div>

          {/* Verification status */}
          <Card>
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm font-medium">Verification status</p>
                <p className="text-xs text-muted-foreground">Affects your ability to publish and receive payouts</p>
              </div>
              <Badge variant={data.verification_status === "approved" ? "default" : "outline"}>{(data.verification_status ?? "not_submitted").replace(/_/g, " ")}</Badge>
            </CardContent>
          </Card>
        </>
      ) : (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">No data available.</CardContent></Card>
      )}
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          {icon}
          <span className="text-xs">{label}</span>
        </div>
        <p className="mt-1 text-lg font-bold">{value}</p>
      </CardContent>
    </Card>
  );
}
