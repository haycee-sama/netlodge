"use client";

import * as React from "react";
import { AlertCircle, Loader2, RefreshCw, Wrench, Send, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Visibility = "tenant_visible" | "internal";
type WorkUpdate = { id: string; update_type: string; visibility: Visibility; message: string; created_at: string };
type AgentOption = { profileId: string; assignmentId: string; propertyId: string; label: string };
type Attachment = { id: string; original_filename: string; content_type: string; size_bytes: number; signed_url: string; created_at: string };
type RequestItem = {
  id: string; property_id: string; unit_id: string | null; booking_id: string | null;
  category: string; priority: string; title: string; description: string; status: string;
  created_at: string; updated_at: string; maintenance_work_updates?: WorkUpdate[];
};

const NEXT_STATUSES: Record<string, string[]> = {
  submitted: ["triaged", "cancelled"],
  triaged: ["cancelled"], // "assigned" is performed only through the assignment RPC.
  assigned: ["in_progress", "triaged", "cancelled"],
  in_progress: ["blocked", "completed"],
  blocked: ["in_progress", "cancelled"],
  completed: ["closed", "in_progress"], // Reopening is an explicit audited transition.
};

export function MaintenanceWorkspace({ role }: { role: "agent" | "landlord" }) {
  const [items, setItems] = React.useState<RequestItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<Record<string, string>>({});
  const [statuses, setStatuses] = React.useState<Record<string, string>>({});
  const [visibility, setVisibility] = React.useState<Record<string, Visibility>>({});
  const [saving, setSaving] = React.useState<string | null>(null);
  const [agents, setAgents] = React.useState<AgentOption[]>([]);
  const [selectedAgents, setSelectedAgents] = React.useState<Record<string, string>>({});
  const [assignmentNotes, setAssignmentNotes] = React.useState<Record<string, string>>({});
  const [assigning, setAssigning] = React.useState<string | null>(null);
  const [attachments, setAttachments] = React.useState<Record<string, Attachment[]>>({});
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = React.useState<Record<string, File | null>>({});
  const base = `/api/v1/${role}/maintenance`;

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch(`${base}?per_page=50`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = await response.json().catch(() => null) as { data?: RequestItem[]; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? `Request failed (${response.status})`);
      setItems(json?.data ?? []);
      if (role === "landlord") {
        const agentResponse = await fetch("/api/v1/landlord/agents", { credentials: "include", headers: { Accept: "application/json" } });
        const agentJson = await agentResponse.json().catch(() => null) as { data?: Array<{ id: string; property_id: string; agent_user_id: string; status: string; starts_at: string; expires_at: string | null; agent_profile?: { first_name?: string | null; last_name?: string | null; email?: string | null } | null }>; error?: { message?: string } } | null;
        if (!agentResponse.ok) throw new Error(agentJson?.error?.message ?? "Could not load assigned Agents");
        const today = new Date().toISOString().slice(0, 10);
        const current = (agentJson?.data ?? []).filter(a => a.status === "approved" && a.starts_at <= today && (!a.expires_at || a.expires_at >= today));
        const withPermissions = await Promise.all(current.map(async a => {
          const response = await fetch("/api/v1/landlord/agents/" + a.id + "/permissions", { credentials: "include", headers: { Accept: "application/json" } });
          if (!response.ok) return null;
          const result = await response.json().catch(() => null) as { data?: { permissions?: string[] } } | null;
          if (!["agent.maintenance.read_assigned", "agent.maintenance.update_assigned"].every(code => result?.data?.permissions?.includes(code))) return null;
          const name = [a.agent_profile?.first_name, a.agent_profile?.last_name].filter(Boolean).join(" ") || a.agent_profile?.email || "Assigned Agent";
          return { profileId: a.agent_user_id, assignmentId: a.id, propertyId: a.property_id, label: name };
        }));
        setAgents(withPermissions.filter((a): a is AgentOption => a !== null));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load maintenance work");
    } finally { setLoading(false); }
  }, [base]);

  React.useEffect(() => { void load(); }, [load]);

  async function loadAttachments(requestId: string) {
    try {
      const response = await fetch(base + "/" + requestId + "/attachments", { credentials: "include", headers: { Accept: "application/json" } });
      const json = await response.json().catch(() => null) as { data?: Attachment[]; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load attachments");
      setAttachments(current => ({ ...current, [requestId]: json?.data ?? [] }));
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not load attachments"); }
  }

  async function uploadAttachment(item: RequestItem) {
    const file = selectedFiles[item.id];
    if (!file) { toast.error("Choose a file first."); return; }
    const form = new FormData(); form.append("file", file);
    setUploading(item.id);
    try {
      const response = await fetch(base + "/" + item.id + "/attachments", { method: "POST", credentials: "include", body: form });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not upload attachment");
      toast.success("Attachment uploaded");
      setSelectedFiles(current => ({ ...current, [item.id]: null }));
      await loadAttachments(item.id);
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not upload attachment"); }
    finally { setUploading(null); }
  }
  async function assign(item: RequestItem) {
    const assignedAgent = agents.find(agent => agent.profileId === selectedAgents[item.id] && agent.propertyId === item.property_id);
    if (!assignedAgent) { toast.error("Choose an Agent with current maintenance access to this property."); return; }
    setAssigning(item.id);
    try {
      const response = await fetch(base + "/" + item.id + "/assign", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ assigned_agent_profile_id: assignedAgent.profileId, assignment_note: (assignmentNotes[item.id] ?? "").trim() || undefined }),
      });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not assign maintenance request");
      toast.success("Maintenance request assigned");
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not assign maintenance request");
    } finally { setAssigning(null); }
  }

  async function transition(item: RequestItem) {
    const message = (messages[item.id] ?? "").trim();
    const allowedStatuses = NEXT_STATUSES[item.status] ?? [];
    const status = statuses[item.id] && allowedStatuses.includes(statuses[item.id]) ? statuses[item.id] : (allowedStatuses[0] ?? "triaged");
    if (message.length < 1) { toast.error("Add a work update before changing the status."); return; }
    setSaving(item.id);
    try {
      const response = await fetch(`${base}/${item.id}/transition`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ status, message, visibility: visibility[item.id] ?? "tenant_visible" }),
      });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not update request");
      toast.success("Maintenance request updated");
      setMessages(current => ({ ...current, [item.id]: "" }));
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not update request");
    } finally { setSaving(null); }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading maintenance work" />;

  return <div className="mx-auto max-w-5xl space-y-6">
    <PageHeader eyebrow="Property operations" title="Maintenance work" description={role === "agent" ? "Work only on properties where the owner has delegated maintenance access to you." : "Review maintenance requests across properties you currently own."} actions={<Button size="sm" variant="outline" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
    {error && <Card><CardContent className="flex items-center gap-2 p-5 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{error}</CardContent></Card>}
    {!error && items.length === 0 && <EmptyState icon={<Wrench className="h-5 w-5" aria-hidden />} title="No maintenance requests" description="New requests will appear here when they are submitted for a property you can access." />}
    <div className="space-y-3">
      {items.map(item => {
        const updates = item.maintenance_work_updates ?? [];
        const isOpen = expanded === item.id;
        return <Card key={item.id}>
          <CardContent className="space-y-4 p-4 sm:p-5">
            <button type="button" className="flex w-full flex-col gap-3 text-left sm:flex-row sm:items-start sm:justify-between" onClick={() => { setExpanded(isOpen ? null : item.id); if (!isOpen) void loadAttachments(item.id); }} aria-expanded={isOpen}>
              <div className="min-w-0 space-y-1">
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.category.replace(/_/g, " ")} · Opened {new Date(item.created_at).toLocaleString()}</p>
                <p className="line-clamp-2 text-sm text-muted-foreground">{item.description}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Badge variant={item.priority === "urgent" || item.priority === "high" ? "destructive" : "secondary"}>{item.priority}</Badge>
                <Badge variant={["completed", "closed", "cancelled"].includes(item.status) ? "default" : "outline"}>{item.status.replace(/_/g, " ")}</Badge>
              </div>
            </button>
            {isOpen && <div className="space-y-4 border-t pt-4">
              <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <p>Property: <span className="font-mono">{item.property_id}</span></p>
                {item.unit_id && <p>Unit: <span className="font-mono">{item.unit_id}</span></p>}
                {item.booking_id && <p>Booking: <span className="font-mono">{item.booking_id}</span></p>}
              </div>
              {role === "landlord" && !["completed", "closed", "cancelled"].includes(item.status) && <section className="space-y-3 rounded-lg border p-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><UserPlus className="h-4 w-4" aria-hidden />Assign to property Agent</h3>
                <label className="block space-y-1 text-sm"><span>Agent with maintenance read and update access</span><select className="h-9 w-full rounded-md border bg-background px-3" value={selectedAgents[item.id] ?? ""} onChange={event => setSelectedAgents(current => ({ ...current, [item.id]: event.target.value }))}><option value="">Select an eligible Agent</option>{agents.filter(agent => agent.propertyId === item.property_id).map(agent => <option key={agent.assignmentId} value={agent.profileId}>{agent.label}</option>)}</select></label>
                <Textarea value={assignmentNotes[item.id] ?? ""} onChange={event => setAssignmentNotes(current => ({ ...current, [item.id]: event.target.value }))} maxLength={1000} placeholder="Optional assignment instructions…" rows={2} />
                <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => void assign(item)} disabled={assigning === item.id || !selectedAgents[item.id]}>{assigning === item.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="mr-2 h-4 w-4" aria-hidden />}Assign work</Button></div>
                {agents.every(agent => agent.propertyId !== item.property_id) && <p className="text-xs text-muted-foreground">No current Agent assignment has both required maintenance capabilities on this property. Grant both capabilities first.</p>}
              </section>}
              <section className="space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">Attachments and evidence</h3>
                {(attachments[item.id] ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No attachments have been added.</p> : <ul className="space-y-2">{(attachments[item.id] ?? []).map(file => <li key={file.id} className="flex items-center justify-between gap-3 rounded-md bg-muted/40 p-2"><div className="min-w-0"><p className="truncate text-sm">{file.original_filename}</p><p className="text-xs text-muted-foreground">{Math.ceil(file.size_bytes / 1024)} KB · {new Date(file.created_at).toLocaleString()}</p></div><a className="text-sm font-medium underline" href={file.signed_url} target="_blank" rel="noreferrer">Open</a></li>)}</ul>}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center"><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,text/plain" onChange={event => setSelectedFiles(current => ({ ...current, [item.id]: event.target.files?.[0] ?? null }))} className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2"/><Button size="sm" variant="outline" onClick={() => void uploadAttachment(item)} disabled={uploading === item.id || !selectedFiles[item.id]}>{uploading === item.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}Upload file</Button></div>
                <p className="text-xs text-muted-foreground">Private files only. Maximum 10 MB per file; images, PDF and plain text are accepted.</p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Work timeline</h3>
                {updates.length === 0 ? <p className="text-sm text-muted-foreground">No updates have been recorded.</p> : <ol className="space-y-3 border-l pl-4">
                  {updates.map(update => <li key={update.id} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium">{update.update_type.replace(/_/g, " ")}</span><Badge variant={update.visibility === "internal" ? "secondary" : "outline"}>{update.visibility === "internal" ? "Internal" : "Tenant visible"}</Badge><span className="text-xs text-muted-foreground">{new Date(update.created_at).toLocaleString()}</span></div>
                    <p className="whitespace-pre-wrap text-sm">{update.message}</p>
                  </li>)}
                </ol>}
              </section>
              {(NEXT_STATUSES[item.status]?.length ?? 0) > 0 && <section className="space-y-3 rounded-lg bg-muted/40 p-3">
                <h3 className="text-sm font-semibold">Add work update</h3>
                <label className="block space-y-1 text-sm"><span>New status</span><select className="h-9 w-full rounded-md border bg-background px-3" value={statuses[item.id] && (NEXT_STATUSES[item.status] ?? []).includes(statuses[item.id]) ? statuses[item.id] : ((NEXT_STATUSES[item.status] ?? [])[0] ?? "")} onChange={event => setStatuses(current => ({ ...current, [item.id]: event.target.value }))}>{(NEXT_STATUSES[item.status] ?? []).map(status => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}</select></label>
                <label className="block space-y-1 text-sm"><span>Visibility</span><select className="h-9 w-full rounded-md border bg-background px-3" value={visibility[item.id] ?? "tenant_visible"} onChange={event => setVisibility(current => ({ ...current, [item.id]: event.target.value as Visibility }))}><option value="tenant_visible">Visible to tenant</option><option value="internal">Internal team note</option></select></label>
                <Textarea value={messages[item.id] ?? ""} onChange={event => setMessages(current => ({ ...current, [item.id]: event.target.value }))} maxLength={4000} placeholder="Record the action taken, findings, or next step…" rows={3} />
                <div className="flex justify-end"><Button size="sm" onClick={() => void transition(item)} disabled={saving === item.id || !(messages[item.id] ?? "").trim()}>{saving === item.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}Save update</Button></div>
              </section>}
            </div>}
          </CardContent>
        </Card>;
      })}
    </div>
  </div>;
}
