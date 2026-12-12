"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, BadgeCheck, FileText, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { LoadingIndicator } from "@/components/shared/loading-indicator";

interface Data {
  verification_cases: { pending: number; under_review: number; approved: number; rejected: number; resubmission_required: number };
}

export default function VerificationDashboardPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        // Verification metrics use the entity-scoped queue API, not the broad admin overview.
        const statuses = ["pending", "under_review", "approved", "rejected", "resubmission_required"] as const;
        const responses = await Promise.all(statuses.map(async (status) => {
          const res = await fetch(`/api/v1/admin/verification/cases?status=${status}&per_page=1`, {
            credentials: "include",
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          });
          const json = await res.json().catch(() => null) as { pagination?: { total?: number }; error?: { message?: string } } | null;
          if (!res.ok) throw new Error(json?.error?.message ?? `Could not load ${status} verification metrics (HTTP ${res.status}).`);
          const total = json?.pagination?.total;
          if (typeof total !== "number" || !Number.isFinite(total) || total < 0) {
            throw new Error("The verification metrics response was incomplete. Please try again.");
          }
          return total;
        }));
        if (active) setData({ verification_cases: {
          pending: responses[0], under_review: responses[1], approved: responses[2],
          rejected: responses[3], resubmission_required: responses[4],
        } });
      } catch (cause) {
        if (active) setError(cause instanceof Error && cause.name === "AbortError"
          ? "Verification metrics took too long to load."
          : cause instanceof Error ? cause.message : "Could not load verification metrics.");
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [reloadKey]);

  if (loading) return <div className="flex items-center justify-center py-12"><LoadingIndicator size="sm" label="Loading verification workspace" /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Verification" title="Verification dashboard" description="Track submitted cases and their review status." />
      {error ? <Card><CardContent className="flex flex-col items-start justify-between gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Try again</Button></CardContent></Card> : data ? (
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
