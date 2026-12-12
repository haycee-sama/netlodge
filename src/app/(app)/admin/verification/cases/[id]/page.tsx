"use client";
import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle, ArrowLeft, BadgeCheck,
  FileText, History,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { can } from "@/lib/auth/permissions";
import { MediaPreview } from "@/components/shared/media-preview";
import { LoadingIndicator } from "@/components/shared/loading-indicator";

interface VerificationDoc {
  id: string; evidence_type: string; storage_path: string; uploaded_by: string; created_at: string;
  review_status?: "pending" | "approved" | "rejected"; review_reason?: string | null; reviewed_at?: string | null;
  review_history?: Array<{ decision: string; reason: string | null; decided_at: string; reviewer: string | null }>;
}
interface Decision {
  decision: string; reason: string; decided_at: string; reviewer: string | null;
}
interface CaseDetail {
  id: string; entity_type: string; entity_user_id: string | null; entity_property_id: string | null; status: string;
  submitted_at: string | null; reviewed_at: string | null; decision_notes: string | null; created_at: string;
  applicant: { email: string; name: string } | null;
  property: { name: string; address: string | null } | null;
  documents: VerificationDoc[];
  decisions: Decision[];
  assignment: { reviewer_id: string; assigned_at: string; assigned_by: { email: string; name: string } | null; reviewer: { email: string; name: string } | null } | null;
  assignment_history: Array<{ id: string; action: string; note: string | null; created_at: string; previous_reviewer: { email: string; name: string } | null; new_reviewer: { email: string; name: string } | null; changed_by: { email: string; name: string } | null }>;
}

