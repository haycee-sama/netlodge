"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Plus, Flag } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface RiskFlag { id: string; reference: string; category: string; severity: string; status: string; title: string; subject_type: string; assigned_to: string | null; created_at: string }

function severityBadge(s: string) { const v = s === "critical" ? "destructive" : s === "high" ? "default" : s === "medium" ? "secondary" : "outline"; return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s}</Badge>; }
function statusBadge(s: string) { const v = s === "open" ? "secondary" : s === "escalated" ? "destructive" : s === "resolved" || s === "dismissed" ? "outline" : "default"; return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s}</Badge>; }

export default function RiskFlagsPage() {
  const [flags, setFlags] = React.useState<RiskFlag[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/v1/admin/risk/flags?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: RiskFlag[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setFlags(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }, [statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Risk" title="Risk flags" description="Observed risk indicators. Flags are observational only — they do not automatically freeze accounts or reverse payments." />
      <div className="flex items-center gap-2">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="investigating">Investigating</option>
          <option value="escalated">Escalated</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
      </div>
      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div> :
       error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       flags.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground"><Flag className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden />No risk flags.</CardContent></Card> :
       <div className="space-y-3">
         {flags.map(f => (
           <Card key={f.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{f.reference}</span>
                   {severityBadge(f.severity)} {statusBadge(f.status)}
                 </div>
                 <p className="truncate text-sm">{f.title}</p>
                 <p className="text-xs text-muted-foreground">{f.category.replace(/_/g," ")} · {f.subject_type} · {new Date(f.created_at).toLocaleString()}</p>
               </div>
               <Button asChild size="sm" variant="ghost"><Link href={`/admin/risk/flags/${f.id}`}>Open</Link></Button>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
