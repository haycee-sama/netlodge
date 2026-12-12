"use client";

/**
 * NetLodge — Phase 11 requester support page.
 *
 * Used by student, landlord, and agent roles. Shows:
 *   • List of own tickets
 *   • Create ticket form
 *   • Ticket detail with messages + status history
 *   • Reopen action for resolved/closed tickets
 *
 * All API calls go through the role-scoped /api/v1/{role}/support/tickets
 * endpoints which enforce RLS and authorization server-side.
 */
import * as React from "react";
import { LifeBuoy, Loader2, Send, AlertCircle, Plus, ArrowLeft, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

type Role = "student" | "landlord" | "agent";

interface TicketListItem {
  id: string;
  reference: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  created_at: string;
  updated_at: string;
  properties?: { id: string; name: string; slug: string } | null;
}

interface TicketMessage {
  id: string;
  sender_id: string;
  body: string;
  visibility: string;
  created_at: string;
}

interface TicketDetail {
  ticket: {
    id: string;
    reference: string;
    subject: string;
    description: string;
    category: string;
    priority: string;
    status: string;
    requester_id: string;
    first_response_at: string | null;
    resolved_at: string | null;
    closed_at: string | null;
    sla_due_at: string | null;
    resolution_note: string | null;
    created_at: string;
  };
  messages: TicketMessage[];
  status_history: { id: string; from_status: string | null; to_status: string; changed_by: string; reason: string | null; created_at: string }[];
}

async function apiGet<T>(path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(path, { credentials: "include", headers: { Accept: "application/json" } });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) return { data: null, error: json?.error?.message ?? `HTTP ${res.status}` };
    return { data: (json?.data ?? null) as T | null, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Network error" };
  }
}

async function apiSend<T>(path: string, body: unknown): Promise<{ data: T | null; error: string | null; status: number }> {
  try {
    const res = await fetch(path, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) return { data: null, error: json?.error?.message ?? `HTTP ${res.status}`, status: res.status };
    return { data: (json?.data ?? null) as T | null, error: null, status: res.status };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Network error", status: 0 };
  }
}

const CATEGORIES = [
  { value: "account_access", label: "Account and access" },
  { value: "property_listing", label: "Property listing" },
  { value: "booking_reservation", label: "Booking and reservation" },
  { value: "payment_enquiry", label: "Payment enquiry" },
  { value: "refund_enquiry", label: "Refund enquiry" },
  { value: "verification", label: "Verification" },
  { value: "safety_urgent", label: "Safety or urgent incident" },
  { value: "technical_issue", label: "Technical issue" },
  { value: "general_enquiry", label: "General enquiry" },
];

function statusBadge(status: string) {
  const variant = status === "open" ? "secondary" : status === "resolved" || status === "closed" ? "outline" : status === "escalated" ? "destructive" : "default";
  return <Badge variant={variant as "default" | "secondary" | "outline" | "destructive"}>{(status || "status unavailable").replace(/_/g, " ")}</Badge>;
}

function priorityBadge(priority: string) {
  const variant = priority === "urgent" ? "destructive" : priority === "high" ? "default" : "secondary";
  return <Badge variant={variant as "default" | "secondary" | "destructive"}>{priority || "priority unavailable"}</Badge>;
}

