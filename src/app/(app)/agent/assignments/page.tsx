"use client";
import * as React from "react";
import { Loader2, AlertCircle, Briefcase, Check, X, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

interface Assignment {
  assignment_id: string;
  property_id: string;
  property_name: string | null;
  property_type: string | null;
  property_status: string | null;
  status: string;
  starts_at: string;
  expires_at: string | null;
  approved_at: string | null;
  revoked_at: string | null;
  created_at: string;
  delegated_permissions: string[];
}

const DELEGATED_PERMISSION_LABELS: Record<string, string> = {
  "agent.properties.update_assigned": "Edit property details",
  "agent.properties.media.manage_assigned": "Manage property media",
  "agent.units.manage_assigned": "Manage units",
  "agent.maintenance.read_assigned": "View maintenance",
  "agent.maintenance.create_assigned": "Create maintenance requests",
  "agent.maintenance.assign_assigned": "Assign maintenance work",
  "agent.maintenance.update_assigned": "Update maintenance work",
  "agent.inspections.read_assigned": "View inspections",
  "agent.inspections.schedule_assigned": "Schedule inspections",
  "agent.inspections.perform_assigned": "Perform inspections",
  "agent.inspections.verify_assigned": "Verify inspection completion",
  "agent.tenants.read_assigned": "View tenant coordination details",
  "agent.tenants.coordinate_assigned": "Coordinate tenants",
  "agent.tenants.complaints.manage_assigned": "Manage tenant complaints",
  "agent.bookings.coordinate_assigned": "Coordinate bookings",
  "agent.team.read_assigned": "View assigned Agents",
  "agent.team.assign_tasks_assigned": "Assign operational tasks",
  "agent.operations.reports.read_assigned": "View operations reports",
};

function effectiveAssignmentStatus(a: Assignment): string {
  const now = Date.now();
  if (a.status === "approved" && a.expires_at && Date.parse(a.expires_at) <= now) return "expired";
  if (a.status === "approved" && Date.parse(a.starts_at) > now) return "scheduled";
  return a.status;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function AgentAssignmentsPage() {
  const [assignments, setAssignments] = React.useState<Assignment[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/agent/assignments", {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: Assignment[];
        error?: { message?: string };
      } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load assignments (HTTP ${res.status}).`);
      if (!Array.isArray(json?.data)) throw new Error("The assignment service returned an incomplete response. Please try again.");
      setAssignments(json.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load assignments. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load, reloadKey]);

  async function acceptAssignment(id: string) {
    if (actionLoading) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/agent/assignments/${id}/accept`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error("Accept failed", { description: json?.error?.message ?? `HTTP ${res.status}` });
        return;
      }
      toast.success("Assignment accepted", { description: "Your delegated access is now active." });
      await load();
    } catch {
      toast.error("Could not reach NetLodge", { description: "Refresh your assignments to confirm the current status." });
    } finally {
      setActionLoading(null);
    }
  }

  async function rejectAssignment(id: string) {
    if (actionLoading) return;
    if (!confirm("Reject this assignment? The landlord will need to reassign.")) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/agent/assignments/${id}/reject`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error("Reject failed", { description: json?.error?.message ?? `HTTP ${res.status}` });
        return;
      }
      toast.success("Assignment rejected");
      await load();
    } catch {
      toast.error("Could not reach NetLodge", { description: "Refresh your assignments to confirm the current status." });
    } finally {
      setActionLoading(null);
    }
  }

  if (loading && assignments.length === 0) return <WorkspaceLoadingScreen fullPage={false} message="Loading assignments" />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Assignments" title="Your assignments" description="Review your property assignments." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
      {error && assignments.length === 0 ? <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card> :
       assignments.length === 0 ? <EmptyState icon={<Briefcase className="h-5 w-5" aria-hidden />} title="No assignments" description="When a landlord assigns you to a property, it will appear here." /> :
       <div className="space-y-3">
         {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{error ? `Showing the last successful assignment list. ${error}` : "Refreshing assignments…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />}</div>}
         {assignments.map(a => {
           const effectiveStatus = effectiveAssignmentStatus(a);
           const canUseDelegation = effectiveStatus === "approved";
           return (
           <Card key={a.assignment_id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-0.5">
                 <p className="text-sm font-medium">{a.property_name ?? "Unknown property"}</p>
                 <p className="text-xs text-muted-foreground">{canUseDelegation ? `${a.delegated_permissions.length} delegated capabilities · Since ${fmtDate(a.starts_at)}` : `Assignment ${effectiveStatus} · Since ${fmtDate(a.starts_at)}`}</p>
                 {canUseDelegation && <p className="text-xs text-muted-foreground">{a.delegated_permissions.length ? a.delegated_permissions.map((code) => DELEGATED_PERMISSION_LABELS[code] ?? code).join(" · ") : "No additional delegated capabilities"}</p>}
                 {a.expires_at && <p className="text-xs text-muted-foreground">Expires: {fmtDate(a.expires_at)}</p>}
               </div>
               <div className="flex items-center gap-2">
                 {a.status === "pending" && (
                   <>
                     <Button size="sm" onClick={() => acceptAssignment(a.assignment_id)} disabled={actionLoading === a.assignment_id}>
                       {actionLoading === a.assignment_id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                       Accept
                     </Button>
                     <Button size="sm" variant="outline" onClick={() => rejectAssignment(a.assignment_id)} disabled={actionLoading === a.assignment_id}>
                       {actionLoading === a.assignment_id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                       Reject
                     </Button>
                   </>
                 )}
                 <Badge variant={effectiveStatus === "approved" ? "default" : effectiveStatus === "revoked" || effectiveStatus === "rejected" || effectiveStatus === "expired" ? "destructive" : "secondary"}>{effectiveStatus}</Badge>
               </div>
             </CardContent>
           </Card>
         );
         })}
       </div>}
    </div>
  );
}
