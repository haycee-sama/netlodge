"use client";
import * as React from "react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import Link from "next/link";
import { AlertCircle, BadgeCheck, XCircle, Clock, ChevronRight, ChevronLeft } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";

interface CaseItem {
  id: string;
  entity_type: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  applicant: { email: string; name: string } | null;
  property: { name: string; address: string | null } | null;
}

function statusIcon(s: string) {
  if (s === "approved") return <BadgeCheck className="h-4 w-4 text-green-500" aria-hidden />;
  if (s === "rejected") return <XCircle className="h-4 w-4 text-destructive" aria-hidden />;
  return <Clock className="h-4 w-4 text-amber-500" aria-hidden />;
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", pending: "outline", under_review: "outline",
    rejected: "destructive", resubmission_required: "destructive", expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function VerificationQueuePage() {
  const [cases, setCases] = React.useState<CaseItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("pending");
  const [typeFilter, setTypeFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const requestSequence = React.useRef(0);
  const perPage = 20;

  async function load(status: string, type: string, pageNumber = 1) {
    const requestId = ++requestSequence.current;
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ page: String(pageNumber), per_page: String(perPage) });
      if (status !== "all") params.set("status", status);
      if (type !== "all") params.set("entity_type", type);
      const res = await fetch(`/api/v1/admin/verification/cases?${params}`, {
        credentials: "include", headers: { Accept: "application/json" }, cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: CaseItem[]; pagination?: { total?: number; page?: number };
        error?: { message?: string };
      } | null;
      if (requestId !== requestSequence.current) return;
      if (!res.ok) {
        setError(json?.error?.message ?? `HTTP ${res.status}`);
        setCases([]);
        setTotal(0);
      } else {
        setCases(json?.data ?? []);
        setTotal(json?.pagination?.total ?? 0);
        setPage(pageNumber);
      }
    } catch {
      if (requestId === requestSequence.current) {
        setError("Network error");
        setCases([]);
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }

  React.useEffect(() => { void load(statusFilter, typeFilter, 1); }, []);

  function onStatusChange(v: string) { setStatusFilter(v); void load(v, typeFilter, 1); }
  function onTypeChange(v: string) { setTypeFilter(v); void load(statusFilter, v, 1); }

  if (loading) return <div className="flex items-center justify-center py-12"><LoadingIndicator size="sm" className="text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Verification" title="Review queue" description="Review submitted cases by status and applicant type." />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={statusFilter} onValueChange={onStatusChange}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="under_review">Under review</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
            <SelectItem value="resubmission_required">Resubmission</SelectItem>
            <SelectItem value="all">All statuses</SelectItem>
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={onTypeChange}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="student">Students</SelectItem>
            <SelectItem value="landlord">Landlords</SelectItem>
            <SelectItem value="agent">Agents</SelectItem>
            <SelectItem value="property">Properties</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" onClick={() => load(statusFilter, typeFilter, page)} disabled={loading}>Refresh</Button>
        <span className="ml-auto text-xs text-muted-foreground">{total} cases</span>
      </div>
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       cases.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No cases match this filter.</CardContent></Card> :
       <div className="space-y-3">
         {cases.map(c => (
           <Link key={c.id} href={`/admin/verification/cases/${c.id}`}>
             <Card className="transition-colors hover:bg-muted/30">
               <CardContent className="flex items-center justify-between gap-3 p-4">
                 <div className="min-w-0 flex-1 space-y-1">
                   <div className="flex items-center gap-2">
                     {statusIcon(c.status)}
                     <Badge variant="outline">{c.entity_type}</Badge>
                     {statusBadge(c.status)}
                   </div>
                   {c.entity_type === "property" && c.property ? (
                     <p className="text-xs text-muted-foreground">
                       {c.property.name}{c.property.address ? <span> · {c.property.address}</span> : null}
                     </p>
                   ) : (
                     <p className="text-xs text-muted-foreground">
                       {c.applicant?.name ?? "Applicant details unavailable"}
                       {c.applicant?.email && <span> · {c.applicant.email}</span>}
                     </p>
                   )}
                   <p className="text-xs text-muted-foreground">Submitted {c.submitted_at ? new Date(c.submitted_at).toLocaleDateString() : "—"}</p>
                 </div>
                 <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
               </CardContent>
             </Card>
           </Link>
         ))}
       </div>}
      {!error && total > perPage && (
        <div className="flex items-center justify-between border-t pt-4">
          <p className="text-xs text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / perPage))}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => load(statusFilter, typeFilter, page - 1)} disabled={loading || page <= 1}>
              <ChevronLeft className="mr-1 h-4 w-4" aria-hidden /> Previous
            </Button>
            <Button variant="outline" size="sm" onClick={() => load(statusFilter, typeFilter, page + 1)} disabled={loading || page >= Math.ceil(total / perPage)}>
              Next <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