export function SupportPage({ role }: { role: Role }) {
  const basePath = `/api/v1/${role}/support/tickets`;
  const [tickets, setTickets] = React.useState<TicketListItem[]>([]);
  const [loadingList, setLoadingList] = React.useState(true);
  const [listError, setListError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<TicketDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);

  const loadList = React.useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    const { data, error } = await apiGet<TicketListItem[]>(basePath);
    if (error) setListError(error);
    else if (!Array.isArray(data)) setListError("Support tickets returned an unexpected response. Please try again.");
    else setTickets(data);
    setLoadingList(false);
  }, [basePath]);

  React.useEffect(() => { loadList(); }, [loadList]);

  const loadDetail = React.useCallback(async (id: string) => {
    setLoadingDetail(true);
    setSelectedId(id);
    setDetailError(null);
    const { data, error } = await apiGet<TicketDetail>(`${basePath}/${id}`);
    if (error || !data) {
      setDetail(null);
      setDetailError(error ?? "Ticket details are unavailable. Please try again.");
    } else {
      setDetail({
        ...data,
        messages: Array.isArray(data.messages) ? data.messages : [],
        status_history: Array.isArray(data.status_history) ? data.status_history : [],
      });
    }
    setLoadingDetail(false);
  }, [basePath]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Support"
        title="Help and support"
        description="Tell us what you need help with."
        actions={
          <Button size="sm" onClick={() => setShowCreate(s => !s)}>
            <Plus className="mr-2 h-4 w-4" aria-hidden /> New ticket
          </Button>
        }
      />

      {showCreate ? (
        <CreateTicketForm
          basePath={basePath}
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); loadList(); }}
        />
      ) : null}

      {selectedId ? (
        <TicketDetailPanel
          basePath={basePath}
          ticketId={selectedId}
          detail={detail}
          detailError={detailError}
          loading={loadingDetail}
          onBack={() => { setSelectedId(null); setDetail(null); loadList(); }}
          onRefresh={() => loadDetail(selectedId)}
        />
      ) : (
        <TicketList
          tickets={tickets}
          loading={loadingList}
          error={listError}
          onSelect={loadDetail}
          onRefresh={loadList}
        />
      )}
    </div>
  );
}

