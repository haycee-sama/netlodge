"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, FileText, Clock, CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface PropertySubmission {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  updated_at: string;
}

const SUBMISSION_STATUS: Record<string, { label: string; variant: string; icon: React.ReactNode }> = {
  draft: { label: "Draft", variant: "secondary", icon: <FileText className="h-4 w-4" aria-hidden /> },
  pending_verification: { label: "Pending verification", variant: "secondary", icon: <Clock className="h-4 w-4" aria-hidden /> },
  pending_landlord_approval: { label: "Awaiting landlord approval", variant: "secondary", icon: <Clock className="h-4 w-4" aria-hidden /> },
  verified: { label: "Verified", variant: "default", icon: <CheckCircle2 className="h-4 w-4" aria-hidden /> },
  published: { label: "Published", variant: "default", icon: <CheckCircle2 className="h-4 w-4" aria-hidden /> },
  rejected: { label: "Rejected", variant: "destructive", icon: <XCircle className="h-4 w-4" aria-hidden /> },
};

export default function AgentSubmissionsPage() {
  const [submissions, setSubmissions] = React.useState<PropertySubmission[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/agent/properties?limit=50", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertySubmission[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setSubmissions(json?.data ?? []);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  async function handleSubmit(propertyId: string) {
    setSubmitting(propertyId);
    const res = await fetch(`/api/v1/agent/properties/${propertyId}/submit`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({}),
    });
    const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!res.ok) {
      toast.error(json?.error?.message ?? "Could not submit property for approval");
    } else {
      toast.success("Property submitted for landlord approval");
      load();
    }
    setSubmitting(null);
  }

  const [submitting, setSubmitting] = React.useState<string | null>(null);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Agent"
        title="Property submissions"
        description="Track the status of properties you've submitted for landlord approval."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : submissions.length === 0 ? (
        <EmptyState icon={<FileText className="h-5 w-5" aria-hidden />} title="No submissions yet" description="Properties you submit for landlord approval will appear here." />
      ) : (
        <div className="space-y-3">
          {submissions.map((s) => {
            const meta = SUBMISSION_STATUS[s.status] ?? { label: s.status, variant: "secondary", icon: null };
            return (
              <Card key={s.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      {meta.icon}
                      <p className="truncate text-sm font-medium">{s.name}</p>
                      <Badge variant={(meta.variant as any) ?? "secondary"}>{meta.label}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Submitted {new Date(s.updated_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {s.status === "draft" && (
                      <Button size="sm" variant="outline" onClick={() => handleSubmit(s.id)} disabled={submitting === s.id}>
                        {submitting === s.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                        Submit for approval
                      </Button>
                    )}
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/agent/properties/${s.id}`}>View</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
