"use client";
import * as React from "react";
import { Loader2, AlertCircle, Briefcase, Check, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Assignment {
  assignment_id: string;
  property_id: string;
  property_name: string | null;
  property_type: string | null;
  property_status: string | null;
  scope: string;
  status: string;
  starts_at: string;
  expires_at: string | null;
  approved_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

const SCOPE_LABELS: Record<string, string> = {
  listing_agent: "Listing Agent",
  property_manager: "Property Manager",
  full_authorized_manager: "Full Authorized Manager",
};

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function AgentAssignmentsPage() {
  const [assignments, setAssignments] = React.useState<Assignment[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/v1/agent/assignments", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Assignment[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setAssignments(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, []);

  async function acceptAssignment(id: string) {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/agent/assignments/${id}/accept`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (res.ok) { toast.success("Assignment accepted", { description: "You can now manage this property." }); load(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Accept failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  async function rejectAssignment(id: string) {
    if (!confirm("Reject this assignment? The landlord will need to reassign.")) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/agent/assignments/${id}/reject`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (res.ok) { toast.success("Assignment rejected"); load(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Reject failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Assignments" title="Your assignments" description="Properties you are authorized to manage or have been invited to." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       assignments.length === 0 ? <EmptyState icon={<Briefcase className="h-5 w-5" aria-hidden />} title="No assignments" description="When a landlord assigns you to a property, it will appear here." /> :
       <div className="space-y-3">
         {assignments.map(a => (
           <Card key={a.assignment_id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-0.5">
                 <p className="text-sm font-medium">{a.property_name ?? "Unknown property"}</p>
                 <p className="text-xs text-muted-foreground">{SCOPE_LABELS[a.scope] ?? a.scope.replace(/_/g, " ")} &middot; Since {fmtDate(a.starts_at)}</p>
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
                 <Badge variant={a.status === "approved" ? "default" : a.status === "revoked" || a.status === "rejected" ? "destructive" : "secondary"}>{a.status}</Badge>
               </div>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
