"use client";
import * as React from "react";
import {
  Loader2, AlertCircle, BadgeCheck, Upload, FileText, Clock, ShieldCheck, XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface VerificationCase {
  id: string; status: string; submitted_at: string; reviewed_at: string | null;
  decision_notes: string | null; created_at: string;
  verification_documents: { id: string; evidence_type: string; created_at: string }[];
}

const STATUS_LABELS: Record<string, string> = {
  not_submitted: "Not submitted", pending: "Pending review", under_review: "Under review",
  approved: "Approved", rejected: "Rejected", resubmission_required: "Resubmission required", expired: "Expired",
};

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", pending: "outline", under_review: "outline",
    not_submitted: "secondary", rejected: "destructive", resubmission_required: "destructive", expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{STATUS_LABELS[s] ?? s}</Badge>;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function AgentVerificationPage() {
  const [cases, setCases] = React.useState<VerificationCase[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [activeCaseId, setActiveCaseId] = React.useState<string | null>(null);
  const [evidenceType, setEvidenceType] = React.useState("");
  const [storagePath, setStoragePath] = React.useState("");
  const [uploading, setUploading] = React.useState(false);

  async function load() {
    setLoading(true); setError(null);
    try {
      // Fetch verification cases for entity_type=agent
      const res = await fetch("/api/v1/verification/cases?entity_type=agent", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: VerificationCase[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else {
        setCases(json?.data ?? []);
        const active = (json?.data ?? []).find(c => ["pending", "resubmission_required"].includes(c.status));
        setActiveCaseId(active?.id ?? null);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, []);

  async function createCase() {
    setCreating(true);
    try {
      const res = await fetch("/api/v1/verification/cases", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity_type: "agent" }),
      });
      if (res.ok) { toast.success("Verification case created"); load(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Could not create case", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  async function uploadDocument() {
    if (!activeCaseId || !evidenceType || !storagePath.trim()) return;
    setUploading(true);
    try {
      const res = await fetch("/api/v1/verification/cases/" + activeCaseId + "/documents", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidence_type: evidenceType, storage_path: storagePath.trim() }),
      });
      if (res.ok) { toast.success("Document uploaded"); setEvidenceType(""); setStoragePath(""); load(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Upload failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setUploading(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const canCreate = cases.length === 0 || cases.every(c => ["rejected", "expired"].includes(c.status));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Verification" title="Agent verification" description="Submit your identity documents for verification." />
      {error && <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>}

      <Card>
        <CardContent className="space-y-3 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
            </div>
            <p className="text-sm font-medium">Verification helps landlords trust you and students feel safe.</p>
          </div>
          {canCreate && <Button onClick={createCase} disabled={creating}>{creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="mr-2 h-4 w-4" aria-hidden />} Start verification</Button>}
        </CardContent>
      </Card>

      {cases.find(c => c.decision_notes && ["rejected", "resubmission_required"].includes(c.status)) && (
        <Card className="border-destructive/30"><CardContent className="p-6">
          <p className="text-sm font-medium text-destructive flex items-center gap-2 mb-1"><XCircle className="h-4 w-4" aria-hidden /> Reviewer feedback</p>
          <p className="text-sm text-muted-foreground">{cases.find(c => c.decision_notes && ["rejected", "resubmission_required"].includes(c.status))?.decision_notes}</p>
        </CardContent></Card>
      )}

      {activeCaseId && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Upload className="h-4 w-4" aria-hidden /> Upload documents</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Upload your identity document (ID card, passport, or driver's license).</p>
            <div className="space-y-1.5">
              <Label>Document type</Label>
              <Select value={evidenceType} onValueChange={setEvidenceType} disabled={uploading}>
                <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="identity">Identity document (ID, passport, license)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-file">Document file</Label>
              <input id="doc-file" className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm file:border-0 file:bg-transparent file:text-sm file:font-medium" type="file" accept="image/*,.pdf" disabled={uploading} onChange={e => { const f = e.target.files?.[0]; if (f) setStoragePath(`agent-docs/${activeCaseId}/${f.name}`); }} />
            </div>
            <Button onClick={uploadDocument} disabled={uploading || !evidenceType || !storagePath}>{uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />} Upload document</Button>
          </CardContent>
        </Card>
      )}

      {cases.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Clock className="h-4 w-4" aria-hidden /> Verification history</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {cases.map(c => (
              <div key={c.id} className="rounded-lg border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">{statusBadge(c.status)}<span className="text-xs text-muted-foreground">Submitted {fmtDate(c.submitted_at)}</span></div>
                  {c.reviewed_at && <span className="text-xs text-muted-foreground">Reviewed {fmtDate(c.reviewed_at)}</span>}
                </div>
                {c.decision_notes && <p className="text-xs text-muted-foreground italic">{c.decision_notes}</p>}
                {c.verification_documents && c.verification_documents.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">Documents ({c.verification_documents.length})</p>
                    {c.verification_documents.map(doc => (
                      <div key={doc.id} className="flex items-center gap-2 text-xs"><FileText className="h-3 w-3 text-muted-foreground" aria-hidden /><span className="capitalize">{doc.evidence_type.replace(/_/g, " ")}</span><span className="text-muted-foreground">— {fmtDate(doc.created_at)}</span></div>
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
