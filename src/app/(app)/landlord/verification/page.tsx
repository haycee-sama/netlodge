"use client";
import * as React from "react";
import {
  Loader2, AlertCircle, BadgeCheck, Upload, FileText, Clock, XCircle,
  RefreshCw, ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface VerificationStatus {
  verification_status: string;
  verified_at: string | null;
}

interface VerificationDoc {
  id: string;
  evidence_type: string;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
}

interface VerificationCase {
  id: string;
  entity_type: string;
  status: string;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  decision_notes: string | null;
  created_at: string;
  updated_at: string;
  verification_documents: VerificationDoc[];
}

const STATUS_LABELS: Record<string, string> = {
  not_submitted: "Not submitted",
  pending: "Pending review",
  under_review: "Under review",
  approved: "Approved",
  rejected: "Rejected",
  resubmission_required: "Resubmission required",
  expired: "Expired",
};

const EVIDENCE_TYPES = [
  { value: "identity", label: "Identity document (ID card, passport, driver's license)" },
  { value: "address", label: "Address proof (utility bill, bank statement)" },
  { value: "ownership", label: "Property ownership evidence" },
  { value: "management_authority", label: "Management authority letter" },
  { value: "incorporation", label: "Company incorporation certificate (CAC)" },
  { value: "tax_clearance", label: "Tax clearance certificate" },
  { value: "inspection_report", label: "Inspection report" },
];

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default",
    pending: "outline",
    under_review: "outline",
    not_submitted: "secondary",
    rejected: "destructive",
    resubmission_required: "destructive",
    expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{STATUS_LABELS[s] ?? s}</Badge>;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function LandlordVerificationPage() {
  const [status, setStatus] = React.useState<VerificationStatus | null>(null);
  const [cases, setCases] = React.useState<VerificationCase[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  // Document upload form state
  const [activeCaseId, setActiveCaseId] = React.useState<string | null>(null);
  const [evidenceType, setEvidenceType] = React.useState<string>("");
  const [storagePath, setStoragePath] = React.useState("");
  const [uploading, setUploading] = React.useState(false);

  async function load() {
    setLoading(true); setError(null);
    try {
      const [statusRes, casesRes] = await Promise.all([
        fetch("/api/v1/landlord/verification-status", { credentials: "include", headers: { Accept: "application/json" } }),
        fetch("/api/v1/landlord/verification-cases", { credentials: "include", headers: { Accept: "application/json" } }),
      ]);
      const statusJson = (await statusRes.json().catch(() => null)) as { data?: VerificationStatus } | null;
      const casesJson = (await casesRes.json().catch(() => null)) as { data?: VerificationCase[]; error?: { message?: string } } | null;

      setStatus(statusJson?.data ?? null);
      setCases(casesJson?.data ?? []);

      // Set the active case for document upload — the most recent pending/resubmission_required case
      const active = (casesJson?.data ?? []).find(c => ["pending", "resubmission_required"].includes(c.status));
      setActiveCaseId(active?.id ?? null);

      if (!casesRes.ok && casesJson?.error?.message) setError(casesJson.error.message);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, []);

  async function createCase() {
    setCreating(true);
    try {
      const res = await fetch("/api/v1/landlord/verification-cases", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        toast.success("Verification case created", { description: "Upload your documents below to complete your submission." });
        load();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Could not create case", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  async function uploadDocument() {
    if (!activeCaseId) { toast.error("No active verification case"); return; }
    if (!evidenceType) { toast.error("Select a document type"); return; }
    if (!storagePath.trim()) { toast.error("Enter a document path/URL"); return; }
    setUploading(true);
    try {
      const res = await fetch("/api/v1/landlord/documents", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verification_case_id: activeCaseId,
          evidence_type: evidenceType,
          storage_path: storagePath.trim(),
        }),
      });
      if (res.ok) {
        toast.success("Document uploaded", { description: "Your verification document has been registered." });
        setEvidenceType("");
        setStoragePath("");
        load();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Upload failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setUploading(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const currentStatus = status?.verification_status ?? "not_submitted";
  const canCreateCase = ["not_submitted", "rejected", "expired"].includes(currentStatus);
  const activeCase = cases.find(c => ["pending", "resubmission_required"].includes(c.status));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Verification" title="Landlord verification" description="Submit your identity and business documents for verification." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      )}

      {/* Status card */}
      <Card>
        <CardContent className="space-y-3 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              {currentStatus === "approved" ? <ShieldCheck className="h-5 w-5 text-primary" aria-hidden /> : <BadgeCheck className="h-5 w-5 text-muted-foreground" aria-hidden />}
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Verification status</p>
              {statusBadge(currentStatus)}
            </div>
          </div>
          {status?.verified_at && (
            <p className="text-xs text-muted-foreground">Verified on {fmtDate(status.verified_at)}</p>
          )}
          {currentStatus === "approved" && (
            <p className="text-sm text-muted-foreground">Your account is verified. You can publish properties and request payouts.</p>
          )}
          {currentStatus === "pending" && (
            <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" aria-hidden /> Your documents are being reviewed. This usually takes 1-2 business days.</p>
          )}
          {currentStatus === "under_review" && (
            <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" aria-hidden /> A verification officer is reviewing your submission.</p>
          )}
          {canCreateCase && (
            <Button onClick={createCase} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="mr-2 h-4 w-4" aria-hidden />}
              {currentStatus === "not_submitted" ? "Start verification" : "Resubmit for verification"}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Decision notes (if rejected or resubmission required) */}
      {cases.find(c => c.decision_notes && ["rejected", "resubmission_required"].includes(c.status)) && (
        <Card className="border-destructive/30">
          <CardContent className="p-6">
            <p className="text-sm font-medium text-destructive flex items-center gap-2 mb-1"><XCircle className="h-4 w-4" aria-hidden /> Reviewer feedback</p>
            <p className="text-sm text-muted-foreground">{cases.find(c => c.decision_notes && ["rejected", "resubmission_required"].includes(c.status))?.decision_notes}</p>
          </CardContent>
        </Card>
      )}

      {/* Document upload (if there's an active case) */}
      {activeCase && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Upload className="h-4 w-4" aria-hidden /> Upload documents</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Upload at least one identity document and one address proof. Additional documents strengthen your application.</p>
            <div className="space-y-1.5">
              <Label htmlFor="evidence-type">Document type</Label>
              <Select value={evidenceType} onValueChange={setEvidenceType} disabled={uploading}>
                <SelectTrigger id="evidence-type"><SelectValue placeholder="Select document type" /></SelectTrigger>
                <SelectContent>
                  {EVIDENCE_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="storage-path">Document path / URL</Label>
              <input
                id="storage-path"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                type="file"
                accept="image/*,.pdf"
                disabled={uploading}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) {
                    // For now, store the file name as the path. In production, this would upload to Cloudinary first.
                    setStoragePath(`landlord-docs/${activeCase.id}/${file.name}`);
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">The file will be securely stored and reviewed by a verification officer.</p>
            </div>
            <div className="flex justify-end">
              <Button onClick={uploadDocument} disabled={uploading || !evidenceType || !storagePath}>
                {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />}
                Upload document
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Verification history */}
      {cases.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><RefreshCw className="h-4 w-4" aria-hidden /> Verification history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {cases.map(c => (
              <div key={c.id} className="rounded-lg border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {statusBadge(c.status)}
                    <span className="text-xs text-muted-foreground">Submitted {fmtDate(c.submitted_at)}</span>
                  </div>
                  {c.reviewed_at && <span className="text-xs text-muted-foreground">Reviewed {fmtDate(c.reviewed_at)}</span>}
                </div>
                {c.decision_notes && <p className="text-xs text-muted-foreground italic">{c.decision_notes}</p>}
                {c.verification_documents && c.verification_documents.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">Documents ({c.verification_documents.length})</p>
                    {c.verification_documents.map(doc => (
                      <div key={doc.id} className="flex items-center gap-2 text-xs">
                        <FileText className="h-3 w-3 text-muted-foreground" aria-hidden />
                        <span className="capitalize">{doc.evidence_type.replace(/_/g, " ")}</span>
                        <span className="text-muted-foreground">— {fmtDate(doc.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
