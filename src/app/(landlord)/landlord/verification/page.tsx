"use client";

import * as React from "react";
import Link from "next/link";
import { BadgeCheck, ShieldCheck, Loader2, Building2, Plus, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { VerificationBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import {
  fetchLandlordVerificationCases,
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

export default function LandlordVerificationPage() {
  const { session } = useAuth();
  const [cases, setCases] = React.useState<VerificationCase[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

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

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader eyebrow="Verification" title="Verification status" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in with a real landlord account.</CardContent></Card>
      </div>
    );
  }

  const propertyCases = cases.filter(c => c.entity_type === "property");
  const pendingCases = propertyCases.filter(c => ["pending", "under_review", "info_requested"].includes(c.status));
  const approvedCases = propertyCases.filter(c => c.status === "approved");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Verification"
        title="Verification status"
        description="Each property requires its own verification submission. Documents (CAC, ID, utility bill) are uploaded during the property creation wizard — no separate KYC step."
      />

      {/* How it works banner */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="flex-1">
            <p className="font-medium text-primary">How verification works</p>
            <p className="text-sm text-muted-foreground mt-1">
              When you create a property via the wizard, Step 5 asks you to upload your CAC certificate,
              government ID, and utility bill. These documents are tied to that specific property's
              verification case. A verification officer reviews them within 48 hours and can view each
              document. Each property needs its own verification — if you have 5 properties, you'll submit
              5 separate verification cases.
            </p>
            <Button asChild size="sm" className="mt-3">
              <Link href="/landlord/properties/new">
                <Plus className="mr-1 h-3.5 w-3.5" />
                Create a new property
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      {!loading && propertyCases.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs text-muted-foreground">Pending review</p>
              <p className="text-2xl font-bold text-warning-foreground">{pendingCases.length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs text-muted-foreground">Approved</p>
              <p className="text-2xl font-bold text-success">{approvedCases.length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs text-muted-foreground">Total submissions</p>
              <p className="text-2xl font-bold">{propertyCases.length}</p>
            </CardContent>
          </Card>
        </div>
      )}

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
                      {c.entity_type === "property" ? (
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
                    <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2">
                      <p className="text-xs text-destructive">
                        <AlertCircle className="mr-1 inline h-3 w-3" />
                        Rejection reason: {c.rejection_reason}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Fix the issues and re-submit from the property detail page.
                      </p>
                    </div>
                  )}
                  {c.outstanding_actions && c.outstanding_actions.length > 0 && c.status === "pending" && (
                    <div className="flex flex-wrap gap-1">
                      <span className="text-xs text-muted-foreground">Officer is checking:</span>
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
          description="Create a property and the verification documents (CAC, ID, utility bill) will be submitted automatically as part of the property wizard."
          action={
            <Button asChild>
              <Link href="/landlord/properties/new">
                <Plus className="mr-2 h-4 w-4" />
                Create your first property
              </Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
