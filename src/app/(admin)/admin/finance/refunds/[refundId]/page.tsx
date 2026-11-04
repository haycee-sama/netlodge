"use client";
import * as React from "react";
import { CalendarClock, Loader2, ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formatNgn, formatDateTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { RefundStatusBadge } from "@/components/shared/status-badges";

export default function FinanceRefundDetailPage() {
  const params = useParams<{ refundId: string }>();
  const { session } = useAuth();
  const [refund, setRefund] = React.useState<any>(null);
  const [components, setComponents] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth || !params.refundId) { setLoading(false); return; }
    const supabase = createClient();
    Promise.all([
      supabase.from("refunds").select("*, payments(reference, amount_kobo, booking_id, bookings(reference, properties(name)))").eq("id", params.refundId).single(),
      supabase.from("refund_components").select("*").eq("refund_id", params.refundId).order("component_type"),
    ]).then(([rRes, cRes]) => {
      if (rRes.error) setError(sanitizeError(rRes.error));
      else setRefund(rRes.data);
      setComponents(cRes.data ?? []);
      setLoading(false);
    });
  }, [isSupabaseAuth, params.refundId]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-3xl"><AdminPageHeader title="Refund detail" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (error || !refund) return <div className="mx-auto max-w-3xl space-y-4"><AdminPageHeader title="Refund detail" /><Card><CardContent className="p-4 text-sm text-destructive">{error ?? "Not found"}</CardContent></Card><Button asChild variant="outline" size="sm"><Link href="/admin/finance/refunds"><ChevronLeft className="mr-2 h-4 w-4" /> Back</Link></Button></div>;

  const payment = refund.payments;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <AdminPageHeader eyebrow="Finance operations" title={`Refund ${refund.reference}`} breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Refunds", href: "/admin/finance/refunds" }, { label: refund.reference }]} actions={<Button asChild variant="outline" size="sm"><Link href="/admin/finance/refunds"><ChevronLeft className="mr-2 h-3.5 w-3.5" /> Back</Link></Button>} />

      <Card><CardHeader><CardTitle className="text-base">Refund summary</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Amount</span><span className="font-medium">{formatNgn(refund.amount_kobo)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Status</span><RefundStatusBadge status={refund.status} /></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Reason</span><span className="capitalize">{refund.reason?.replace(/_/g, " ") ?? "—"}</span></div>
          {refund.reason_detail && <div className="flex justify-between"><span className="text-muted-foreground">Detail</span><span>{refund.reason_detail}</span></div>}
          <div className="flex justify-between"><span className="text-muted-foreground">Created</span><span>{formatDateTime(refund.created_at)}</span></div>
          {refund.reviewed_at && <div className="flex justify-between"><span className="text-muted-foreground">Reviewed</span><span>{formatDateTime(refund.reviewed_at)}</span></div>}
          {payment && <div className="flex justify-between border-t pt-2"><span className="text-muted-foreground">Payment</span><span>{payment.reference} · {formatNgn(payment.amount_kobo)}</span></div>}
          {payment?.bookings && <div className="flex justify-between"><span className="text-muted-foreground">Booking</span><span>{payment.bookings.reference} · {payment.bookings.properties?.name}</span></div>}
        </CardContent>
      </Card>

      {/* Refund components breakdown */}
      <Card><CardHeader><CardTitle className="text-base">Component breakdown</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {components.length === 0 ? <p className="text-muted-foreground">No component breakdown recorded. This refund was created before the component tracking system.</p> :
            components.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                <div>
                  <p className="font-medium capitalize">{c.component_type?.replace(/_/g, " ") ?? "—"}</p>
                  <p className="text-xs text-muted-foreground">{c.refundable ? "Refundable" : "Non-refundable"}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium">{formatNgn(c.amount_kobo)}</p>
                  {c.refunded_kobo != null && <p className="text-xs text-success">Refunded: {formatNgn(c.refunded_kobo)}</p>}
                </div>
              </div>
            ))
          }
        </CardContent>
      </Card>
    </div>
  );
}
