"use client";
import * as React from "react";
import { Loader2, AlertCircle, ScrollText, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface AuditEntry {
  id: string; actor_user_id: string | null; action: string;
  resource_type: string | null; resource_id: string | null;
  severity: string; created_at: string;
}

function severityBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    info: "secondary", warning: "outline", critical: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}
function fmtDateTime(d: string): string {
  return new Date(d).toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function AdminAuditLogsPage() {
  const [entries, setEntries] = React.useState<AuditEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionFilter, setActionFilter] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const perPage = 50;

  async function loadPage(p: number, action: string) {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(p)); params.set("per_page", String(perPage));
      if (action.trim()) params.set("action", action.trim());
      const res = await fetch(`/api/v1/admin/audit-logs?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: AuditEntry[]; pagination?: { total: number }; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { setEntries(json?.data ?? []); if (json?.pagination?.total !== undefined) setTotal(json.pagination.total); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadPage(1, ""); }, []);

  const totalPages = Math.ceil(total / perPage);

  if (loading && entries.length === 0) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Admin" title="Audit logs" description="Immutable record of sensitive platform activity, with actor and target context." actions={<Button size="sm" variant="outline" onClick={() => loadPage(page, actionFilter)} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />Refresh</Button>} />
      <div className="flex items-center gap-2">
        <Input value={actionFilter} onChange={e => setActionFilter(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { setPage(1); loadPage(1, actionFilter); } }} placeholder="Filter by action (e.g. property.created, account.suspended)..." className="flex-1" />
        <Button size="sm" onClick={() => { setPage(1); loadPage(1, actionFilter); }}>Filter</Button>
        <span className="ml-auto text-xs text-muted-foreground">{total} entries</span>
      </div>
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       entries.length === 0 ? <EmptyState icon={<ScrollText className="h-5 w-5" aria-hidden />} title="No audit entries" description="Audit events will appear here as platform activity occurs." /> :
       <>
        <Card><CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Timestamp</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Actor</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Action</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Resource</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Severity</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(e => (
                <tr key={e.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.actor_user_id ? e.actor_user_id.slice(0, 8) : "System"}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.action}</td>
                  <td className="px-3 py-2 text-xs">{e.resource_type ?? "—"}{e.resource_id ? ` · ${e.resource_id.slice(0, 8)}` : ""}</td>
                  <td className="px-3 py-2">{severityBadge(e.severity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent></Card>
        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Page {page} of {totalPages}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { const p = Math.max(1, page - 1); setPage(p); loadPage(p, actionFilter); }} disabled={page <= 1 || loading}><ChevronLeft className="h-4 w-4" aria-hidden /></Button>
              <Button size="sm" variant="outline" onClick={() => { const p = Math.min(totalPages, page + 1); setPage(p); loadPage(p, actionFilter); }} disabled={page >= totalPages || loading}><ChevronRight className="h-4 w-4" aria-hidden /></Button>
            </div>
          </div>
        )}
       </>}
    </div>
  );
}
