"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, BadgeCheck, FileText } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface Data {
  users: { total: number; active: number };
  verification_cases: { pending: number; approved: number; rejected: number };
}

export default function VerificationDashboardPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Data; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Verification" title="Verification dashboard" description="KYC and property verification queue overview." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4 flex items-center gap-3">
              <FileText className="h-5 w-5 text-amber-500" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.pending}</p><p className="text-xs text-muted-foreground">Pending review</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <BadgeCheck className="h-5 w-5 text-green-500" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.approved}</p><p className="text-xs text-muted-foreground">Approved</p></div>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-destructive" aria-hidden />
              <div><p className="text-2xl font-bold">{data.verification_cases.rejected}</p><p className="text-xs text-muted-foreground">Rejected</p></div>
            </CardContent></Card>
          </div>
          <Card><CardContent className="p-4 space-y-2">
            <p className="text-sm font-semibold">Quick links</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/verification/queue" className="text-sm text-primary underline">Review queue</Link>
              <Link href="/admin/verification/students" className="text-sm text-primary underline">Student KYC</Link>
              <Link href="/admin/verification/landlords" className="text-sm text-primary underline">Landlords</Link>
              <Link href="/admin/verification/properties" className="text-sm text-primary underline">Properties</Link>
            </div>
          </CardContent></Card>
        </>
      ) : null}
    </div>
  );
}
