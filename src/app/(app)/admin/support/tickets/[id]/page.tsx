"use client";

/**
 * NetLodge — Phase 11 support staff ticket detail page.
 *
 * Shows ticket details, messages (public + internal), status history,
 * assignment history, audit history. Staff can:
 *   • Reply (public or internal note)
 *   • Assign/reassign
 *   • Change status (in_progress, waiting_for_user, escalated, resolved, closed)
 *
 * Internal notes are visually distinguished (amber border) and NEVER
 * visible to requesters (enforced by RLS + RPC).
 */
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, AlertCircle, Send, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface Detail {
  ticket: {
    id: string; reference: string; subject: string; description: string;
    category: string; priority: string; status: string;
    requester_id: string; requester_role: string; assigned_to: string | null;
    first_response_at: string | null; resolved_at: string | null; closed_at: string | null;
    sla_due_at: string | null; resolution_note: string | null;
    created_at: string; updated_at: string;
  };
  messages: { id: string; sender_id: string; body: string; visibility: string; created_at: string }[];
  status_history: { id: string; from_status: string | null; to_status: string; changed_by: string; reason: string | null; created_at: string }[];
  assignments: { id: string; assigned_by: string; assigned_to: string | null; reason: string | null; created_at: string }[];
  audit_history: { actor_user_id: string; new_value: Record<string, unknown> | null; created_at: string; severity: string }[];
}

function statusBadge(s: string) {
  const v = s === "open" ? "secondary" : s === "resolved" || s === "closed" ? "outline" : s === "escalated" ? "destructive" : "default";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g," ")}</Badge>;
}
function priorityBadge(p: string) {
  const v = p === "urgent" ? "destructive" : p === "high" ? "default" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "destructive"}>{p}</Badge>;
}

