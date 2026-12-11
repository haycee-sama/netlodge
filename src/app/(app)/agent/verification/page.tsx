"use client";

import * as React from "react";
import { Loader2, AlertCircle, BadgeCheck, Upload, Clock, ShieldCheck, XCircle, Download, Trash2, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Requirements {
  agent?: {
    required_documents: Array<{ evidence_type: string; description: string }>;
    accepted_file_types: string[];
    max_file_size_bytes: number;
  };
}
interface VerificationCase {
  id: string; status: string; submitted_at: string | null;
  reviewed_at: string | null; decision_notes: string | null; created_at: string;
}
interface VerificationDocument {
  id: string; evidence_type: string; storage_path: string; uploaded_by: string; created_at: string;
  review_status?: "pending" | "approved" | "rejected"; review_reason?: string | null;
}
const STATUS_LABELS: Record<string, string> = {
  not_submitted: "Draft — documents needed", pending: "Submitted — awaiting review",
  under_review: "Under review", approved: "Approved",
  rejected: "Rejected — resubmission available", resubmission_required: "Corrections requested", expired: "Expired",
};
function statusBadge(status: string) {
  const variants: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", pending: "outline", under_review: "outline", not_submitted: "secondary",
    rejected: "destructive", resubmission_required: "destructive", expired: "secondary",
  };
  return <Badge variant={variants[status] ?? "secondary"}>{STATUS_LABELS[status] ?? status.replace(/_/g, " ")}</Badge>;
}
function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function AgentVerificationPage() {
  const [requirements, setRequirements] = React.useState<Requirements | null>(null);
  const [cases, setCases] = React.useState<VerificationCase[]>([]);
  const [activeCase, setActiveCase] = React.useState<VerificationCase | null>(null);
  const [documents, setDocuments] = React.useState<VerificationDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);

  async function refresh() {
    setLoading(true); setError(null);
    try {
      const [reqRes, casesRes] = await Promise.all([
        fetch("/api/v1/verification/requirements", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch("/api/v1/verification/cases?entity_type=agent&per_page=20", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
      ]);
      const reqJson = (await reqRes.json().catch(() => null)) as { data?: { requirements?: Requirements }; error?: { message?: string } } | null;
      if (!reqRes.ok || !reqJson?.data?.requirements) throw new Error(reqJson?.error?.message ?? "Could not load verification requirements");
      const casesJson = (await casesRes.json().catch(() => null)) as { data?: VerificationCase[]; error?: { message?: string } } | null;
      if (!casesRes.ok || !Array.isArray(casesJson?.data)) throw new Error(casesJson?.error?.message ?? "Could not load verification cases");
      setRequirements(reqJson.data.requirements);
      setCases(casesJson.data);
      const latest = casesJson.data[0] ?? null;
      setActiveCase(latest);
      if (latest) {
        const docsRes = await fetch(`/api/v1/verification/cases/${latest.id}/documents`, { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
        const docsJson = (await docsRes.json().catch(() => null)) as { data?: VerificationDocument[]; error?: { message?: string } } | null;
        if (!docsRes.ok || !Array.isArray(docsJson?.data)) throw new Error(docsJson?.error?.message ?? "Could not load uploaded evidence");
        setDocuments(docsJson.data);
      } else setDocuments([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load verification data");
    } finally { setLoading(false); }
  }
  React.useEffect(() => { void refresh(); }, []);

  async function createCase() {
    setCreating(true);
    try {
      const res = await fetch("/api/v1/verification/cases", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ entity_type: "agent" }),
      });
      const json = (await res.json().catch(() => null)) as { data?: VerificationCase; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        toast.error("Could not start verification", { description: json?.error?.message ?? "Please try again." });
        return;
      }
      toast.success("Verification draft created");
      await refresh();
    } catch { toast.error("Network error"); }
    finally { setCreating(false); }
  }

  async function uploadDocument(file: File) {
    if (!activeCase || !requirements?.agent) return;
    if (!requirements.agent.accepted_file_types.includes(file.type)) {
      toast.error("Unsupported file type", { description: `Accepted: ${requirements.agent.accepted_file_types.join(", ")}` });
      return;
    }
    const maxSize = requirements.agent.max_file_size_bytes;
    if (file.size < 1 || file.size > maxSize) {
      toast.error("File size not allowed", { description: `Choose a file no larger than ${Math.round(maxSize / 1024 / 1024)} MB.` });
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("evidence_type", "identity");
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents`, { method: "POST", credentials: "include", body: formData });
      const json = (await res.json().catch(() => null)) as { data?: VerificationDocument; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        toast.error("Document upload failed", { description: json?.error?.message ?? "Please try again." });
        return;
      }
      setDocuments(previous => [json.data!, ...previous.filter(doc => doc.evidence_type !== "identity")]);
      toast.success("Identity document uploaded");
      await refresh();
    } catch { toast.error("Network error"); }
    finally { setUploading(false); }
  }

  async function deleteDocument(documentId: string) {
    if (!activeCase || !window.confirm("Remove this document? You can upload a replacement before resubmitting.")) return;
    setDeletingId(documentId);
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents/${documentId}`, { method: "DELETE", credentials: "include" });
      if (!res.ok && res.status !== 204) {
        const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Could not remove document", { description: json?.error?.message ?? "Please try again." });
        return;
      }
      setDocuments(previous => previous.filter(doc => doc.id !== documentId));
      toast.success("Document removed");
    } catch { toast.error("Network error"); }
    finally { setDeletingId(null); }
  }

  async function downloadDocument(documentId: string) {
    if (!activeCase) return;
    setDownloadingId(documentId);
    try {
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}/documents/${documentId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: { signed_url: string }; error?: { message?: string } } | null;
      if (!res.ok || !json?.data?.signed_url) {
        toast.error("Could not download document", { description: json?.error?.message ?? "Please try again." });
        return;
      }
      window.open(json.data.signed_url, "_blank", "noopener,noreferrer");
    } catch { toast.error("Network error"); }
    finally { setDownloadingId(null); }
  }

  async function submitCase() {
    if (!activeCase) return;
    const required = requirements?.agent?.required_documents ?? [];
    const complete = required.length > 0 && required.every(item => documents.some(doc => doc.evidence_type === item.evidence_type));
    if (!complete) { toast.error("Identity document required", { description: "Upload your identity document before submitting." }); return; }
    setSubmitting(true);
    try {
      const operation = activeCase.status === "not_submitted" ? { submit_for_review: true } : { resubmit: true };
      const res = await fetch(`/api/v1/verification/cases/${activeCase.id}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(operation),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) { toast.error("Could not submit verification", { description: json?.error?.message ?? "Please try again." }); return; }
      toast.success(activeCase.status === "not_submitted" ? "Verification submitted" : "Verification resubmitted", { description: "Your case is now in the review queue." });
      await refresh();
    } catch { toast.error("Network error"); }
    finally { setSubmitting(false); }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;
  const requiredDocuments = requirements?.agent?.required_documents ?? [];
  const allRequiredUploaded = requiredDocuments.length > 0 && requiredDocuments.every(item => documents.some(doc => doc.evidence_type === item.evidence_type));
  const canEdit = !!activeCase && ["not_submitted", "rejected", "resubmission_required", "under_review"].includes(activeCase.status);
  const canSubmit = !!activeCase && allRequiredUploaded && (activeCase.status === "not_submitted" || activeCase.status === "rejected" || activeCase.status === "resubmission_required");
  const canCreate = !activeCase || activeCase.status === "expired";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Verification" title="Agent verification" description="Submit your identity document for review so property owners and students can trust your agent account." />
      {error && <Card><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{error}<Button variant="ghost" size="sm" className="ml-auto" onClick={() => void refresh()}><RefreshCw className="mr-1 h-4 w-4" aria-hidden />Retry</Button></CardContent></Card>}
      {!activeCase && <Card><CardContent className="space-y-3 p-6"><div className="flex items-center gap-3"><ShieldCheck className="h-8 w-8 text-primary" aria-hidden /><div><p className="font-medium">Verify your agent identity</p><p className="text-sm text-muted-foreground">One identity document is required.</p></div></div><Button onClick={createCase} disabled={creating}>{creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="mr-2 h-4 w-4" aria-hidden />}Start verification</Button></CardContent></Card>}
      {activeCase && <>
        <Card><CardHeader><CardTitle className="flex items-center justify-between text-lg">Current verification {statusBadge(activeCase.status)}</CardTitle></CardHeader><CardContent className="space-y-2 text-sm"><p className="text-muted-foreground">Submitted: {formatDate(activeCase.submitted_at)}</p>{activeCase.reviewed_at && <p className="text-muted-foreground">Reviewed: {formatDate(activeCase.reviewed_at)}</p>}{activeCase.decision_notes && <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3"><p className="mb-1 flex items-center gap-2 font-medium text-destructive"><XCircle className="h-4 w-4" aria-hidden />Reviewer feedback</p><p className="text-muted-foreground">{activeCase.decision_notes}</p></div>}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Upload className="h-4 w-4" aria-hidden />Identity evidence</CardTitle></CardHeader><CardContent className="space-y-4">
          {requiredDocuments.map(item => { const uploaded = documents.find(doc => doc.evidence_type === item.evidence_type); const canReplace = canEdit && (activeCase?.status !== "under_review" || uploaded?.review_status === "rejected"); const canDelete = canEdit && activeCase?.status !== "under_review"; return <div key={item.evidence_type} className="space-y-2 rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-medium">{item.description}</p><p className="text-xs text-muted-foreground">Required document</p></div>{uploaded ? <Badge variant={uploaded.review_status === "approved" ? "default" : uploaded.review_status === "rejected" ? "destructive" : "secondary"}>{uploaded.review_status === "approved" ? "Approved" : uploaded.review_status === "rejected" ? "Correction needed" : "Awaiting review"}</Badge> : <Badge variant="outline">Missing</Badge>}</div>{uploaded?.review_status === "rejected" && <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3"><p className="text-xs font-semibold text-destructive">Why this document was returned</p><p className="mt-1 text-sm">{uploaded.review_reason || "Please upload a corrected document."}</p></div>}{canReplace && <input type="file" accept={requirements?.agent?.accepted_file_types.join(",")} disabled={uploading} className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-primary-foreground" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void uploadDocument(file); event.currentTarget.value = ""; }} />}{uploaded && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>Uploaded {formatDate(uploaded.created_at)}</span><Button variant="ghost" size="sm" onClick={() => void downloadDocument(uploaded.id)} disabled={downloadingId === uploaded.id}>{downloadingId === uploaded.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden /> : <Download className="mr-1 h-3 w-3" aria-hidden />}Download</Button>{canDelete && <Button variant="ghost" size="sm" onClick={() => void deleteDocument(uploaded.id)} disabled={deletingId === uploaded.id}>{deletingId === uploaded.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden /> : <Trash2 className="mr-1 h-3 w-3" aria-hidden />}Remove</Button>}</div>}</div>; })}
          <p className="text-xs text-muted-foreground">Accepted formats: {requirements?.agent?.accepted_file_types.join(", ")}. Maximum file size: {Math.round((requirements?.agent?.max_file_size_bytes ?? 4 * 1024 * 1024) / 1024 / 1024)} MB.</p>
          {canEdit && <Button onClick={submitCase} disabled={!canSubmit || submitting || uploading}>{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />}{activeCase.status === "not_submitted" ? "Submit for review" : "Resubmit for review"}</Button>}
          {activeCase.status === "pending" && <p className="text-sm text-muted-foreground">Your documents are locked while your case waits for review.</p>}
          {activeCase.status === "under_review" && <p className="text-sm text-muted-foreground">Your documents are locked while the verification officer reviews your case.</p>}
          {activeCase.status === "approved" && <p className="text-sm text-green-700">Your agent identity has been verified.</p>}
        </CardContent></Card>
      </>}
      {canCreate && activeCase && <Card><CardContent className="p-4"><p className="mb-3 text-sm text-muted-foreground">This case has expired. You can start a new verification submission.</p><Button onClick={createCase} disabled={creating}>Start a new case</Button></CardContent></Card>}
      {cases.length > 0 && <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Clock className="h-4 w-4" aria-hidden />Verification history</CardTitle></CardHeader><CardContent className="space-y-3">{cases.map(item => <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><div className="space-y-1">{statusBadge(item.status)}<p className="text-xs text-muted-foreground">Created {formatDate(item.created_at)}</p></div><span className="text-xs text-muted-foreground">Submitted {formatDate(item.submitted_at)}</span></div>)}</CardContent></Card>}
    </div>
  );
}
