"use client";
import * as React from "react";
import { Loader2, AlertCircle, Percent, TrendingUp, Clock, CheckCircle2, Banknote } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface Overview {
  gross_allocated_kobo: number; pending_payout_kobo: number; approved_payout_kobo: number; paid_kobo: number; available_kobo: number;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

export default function AgentCommissionsPage() {
  const [overview, setOverview] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/referrer/finance/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setOverview(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Commissions" title="Commission overview" description="Your referral commission earnings and payout status." />
      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : overview ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Gross allocated" value={koboToNaira(overview.gross_allocated_kobo)} />
            <StatCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Available" value={koboToNaira(overview.available_kobo)} highlight />
            <StatCard icon={<Clock className="h-4 w-4" aria-hidden />} label="Pending" value={koboToNaira(overview.pending_payout_kobo)} />
            <StatCard icon={<CheckCircle2 className="h-4 w-4" aria-hidden />} label="Approved" value={koboToNaira(overview.approved_payout_kobo)} />
            <StatCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Paid" value={koboToNaira(overview.paid_kobo)} />
          </div>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Percent className="h-4 w-4" aria-hidden /> How commissions work</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">First-ever qualifying booking by a referred student</span><span className="font-medium">Finding fee (10% of rent)</span></div>
              <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">Repeat booking at the same property</span><span className="font-medium">Finding fee waived</span></div>
              <div className="flex justify-between border-b pb-2"><span className="text-muted-foreground">Later booking at a different property</span><span className="font-medium">No referral reward</span></div>
              <p className="pt-2 text-xs text-muted-foreground">The referral reward applies only to the referred student's first-ever qualifying booking, while the referral remains eligible. The finding fee is allocated to you for that booking; later bookings do not earn another referral reward.</p>
            </CardContent>
          </Card>
        </>
      ) : (
        <EmptyState icon={<Percent className="h-5 w-5" aria-hidden />} title="No commission data" description="Your commission overview will appear here once you have referred students with qualifying bookings." />
      )}
    </div>
  );
}

function StatCard({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value: string; highlight?: boolean }) {
  return (<Card className={highlight ? "border-primary/40 bg-primary/5" : ""}><CardContent className="p-3"><div className="flex items-center gap-1.5 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div><p className={`mt-1 text-sm font-bold ${highlight ? "text-primary" : ""}`}>{value}</p></CardContent></Card>);
}