function TicketList({ tickets, loading, error, onSelect, onRefresh }: {
  tickets: TicketListItem[]; loading: boolean; error: string | null;
  onSelect: (id: string) => void; onRefresh: () => void;
}) {
  if (loading) {
    return <WorkspaceLoadingScreen fullPage={false} message="Loading support tickets" />;
  }
  if (error) {
    return <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
      <AlertCircle className="h-4 w-4" aria-hidden /> {error}
      <Button variant="link" size="sm" onClick={onRefresh}>Retry</Button>
    </CardContent></Card>;
  }
  if (tickets.length === 0) {
    return <EmptyState icon={<LifeBuoy className="h-5 w-5" aria-hidden />} title="No support tickets yet" description="When you create a support ticket, it will appear here." />;
  }
  return (
    <div className="space-y-3">
      {tickets.map(t => (
        <Card key={t.id}>
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{t.reference}</span>
                {statusBadge(t.status)} {priorityBadge(t.priority)}
              </div>
              <p className="truncate text-sm">{t.subject}</p>
              <p className="text-xs text-muted-foreground">{t.created_at && Number.isFinite(Date.parse(t.created_at)) ? new Date(t.created_at).toLocaleDateString() : "Date unavailable"} · {(t.category || "category unavailable").replace(/_/g, " ")}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onSelect(t.id)}>Open</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function CreateTicketForm({ basePath, onClose, onCreated }: { basePath: string; onClose: () => void; onCreated: () => void }) {
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState("general_enquiry");
  const [priority, setPriority] = React.useState("normal");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    if (subject.trim().length < 3) { setError("Subject must be at least 3 characters"); return; }
    if (description.trim().length < 10) { setError("Description must be at least 10 characters"); return; }
    setSubmitting(true); setError(null);
    const { error } = await apiSend(`${basePath}`, { subject: subject.trim(), description: description.trim(), category, priority });
    if (error) { setError(error); setSubmitting(false); return; }
    toast.success("Ticket created");
    onCreated();
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <div className="space-y-1.5">
          <Label htmlFor="subject">Subject</Label>
          <Input id="subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} placeholder="Brief summary of your issue" disabled={submitting} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <select id="category" value={category} onChange={e => setCategory(e.target.value)} disabled={submitting} className="w-full rounded border border-input bg-background px-3 py-2 text-sm">
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="priority">Priority</Label>
          <select id="priority" value={priority} onChange={e => setPriority(e.target.value)} disabled={submitting} className="w-full rounded border border-input bg-background px-3 py-2 text-sm">
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High (requires staff approval)</option>
            <option value="urgent">Urgent (requires staff approval)</option>
          </select>
          <p className="text-xs text-muted-foreground">Staff may adjust priority when reviewing your ticket.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Description</Label>
          <Textarea id="description" value={description} onChange={e => setDescription(e.target.value)} rows={5} maxLength={5000} placeholder="Describe your issue in detail" disabled={submitting} />
          <p className="text-xs text-muted-foreground">{description.length}/5000</p>
        </div>
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
            Create ticket
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function TicketDetailPanel({ basePath, ticketId, detail, detailError, loading, onBack, onRefresh }: {
  basePath: string; ticketId: string; detail: TicketDetail | null; detailError: string | null; loading: boolean;
  onBack: () => void; onRefresh: () => void;
}) {
  const [reply, setReply] = React.useState("");
  const [sending, setSending] = React.useState(false);

  async function sendReply() {
    if (!reply.trim() || sending) return;
    setSending(true);
    const { error } = await apiSend(`${basePath}/${ticketId}/messages`, { body: reply.trim() });
    if (error) { toast.error("Could not send", { description: error }); }
    else { setReply(""); onRefresh(); toast.success("Message sent"); }
    setSending(false);
  }

  async function reopen() {
    const reason = window.prompt("Why are you reopening this ticket? (min 10 characters)");
    if (!reason || reason.trim().length < 10) { if (reason !== null) toast.error("Reason must be at least 10 characters"); return; }
    const { error } = await apiSend(`${basePath}/${ticketId}/reopen`, { reason: reason.trim() });
    if (error) { toast.error("Could not reopen", { description: error }); }
    else { onRefresh(); toast.success("Ticket reopened"); }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading ticket" />;
  if (!detail) return <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm">
    <p className="text-muted-foreground">{detailError || "Ticket details are unavailable."}</p>
    <div className="flex gap-2"><Button size="sm" variant="outline" onClick={onRefresh}>Try again</Button><Button size="sm" variant="ghost" onClick={onBack}>Back to tickets</Button></div>
  </CardContent></Card>;

  const t = detail.ticket;
  const canReopen = t.status === "resolved" || t.status === "closed";

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back to tickets</Button>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{t.reference}</p>
              <p className="text-base font-semibold">{t.subject}</p>
            </div>
            <div className="flex items-center gap-2">{statusBadge(t.status)} {priorityBadge(t.priority)}</div>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{t.description}</p>
          {t.resolution_note ? <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs font-semibold text-muted-foreground">Resolution</p><p className="mt-1 text-sm">{t.resolution_note}</p></div> : null}
          {canReopen ? <Button size="sm" variant="outline" onClick={reopen}><RotateCcw className="mr-2 h-4 w-4" aria-hidden /> Reopen ticket</Button> : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <p className="text-sm font-semibold">Messages</p>
          {detail.messages.length === 0 ? <p className="text-sm text-muted-foreground">No messages yet.</p> : (
            <div className="space-y-2">
              {detail.messages.map(m => (
                <div key={m.id} className={`rounded-lg p-3 ${m.visibility === "internal" ? "border border-amber-500/30 bg-amber-500/5" : "bg-muted/40"}`}>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{m.created_at && Number.isFinite(Date.parse(m.created_at)) ? new Date(m.created_at).toLocaleString() : "Date unavailable"}</span>
                    {m.visibility === "internal" ? <Badge variant="outline">internal</Badge> : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
                </div>
              ))}
            </div>
          )}
          {t.status !== "closed" ? (
            <div className="border-t border-border pt-3">
              <div className="flex items-end gap-2">
                <Textarea value={reply} onChange={e => setReply(e.target.value)} rows={2} maxLength={5000} placeholder="Type your reply..." disabled={sending} />
                <Button size="sm" onClick={sendReply} disabled={sending || !reply.trim()}><Send className="h-4 w-4" aria-hidden /></Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 p-4">
          <p className="text-sm font-semibold">Status history</p>
          {detail.status_history.map(h => (
            <div key={h.id} className="text-xs text-muted-foreground">
              {h.from_status || "created"} → <span className="font-medium text-foreground">{h.to_status || "status unavailable"}</span> · {h.created_at && Number.isFinite(Date.parse(h.created_at)) ? new Date(h.created_at).toLocaleString() : "Date unavailable"}
              {h.reason ? <p className="text-foreground">{h.reason}</p> : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
