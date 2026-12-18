"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Flag, Plus, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface RiskFlag { id: string; reference: string; category: string; severity: string; status: string; title: string; subject_type: string; assigned_to: string | null; created_at: string }

const categories = ["payment_failure", "duplicate_payment", "amount_mismatch", "booking_anomaly", "payout_anomaly", "verification_failure", "reconciliation_anomaly", "support_complaint", "unusual_activity", "other"] as const;
const subjectTypes = ["booking", "payment", "payout", "user", "property", "support_ticket"] as const;

function severityBadge(s: string) { const v = s === "critical" ? "destructive" : s === "high" ? "default" : s === "medium" ? "secondary" : "outline"; return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s}</Badge>; }
function statusBadge(s: string) { const v = s === "open" ? "secondary" : s === "escalated" ? "destructive" : s === "resolved" || s === "dismissed" ? "outline" : "default"; return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s}</Badge>; }

export default function RiskFlagsPage() {
  const [flags, setFlags] = React.useState<RiskFlag[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("");
  const [showCreate, setShowCreate] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({ category: "other", severity: "medium", title: "", description: "", subject_type: "user", subject_id: "" });
  const requestSequence = React.useRef(0);
  const controllerRef = React.useRef<AbortController | null>(null);

  const load = React.useCallback(async () => {
    const requestId = ++requestSequence.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/v1/admin/risk/flags?${params}`, {
        credentials: "include", headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal,
      });
      const json = await res.json().catch(() => null) as { data?: RiskFlag[]; error?: { message?: string } } | null;
      if (requestId !== requestSequence.current) return;
      if (!res.ok || !Array.isArray(json?.data)) throw new Error(json?.error?.message ?? `Risk flags are unavailable (HTTP ${res.status}).`);
      setFlags(json.data);
    } catch (cause) {
      if (requestId !== requestSequence.current || controller.signal.aborted && cause instanceof Error && cause.name === "AbortError") {
        if (requestId === requestSequence.current && cause instanceof Error && cause.name === "AbortError") setError("Risk flags took too long to load.");
        else return;
      } else setError(cause instanceof Error ? cause.message : "Could not connect to NetLodge.");
    } finally {
      window.clearTimeout(timeout);
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => { void load(); return () => controllerRef.current?.abort(); }, [load]);

  async function createFlag(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    const payload = {
      category: form.category,
      severity: form.severity,
      title: form.title.trim(),
      description: form.description.trim(),
      subject_type: form.subject_type,
      ...(form.subject_id.trim() ? { subject_id: form.subject_id.trim() } : {}),
    };
    setCreating(true);
    try {
      const res = await fetch("/api/v1/admin/risk/flags", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store", body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null) as { data?: { flag_id?: string }; error?: { message?: string } } | null;
      if (!res.ok || !json?.data?.flag_id) {
        toast.error("Risk flag was not created", { description: json?.error?.message ?? `Request failed (HTTP ${res.status}).` });
        return;
      }
      toast.success("Risk flag created", { description: "The case is recorded and ready for investigation." });
      setForm({ category: "other", severity: "medium", title: "", description: "", subject_type: "user", subject_id: "" });
      setShowCreate(false);
      setStatusFilter("");
      await load();
    } catch {
      toast.error("Could not reach NetLodge", { description: "Check the connection before retrying." });
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Risk" title="Risk flags" description="Observed risk indicators. Flags are observational only — they do not automatically freeze accounts or reverse payments." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="risk-status-filter">Filter risk flags by status</label>
          <select id="risk-status-filter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="investigating">Investigating</option>
            <option value="escalated">Escalated</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>Refresh</Button>
        </div>
        <Button onClick={() => setShowCreate(value => !value)} variant={showCreate ? "outline" : "default"} size="sm">
          {showCreate ? <X className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
          {showCreate ? "Close form" : "Create risk flag"}
        </Button>
      </div>

      {showCreate ? (
        <Card className="border-border/70 shadow-sm">
          <CardContent className="p-5 sm:p-6">
            <div className="mb-5"><h2 className="font-semibold">Record a risk indicator</h2><p className="mt-1 text-sm text-muted-foreground">Create an investigation record. This does not suspend users, alter bookings or move money.</p></div>
            <form onSubmit={createFlag} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><label htmlFor="risk-category" className="text-sm font-medium">Category</label><select id="risk-category" value={form.category} onChange={e => setForm(v => ({ ...v, category: e.target.value }))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">{categories.map(value => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}</select></div>
                <div className="space-y-1.5"><label htmlFor="risk-severity" className="text-sm font-medium">Severity</label><select id="risk-severity" value={form.severity} onChange={e => setForm(v => ({ ...v, severity: e.target.value }))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></div>
                <div className="space-y-1.5 sm:col-span-2"><label htmlFor="risk-title" className="text-sm font-medium">Case title</label><input id="risk-title" required minLength={3} maxLength={200} value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} placeholder="Briefly describe the concern" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" /></div>
                <div className="space-y-1.5 sm:col-span-2"><label htmlFor="risk-description" className="text-sm font-medium">Description</label><textarea id="risk-description" required minLength={10} maxLength={5000} rows={4} value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} placeholder="Record the observed facts and why this needs review." className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" /></div>
                <div className="space-y-1.5"><label htmlFor="risk-subject-type" className="text-sm font-medium">Related record</label><select id="risk-subject-type" value={form.subject_type} onChange={e => setForm(v => ({ ...v, subject_type: e.target.value }))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">{subjectTypes.map(value => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}</select></div>
                <div className="space-y-1.5"><label htmlFor="risk-subject-id" className="text-sm font-medium">Record ID <span className="font-normal text-muted-foreground">(optional UUID)</span></label><input id="risk-subject-id" value={form.subject_id} onChange={e => setForm(v => ({ ...v, subject_id: e.target.value }))} placeholder="Related booking, user or property UUID" className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" /></div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" onClick={() => setShowCreate(false)} disabled={creating}>Cancel</Button><Button type="submit" disabled={creating || form.title.trim().length < 3 || form.description.trim().length < 10}>{creating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating…</> : "Create risk flag"}</Button></div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div> :
       error ? <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button></CardContent></Card> :
       flags.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground"><Flag className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden />No risk flags match this filter.</CardContent></Card> :
       <div className="space-y-3">
         {flags.map(f => (
           <Card key={f.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex flex-wrap items-center gap-2">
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
