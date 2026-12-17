"use client";
import * as React from "react";
import type { AgentDelegatedPermission } from "@/lib/types";
import {
  Loader2, AlertCircle, Users, Plus, UserCheck, UserX,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

interface AgentAssignment {
  id: string;
  property_id: string;
  agent_user_id: string;
  status: string;
  starts_at: string;
  expires_at: string | null;
  created_at: string;
  properties: { name: string; slug: string } | null;
  agent_profile: { first_name: string | null; last_name: string | null; email: string } | null;
}

interface PropertyOption { property_id: string; property: { id: string; name: string } | null }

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
  const [permissionDialogAssignment, setPermissionDialogAssignment] = React.useState<AgentAssignment | null>(null);
  const [permissionDialogOpen, setPermissionDialogOpen] = React.useState(false);
  const [permissionLoading, setPermissionLoading] = React.useState(false);
  const [permissionSaving, setPermissionSaving] = React.useState(false);
  const [delegatedPermissions, setDelegatedPermissions] = React.useState<AgentDelegatedPermission[]>([]);
  const [form, setForm] = React.useState({
    property_id: "",
    agent_user_id: "",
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
          expires_at: form.expires_at || undefined,
        }),
      });
      if (res.ok) {
        toast.success("Agent assigned", { description: "The assignment is pending. Approve it below to activate the agent's access." });
        setCreateOpen(false);
        setForm({ property_id: "", agent_user_id: "", expires_at: "" });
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

  async function openPermissionDialog(assignment: AgentAssignment) {
    setPermissionDialogAssignment(assignment);
    setPermissionDialogOpen(true);
    setPermissionLoading(true);
    setDelegatedPermissions([]);
    try {
      const res = await fetch(`/api/v1/landlord/agents/${assignment.id}/permissions`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { data?: { permissions?: AgentDelegatedPermission[] }; error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error("Could not load permissions", { description: json?.error?.message });
        setPermissionDialogOpen(false);
        return;
      }
      setDelegatedPermissions(json?.data?.permissions ?? []);
    } catch {
      toast.error("Network error while loading permissions");
      setPermissionDialogOpen(false);
    } finally {
      setPermissionLoading(false);
    }
  }

  async function saveDelegatedPermissions() {
    if (!permissionDialogAssignment) return;
    setPermissionSaving(true);
    try {
      const res = await fetch(`/api/v1/landlord/agents/${permissionDialogAssignment.id}/permissions`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ permissions: delegatedPermissions }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { permissions?: AgentDelegatedPermission[] }; error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error("Could not save permissions", { description: json?.error?.message });
        return;
      }
      setDelegatedPermissions(json?.data?.permissions ?? []);
      toast.success("Agent permissions updated", { description: "Changes apply only to this property assignment." });
      setPermissionDialogOpen(false);
    } catch {
      toast.error("Network error while saving permissions");
    } finally {
      setPermissionSaving(false);
    }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading your Agents" />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Staff"
        title="Agent assignments"
        description="Assign Agents and manage their property access."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)} disabled={properties.length === 0}><Plus className="mr-2 h-4 w-4" aria-hidden /> Assign agent</Button>}
      />

      {properties.length === 0 && (
        <Card><CardContent className="p-6 text-sm text-muted-foreground flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> You need at least one property before you can assign agents.</CardContent></Card>
      )}

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : assignments.length === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" aria-hidden />} title="No agents assigned" description="Assign an Agent to give them access to a property." />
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
                        {a.properties?.name ?? "Unknown property"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        From {fmtDate(a.starts_at)}{a.expires_at && ` to ${fmtDate(a.expires_at)}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {a.status === "approved" && (
                        <Button size="sm" variant="outline" onClick={() => openPermissionDialog(a)} disabled={actionLoading === a.id}>
                          Manage access
                        </Button>
                      )}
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
              Assign a registered Agent to one property. Specific operational capabilities can be delegated after approval.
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

      <Dialog open={permissionDialogOpen} onOpenChange={(open) => {
        if (!permissionSaving) setPermissionDialogOpen(open);
      }}>
        <DialogContent className="sm:max-w-[620px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Delegated Agent access</DialogTitle>
            <DialogDescription>
              {permissionDialogAssignment?.properties?.name ?? "This property"} — choose exactly what this Agent may manage. These permissions do not apply to other properties.
            </DialogDescription>
          </DialogHeader>
          {permissionLoading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
          ) : (
            <div className="space-y-5 py-2">
              {[
                { title: "Property and inventory", items: [
                  ["agent.properties.update_assigned", "Edit property details"],
                  ["agent.properties.media.manage_assigned", "Manage property photos and media"],
                  ["agent.units.manage_assigned", "Create and update units"],
                ] },
                { title: "Maintenance", items: [
                  ["agent.maintenance.read_assigned", "View maintenance work"],
                  ["agent.maintenance.create_assigned", "Create maintenance requests"],
                  ["agent.maintenance.assign_assigned", "Assign maintenance work"],
                  ["agent.maintenance.update_assigned", "Update maintenance work"],
                ] },
                { title: "Inspections", items: [
                  ["agent.inspections.read_assigned", "View inspections"],
                  ["agent.inspections.schedule_assigned", "Schedule inspections"],
                  ["agent.inspections.perform_assigned", "Perform inspections"],
                  ["agent.inspections.verify_assigned", "Verify inspection completion"],
                ] },
                { title: "Tenant coordination", items: [
                  ["agent.tenants.read_assigned", "View tenant coordination details"],
                  ["agent.tenants.coordinate_assigned", "Coordinate tenants"],
                  ["agent.tenants.complaints.manage_assigned", "Manage tenant complaints"],
                ] },
                { title: "Bookings", items: [
                  ["agent.bookings.read_assigned", "View bookings on this property"],
                  ["agent.bookings.coordinate_assigned", "Check guests in and out"],
                ] },
                { title: "Team and reporting", items: [
                  ["agent.team.read_assigned", "View Agents assigned to this property"],
                  ["agent.team.assign_tasks_assigned", "Assign operational tasks to those Agents"],
                  ["agent.team.tasks.update_assigned", "Update tasks assigned to this Agent"],
                  ["agent.operations.reports.read_assigned", "View property operations reports"],
                ] },
              ].map((group) => (
                <section key={group.title} className="space-y-2">
                  <h3 className="text-sm font-semibold">{group.title}</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {group.items.map(([code, label]) => {
                      const permission = code as AgentDelegatedPermission;
                      return (
                        <label key={permission} className="flex items-start gap-2 rounded-md border p-3 text-sm">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 accent-primary"
                            checked={delegatedPermissions.includes(permission)}
                            onChange={(event) => setDelegatedPermissions((current) =>
                              event.target.checked
                                ? [...current, permission]
                                : current.filter((item) => item !== permission)
                            )}
                            disabled={permissionSaving}
                          />
                          <span>{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              ))}
              <p className="text-xs text-muted-foreground">
                Financial actions, payouts, refunds, ownership changes, verification approvals and platform administration are never delegatable to Agents.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPermissionDialogOpen(false)} disabled={permissionSaving}>Cancel</Button>
            <Button onClick={saveDelegatedPermissions} disabled={permissionLoading || permissionSaving}>
              {permissionSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Save access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
