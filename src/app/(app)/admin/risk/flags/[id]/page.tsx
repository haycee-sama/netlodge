"use client";
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, Send, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface Detail {
  flag: { id: string; reference: string; category: string; severity: string; status: string; title: string; description: string; subject_type: string; subject_id: string | null; raised_by: string; assigned_to: string | null; resolution_note: string | null; resolved_by: string | null; resolved_at: string | null; evidence: Record<string, unknown> | null; created_at: string };
  notes: { id: string; author_id: string; body: string; visibility: string; created_at: string }[];
  status_history: { id: string; from_status: string | null; to_status: string; changed_by: string; reason: string | null; created_at: string }[];
  audit_history: { actor_user_id: string; new_value: Record<string, unknown> | null; created_at: string; severity: string }[];
}

function severityBadge(s: string) { const v = s === "critical" ? "destructive" : s === "high" ? "default" : "secondary"; return <Badge variant={v as "default" | "secondary" | "destructive"}>{s}</Badge>; }

export default function RiskFlagDetailPage() {
  const params = useParams<{ id: string }>();
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [noteBody, setNoteBody] = React.useState("");
  const [noteVisibility, setNoteVisibility] = React.useState<"public" | "internal">("public");
  const [statusTarget, setStatusTarget] = React.useState("");
  const [statusReason, setStatusReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const load = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/v1/admin/risk/flags/${params.id}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { data?: Detail; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load risk case (HTTP ${res.status}).`);
      if (!json?.data?.flag || !Array.isArray(json.data.notes) || !Array.isArray(json.data.status_history)) {
        throw new Error("Risk case returned incomplete investigation history.");
      }
      setDetail(json.data);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Could not load this risk case. Try again.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  React.useEffect(() => { void load(); }, [load, reloadKey]);

  async function addNote() {
    if (!noteBody.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/risk/flags/${params.id}/notes`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" }, cache: "no-store", body: JSON.stringify({ body: noteBody.trim(), visibility: noteVisibility }) });
      if (res.ok) { setNoteBody(""); load(); toast.success("Note added"); }
      else { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setBusy(false);
  }

  async function changeStatus() {
    if (!statusTarget || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/risk/flags/${params.id}/status`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" }, cache: "no-store", body: JSON.stringify({ new_status: statusTarget, reason: statusReason.trim() || undefined }) });
      if (res.ok) { setStatusTarget(""); setStatusReason(""); load(); toast.success("Status changed"); }
      else { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setBusy(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;
  if (!detail) return <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm"><span>{loadError ?? "Risk case is unavailable."}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>;
  const f = detail.flag;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Risk" title={f.reference} breadcrumbs={[{ label: "Flags", href: "/admin/risk/flags" }, { label: f.reference }]}
        actions={<Button asChild variant="outline" size="sm"><Link href="/admin/risk/flags"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Link></Button>} />
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-base font-semibold">{f.title}</p><p className="text-xs text-muted-foreground">{f.category.replace(/_/g," ")} · {f.subject_type}</p></div>
            <div className="flex gap-2">{severityBadge(f.severity)} <Badge variant={f.status === "open" ? "secondary" : f.status === "escalated" ? "destructive" : "outline"}>{f.status}</Badge></div>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{f.description}</p>
          {f.resolution_note ? <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs font-semibold text-muted-foreground">Resolution</p><p className="mt-1 text-sm">{f.resolution_note}</p></div> : null}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 p-4 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Change status</p>
            <select value={statusTarget} onChange={e => setStatusTarget(e.target.value)} disabled={busy} className="w-full rounded border border-input bg-background px-2 py-1 text-sm">
              <option value="">Select target status</option>
              <option value="investigating">Investigating</option>
              <option value="escalated">Escalated</option>
              <option value="resolved">Resolved (requires reason)</option>
              <option value="dismissed">Dismissed (requires reason)</option>
            </select>
            <Input placeholder="Reason (required for resolved/dismissed)" value={statusReason} onChange={e => setStatusReason(e.target.value)} disabled={busy} />
            <Button size="sm" onClick={changeStatus} disabled={busy || !statusTarget}>Apply</Button>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Add note</p>
            <select value={noteVisibility} onChange={e => setNoteVisibility(e.target.value as "public" | "internal")} disabled={busy} className="w-full rounded border border-input bg-background px-2 py-1 text-sm">
              <option value="public">Public (investigators)</option>
              <option value="internal">Internal (supervisors only)</option>
            </select>
            <Textarea value={noteBody} onChange={e => setNoteBody(e.target.value)} rows={2} maxLength={5000} placeholder="Investigation note..." disabled={busy} />
            <Button size="sm" onClick={addNote} disabled={busy || !noteBody.trim()}><Send className="mr-2 h-4 w-4" aria-hidden /> Add</Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Notes</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {detail.notes.length === 0 ? <p className="text-sm text-muted-foreground">No notes yet.</p> : detail.notes.map(n => (
            <div key={n.id} className={`rounded-lg p-3 ${n.visibility === "internal" ? "border border-amber-500/40 bg-amber-500/5" : "bg-muted/40"}`}>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{new Date(n.created_at).toLocaleString()} · {n.author_id.slice(0,8)}</span>
                {n.visibility === "internal" ? <Badge variant="outline">internal</Badge> : null}
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{n.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" aria-hidden /> Audit history</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {detail.audit_history.length === 0 ? <p className="text-sm text-muted-foreground">No audit entries.</p> : detail.audit_history.map((h, i) => (
            <div key={i} className="text-xs">
              <span className="text-muted-foreground">{new Date(h.created_at).toLocaleString()} · {h.actor_user_id.slice(0,8)} · {h.severity}</span>
              {h.new_value ? <pre className="mt-1 overflow-auto rounded bg-muted/40 p-2 text-foreground">{JSON.stringify(h.new_value, null, 2)}</pre> : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
