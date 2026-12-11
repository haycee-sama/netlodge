"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, BadgeCheck, FileText, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader, AdminPageLoading } from "@/components/admin/admin-page-components";

interface Data {
  verification_cases: { pending: number; under_review: number; approved: number; rejected: number; resubmission_required: number };
}

export default function VerificationDashboardPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        // This endpoint is authorized by verification-specific permissions.
        // The general admin overview requires admin.users.read_all and must
        // not be used as a shortcut by verification officers.
        const statuses = ["pending", "under_review", "approved", "rejected", "resubmission_required"] as const;
        const responses = await Promise.all(statuses.map(async (status) => {
          const res = await fetch(`/api/v1/admin/verification/cases?status=${status}&per_page=1`, {
            credentials: "include",
            headers: { Accept: "application/json" },
            cache: "no-store",
          });
          const json = await res.json().catch(() => null) as { pagination?: { total?: number }; error?: { message?: string } } | null;
          if (!res.ok) throw new Error(json?.error?.message ?? `Could not load ${status} verification metrics (HTTP ${res.status}).`);
          return json?.pagination?.total ?? 0;
        }));
        if (active) setData({ verification_cases: {
          pending: responses[0], under_review: responses[1], approved: responses[2],
          rejected: responses[3], resubmission_required: responses[4],
        } });
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load verification metrics.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  if (loading) return <AdminPageLoading title="Verification workspace" description="Loading identity and property verification cases." />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Verification" title="Verification dashboard" description="KYC and property verification queue overview." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Card className="rounded-2xl border-border/70 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"><CardContent className="flex items-center gap-4 p-5">
              <FileText className="h-5 w-5 text-amber-500" aria-hidden />
              <div><p className="font-display text-3xl font-bold tracking-tight tabular-nums">{data.verification_cases.pending}</p><p className="text-xs text-muted-foreground">Pending review</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <Clock className="h-5 w-5 text-blue-500" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.under_review}</p><p className="text-xs text-muted-foreground">Under review</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <BadgeCheck className="h-5 w-5 text-green-500" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.approved}</p><p className="text-xs text-muted-foreground">Approved</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-destructive" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.rejected}</p><p className="text-xs text-muted-foreground">Rejected</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-amber-500" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.resubmission_required}</p><p className="text-xs text-muted-foreground">Awaiting corrections</p></div>
            </CardContent></Card>
          </div>
          <Card><CardContent className="p-4 space-y-2">
            <p className="text-sm font-semibold">Quick links</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/verification/queue" className="text-sm text-primary underline">Review queue</Link>
            </div>
          </CardContent></Card>
        </>
      ) : null}
    </div>
  );
}
