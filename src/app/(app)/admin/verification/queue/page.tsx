"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, BadgeCheck, XCircle, Clock, ChevronRight, ChevronLeft, RefreshCw, Search } from "lucide-react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { can } from "@/lib/auth/permissions";

interface CaseItem {
  id: string;
  entity_type: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  applicant: { email: string; name: string } | null;
  property: { name: string; address: string | null } | null;
  assignment: { reviewer_id: string; assigned_at: string; reviewer: { email: string; name: string } | null } | null;
}

const PER_PAGE = 20;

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
  const { session } = useAuth();
  const canAssign = can(session?.role, "verification:assign");
  const [cases, setCases] = React.useState<CaseItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("status") ?? "pending" : "pending");
  const [typeFilter, setTypeFilter] = React.useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("entity_type") ?? "all" : "all");
  const [page, setPage] = React.useState(() => typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("page") ?? "1") || 1 : 1);
  const [search, setSearch] = React.useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("q") ?? "" : "");
  const [dateFrom, setDateFrom] = React.useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("date_from") ?? "" : "");
  const [dateTo, setDateTo] = React.useState(() => typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("date_to") ?? "" : "");
  const [total, setTotal] = React.useState(0);
  const [selectedCaseIds, setSelectedCaseIds] = React.useState<string[]>([]);
  const [reviewers, setReviewers] = React.useState<Array<{ id: string; first_name: string; last_name: string; email: string }>>([]);
  const [selectedReviewerId, setSelectedReviewerId] = React.useState("");
  const [assigning, setAssigning] = React.useState(false);
  const queueReturnParams = new URLSearchParams({ status: statusFilter, entity_type: typeFilter, page: String(page) });
  if (search.trim().length >= 2) queueReturnParams.set("q", search.trim());
  if (dateFrom) queueReturnParams.set("date_from", dateFrom);
  if (dateTo) queueReturnParams.set("date_to", dateTo);
  const queueReturnTo = "/admin/verification/queue?" + queueReturnParams.toString();
  const requestSequence = React.useRef(0);
  const hasLoaded = React.useRef(false);

  const load = React.useCallback(async (status: string, type: string, pageNumber = 1, q = "", fromDate = "", toDate = "") => {
    const requestId = ++requestSequence.current;
    const firstLoad = !hasLoaded.current;
    if (firstLoad) setLoading(true);
    else setRefreshing(true);
    setError(null);

    try {
      const params = new URLSearchParams({ page: String(pageNumber), per_page: String(PER_PAGE) });
      params.set("status", status);
      params.set("entity_type", type);
      if (q.trim().length >= 2) params.set("q", q.trim());
      if (fromDate) params.set("date_from", fromDate);
      if (toDate) params.set("date_to", toDate);
      window.history.replaceState(null, "", `/admin/verification/queue?${params.toString()}`);
      const res = await fetch(`/api/v1/admin/verification/cases?${params}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: CaseItem[];
        meta?: { pagination?: { total?: number; page?: number } };
        error?: { message?: string };
      } | null;

      if (requestId !== requestSequence.current) return;
      if (!res.ok) {
        setError(json?.error?.message ?? `Could not load cases (HTTP ${res.status}).`);
        return;
      }
      if (!Array.isArray(json?.data) || !json.meta?.pagination || typeof json.meta.pagination.total !== "number") {
        setError("The verification queue returned an unexpected response. Please try again.");
        return;
      }

      setCases(json.data);
      setSelectedCaseIds([]);
      setTotal(json.meta?.pagination?.total ?? 0);
      setPage(pageNumber);
      hasLoaded.current = true;
    } catch {
      if (requestId === requestSequence.current) {
        setError("Network error. Check your connection and try again.");
      }
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void load(statusFilter, typeFilter, page, search, dateFrom, dateTo);
  }, [load]);

  const selectedCases = cases.filter(item => selectedCaseIds.includes(item.id));
  const selectedEntityType = selectedCases[0]?.entity_type ?? null;

  React.useEffect(() => {
    if (!selectedEntityType || !canAssign) { setReviewers([]); setSelectedReviewerId(""); return; }
    let active = true;
    void fetch("/api/v1/admin/verification/reviewers?entity_type=" + selectedEntityType, {
      credentials: "include", headers: { Accept: "application/json" }, cache: "no-store",
    }).then(async response => {
      const json = await response.json().catch(() => null) as { data?: Array<{ id: string; first_name: string; last_name: string; email: string }>; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load eligible reviewers");
      if (active) setReviewers(Array.isArray(json?.data) ? json.data : []);
    }).catch(error => {
      if (active) { setReviewers([]); toast.error("Reviewer list unavailable", { description: error instanceof Error ? error.message : "Try again." }); }
    });
    return () => { active = false; };
  }, [selectedEntityType, canAssign]);

  function toggleCaseSelection(item: CaseItem, checked: boolean) {
    if (checked) {
      const currentType = selectedCases[0]?.entity_type;
      if (currentType && currentType !== item.entity_type) {
        toast.error("Select one applicant type at a time", { description: "Bulk assignment is limited to one verification type per operation." });
        return;
      }
      setSelectedCaseIds(current => current.includes(item.id) ? current : [...current, item.id]);
    } else setSelectedCaseIds(current => current.filter(id => id !== item.id));
  }

  async function assignSelectedCases() {
    if (!selectedCaseIds.length || !selectedReviewerId || assigning) return;
    setAssigning(true);
    try {
      const response = await fetch("/api/v1/admin/verification/cases/bulk-assign", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ case_ids: selectedCaseIds, reviewer_id: selectedReviewerId }),
      });
      const json = await response.json().catch(() => null) as { data?: { changed?: number }; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not assign selected cases");
      toast.success("Reviewer assignment updated", { description: String(json?.data?.changed ?? 0) + " case(s) assigned or updated." });
      setSelectedCaseIds([]); setSelectedReviewerId("");
      await load(statusFilter, typeFilter, page, search, dateFrom, dateTo);
    } catch (error) {
      toast.error("Assignment failed", { description: error instanceof Error ? error.message : "Please try again." });
    } finally { setAssigning(false); }
  }
  function onStatusChange(value: string) {
    setStatusFilter(value);
    setPage(1);
    void load(value, typeFilter, 1, search, dateFrom, dateTo);
  }

  function onTypeChange(value: string) {
    setTypeFilter(value);
    setPage(1);
    void load(statusFilter, value, 1, search, dateFrom, dateTo);
  }

  function refresh() {
    void load(statusFilter, typeFilter, page, search, dateFrom, dateTo);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12" role="status" aria-label="Loading verification queue">
        <LoadingIndicator size="xs" label="Loading verification queue" className="text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Verification" title="Review queue" description="Review submitted cases by status and applicant type." />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void load(statusFilter, typeFilter, 1, search, dateFrom, dateTo); }} placeholder="Search applicant, email or property" aria-label="Search applicant name, email or property" className="pl-9" /></div>
        <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} aria-label="Submitted from date" className="w-auto" />
        <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} aria-label="Submitted to date" className="w-auto" />
        <Button size="sm" variant="outline" onClick={() => void load(statusFilter, typeFilter, 1, search, dateFrom, dateTo)}>Apply</Button>
        <Select value={statusFilter} onValueChange={onStatusChange}>
          <SelectTrigger className="w-[160px]" aria-label="Filter by case status"><SelectValue /></SelectTrigger>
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
          <SelectTrigger className="w-[160px]" aria-label="Filter by applicant type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="student">Students</SelectItem>
            <SelectItem value="landlord">Landlords</SelectItem>
            <SelectItem value="agent">Agents</SelectItem>
            <SelectItem value="property">Properties</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" onClick={refresh} disabled={refreshing} aria-label="Refresh verification queue">
          {refreshing ? <LoadingIndicator size="xs" label="Refreshing queue" className="mr-2" /> : <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden />}
          Refresh
        </Button>
        <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">{total} {total === 1 ? "case" : "cases"}</span>
      </div>

      {canAssign && selectedCaseIds.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{selectedCaseIds.length} case(s) selected</p>
              <p className="text-xs text-muted-foreground">Bulk assignment only. Decisions must still be reviewed individually.</p>
            </div>
            <Select value={selectedReviewerId} onValueChange={setSelectedReviewerId}>
              <SelectTrigger className="w-full sm:w-[260px]" aria-label="Choose reviewer"><SelectValue placeholder={reviewers.length ? "Assign to reviewer" : "No eligible reviewers"} /></SelectTrigger>
              <SelectContent>{reviewers.map(reviewer => <SelectItem key={reviewer.id} value={reviewer.id}>{(reviewer.first_name + " " + reviewer.last_name).trim() || reviewer.email}</SelectItem>)}</SelectContent>
            </Select>
            <Button onClick={assignSelectedCases} disabled={!selectedReviewerId || assigning || !reviewers.length}>{assigning ? <LoadingIndicator size="xs" className="mr-2" /> : null}Assign selected</Button>
            <Button variant="ghost" onClick={() => setSelectedCaseIds([])} disabled={assigning}>Clear</Button>
          </CardContent>
        </Card>
      )}
      {error && (
        <Card role="alert">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden />{error}</span>
            <Button size="sm" variant="outline" onClick={refresh} disabled={refreshing}>
              {refreshing && <LoadingIndicator size="xs" className="mr-2" />}
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {refreshing && (
        <p className="text-xs text-muted-foreground" role="status">
          <LoadingIndicator size="xs" className="mr-2 align-middle" />Updating results…
        </p>
      )}

      {!error && cases.length === 0 ? (
        <Card><CardContent className="p-6 text-center">
          <p className="font-medium">No cases to review</p>
          <p className="mt-1 text-sm text-muted-foreground">There are no verification cases matching these filters.</p>
        </CardContent></Card>
      ) : cases.length > 0 ? (
        <div className="space-y-3" aria-label="Verification cases">
          {cases.map(item => (
            <div key={item.id} className="flex items-center gap-3">
              {canAssign ? <input type="checkbox" checked={selectedCaseIds.includes(item.id)} onChange={event => toggleCaseSelection(item, event.target.checked)} aria-label="Select verification case" className="h-4 w-4 shrink-0 accent-primary" /> : <span className="w-4 shrink-0" aria-hidden />}
              <Link href={`/admin/verification/cases/${item.id}?returnTo=${encodeURIComponent(queueReturnTo)}`} className="block min-w-0 flex-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <Card className="transition-colors hover:bg-muted/30">
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {statusIcon(item.status)}
                      <Badge variant="outline">{item.entity_type}</Badge>
                      {statusBadge(item.status)}
                      {item.submitted_at && ["pending", "under_review"].includes(item.status) && Date.now() - Date.parse(item.submitted_at) >= 72 * 60 * 60 * 1000 && <Badge variant="destructive">Overdue · 72h+</Badge>}
                      {item.submitted_at && Date.now() - Date.parse(item.submitted_at) <= 24 * 60 * 60 * 1000 && <Badge variant="secondary">New · 24h</Badge>}
                    </div>
                    {item.entity_type === "property" && item.property ? (
                      <p className="text-xs text-muted-foreground">
                        {item.property.name}{item.property.address ? <span> · {item.property.address}</span> : null}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {item.applicant?.name ?? "Applicant details unavailable"}
                        {item.applicant?.email && <span> · {item.applicant.email}</span>}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">Submitted {item.submitted_at ? new Date(item.submitted_at).toLocaleString("en-NG") : "—"}</p>
                    <p className="text-xs text-muted-foreground">{item.assignment?.reviewer ? "Assigned to " + (item.assignment.reviewer.name || item.assignment.reviewer.email) : "Unassigned"}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </CardContent>
              </Card>
              </Link>
            </div>
          ))}
        </div>
      ) : null}

      {!error && total > PER_PAGE && (
        <div className="flex items-center justify-between border-t pt-4">
          <p className="text-xs text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / PER_PAGE))}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => void load(statusFilter, typeFilter, page - 1, search, dateFrom, dateTo)} disabled={refreshing || page <= 1}>
              <ChevronLeft className="mr-1 h-4 w-4" aria-hidden /> Previous
            </Button>
            <Button variant="outline" size="sm" onClick={() => void load(statusFilter, typeFilter, page + 1, search, dateFrom, dateTo)} disabled={refreshing || page >= Math.ceil(total / PER_PAGE)}>
              Next <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
