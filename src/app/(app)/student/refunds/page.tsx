"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, Receipt, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { formatNgn } from "@/lib/utils/format";

interface RefundTicket {
  id: string;
  reference: string;
  subject: string;
  description: string | null;
  status: string;
  priority: string;
  booking_id: string | null;
  booking_reference: string | null;
  booking_status: string | null;
  amount_kobo: number;
  ticket_status: string | null;
  created_at: string;
  processed_at: string | null;
}

const STATUS_COLORS: Record<string, string> = {
  pending: "secondary",
  approved: "default",
  processing: "secondary",
  processed: "default",
  rejected: "destructive",
  failed: "destructive",
  cancelled: "secondary",
};

export default function StudentRefundsPage() {
  const [refunds, setRefunds] = React.useState<RefundTicket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/student/refunds", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: RefundTicket[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setRefunds(Array.isArray(json?.data) ? json.data : []);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Student"
        title="Refund requests"
        description="Track refund enquiries linked to your bookings and payments."
        actions={<div className="flex gap-2"><Button asChild size="sm"><Link href="/student/refunds/new"><Plus className="mr-2 h-4 w-4" aria-hidden />Request refund</Link></Button><Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button></div>}
      />

      {loading ? (
        <WorkspaceLoadingScreen fullPage={false} message="Loading refund requests" />
      ) : error ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={load}>Try again</Button></CardContent></Card>
      ) : refunds.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-5 w-5" aria-hidden />}
          title="No refund requests"
          description="Refund requests will appear here after you submit an enquiry."
          action={<Button asChild size="sm"><Link href="/student/refunds/new">Request a refund</Link></Button>}
        />
      ) : (
        <div className="space-y-3">
          {refunds.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.subject || "Refund request"}</p>
                    <p className="text-xs text-muted-foreground">{r.reference || "Reference unavailable"} · {r.created_at && Number.isFinite(Date.parse(r.created_at)) ? new Date(r.created_at).toLocaleDateString() : "Date unavailable"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{r.priority || "normal"}</Badge>
                    <Badge variant={(STATUS_COLORS[r.status] as any) ?? "secondary"}>{(r.status || "status unavailable").replace(/_/g, " ")}</Badge>
                  </div>
                </div>
                <p className="text-sm font-semibold">{r.amount_kobo != null && Number.isFinite(Number(r.amount_kobo)) ? formatNgn(r.amount_kobo) : "Amount awaiting confirmation"}</p>
                {r.description && <p className="text-sm text-muted-foreground line-clamp-2">{r.description}</p>}
                {r.ticket_status && r.ticket_status !== r.status && <p className="text-xs text-muted-foreground">Support ticket: {(r.ticket_status || "status unavailable").replace(/_/g, " ")}</p>}
                {r.booking_reference && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Booking: {r.booking_reference}</span>
                    {r.booking_status && <Badge variant="outline">{r.booking_status}</Badge>}
                  </div>
                )}
                {r.processed_at && <p className="text-xs text-muted-foreground">Processed: {Number.isFinite(Date.parse(r.processed_at)) ? new Date(r.processed_at).toLocaleDateString() : "Date unavailable"}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
