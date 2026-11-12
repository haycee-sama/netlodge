"use client";
import * as React from "react";
import { Loader2, AlertCircle, BadgeCheck, XCircle, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface Case { id: string; entity_type: string; entity_user_id: string | null; status: string; submitted_at: string; updated_at: string }

function statusIcon(s: string) {
  if (s === "approved") return <BadgeCheck className="h-4 w-4 text-green-500" aria-hidden />;
  if (s === "rejected") return <XCircle className="h-4 w-4 text-destructive" aria-hidden />;
  return <Clock className="h-4 w-4 text-amber-500" aria-hidden />;
}

export default function VerificationQueuePage() {
  const [cases, setCases] = React.useState<Case[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("pending");

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/v1/verification/cases?status=${statusFilter}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Case[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setCases(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }, [statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Verification" title="Review queue" description="Pending verification cases awaiting review." />
      <div className="flex items-center gap-2">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="pending">Pending</option>
          <option value="under_review">Under review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="">All</option>
        </select>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
        <span className="ml-auto text-xs text-muted-foreground">{cases.length} cases</span>
      </div>
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       cases.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No cases match this filter.</CardContent></Card> :
       <div className="space-y-3">
         {cases.map(c => (
           <Card key={c.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   {statusIcon(c.status)}
                   <Badge variant="outline">{c.entity_type}</Badge>
                   <Badge variant={c.status === "approved" ? "default" : c.status === "rejected" ? "destructive" : "secondary"}>{c.status.replace(/_/g, " ")}</Badge>
                 </div>
                 <p className="text-xs text-muted-foreground">Submitted {new Date(c.submitted_at).toLocaleString()}</p>
               </div>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
