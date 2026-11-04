"use client";

import * as React from "react";
import { BarChart3, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function FinanceFeeReportPage() {
  const { session } = useAuth();
  const [data, setData] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    supabase
      .from("payments")
      .select("amount_kobo, fee_kobo, status, channel, payment_method, initiated_at")
      .eq("status", "successful")
      .order("initiated_at", { ascending: false })
      .limit(500)
      .then(({ data: rows, error: dbError }) => {
        if (dbError) setError(sanitizeError(dbError));
        else setData(rows ?? []);
        setLoading(false);
      });
  }, [isSupabaseAuth]);

  const totalAmount = data.reduce((s, p) => s + (p.amount_kobo ?? 0), 0);
  const totalFees = data.reduce((s, p) => s + (p.fee_kobo ?? 0), 0);
  const avgFeePct = totalAmount > 0 ? ((totalFees / totalAmount) * 100).toFixed(2) : "0";

  const byChannel = React.useMemo(() => {
    const groups: Record<string, { count: number; amount: number; fees: number }> = {};
    for (const p of data) {
      const ch = p.channel || p.payment_method || "unknown";
      if (!groups[ch]) groups[ch] = { count: 0, amount: 0, fees: 0 };
      groups[ch].count++;
      groups[ch].amount += p.amount_kobo ?? 0;
      groups[ch].fees += p.fee_kobo ?? 0;
    }
    return Object.entries(groups).sort((a, b) => b[1].fees - a[1].fees);
  }, [data]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Fee analysis" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader eyebrow="Finance operations" title="Payment fee analysis" description="Aggregate Paystack fee breakdown by channel. Compare effective fee rates against Paystack's published pricing." breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Reports" }, { label: "Fees" }]} />

      {error ? <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card> : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">Total processed</p><p className="font-display text-2xl font-bold">{formatNgn(totalAmount)}</p><p className="text-xs text-muted-foreground">{data.length} payments</p></CardContent></Card>
            <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">Total Paystack fees</p><p className="font-display text-2xl font-bold text-destructive">{formatNgn(totalFees)}</p></CardContent></Card>
            <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">Effective fee rate</p><p className="font-display text-2xl font-bold">{avgFeePct}%</p></CardContent></Card>
            <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">Net received</p><p className="font-display text-2xl font-bold text-success">{formatNgn(totalAmount - totalFees)}</p></CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Fees by payment channel</CardTitle></CardHeader>
            <CardContent className="p-0">
              {byChannel.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">No successful payments found.</p> : (
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/50">
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="p-3 font-medium">Channel</th>
                      <th className="p-3 font-medium text-right">Count</th>
                      <th className="p-3 font-medium text-right">Amount</th>
                      <th className="p-3 font-medium text-right">Fees</th>
                      <th className="p-3 font-medium text-right">Fee %</th>
                      <th className="p-3 font-medium text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byChannel.map(([channel, stats]) => (
                      <tr key={channel}>
                        <td className="p-3 capitalize">{channel}</td>
                        <td className="p-3 text-right">{stats.count}</td>
                        <td className="p-3 text-right font-medium">{formatNgn(stats.amount)}</td>
                        <td className="p-3 text-right text-destructive">{formatNgn(stats.fees)}</td>
                        <td className="p-3 text-right">{stats.amount > 0 ? ((stats.fees / stats.amount) * 100).toFixed(2) : "0"}%</td>
                        <td className="p-3 text-right text-success">{formatNgn(stats.amount - stats.fees)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card className="border-muted/40 bg-muted/10">
            <CardContent className="p-4 text-xs text-muted-foreground">
              <p className="mb-2 font-medium">Paystack published pricing (for comparison):</p>
              <ul className="space-y-1">
                <li>Local card: 1.5% + ₦100 (capped at ₦2,000 for transactions above ₦2,500)</li>
                <li>International card: 3.9% + ₦100 (no cap)</li>
                <li>Bank transfer: flat ₦10/₦25/₦50 by amount tier</li>
                <li>USSD: same as local card</li>
              </ul>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
