"use client";
import * as React from "react";
import {
  Loader2, AlertCircle, Users, Plus, UserCheck, UserX, Clock,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface AgentAssignment {
  id: string;
  property_id: string;
  agent_user_id: string;
  scope: string;
  status: string;
  starts_at: string;
  expires_at: string | null;
  created_at: string;
  properties: { name: string; slug: string } | null;
  agent_profile: { first_name: string | null; last_name: string | null; email: string } | null;
}

interface PropertyOption { property_id: string; property: { id: string; name: string } | null }

const SCOPE_LABELS: Record<string, string> = {
  listing_agent: "Listing agent",
  property_manager: "Property Manager",
  full_authorized_manager: "Full Authorized Manager",
};

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default",
    pending: "outline",
    revoked: "destructive",
    expired: "destructive",
    rejected: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function LandlordStaffPage() {
  const [assignments, setAssignments] = React.useState<AgentAssignment[]>([]);
  const [properties, setProperties] = React.useState<PropertyOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);
  const [form, setForm] = React.useState({
    property_id: "",
    agent_user_id: "",
    scope: "listing_agent",
    expires_at: "",
  });

  // Agent search state
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<{ user_id: string; name: string; email: string; account_status: string }[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [selectedAgent, setSelectedAgent] = React.useState<{ user_id: string; name: string; email: string } | null>(null);
  const searchTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  function searchAgents(query: string) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (query.trim().length < 3) { setSearchResults([]); setSearching(false); return; }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/landlord/agents/search?q=${encodeURIComponent(query.trim())}`, { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: typeof searchResults } | null;
        setSearchResults(json?.data ?? []);
      } catch { setSearchResults([]); }
      setSearching(false);
    }, 400);
  }

  function selectAgent(agent: { user_id: string; name: string; email: string }) {
    setSelectedAgent(agent);
    setForm(f => ({ ...f, agent_user_id: agent.user_id }));
    setSearchQuery("");
    setSearchResults([]);
  }

  async function load() {
    setLoading(true); setError(null);
    try {
      const [agentsRes, propsRes] = await Promise.all([
        fetch("/api/v1/landlord/agents", { credentials: "include", headers: { Accept: "application/json" } }),
        fetch("/api/v1/landlord/properties?per_page=50", { credentials: "include", headers: { Accept: "application/json" } }),
      ]);
      const agentsJson = (await agentsRes.json().catch(() => null)) as { data?: AgentAssignment[]; error?: { message?: string } } | null;
      const propsJson = (await propsRes.json().catch(() => null)) as { data?: PropertyOption[] } | null;

      if (!agentsRes.ok) setError(agentsJson?.error?.message ?? `HTTP ${agentsRes.status}`);
      else {
        setAssignments(agentsJson?.data ?? []);
        setProperties(propsJson?.data ?? []);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, []);

  async function createAssignment() {
    if (!form.property_id) { toast.error("Select a property"); return; }
    if (!form.agent_user_id.trim()) { toast.error("Enter the agent's user ID"); return; }
    setCreating(true);
    try {
      const res = await fetch("/api/v1/landlord/agents", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          property_id: form.property_id,
          agent_user_id: form.agent_user_id.trim(),
          scope: form.scope,
          expires_at: form.expires_at || undefined,
        }),
      });
      if (res.ok) {
        toast.success("Agent assigned", { description: "The assignment is pending. Approve it below to activate the agent's access." });
        setCreateOpen(false);
        setForm({ property_id: "", agent_user_id: "", scope: "listing_agent", expires_at: "" });
        load();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Assignment failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  async function approveAssignment(id: string) {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/landlord/agents/${id}/approve`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (res.ok) { toast.success("Agent approved", { description: "The agent now has access to the assigned property." }); load(); }
      else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Approval failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  async function revokeAssignment(id: string) {
    if (!confirm("Revoke this agent's authorization? They will lose access immediately.")) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/landlord/agents/${id}/revoke`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (res.ok) { toast.success("Agent revoked", { description: "The agent's access has been revoked." }); load(); }
      else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Revoke failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Staff"
        title="Agent assignments"
        description="Authorize agents to manage your properties."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)} disabled={properties.length === 0}><Plus className="mr-2 h-4 w-4" aria-hidden /> Assign agent</Button>}
      />

      {properties.length === 0 && (
        <Card><CardContent className="p-6 text-sm text-muted-foreground flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> You need at least one property before you can assign agents.</CardContent></Card>
      )}

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : assignments.length === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" aria-hidden />} title="No agents assigned" description="Assign an agent to manage your property listings, units, or bookings on your behalf." />
      ) : (
        <div className="space-y-3">
          {assignments.map(a => {
            const agentName = a.agent_profile ? [a.agent_profile.first_name, a.agent_profile.last_name].filter(Boolean).join(" ") || a.agent_profile.email : "Unknown agent";
            return (
              <Card key={a.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{agentName}</span>
                        {statusBadge(a.status)}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {a.properties?.name ?? "Unknown property"} &middot; {SCOPE_LABELS[a.scope] ?? a.scope}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        From {fmtDate(a.starts_at)}{a.expires_at && ` to ${fmtDate(a.expires_at)}`}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {a.status === "pending" && (
                        <Button size="sm" onClick={() => approveAssignment(a.id)} disabled={actionLoading === a.id}>
                          {actionLoading === a.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserCheck className="h-4 w-4" aria-hidden />}
                          Approve
                        </Button>
                      )}
                      {(a.status === "approved" || a.status === "pending") && (
                        <Button size="sm" variant="outline" onClick={() => revokeAssignment(a.id)} disabled={actionLoading === a.id}>
                          {actionLoading === a.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserX className="h-4 w-4" aria-hidden />}
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Assignment Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Assign an agent</DialogTitle>
            <DialogDescription>
              Authorize an agent to manage one of your properties. Search by email or name to find a registered agent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="prop">Property</Label>
              <Select value={form.property_id} onValueChange={v => setForm(f => ({ ...f, property_id: v }))} disabled={creating}>
                <SelectTrigger id="prop"><SelectValue placeholder="Select a property" /></SelectTrigger>
                <SelectContent>
                  {properties.map(p => (
                    <SelectItem key={p.property_id} value={p.property_id}>{p.property?.name ?? "Unknown"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agent-search">Find agent</Label>
              {selectedAgent ? (
                <div className="flex items-center justify-between rounded-md border p-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{selectedAgent.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{selectedAgent.email}</p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => { setSelectedAgent(null); setForm(f => ({ ...f, agent_user_id: "" })); }} disabled={creating}>Change</Button>
                </div>
              ) : (
                <div className="relative">
                  <Input id="agent-search" value={searchQuery} onChange={e => { setSearchQuery(e.target.value); searchAgents(e.target.value); }} placeholder="Type agent's email or name..." disabled={creating} />
                  {searching && <div className="absolute right-2 top-2.5"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden /></div>}
                  {searchResults.length > 0 && (
                    <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-md">
                      {searchResults.map(r => (
                        <button key={r.user_id} type="button" onClick={() => selectAgent(r)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{r.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{r.email}</p>
                          </div>
                          <Badge variant={r.account_status === "active" ? "default" : "destructive"} className="text-[10px]">{r.account_status}</Badge>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchQuery.trim().length >= 3 && !searching && searchResults.length === 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">No agents found. The agent must have a registered NetLodge account with the 'agent' role.</p>
                  )}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="scope">Access scope</Label>
              <Select value={form.scope} onValueChange={v => setForm(f => ({ ...f, scope: v }))} disabled={creating}>
                <SelectTrigger id="scope"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(SCOPE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {form.scope === "listing_agent" && "Can upload photos and manage listing content only."}
                {form.scope === "property_manager" && "Listing permissions plus unit management, availability, and booking coordination."}
                {form.scope === "full_authorized_manager" && "Full operational responsibilities as approved by you."}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expires">Expires on (optional)</Label>
              <Input id="expires" type="date" value={form.expires_at} onChange={e => setForm(f => ({ ...f, expires_at: e.target.value }))} disabled={creating} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={createAssignment} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Plus className="mr-2 h-4 w-4" aria-hidden />}
              Create assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
