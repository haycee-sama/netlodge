"use client";
import * as React from "react";
import { Loader2, AlertCircle, Briefcase } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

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

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/agent/assignments", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Assignment[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setAssignments(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Assignments" title="Your assignments" description="Properties you are authorized to manage." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       assignments.length === 0 ? <EmptyState icon={<Briefcase className="h-5 w-5" aria-hidden />} title="No assignments" description="Ask a landlord to assign you to their property." /> :
       <div className="space-y-3">
         {assignments.map(a => (
           <Card key={a.assignment_id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-0.5">
                 <p className="text-sm font-medium">{a.property_name ?? "Unknown property"}</p>
                 <p className="text-xs text-muted-foreground">{SCOPE_LABELS[a.scope] ?? a.scope.replace(/_/g, " ")} &middot; Since {fmtDate(a.starts_at)}</p>
                 {a.expires_at && <p className="text-xs text-muted-foreground">Expires: {fmtDate(a.expires_at)}</p>}
               </div>
               <Badge variant={a.status === "approved" ? "default" : a.status === "revoked" || a.status === "rejected" ? "destructive" : "secondary"}>{a.status}</Badge>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
