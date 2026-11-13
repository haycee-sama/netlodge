"use client";
import * as React from "react";
import { Loader2, AlertCircle, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface LedgerEntry {
  id: string; transaction_id: string; entry_type: string; source_type: string;
  source_id: string | null; booking_id: string | null; account_code: string;
  debit_kobo: number; credit_kobo: number; currency: string;
  description: string | null; created_at: string;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}
function fmtDateTime(d: string): string {
  return new Date(d).toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function AdminLedgerPage() {
  const [entries, setEntries] = React.useState<LedgerEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const perPage = 50;

  async function loadPage(p: number) {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/v1/admin/finance/ledger?page=${p}&per_page=${perPage}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: LedgerEntry[]; pagination?: { total: number }; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { setEntries(json?.data ?? []); if (json?.pagination?.total) setTotal(json.pagination.total); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadPage(1); }, []);

  const totalPages = Math.ceil(total / perPage);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Finance" title="Transaction ledger" description="Immutable financial ledger entries." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       entries.length === 0 ? <EmptyState icon={<BookOpen className="h-5 w-5" aria-hidden />} title="No ledger entries" description="Ledger entries will appear here when bookings are confirmed." /> :
       <>
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50">
                <tr>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Date</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Type</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Account</th>
                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Credit</th>
                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Debit</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Description</th>
                </tr>
              </thead>
              <tbody>
                {entries.map(e => (
                  <tr key={e.id} className="border-b last:border-0">
                    <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                    <td className="px-3 py-2"><Badge variant="secondary">{e.entry_type.replace(/_/g, " ")}</Badge></td>
                    <td className="px-3 py-2 text-xs">{e.account_code}</td>
                    <td className="px-3 py-2 text-right font-medium text-green-600 whitespace-nowrap">{e.credit_kobo > 0 ? `+${koboToNaira(e.credit_kobo)}` : "—"}</td>
                    <td className="px-3 py-2 text-right font-medium text-red-600 whitespace-nowrap">{e.debit_kobo > 0 ? `-${koboToNaira(e.debit_kobo)}` : "—"}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground max-w-xs truncate">{e.description ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Page {page} of {totalPages} ({total} entries)</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { const p = Math.max(1, page - 1); setPage(p); loadPage(p); }} disabled={page <= 1 || loading}>
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </Button>
              <Button size="sm" variant="outline" onClick={() => { const p = Math.min(totalPages, page + 1); setPage(p); loadPage(p); }} disabled={page >= totalPages || loading}>
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </div>
        )}
       </>}
    </div>
  );
}