const EVIDENCE_LABELS: Record<string, string> = {
  identity: "Identity document", address: "Address proof", ownership: "Ownership evidence",
  management_authority: "Management authority", incorporation: "Incorporation certificate",
  tax_clearance: "Tax clearance", inspection_report: "Inspection report", student_id: "Student ID",
};

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", pending: "outline", under_review: "outline",
    rejected: "destructive", resubmission_required: "destructive", expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function VerificationCaseDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const caseId = params.id;
  const requestedReturnTo = searchParams.get("returnTo");
  const queueReturnTo = requestedReturnTo?.startsWith("/admin/verification/queue") ? requestedReturnTo : "/admin/verification/queue";
  const { session } = useAuth();
  const [caseData, setCaseData] = React.useState<CaseDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionLoading, setActionLoading] = React.useState<"start-review" | "approve" | "reject" | "correction" | null>(null);
  const [reason, setReason] = React.useState("");
  const [documentReason, setDocumentReason] = React.useState("");
  const [rejectingDocumentId, setRejectingDocumentId] = React.useState<string | null>(null);
  const [previewUrls, setPreviewUrls] = React.useState<Record<string, string>>({});
  const [previewLoadingId, setPreviewLoadingId] = React.useState<string | null>(null);
  const [reviewerOptions, setReviewerOptions] = React.useState<Array<{ id: string; first_name: string; last_name: string; email: string }>>([]);
  const [selectedReviewerId, setSelectedReviewerId] = React.useState("__unassigned__");
  const [savingAssignment, setSavingAssignment] = React.useState(false);
  const caseRequestSequence = React.useRef(0);

  async function loadCase(options: { silent?: boolean } = {}): Promise<boolean> {
    const requestId = ++caseRequestSequence.current;
    if (!options.silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/verification/cases/${caseId}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { data?: CaseDetail; error?: { message?: string } } | null;
      if (requestId !== caseRequestSequence.current) return false;
      if (!res.ok || !json?.data) {
        if (!options.silent) setError(json?.error?.message ?? `Could not load verification case (HTTP ${res.status}).`);
        return false;
      }
      setCaseData(json.data);
      return true;
    } catch {
      if (requestId === caseRequestSequence.current && !options.silent) setError("Network error. Check your connection and try again.");
      return false;
    } finally {
      if (requestId === caseRequestSequence.current && !options.silent) setLoading(false);
    }
  }

  React.useEffect(() => { loadCase(); }, [caseId]);

  React.useEffect(() => {
    if (!caseData || !can(session?.role, "verification:assign")) return;
    let active = true;
    void fetch("/api/v1/admin/verification/reviewers?entity_type=" + caseData.entity_type, { credentials: "include", cache: "no-store" })
      .then(async response => {
        const json = await response.json().catch(() => null) as { data?: Array<{ id: string; first_name: string; last_name: string; email: string }>; error?: { message?: string } } | null;
        if (!response.ok) throw new Error(json?.error?.message ?? "Could not load reviewers");
        if (active) setReviewerOptions(Array.isArray(json?.data) ? json.data : []);
      }).catch(error => { if (active) toast.error("Reviewer list unavailable", { description: error instanceof Error ? error.message : "Try again." }); });
    return () => { active = false; };
  }, [caseData?.entity_type, session?.role]);

  React.useEffect(() => { setSelectedReviewerId(caseData?.assignment?.reviewer_id ?? "__unassigned__"); }, [caseData?.id, caseData?.assignment?.reviewer_id]);

  async function saveAssignment() {
    if (!caseData || savingAssignment) return;
    setSavingAssignment(true);
    try {
      const response = await fetch("/api/v1/admin/verification/cases/bulk-assign", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ case_ids: [caseId], reviewer_id: selectedReviewerId === "__unassigned__" ? null : selectedReviewerId }),
      });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not update reviewer assignment");
      toast.success("Reviewer ownership updated");
      await loadCase({ silent: true });
    } catch (error) { toast.error("Assignment failed", { description: error instanceof Error ? error.message : "Please try again." }); }
    finally { setSavingAssignment(false); }
  }
  async function startReview() {
    setActionLoading("start-review");
    try {
      const res = await fetch(`/api/v1/admin/verification/cases/${caseId}/start-review`, {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { status?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        toast.error("Could not start review", { description: json?.error?.message ?? `HTTP ${res.status}` });
        return;
      }
      const nextStatus = json?.data?.status ?? "under_review";
      setCaseData(current => current ? { ...current, status: nextStatus } : current);
      toast.success("Review started", { description: "The case is now in your review workflow." });
    } catch { toast.error("Network error"); }
    finally { setActionLoading(null); }
  }

  async function doAction(action: "approve" | "reject" | "correction") {
    if (actionLoading) return;
    if (!reason.trim()) { toast.error("A reason is required"); return; }
    setActionLoading(action);
    try {
      const endpoint = action === "approve" ? "approve" : action === "reject" ? "reject" : "request-correction";
      const res = await fetch(`/api/v1/admin/verification/cases/${caseId}/${endpoint}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Action failed", { description: j?.error?.message ?? `HTTP ${res.status}` });
        return;
      }
      toast.success(action === "approve" ? "Verification approved" : action === "reject" ? "Verification rejected" : "Correction requested");
      setReason("");
      const refreshed = await loadCase({ silent: true });
      if (!refreshed) toast.error("Decision saved, but the case details could not be refreshed", { description: "Refresh this page to see the latest status and decision history." });
    } catch {
      toast.error("Could not complete the verification decision", { description: "Check your connection and refresh the case before retrying." });
    } finally {
      setActionLoading(null);
    }
  }

  async function decideDocument(doc: VerificationDoc, decision: "approved" | "rejected") {
    if (decision === "rejected" && documentReason.trim().length < 5) {
      toast.error("A clear reason is required", { description: "Explain exactly what is wrong and what the applicant must correct." });
      return;
    }
    setActionLoading(decision === "approved" ? "approve" : "reject");
    try {
      const res = await fetch(`/api/v1/admin/verification/cases/${caseId}/documents/${doc.id}/decision`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ decision, reason: decision === "rejected" ? documentReason.trim() : undefined }),
      });
      const json = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!res.ok) {
        toast.error("Document decision failed", { description: json?.error?.message ?? `HTTP ${res.status}` });
        return;
      }
      toast.success(decision === "approved" ? "Document approved" : "Document returned for correction");
      setDocumentReason("");
      setRejectingDocumentId(null);
      const refreshed = await loadCase({ silent: true });
      if (!refreshed) toast.error("Document decision saved, but the case could not be refreshed", { description: "Refresh this page to see the latest document status." });
    } catch { toast.error("Network error"); }
    finally { setActionLoading(null); }
  }

  async function downloadDoc(doc: VerificationDoc) {
    if (previewUrls[doc.id]) return;
    setPreviewLoadingId(doc.id);
    try {
      const res = await fetch(`/api/v1/admin/verification/cases/${caseId}/documents/${doc.id}`, { credentials: "include" });
      const json = await res.json().catch(() => null) as { data?: { signed_url?: string }; error?: { message?: string } } | null;
      if (res.ok && json?.data?.signed_url) setPreviewUrls(prev => ({ ...prev, [doc.id]: json.data!.signed_url! }));
      else toast.error("Could not load document preview", { description: json?.error?.message ?? "Please try again." });
    } catch { toast.error("Network error"); }
    finally { setPreviewLoadingId(null); }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><LoadingIndicator size="xs" label="Loading verification case" className="text-muted-foreground" /></div>;
  if (error) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={queueReturnTo} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to queue</Link>
      <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
    </div>
  );
  if (!caseData) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={queueReturnTo} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to queue</Link>
      <Card><CardContent className="p-6 text-sm text-muted-foreground">Case not found.</CardContent></Card>
    </div>
  );

  const canStartReview = caseData.status === "pending" && can(session?.role, "verification:review");
  const canApprove = can(session?.role, "verification:approve");
  const canReject = can(session?.role, "verification:reject");
  const latestDocuments = new Map<string, VerificationDoc>();
  for (const doc of [...caseData.documents].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id))) {
    if (!latestDocuments.has(doc.evidence_type)) latestDocuments.set(doc.evidence_type, doc);
  }
  const requiredEvidence: Record<string, string[]> = {
    student: ["identity", "student_id", "address"],
    landlord: ["identity", "ownership"],
    agent: ["identity"],
    property: [],
  };
  const allDocumentsApproved = (requiredEvidence[caseData.entity_type] ?? []).every(type => latestDocuments.get(type)?.review_status === "approved");
  const canDecide = caseData.status === "under_review" && canApprove && allDocumentsApproved;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link href={queueReturnTo} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to queue</Link>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Verification case</h1>
          <Badge variant="outline">{caseData.entity_type}</Badge>
          {statusBadge(caseData.status)}
        </div>
        <p className="text-sm text-muted-foreground">Submitted {fmtDate(caseData.submitted_at)}</p>
      </div>

      {caseData.applicant && (
        <Card>
          <CardHeader><CardTitle className="text-lg">Applicant</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{caseData.applicant.name || "Name not provided"}</p>
            <p className="text-muted-foreground">{caseData.applicant.email}</p>
          </CardContent>
        </Card>
      )}
      {caseData.property && (
        <Card>
          <CardHeader><CardTitle className="text-lg">Property under verification</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{caseData.property.name}</p>
            <p className="text-muted-foreground">{caseData.property.address || "Address not provided"}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><History className="h-4 w-4" aria-hidden /> Reviewer ownership</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm"><p className="font-medium">{caseData.assignment?.reviewer?.name || caseData.assignment?.reviewer?.email || "Unassigned"}</p><p className="text-xs text-muted-foreground">{caseData.assignment ? "Assigned " + fmtDate(caseData.assignment.assigned_at) : "No reviewer currently owns this case."}</p></div>
            {can(session?.role, "verification:assign") && (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <Select value={selectedReviewerId} onValueChange={setSelectedReviewerId}>
                  <SelectTrigger className="w-full sm:w-[260px]" aria-label="Assign case to reviewer"><SelectValue placeholder="Choose reviewer" /></SelectTrigger>
                  <SelectContent><SelectItem value="__unassigned__">Unassign case</SelectItem>{reviewerOptions.map(reviewer => <SelectItem key={reviewer.id} value={reviewer.id}>{(reviewer.first_name + " " + reviewer.last_name).trim() || reviewer.email}</SelectItem>)}</SelectContent>
                </Select>
                <Button onClick={saveAssignment} disabled={savingAssignment || selectedReviewerId === (caseData.assignment?.reviewer_id ?? "__unassigned__")}>{savingAssignment ? <LoadingIndicator size="xs" className="mr-2" /> : null}Save assignment</Button>
              </div>
            )}
          </div>
          {caseData.assignment_history?.length ? <div className="space-y-2 border-t pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ownership history</p>{caseData.assignment_history.map(entry => <div key={entry.id} className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{entry.action.replace(/_/g, " ")}</span>{" · " + fmtDate(entry.created_at)}{" · by " + (entry.changed_by?.name || entry.changed_by?.email || "Unknown reviewer")}{entry.previous_reviewer ? " · from " + (entry.previous_reviewer.name || entry.previous_reviewer.email) : ""}{entry.new_reviewer ? " · to " + (entry.new_reviewer.name || entry.new_reviewer.email) : " · no owner"}{entry.note ? " — " + entry.note : ""}</div>)}</div> : <p className="border-t pt-3 text-xs text-muted-foreground">No ownership changes have been recorded.</p>}
        </CardContent>
      </Card>
      {/* Documents */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><FileText className="h-4 w-4" aria-hidden /> Submitted documents ({caseData.documents?.length ?? 0})</CardTitle></CardHeader>
        <CardContent>
          {(!caseData.documents || caseData.documents.length === 0) ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No documents submitted.</p>
          ) : (
            <div className="space-y-2">
              {caseData.documents.map(doc => (
                <div key={doc.id} className="rounded-lg border p-3 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <FileText className="h-4 w-4 mt-0.5 text-muted-foreground" aria-hidden />
                      <div>
                        <p className="text-sm font-medium">{EVIDENCE_LABELS[doc.evidence_type] ?? doc.evidence_type.replace(/_/g, " ")}</p>
                        <p className="text-xs text-muted-foreground">Uploaded {fmtDate(doc.created_at)}</p>
                        <Badge variant={doc.review_status === "approved" ? "default" : doc.review_status === "rejected" ? "destructive" : "secondary"}>
                          {doc.review_status ?? "pending review"}
                        </Badge>
                        {doc.review_status === "rejected" && doc.review_reason && (
                          <p className="mt-1 text-sm text-destructive">Correction required: {doc.review_reason}</p>
                        )}
                        {doc.review_history && doc.review_history.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {doc.review_history.map((entry, index) => (
                              <p key={index} className="text-xs text-muted-foreground">
                                {entry.decision === "approved" ? "Approved" : "Returned"} · {fmtDate(entry.decided_at)}
                                {entry.reviewer ? ` · ${entry.reviewer}` : ""}
                                {entry.reason ? ` — ${entry.reason}` : ""}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => downloadDoc(doc)} disabled={previewLoadingId === doc.id}>
                      {previewLoadingId === doc.id ? <LoadingIndicator size="xs" label="Loading preview" /> : <FileText className="h-4 w-4" aria-hidden />} Preview
                    </Button>
                  </div>
                  {previewUrls[doc.id] && <MediaPreview src={previewUrls[doc.id]} title={EVIDENCE_LABELS[doc.evidence_type] ?? doc.evidence_type.replace(/_/g, " ")} />}
                  {caseData.status === "under_review" && (can(session?.role, "verification:review") || canReject) && (doc.review_status ?? "pending") === "pending" && (
                    <div className="space-y-3">
                      {rejectingDocumentId === doc.id ? (
                        <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                          <Label htmlFor={`document-rejection-reason-${doc.id}`}>Why are you rejecting this document?</Label>
                          <Textarea
                            id={`document-rejection-reason-${doc.id}`}
                            value={documentReason}
                            onChange={e => setDocumentReason(e.target.value)}
                            rows={3}
                            maxLength={1000}
                            placeholder="Explain what is wrong and exactly what the student should upload instead."
                            disabled={actionLoading !== null}
                          />
                          <p className="text-xs text-muted-foreground">The student will see this reason. Enter at least 5 characters.</p>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="destructive" onClick={() => decideDocument(doc, "rejected")} disabled={actionLoading !== null || documentReason.trim().length < 5}>
                              {actionLoading === "reject" ? <LoadingIndicator size="xs" className="mr-2" /> : null}
                              Submit rejection
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => { setRejectingDocumentId(null); setDocumentReason(""); }} disabled={actionLoading !== null}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => decideDocument(doc, "approved")} disabled={actionLoading !== null}>
                            Approve document
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => { setRejectingDocumentId(doc.id); setDocumentReason(""); }} disabled={actionLoading !== null}>
                            Reject document
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Review lifecycle is rendered from the session role's UI permission map.
          The API and database independently enforce the same entity-specific permissions. */}
      {canStartReview && (
        <Card>
          <CardHeader><CardTitle className="text-lg">Start review</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Move this case to Under review before taking action.</p>
            <Button onClick={startReview} disabled={actionLoading !== null}>
              {actionLoading === "start-review" && <LoadingIndicator size="xs" className="mr-2" />}
              Start review
            </Button>
          </CardContent>
        </Card>
      )}
      {canDecide && (
        <Card>
          <CardHeader><CardTitle className="text-lg">Review decision</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reason">Reason / notes (required)</Label>
              <Textarea id="reason" value={reason} onChange={e => setReason(e.target.value)} rows={3} placeholder="Explain the rejection or documents the applicant must correct..." disabled={actionLoading !== null} />
            </div>
            <div className="flex flex-wrap gap-2">
              {canApprove && (
                <Button onClick={() => doAction("approve")} disabled={actionLoading !== null || !reason.trim()}>
                  {actionLoading === "approve" && <LoadingIndicator size="xs" className="mr-2" />}
                  <BadgeCheck className="mr-2 h-4 w-4" aria-hidden /> Approve
                </Button>
              )}
              <p className="text-xs text-muted-foreground">Each document must be reviewed separately. Return only the document that needs correction; approve the case once all required documents are approved.</p>
            </div>
          </CardContent>
        </Card>
      )}
      {caseData.status === "resubmission_required" && (
        <Card><CardContent className="p-4 text-sm text-muted-foreground">Waiting for the applicant to upload the requested corrections and resubmit this case.</CardContent></Card>
      )}

      {/* Decision notes */}
      {caseData.decision_notes && (
        <Card className="border-muted">
          <CardHeader><CardTitle className="text-sm">Latest decision notes</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground">{caseData.decision_notes}</p></CardContent>
        </Card>
      )}

      {/* Decision history */}
      {caseData.decisions && caseData.decisions.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><History className="h-4 w-4" aria-hidden /> Decision history</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {caseData.decisions.map((d, i) => (
              <div key={i} className="flex gap-3 text-sm">
                <div className="flex flex-col items-center">
                  <div className={`h-2 w-2 rounded-full ${d.decision === "approved" ? "bg-green-500" : d.decision === "rejected" ? "bg-destructive" : "bg-amber-500"}`} />
                  {i < caseData.decisions.length - 1 && <div className="w-px flex-1 bg-border" />}
                </div>
                <div className="space-y-0.5 pb-2">
                  <p className="font-medium capitalize">{d.decision}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(d.decided_at)}</p>
                  {d.reviewer && <p className="text-xs text-muted-foreground">By {d.reviewer}</p>}
                  {d.reason && <p className="text-xs text-muted-foreground italic">{d.reason}</p>}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