export default function StaffTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params.id;
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/v1/support/tickets/${ticketId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Detail; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setDetail(json?.data ?? null);
    } catch { setError("Network error"); }
    setLoading(false);
  }, [ticketId]);

  React.useEffect(() => { load(); }, [load]);

  if (loading) return <div className="mx-auto max-w-4xl"><div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div></div>;
  if (error || !detail) return <div className="mx-auto max-w-4xl space-y-4"><PageHeader eyebrow="Support" title="Ticket not available" /><Card><CardContent className="p-6 text-sm text-destructive">{error ?? "Not found"}</CardContent></Card><Button asChild variant="outline" size="sm"><Link href="/admin/support/tickets">Back</Link></Button></div>;

  const t = detail.ticket;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Support" title={t.reference}
        breadcrumbs={[{ label: "Queue", href: "/admin/support/tickets" }, { label: t.reference }]}
        actions={<Button asChild variant="outline" size="sm"><Link href="/admin/support/tickets"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Link></Button>} />

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-base font-semibold">{t.subject}</p><p className="text-xs text-muted-foreground">{t.requester_role} · {t.category.replace(/_/g," ")}</p></div>
            <div className="flex gap-2">{statusBadge(t.status)} {priorityBadge(t.priority)}</div>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{t.description}</p>
          {t.resolution_note ? <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs font-semibold text-muted-foreground">Resolution</p><p className="mt-1 text-sm">{t.resolution_note}</p></div> : null}
        </CardContent>
      </Card>

      <ActionCard ticketId={t.id} status={t.status} assignedTo={t.assigned_to} onDone={() => { load(); toast.success("Action completed"); }} />

      <Card>
        <CardHeader><CardTitle className="text-base">Messages</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {detail.messages.length === 0 ? <p className="text-sm text-muted-foreground">No messages yet.</p> : (
            <div className="space-y-2">
              {detail.messages.map(m => (
                <div key={m.id} className={`rounded-lg p-3 ${m.visibility === "internal" ? "border border-amber-500/40 bg-amber-500/5" : "bg-muted/40"}`}>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{new Date(m.created_at).toLocaleString()} · {m.sender_id.slice(0,8)}</span>
                    {m.visibility === "internal" ? <Badge variant="outline">internal note</Badge> : <Badge variant="secondary">public</Badge>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
                </div>
              ))}
            </div>
          )}
          <ReplyCard ticketId={t.id} status={t.status} onSent={load} />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Status history</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {detail.status_history.map(h => (
              <div key={h.id} className="text-xs">
                <span className="text-muted-foreground">{h.from_status ?? "created"} → </span>
                <span className="font-medium">{h.to_status}</span>
                <span className="text-muted-foreground"> · {new Date(h.created_at).toLocaleString()}</span>
                {h.reason ? <p className="text-foreground">{h.reason}</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Assignments</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {detail.assignments.map(a => (
              <div key={a.id} className="text-xs">
                <span className="text-muted-foreground">→ {a.assigned_to?.slice(0,8) ?? "unassigned"}</span>
                <span className="text-muted-foreground"> · {new Date(a.created_at).toLocaleString()}</span>
                {a.reason ? <p className="text-foreground">{a.reason}</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" aria-hidden /> Audit history</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {detail.audit_history.length === 0 ? <p className="text-sm text-muted-foreground">No audit entries.</p> : (
            detail.audit_history.map((h, i) => (
              <div key={i} className="text-xs">
                <span className="text-muted-foreground">{new Date(h.created_at).toLocaleString()} · {h.actor_user_id.slice(0,8)} · {h.severity}</span>
                {h.new_value ? <pre className="mt-1 overflow-auto rounded bg-muted/40 p-2 text-foreground">{JSON.stringify(h.new_value, null, 2)}</pre> : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ReplyCard({ ticketId, status, onSent }: { ticketId: string; status: string; onSent: () => void }) {
  const [body, setBody] = React.useState("");
  const [visibility, setVisibility] = React.useState<"public" | "internal">("public");
  const [sending, setSending] = React.useState(false);

  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/v1/support/tickets/${ticketId}/messages`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ body: body.trim(), visibility }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Could not send", { description: j?.error?.message });
      } else { setBody(""); onSent(); toast.success(visibility === "internal" ? "Internal note added" : "Reply sent"); }
    } catch { toast.error("Network error"); }
    setSending(false);
  }

  if (status === "closed") return <p className="text-sm text-muted-foreground">Ticket is closed. Reopen to send messages.</p>;

  return (
    <div className="border-t border-border pt-3 space-y-2">
      <div className="flex items-center gap-2">
        <Label className="text-sm">Reply as</Label>
        <select value={visibility} onChange={e => setVisibility(e.target.value as "public" | "internal")} disabled={sending} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="public">Public reply (visible to requester)</option>
          <option value="internal">Internal note (staff only)</option>
        </select>
      </div>
      <Textarea value={body} onChange={e => setBody(e.target.value)} rows={3} maxLength={5000} placeholder={visibility === "internal" ? "Internal note — never visible to requester" : "Type your reply..."} disabled={sending} />
      <div className="flex justify-end">
        <Button size="sm" onClick={send} disabled={sending || !body.trim()}>
          {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
          {visibility === "internal" ? "Add note" : "Send reply"}
        </Button>
      </div>
    </div>
  );
}

function ActionCard({ ticketId, status, assignedTo, onDone }: { ticketId: string; status: string; assignedTo: string | null; onDone: () => void }) {
  const [assignee, setAssignee] = React.useState("");
  const [assignReason, setAssignReason] = React.useState("");
  const [statusTarget, setStatusTarget] = React.useState("");
  const [statusReason, setStatusReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function doAssign() {
    if (!assignee.trim()) { toast.error("Enter an assignee profile id"); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/support/tickets/${ticketId}/assign`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigned_to: assignee.trim(), reason: assignReason.trim() || undefined }),
      });
      if (!res.ok) { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Assign failed", { description: j?.error?.message }); }
      else { setAssignee(""); setAssignReason(""); onDone(); }
    } catch { toast.error("Network error"); }
    setBusy(false);
  }

  async function doStatus() {
    if (!statusTarget) { toast.error("Select a target status"); return; }
    if (statusTarget === "resolved" && statusReason.trim().length < 10) { toast.error("Resolution requires a reason (min 10 chars)"); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/support/tickets/${ticketId}/status`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_status: statusTarget, reason: statusReason.trim() || undefined }),
      });
      if (!res.ok) { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Status change failed", { description: j?.error?.message }); }
      else { setStatusTarget(""); setStatusReason(""); onDone(); }
    } catch { toast.error("Network error"); }
    setBusy(false);
  }

  return (
    <Card>
      <CardContent className="grid gap-4 p-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-semibold">Assign / reassign</p>
          <Input placeholder="Assignee profile id (UUID)" value={assignee} onChange={e => setAssignee(e.target.value)} disabled={busy} />
          <Input placeholder="Reason (optional)" value={assignReason} onChange={e => setAssignReason(e.target.value)} disabled={busy} />
          <Button size="sm" onClick={doAssign} disabled={busy}>Assign</Button>
          {assignedTo ? <p className="text-xs text-muted-foreground">Currently assigned to: {assignedTo.slice(0,8)}</p> : <p className="text-xs text-muted-foreground">Unassigned</p>}
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Change status</p>
          <select value={statusTarget} onChange={e => setStatusTarget(e.target.value)} disabled={busy} className="w-full rounded border border-input bg-background px-2 py-1 text-sm">
            <option value="">Select target status</option>
            <option value="in_progress">In progress</option>
            <option value="waiting_for_user">Waiting for user</option>
            <option value="escalated">Escalated</option>
            <option value="resolved">Resolved (requires reason)</option>
            <option value="closed">Closed</option>
            <option value="reopened">Reopened</option>
          </select>
          <Input placeholder="Reason (required for resolved)" value={statusReason} onChange={e => setStatusReason(e.target.value)} disabled={busy} />
          <Button size="sm" onClick={doStatus} disabled={busy || !statusTarget}>Apply</Button>
          <p className="text-xs text-muted-foreground">Current: {status}</p>
        </div>
      </CardContent>
    </Card>
  );
}
