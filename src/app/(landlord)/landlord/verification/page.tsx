"use client";

import * as React from "react";
import { BadgeCheck, ShieldCheck, FileText, Loader2, Upload, AlertCircle, CheckCircle2, Building2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { VerificationBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime } from "@/lib/utils/format";
import { toast } from "sonner";
import {
  submitLandlordVerification,
  fetchLandlordVerificationCases,
  fetchVerificationEvidence,
} from "@/lib/supabase/landlord-service";

interface VerificationCase {
  id: string;
  reference: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  submission_type: string;
  status: string;
  priority: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  rejection_reason: string | null;
  created_at: string;
  outstanding_actions: string[];
}

interface EvidenceFile {
  type: string;
  label: string;
  fileName: string;
  storagePath: string;
}

export default function LandlordVerificationPage() {
  const { session } = useAuth();
  const [cases, setCases] = React.useState<VerificationCase[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [submitDialogOpen, setSubmitDialogOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const isSupabaseAuth = session?.authenticated === true;

  // Form state
  const [cacNumber, setCacNumber] = React.useState("");
  const [businessName, setBusinessName] = React.useState("");
  const [cacFile, setCacFile] = React.useState<File | null>(null);
  const [idFile, setIdFile] = React.useState<File | null>(null);
  const [utilityFile, setUtilityFile] = React.useState<File | null>(null);
  const [uploadedPaths, setUploadedPaths] = React.useState<EvidenceFile[]>([]);

  const fetchCases = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    const result = await fetchLandlordVerificationCases();
    if (result.error) {
      setError(result.error);
      setCases([]);
    } else {
      setCases(result.data ?? []);
    }
    setLoading(false);
  }, [isSupabaseAuth]);

  React.useEffect(() => { fetchCases(); }, [fetchCases]);

  async function uploadFile(file: File, type: string, label: string): Promise<EvidenceFile | null> {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/uploads/verification-evidence", {
      method: "POST",
      body: formData,
      credentials: "include",
    });

    const data = await res.json();
    if (!res.ok) {
      toast.error(`Failed to upload ${label}: ${data.error}`);
      return null;
    }

    return {
      type,
      label,
      fileName: file.name,
      storagePath: data.path,
    };
  }

  async function handleSubmitVerification() {
    if (!cacFile || !idFile || !utilityFile) {
      toast.error("All 3 documents are required");
      return;
    }

    setSubmitting(true);
    try {
      // Upload all 3 files
      const uploaded: EvidenceFile[] = [];
      const cac = await uploadFile(cacFile, "incorporation", "CAC Certificate");
      if (cac) uploaded.push(cac);
      const id = await uploadFile(idFile, "identity", "Government ID");
      if (id) uploaded.push(id);
      const utility = await uploadFile(utilityFile, "address", "Utility Bill");
      if (utility) uploaded.push(utility);

      if (uploaded.length < 3) {
        toast.error("Failed to upload all documents. Please try again.");
        setSubmitting(false);
        return;
      }

      // Submit the verification case
      const result = await submitLandlordVerification({
        cacNumber: cacNumber || undefined,
        businessName: businessName || undefined,
        evidenceFiles: uploaded,
      });

      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Verification submitted", {
          description: "A verification officer will review your documents within 48 hours.",
        });
        setSubmitDialogOpen(false);
        setCacNumber("");
        setBusinessName("");
        setCacFile(null);
        setIdFile(null);
        setUtilityFile(null);
        fetchCases();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader eyebrow="Verification" title="Identity & listing verification" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in with a real landlord account.</CardContent></Card>
      </div>
    );
  }

  // Check if landlord already has a pending KYC case
  const hasPendingLandlordKyc = cases.some(
    c => c.entity_type === "landlord" && ["pending", "under_review", "info_requested"].includes(c.status)
  );
  const landlordKycApproved = cases.some(
    c => c.entity_type === "landlord" && c.status === "approved"
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Verification"
        title="Identity & listing verification"
        description="Submit your KYC documents (CAC, ID, utility bill) for verification. Each property must also be submitted individually for verification before it goes live."
      />

      {/* KYC status banner */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                <p className="font-medium">Landlord identity verification</p>
                {landlordKycApproved && <Badge variant="outline" className="text-success">Verified ✓</Badge>}
                {hasPendingLandlordKyc && <Badge variant="outline" className="text-warning-foreground">Pending review</Badge>}
                {!landlordKycApproved && !hasPendingLandlordKyc && (
                  <Badge variant="outline" className="text-muted-foreground">Not submitted</Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Required before you can publish properties and receive payouts.
                Submit your CAC certificate, government ID, and utility bill.
              </p>
            </div>
            {!landlordKycApproved && !hasPendingLandlordKyc && (
              <Button size="sm" onClick={() => setSubmitDialogOpen(true)}>
                <Upload className="mr-1 h-3.5 w-3.5" /> Submit KYC
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {loading && (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      )}

      {/* Verification cases list */}
      {!loading && cases.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Verification history ({cases.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {cases.map((c) => (
                <li key={c.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {c.entity_type === "landlord" ? (
                        <><ShieldCheck className="mr-1 h-3 w-3" /> Landlord KYC</>
                      ) : c.entity_type === "property" ? (
                        <><Building2 className="mr-1 h-3 w-3" /> Property</>
                      ) : c.entity_type}
                    </Badge>
                    <p className="font-mono text-xs text-muted-foreground">{c.reference}</p>
                    <VerificationBadge status={c.status as any} />
                    {c.priority === "high" && <Badge variant="outline" className="text-xs text-warning-foreground">high priority</Badge>}
                  </div>
                  <p className="text-sm font-medium">{c.entity_label}</p>
                  {c.submitted_at && (
                    <p className="text-xs text-muted-foreground">Submitted {formatDateTime(c.submitted_at)}</p>
                  )}
                  {c.review_notes && (
                    <p className="text-xs italic text-muted-foreground">Officer notes: {c.review_notes}</p>
                  )}
                  {c.rejection_reason && (
                    <p className="text-xs text-destructive">Rejection reason: {c.rejection_reason}</p>
                  )}
                  {c.outstanding_actions && c.outstanding_actions.length > 0 && c.status === "pending" && (
                    <div className="flex flex-wrap gap-1">
                      <span className="text-xs text-muted-foreground">Outstanding:</span>
                      {c.outstanding_actions.map((action, i) => (
                        <Badge key={i} variant="outline" className="text-xs text-muted-foreground">{action.replace(/_/g, " ")}</Badge>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {!loading && cases.length === 0 && (
        <EmptyState
          icon={<BadgeCheck className="h-5 w-5" aria-hidden />}
          title="No verification submissions yet"
          description="Submit your KYC documents to get verified. Each property will also need individual verification before going live."
          action={
            <Button onClick={() => setSubmitDialogOpen(true)}>
              <Upload className="mr-2 h-4 w-4" /> Submit KYC documents
            </Button>
          }
        />
      )}

      {/* KYC submission dialog */}
      <Dialog open={submitDialogOpen} onOpenChange={setSubmitDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Submit landlord KYC verification</DialogTitle>
            <DialogDescription>
              Upload your CAC certificate, government ID, and utility bill. A verification officer will review within 48 hours.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto">
            <div className="space-y-2">
              <Label htmlFor="businessName">Business name (optional)</Label>
              <Input
                id="businessName"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g., Agu Properties Ltd"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cacNumber">CAC number (optional)</Label>
              <Input
                id="cacNumber"
                value={cacNumber}
                onChange={(e) => setCacNumber(e.target.value)}
                placeholder="e.g., RC1234567"
              />
            </div>

            <div className="space-y-2">
              <Label>CAC Certificate <span className="text-destructive">*</span></Label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setCacFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
              />
              {cacFile && <p className="text-xs text-success">✓ {cacFile.name}</p>}
            </div>

            <div className="space-y-2">
              <Label>Government ID (NIN, driver's license, or passport) <span className="text-destructive">*</span></Label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setIdFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
              />
              {idFile && <p className="text-xs text-success">✓ {idFile.name}</p>}
            </div>

            <div className="space-y-2">
              <Label>Utility bill (proof of address, ≤ 3 months old) <span className="text-destructive">*</span></Label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setUtilityFile(e.target.files?.[0] ?? null)}
                className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
              />
              {utilityFile && <p className="text-xs text-success">✓ {utilityFile.name}</p>}
            </div>

            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Documents are stored securely and visible only to you and verification officers.
                  Maximum file size: 10MB. Accepted formats: PDF, JPG, PNG, WebP.
                </span>
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmitDialogOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitVerification}
              disabled={submitting || !cacFile || !idFile || !utilityFile}
            >
              {submitting ? (
                <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Submitting…</>
              ) : (
                <><CheckCircle2 className="mr-2 h-3.5 w-3.5" /> Submit for verification</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
