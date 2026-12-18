"use client";

import * as React from "react";
import { BadgeCheck, Clock3, FileText, Loader2, ShieldCheck, Upload, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

type VerificationDocument = {
  id: string;
  evidence_type: string;
  review_status: "pending" | "approved" | "rejected";
  review_reason: string | null;
  created_at: string;
};
type VerificationCase = {
  id: string;
  status: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  decision_notes: string | null;
  created_at: string;
};
const DOCS = [
  { type: "ownership", title: "Proof of ownership", description: "Deed, Certificate of Occupancy, registered title or survey record." },
  { type: "management_authority", title: "Authority to let", description: "Upload this instead if you manage or represent the legal owner." },
  { type: "address", title: "Property address evidence", description: "Utility bill, rates notice or official property record showing this property's address." },
] as const;
const STATUS: Record<string, string> = {
  not_submitted: "Draft", pending: "Submitted", under_review: "Under review",
  resubmission_required: "Correction needed", approved: "Verified", rejected: "Not approved",
};
function statusVariant(status?: string): "default" | "secondary" | "outline" | "destructive" {
  if (status === "approved") return "default";
  if (status === "rejected" || status === "resubmission_required") return "destructive";
  if (status === "pending" || status === "under_review") return "secondary";
  return "outline";
}

export function PropertyVerificationPanel({ propertyId, onSubmit }: { propertyId: string; onSubmit: () => void }) {
  const [verificationCase, setVerificationCase] = React.useState<VerificationCase | null>(null);
  const [documents, setDocuments] = React.useState<VerificationDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [preparing, setPreparing] = React.useState(false);
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    try {
      const response = await fetch(`/api/v1/landlord/properties/${propertyId}/verification`, { credentials: "include", cache: "no-store" });
      const json = await response.json() as { data?: { verification_case: VerificationCase | null; documents: VerificationDocument[] }; error?: { message?: string } };
      if (!response.ok || !json.data) throw new Error(json.error?.message ?? "Could not load property verification.");
      setVerificationCase(json.data.verification_case);
      setDocuments(json.data.documents ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load property verification.");
    } finally { setLoading(false); }
  }
  React.useEffect(() => { void refresh(); }, [propertyId]);

  async function prepare() {
    setPreparing(true);
    try {
      const response = await fetch(`/api/v1/landlord/properties/${propertyId}/verification`, {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      const json = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(json.error?.message ?? "Could not prepare verification.");
      toast.success("Property verification is ready", { description: "Upload the documents for this property below." });
      await refresh();
    } catch (e) { toast.error("Could not prepare verification", { description: e instanceof Error ? e.message : undefined }); }
    finally { setPreparing(false); }
  }

  async function upload(evidenceType: string, file?: File) {
    if (!file) return;
    setUploading(evidenceType);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("evidence_type", evidenceType);
      const response = await fetch(`/api/v1/landlord/properties/${propertyId}/verification/documents`, {
        method: "POST", credentials: "include", body: form,
      });
      const json = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(json.error?.message ?? "Upload failed.");
      toast.success("Document uploaded", { description: "This evidence belongs only to this property." });
      await refresh();
    } catch (e) {
      toast.error("Document upload failed", { description: e instanceof Error ? e.message : undefined });
    } finally { setUploading(null); }
  }

  const latestByType = new Map<string, VerificationDocument>();
  for (const doc of documents) if (!latestByType.has(doc.evidence_type)) latestByType.set(doc.evidence_type, doc);
  const ownershipDoc = latestByType.get("ownership");
  const authorityDoc = latestByType.get("management_authority");
  const addressDoc = latestByType.get("address");
  const ownershipSatisfied = ownershipDoc?.review_status === "approved" || authorityDoc?.review_status === "approved";
  const ownershipPresent = !!ownershipDoc || !!authorityDoc;
  const addressPresent = !!addressDoc;
  const canUpload = !verificationCase || ["not_submitted", "under_review", "resubmission_required"].includes(verificationCase.status);
  const canSubmit = ["not_submitted", "resubmission_required"].includes(verificationCase?.status ?? "") && ownershipPresent && addressPresent;

  if (loading) return <Card><CardContent className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin" /></CardContent></Card>;

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-lg flex items-center gap-2"><ShieldCheck className="h-5 w-5" /> Property verification</CardTitle>
          {verificationCase && <Badge variant={statusVariant(verificationCase.status)}>{STATUS[verificationCase.status] ?? verificationCase.status.replace(/_/g, " ")}</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">Your landlord identity is verified once. This property's ownership or letting authority and address are reviewed separately. Another property needs its own evidence and approval.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <div className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error}<Button variant="ghost" size="sm" onClick={() => void refresh()}>Retry</Button></div>}
        {!verificationCase || verificationCase.status === "rejected" ? (
          <div className="rounded-xl border border-dashed p-4 text-center">
            <FileText className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
            <p className="font-medium">{verificationCase ? "A new property review is required" : "This property has not been submitted for verification"}</p>
            <p className="mt-1 text-sm text-muted-foreground">Prepare a property-specific case. Previous review records remain available to the verification team.</p>
            <Button className="mt-3" onClick={prepare} disabled={preparing}>{preparing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Prepare property review</Button>
          </div>
        ) : (
          <>
            {DOCS.map(doc => {
              const current = latestByType.get(doc.type);
              const isAlternative = doc.type === "ownership" || doc.type === "management_authority";
              const requiredLabel = isAlternative ? "One of these is required" : "Required";
              const rejected = current?.review_status === "rejected";
              const allowed = canUpload && (!verificationCase || verificationCase.status === "not_submitted" || rejected);
              return (
                <div key={doc.type} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{doc.title}</p>
                      <Badge variant="outline">{requiredLabel}</Badge>
                      {current && <Badge variant={statusVariant(current.review_status)}>{current.review_status}</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{doc.description}</p>
                    {rejected && current.review_reason && <p className="mt-2 text-sm text-destructive">Reason: {current.review_reason}</p>}
                    {current?.review_status === "approved" && <p className="mt-2 flex items-center gap-1 text-xs text-emerald-600"><BadgeCheck className="h-3.5 w-3.5" /> Approved for this property</p>}
                    {current?.review_status === "pending" && <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" /> Waiting for document review</p>}
                  </div>
                  {allowed && (
                    <label className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted">
                      {uploading === doc.type ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      {rejected ? "Replace document" : current ? "Upload new version" : "Upload"}
                      <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={!!uploading} onChange={e => { void upload(doc.type, e.target.files?.[0]); e.currentTarget.value = ""; }} />
                    </label>
                  )}
                </div>
              );
            })}
            {(ownershipSatisfied && addressDoc?.review_status === "approved") && (
              <p className="flex items-center gap-2 text-sm text-emerald-600"><BadgeCheck className="h-4 w-4" /> Required documents approved for this property.</p>
            )}
            {["not_submitted", "resubmission_required"].includes(verificationCase.status) && (
              <div className="flex flex-col gap-2 rounded-lg bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">Submit only after you have uploaded proof of ownership or authority and proof of address.</p>
                <Button onClick={onSubmit} disabled={!canSubmit}>Submit for review</Button>
              </div>
            )}
            {verificationCase.status === "under_review" && <p className="text-sm text-muted-foreground">The reviewer is checking this property's documents. Only a rejected document can be replaced while review is active.</p>}
            {verificationCase.status === "resubmission_required" && <p className="text-sm text-muted-foreground">Replace the rejected document(s) above. Then submit the property again for review.</p>}
            {verificationCase.status === "approved" && <p className="rounded-lg bg-muted/40 p-3 text-sm">This property has its own approved verification. Other properties must be reviewed separately.</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
