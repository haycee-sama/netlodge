"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Upload, FileText, Trash2, RefreshCw, BadgeCheck, Clock, XCircle, ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";
import { MediaPreview } from "@/components/shared/media-preview";

interface Requirements {
  student?: {
    required_documents: Array<{ evidence_type: string; description: string }>;
    accepted_file_types: string[];
    max_file_size_bytes: number;
  };
}
interface VerificationCase {
  id: string;
  entity_type: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  decision_notes: string | null;
  created_at: string;
  decisions?: Array<{ decision: string; reason: string | null; decided_at: string }>;
}
interface VerificationDocument {
  id: string;
  evidence_type: string;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
  review_status?: "pending" | "approved" | "rejected";
  review_reason?: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  not_submitted: "Not started",
  pending: "Pending review",
  under_review: "Under review",
  approved: "Approved",
  rejected: "Rejected",
  resubmission_required: "Additional information required",
  expired: "Expired",
};
const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  not_submitted: "outline",
  pending: "secondary",
  under_review: "secondary",
  approved: "default",
  rejected: "destructive",
  resubmission_required: "destructive",
  expired: "outline",
};

export default function StudentKycPage() {
  const [requirements, setRequirements] = React.useState<Requirements | null>(null);
  const [activeCase, setActiveCase] = React.useState<VerificationCase | null>(null);
  const [documents, setDocuments] = React.useState<VerificationDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [uploadingType, setUploadingType] = React.useState<string | null>(null);
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);
  const [previewUrls, setPreviewUrls] = React.useState<Record<string, string>>({});

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      // Fetch requirements + any active student case in parallel
      const [reqRes, casesRes] = await Promise.all([
        fetch("/api/v1/verification/requirements", { credentials: "include", headers: { Accept: "application/json" } }),
        fetch("/api/v1/verification/cases?entity_type=student&per_page=10", { credentials: "include", headers: { Accept: "application/json" } }),
      ]);
      // The requirements API returns { data: { roles: [...], requirements: { student: {...} } } }
      // We store only the inner `requirements` object so `requirements?.student` works.
      const reqJson = (await reqRes.json().catch(() => null)) as { data?: { roles?: string[]; requirements?: Requirements }; error?: { message?: string } } | null;
      if (!reqRes.ok || !reqJson?.data?.requirements) {
        throw new Error(reqJson?.error?.message ?? "Could not load verification requirements");
      }
      setRequirements(reqJson.data.requirements);

      const casesJson = (await casesRes.json().catch(() => null)) as { data?: VerificationCase[]; error?: { message?: string } } | null;
      if (!casesRes.ok || !Array.isArray(casesJson?.data)) {
        throw new Error(casesJson?.error?.message ?? "Could not load verification cases");
      }
      if (casesJson.data.length > 0) {
        const latest = casesJson.data[0];
        const detailRes = await fetch(`/api/v1/verification/cases/${latest.id}`, { credentials: "include", headers: { Accept: "application/json" } });
        const detailJson = (await detailRes.json().catch(() => null)) as { data?: VerificationCase; error?: { message?: string } } | null;
        if (!detailRes.ok || !detailJson?.data) {
          throw new Error(detailJson?.error?.message ?? "Could not load verification case details");
        }
        setActiveCase(detailJson.data);
        const docsRes = await fetch(`/api/v1/verification/cases/${latest.id}/documents`, { credentials: "include", headers: { Accept: "application/json" } });
        const docsJson = (await docsRes.json().catch(() => null)) as { data?: VerificationDocument[]; error?: { message?: string } } | null;
        if (!docsRes.ok || !Array.isArray(docsJson?.data)) {
          throw new Error(docsJson?.error?.message ?? "Could not load verification documents");
        }
        setDocuments(docsJson.data);
      } else {
        setActiveCase(null);
        setDocuments([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load verification data");
    }
    setLoading(false);
  }

  React.useEffect(() => { refresh(); }, []);

  async function startSubmission() {
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/verification/cases", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity_type: "student" }),
      });
      const json = (await res.json().catch(() => null)) as { data?: VerificationCase; error?: { message?: string } } | null;
      if (!res.ok) {
        if (res.status === 409) toast.error("You already have an active verification case");
        else toast.error("Could not start verification", { description: json?.error?.message });
        return;
      }
      if (json?.data) {
        toast.success("Verification case created", { description: "Upload your documents below." });
        setActiveCase(json.data);
        setDocuments([]);
      }
    } catch { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  async function uploadDocument(evidenceType: string, file: File) {
    if (!activeCase) return;
    const reqDocs = Array.isArray(requirements?.student?.required_documents) ? requirements.student.required_documents : [];
    const docReq = reqDocs.find(d => d.evidence_type === evidenceType);
    if (!docReq) return;
    const accepted = Array.isArray(requirements?.student?.accepted_file_types) ? requirements.student.accepted_file_types : [];
    if (!accepted.includes(file.type)) {
      toast.error("Unsupported file type", { description: `Accepted: ${accepted.join(", ")}` });
      return;
    }
    const maxSize = requirements?.student?.max_file_size_bytes ?? 4 * 1024 * 1024;
    if (file.size < 1 || file.size > maxSize) {
      toast.error("File size not allowed", { description: `Choose a file no larger than ${Math.round(maxSize / 1024 / 1024)} MB.` });
      return;
    }

    setUploadingType(evidenceType);
    try {
      // Send the file to our authenticated same-origin API. The server checks
      // case ownership, validates the file, stores it privately, and registers
      // the evidence metadata in one operation.
      const formData = new FormData();
      formData.append("file", file);
      formData.append("evidence_type", evidenceType);
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents`, {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as { data?: VerificationDocument; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        toast.error("Document upload failed", {
          description: json?.error?.message ?? "Please check your connection and try again.",
        });
        return;
      }
      setDocuments(prev => [json.data!, ...prev.filter(d => d.evidence_type !== evidenceType)]);
      toast.success("Document uploaded", { description: "Your document is saved securely. The case status has been refreshed." });
      await refresh();
    } catch (e) {
      toast.error("Document upload failed", { description: e instanceof Error ? e.message : "Please check your connection and try again." });
    } finally {
      setUploadingType(null);
    }
  }

  async function deleteDocument(docId: string) {
    if (!activeCase) return;
    if (!confirm("Remove this document? You can re-upload before submitting.")) return;
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents/${docId}`, {
        method: "DELETE", credentials: "include",
      });
      if (res.ok || res.status === 204) {
        setDocuments(prev => prev.filter(d => d.id !== docId));
        toast.success("Document removed");
      } else {
        toast.error("Could not remove document");
      }
    } catch { toast.error("Network error"); }
  }

  async function downloadDocument(docId: string) {
    if (!activeCase) return;
    setDownloadingId(docId);
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents/${docId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: { signed_url: string; expires_in_seconds: number }; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) { toast.error("Could not generate download URL", { description: json?.error?.message }); return; }
      // Keep the signed URL in the page for inline preview.
      setPreviewUrls(prev => ({ ...prev, [docId]: json.data!.signed_url }));
    } catch { toast.error("Network error"); }
    finally { setDownloadingId(null); }
  }

  async function resubmitCase() {
    if (!activeCase) return;
    if (!confirm("Submit this case for re-review? Make sure all requested documents are uploaded.")) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resubmit: true }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { status: string }; error?: { message?: string } } | null;
      if (!res.ok) { toast.error("Resubmission failed", { description: json?.error?.message }); return; }
      toast.success("Case resubmitted for review");
      refresh();
    } catch { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  async function submitForReview() {
    if (!activeCase) return;
    if (!confirm("Submit your documents for review? You will not be able to edit them after submission.")) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(activeCase.status === "not_submitted" ? { submit_for_review: true } : { resubmit: true }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { status: string }; error?: { message?: string } } | null;
      if (!res.ok) { toast.error("Submission failed", { description: json?.error?.message }); return; }
      toast.success("Verification case submitted", { description: "A verification officer will review your documents shortly." });
      refresh();
    } catch { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  if (loading && !requirements) return <WorkspaceLoadingScreen fullPage={false} message="Loading verification" />;

  const status = activeCase?.status ?? "not_submitted";
  const canStartCase = !activeCase || status === "expired";
  const canUpload = status === "not_submitted" || status === "rejected" || status === "resubmission_required";
  // Two-step flow: a case created via POST is in `not_submitted` (draft).
  // The student uploads documents into the draft, then clicks "Submit for
  // review" to move the case into the review queue (status: pending).
  // Requires at least one uploaded document (the RPC enforces this too).
  const canResubmit = status === "rejected" || status === "resubmission_required";
  const requiredDocs = Array.isArray(requirements?.student?.required_documents) ? requirements.student.required_documents : [];
  const allRequiredUploaded = requiredDocs.length > 0
    && requiredDocs.every(req => documents.some(d => d.evidence_type === req.evidence_type));
  const canSubmitForReview = !!activeCase && (status === "not_submitted" || status === "resubmission_required" || status === "rejected");
  const missingRequiredDocs = requiredDocs.filter(req => !documents.some(d => d.evidence_type === req.evidence_type));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Verification" title="Verify your student account" description="Upload your ID, student ID and proof of address." actions={<Button size="sm" variant="outline" onClick={refresh} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />

      {error && !requirements ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={refresh}>Try again</Button></CardContent></Card>
      ) : (
        <>
          {error ? <Card className="border-destructive/20"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role="alert"><span>{`Showing the last successfully loaded verification data. ${error}`}</span><Button size="sm" variant="outline" onClick={refresh} disabled={loading}>Retry</Button></CardContent></Card> : null}
          {/* Status card */}
          <Card><CardContent className="space-y-3 p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Verification status</p>
              <Badge variant={STATUS_VARIANT[status] ?? "secondary"}>{STATUS_LABEL[status] ?? (status || "Status unavailable")}</Badge>
            </div>
            {status === "approved" && activeCase?.reviewed_at && (
              <p className="text-xs text-muted-foreground">Verified on {(Number.isFinite(Date.parse(activeCase.reviewed_at)) ? new Date(activeCase.reviewed_at).toLocaleDateString() : "Date unavailable")}</p>
            )}
            {status === "pending" && (
              <p className="text-sm text-muted-foreground flex items-center gap-2"><Clock className="h-4 w-4" aria-hidden /> We’re reviewing your documents. We’ll notify you when there’s an update.</p>
            )}
            {status === "under_review" && (
              <p className="text-sm text-muted-foreground flex items-center gap-2"><Clock className="h-4 w-4" aria-hidden /> Your documents are being reviewed.</p>
            )}
            {status === "under_review" && requiredDocs.length > 0 && requiredDocs.every(req => documents.some(doc => doc.evidence_type === req.evidence_type && doc.review_status === "approved")) && (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-foreground">
                All your submitted documents have been approved. Your overall student verification is awaiting the final case approval. This page will update when that decision is recorded.
              </p>
            )}
            {status === "rejected" && (
              <div className="space-y-2">
                <p className="text-sm text-destructive flex items-center gap-2"><XCircle className="h-4 w-4" aria-hidden /> We couldn’t verify your documents.</p>
                {activeCase?.decision_notes && <p className="text-xs text-muted-foreground rounded-lg border border-destructive/30 bg-destructive/5 p-3">{activeCase.decision_notes}</p>}
                <p className="text-xs text-muted-foreground">You can resubmit with corrected documents after reviewing the notes above.</p>
              </div>
            )}
            {status === "resubmission_required" && (
              <div className="space-y-2">
                <p className="text-sm text-amber-700 dark:text-amber-500">Additional information is required.</p>
                {activeCase?.decision_notes && <p className="text-xs text-muted-foreground rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">{activeCase.decision_notes}</p>}
                <p className="text-xs text-muted-foreground">Upload the requested documents, then resubmit.</p>
              </div>
            )}
            {status === "not_submitted" && !activeCase && (
              <p className="text-sm text-muted-foreground">You haven’t started verification.</p>
            )}
            {status === "expired" && (
              <p className="text-sm text-muted-foreground">Your previous verification has expired. Start a new submission.</p>
            )}
            {status === "not_submitted" && activeCase && (
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <Clock className="h-4 w-4" aria-hidden /> Draft — upload the required documents, then submit for review.
              </p>
            )}
          </CardContent></Card>

          {/* Requirements + submission */}
          {requiredDocs.length > 0 && (canStartCase || canUpload) && (
            <Card><CardContent className="space-y-4 p-6">
              <p className="text-sm font-semibold">Required documents</p>
              <p className="text-xs text-muted-foreground">Accepted formats: {(requirements?.student?.accepted_file_types ?? []).map(t => t.replace("image/", ".").replace("application/", ".")).join(", ")}. Max {Math.round((requirements?.student?.max_file_size_bytes ?? 0) / 1024 / 1024)} MB per file.</p>
              {canStartCase ? (
                <Button onClick={startSubmission} disabled={submitting}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <BadgeCheck className="mr-2 h-4 w-4" aria-hidden />}
                  Start verification
                </Button>
              ) : (
                <div className="space-y-3">
                  {requiredDocs.map(req => {
                    const doc = documents.find(d => d.evidence_type === req.evidence_type);
                    const isUploading = uploadingType === req.evidence_type;
                    return (
                      <div key={req.evidence_type} className="rounded-lg border border-border p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1">
                            <p className="text-sm font-medium">{req.description}</p>
                            <p className="text-xs text-muted-foreground">{req.description}</p>
                          </div>
                          {doc ? (
                            <div className="flex items-center gap-1">
                              <Button variant="outline" size="sm" onClick={() => downloadDocument(doc.id)} disabled={!!downloadingId}>
                                {downloadingId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                                <span className="ml-1">Preview</span>
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => deleteDocument(doc.id)} disabled={!activeCase || !["not_submitted", "rejected", "resubmission_required"].includes(activeCase.status)} className="text-destructive">
                                <Trash2 className="h-4 w-4" aria-hidden />
                              </Button>
                            </div>
                          ) : (
                            <FileUploadButton
                              accept={(requirements?.student?.accepted_file_types ?? []).join(",")}
                              disabled={!!uploadingType}
                              onFile={(file) => uploadDocument(req.evidence_type, file)}
                              label={isUploading ? "Uploading…" : "Upload"}
                              icon={isUploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                            />
                          )}
                        </div>
                        {doc && previewUrls[doc.id] && <div className="mt-3"><MediaPreview src={previewUrls[doc.id]} title={req.description} /></div>}
                        {doc && (
                          <div className="mt-2 space-y-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <FileText className="h-3 w-3" aria-hidden />
                              Uploaded {new Date(doc.created_at).toLocaleDateString()}
                              <Badge variant={doc.review_status === "approved" ? "default" : doc.review_status === "rejected" ? "destructive" : "secondary"}>
                                {doc.review_status === "approved" ? "Approved" : doc.review_status === "rejected" ? "Correction needed" : "Awaiting document review"}
                              </Badge>
                            </div>
                            {doc.review_status === "rejected" && (
                              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 space-y-2">
                                <p className="text-xs font-semibold text-destructive">Why this document was returned</p>
                                <p className="text-sm">{doc.review_reason || "The reviewer requested a replacement. Please upload a corrected document."}</p>
                                <FileUploadButton
                                  accept={(requirements?.student?.accepted_file_types ?? []).join(",")}
                                  disabled={!!uploadingType}
                                  onFile={(file) => uploadDocument(req.evidence_type, file)}
                                  label={isUploading ? "Uploading replacement…" : "Upload corrected document"}
                                  icon={isUploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent></Card>
          )}

          {/* Submit for review (two-step flow) — draft case has docs uploaded */}
          {canSubmitForReview && activeCase && (
            <Card className="border-primary/30 bg-primary/5"><CardContent className="space-y-3 p-6">
              <p className="text-sm font-semibold">Ready to submit?</p>
              <p className="text-xs text-muted-foreground">
                {allRequiredUploaded
                  ? "All required documents are ready. Submit them for review."
                  : `Upload the remaining required documents before submitting: ${missingRequiredDocs.map(doc => doc.evidence_type.replace(/_/g, " ")).join(", ")}.`}
              </p>
              <div className="flex items-center gap-2">
                <Button onClick={submitForReview} disabled={submitting || !allRequiredUploaded || !!uploadingType}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <BadgeCheck className="mr-2 h-4 w-4" aria-hidden />}
                  Submit for review
                </Button>
                <span className="text-xs text-muted-foreground">{documents.length} document{documents.length === 1 ? "" : "s"} uploaded</span>
              </div>
            </CardContent></Card>
          )}

          {/* Resubmit */}
          {canResubmit && activeCase && (
            <Card><CardContent className="space-y-3 p-6">
              <p className="text-sm font-semibold">Resubmit for review</p>
              <p className="text-xs text-muted-foreground">Upload the requested documents, then resubmit for review.</p>
              <Button onClick={resubmitCase} disabled={submitting || !allRequiredUploaded}>
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
                Resubmit case
              </Button>
            </CardContent></Card>
          )}

          {/* History */}
          {activeCase?.decisions && activeCase.decisions.length > 0 && (
            <Card><CardContent className="space-y-3 p-6">
              <p className="text-sm font-semibold">Verification history</p>
              <ol className="space-y-2">
                {activeCase.decisions.map((d, i) => (
                  <li key={i} className="rounded-lg border border-border p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{d.decision}</span>
                      <span className="text-muted-foreground">{d.decided_at && Number.isFinite(Date.parse(d.decided_at)) ? new Date(d.decided_at).toLocaleString() : "Date unavailable"}</span>
                    </div>
                    {d.reason && <p className="mt-1 text-muted-foreground">{d.reason}</p>}
                  </li>
                ))}
              </ol>
            </CardContent></Card>
          )}

          {/* Help */}
          <Card><CardContent className="p-4 text-xs text-muted-foreground">
            <p>Questions about verification? <Link href="/student/support" className="text-primary underline inline-flex items-center gap-1">Contact support <ArrowRight className="h-3 w-3" aria-hidden /></Link></p>
            <p className="mt-1">Only you and authorized verification staff can view these documents.</p>
          </CardContent></Card>
        </>
      )}
    </div>
  );
}

function FileUploadButton({ accept, disabled, onFile, label, icon }: { accept: string; disabled: boolean; onFile: (file: File) => void; label: string; icon: React.ReactNode }) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => ref.current?.click()} disabled={disabled}>
        {icon} <span className="ml-1.5">{label}</span>
      </Button>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </>
  );
}
