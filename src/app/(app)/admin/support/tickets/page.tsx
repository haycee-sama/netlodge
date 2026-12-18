"use client";

/**
 * NetLodge — Phase 11 support staff ticket queue.
 *
 * Lists all tickets the staff member is authorized to see (RLS: assigned
 * + all support.tickets.read). Supports filtering by status, priority,
 * category, and assigned-only.
 */
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Filter } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface QueueTicket {
  id: string;
  reference: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  requester_id: string;
  requester_role: string;
  first_response_at: string | null;
  sla_due_at: string | null;
  created_at: string;
  updated_at: string;
  properties?: { id: string; name: string; slug: string } | null;
}

function statusBadge(s: string) {
  const v = s === "open" ? "secondary" : s === "resolved" || s === "closed" ? "outline" : s === "escalated" ? "destructive" : "default";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}
function priorityBadge(p: string) {
  const v = p === "urgent" ? "destructive" : p === "high" ? "default" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "destructive"}>{p}</Badge>;
}

export default function StaffTicketsQueuePage() {
  const [tickets, setTickets] = React.useState<QueueTicket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("");
  const [priorityFilter, setPriorityFilter] = React.useState("");
  const [assignedOnly, setAssignedOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const perPage = 20;

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
      if (statusFilter) params.set("status", statusFilter);
      if (priorityFilter) params.set("priority", priorityFilter);
      if (assignedOnly) params.set("assigned_only", "true");
      const res = await fetch(`/api/v1/support/tickets?${params}`, { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { data?: QueueTicket[]; meta?: { pagination?: { total?: number } }; error?: { message?: string } } | null;
      if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); }
      else if (!Array.isArray(json?.data) || !Number.isFinite(json?.meta?.pagination?.total) || (json?.meta?.pagination?.total ?? -1) < 0) { setError("Support queue returned incomplete ticket data. Please retry."); }
      else { setTickets(json.data); setTotal(json.meta!.pagination!.total!); }
    } catch { setError("Network error"); }
    setLoading(false);
  }, [page, statusFilter, priorityFilter, assignedOnly]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Support" title="Ticket queue" description="All support tickets. Click a ticket to view details, reply, assign, or change status." />

      <div className="flex flex-wrap items-center gap-2">
        <Filter className="h-4 w-4 text-muted-foreground" aria-hidden />
        <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="assigned">Assigned</option>
          <option value="in_progress">In progress</option>
          <option value="waiting_for_user">Waiting for user</option>
          <option value="escalated">Escalated</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
          <option value="reopened">Reopened</option>
        </select>
        <select value={priorityFilter} onChange={e => { setPriorityFilter(e.target.value); setPage(1); }} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={assignedOnly} onChange={e => { setAssignedOnly(e.target.checked); setPage(1); }} />
          Assigned to me
        </label>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
        <span className="ml-auto text-xs text-muted-foreground">{total} total</span>
      </div>

      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div> :
       error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}<Button variant="link" size="sm" onClick={load}>Retry</Button></CardContent></Card> :
       tickets.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No tickets match these filters.</CardContent></Card> :
       <div className="space-y-3">
         {tickets.map(t => (
           <Card key={t.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{t.reference}</span>
                   {statusBadge(t.status)} {priorityBadge(t.priority)}
                   {t.sla_due_at && new Date(t.sla_due_at) < new Date() && t.status !== "resolved" && t.status !== "closed" ? <Badge variant="destructive">overdue</Badge> : null}
                 </div>
                 <p className="truncate text-sm">{t.subject}</p>
                 <p className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString()} · {t.category.replace(/_/g," ")} · {t.requester_role}</p>
               </div>
               <Button asChild size="sm" variant="ghost"><Link href={`/admin/support/tickets/${t.id}`}>Open</Link></Button>
             </CardContent>
           </Card>
         ))}
         {total > perPage ? (
           <div className="flex items-center justify-between">
             <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p-1))} disabled={page===1}>Previous</Button>
             <span className="text-sm text-muted-foreground">Page {page}</span>
             <Button variant="outline" size="sm" onClick={() => setPage(p => p+1)} disabled={tickets.length < perPage}>Next</Button>
           </div>
         ) : null}
       </div>}
    </div>
  );
}
