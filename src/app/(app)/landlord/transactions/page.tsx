"use client";
import * as React from "react";
import { Loader2, AlertCircle, Download, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface LedgerEntry {
  id: string;
  entry_type: string;
  direction: string; // "debit" | "credit"
  amount_kobo: number;
  currency: string;
  description: string | null;
  reference_type: string | null;
  reference_id: string | null;
  created_at: string;
  booking_id: string | null;
  payout_request_id: string | null;
  payment_attempt_id: string | null;
}

interface Pagination { page: number; perPage: number; total: number }

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

function fmtDateTime(d: string): string {
  return new Date(d).toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function entryTypeBadge(t: string) {
  const map: Record<string, "default" | "secondary" | "outline"> = {
    revenue: "default", payout: "secondary", refund: "outline", fee: "secondary", adjustment: "outline",
  };
  return <Badge variant={map[t] ?? "secondary"}>{t}</Badge>;
}

function escapeCSV(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export default function LandlordTransactionsPage() {
  const [entries, setEntries] = React.useState<LedgerEntry[]>([]);
  const [pagination, setPagination] = React.useState<Pagination>({ page: 1, perPage: 20, total: 0 });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  async function loadPage(page: number) {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/v1/landlord/finance/ledger?page=${page}&per_page=20`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: LedgerEntry[]; pagination?: Pagination; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else {
        setEntries(json?.data ?? []);
        if (json?.pagination) setPagination(json.pagination);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadPage(1); }, []);

  function exportCSV() {
    // Use the server-side export endpoint — streams a CSV file with up to 500 entries
    const a = document.createElement("a");
    a.href = "/api/v1/landlord/finance/export";
    a.download = "";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success("Exporting CSV...");
  }

  const totalPages = Math.ceil(pagination.total / pagination.perPage);

  if (loading && entries.length === 0) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Transaction ledger"
        description="Your financial transaction history."
        actions={
          <Button size="sm" variant="outline" onClick={exportCSV} disabled={entries.length === 0}>
            <Download className="mr-2 h-4 w-4" aria-hidden /> Export CSV
          </Button>
        }
      />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : entries.length === 0 ? (
        <EmptyState icon={<BookOpen className="h-5 w-5" aria-hidden />} title="No transactions yet" description="Ledger entries will appear here when bookings are confirmed and payouts are processed." />
      ) : (
        <>
          {/* Table */}
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Date</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Type</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Direction</th>
                    <th className="px-3 py-2 text-right font-medium text-muted-foreground">Amount</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map(e => (
                    <tr key={e.id} className="border-b last:border-0">
                      <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                      <td className="px-3 py-2">{entryTypeBadge(e.entry_type)}</td>
                      <td className="px-3 py-2">
                        <span className={e.direction === "credit" ? "text-green-600" : "text-red-600"}>
                          {e.direction}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-medium whitespace-nowrap">
                        <span className={e.direction === "credit" ? "text-green-600" : "text-red-600"}>
                          {e.direction === "credit" ? "+" : "-"}{koboToNaira(e.amount_kobo)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground max-w-xs truncate">{e.description ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                Page {pagination.page} of {totalPages} ({pagination.total} entries)
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => loadPage(pagination.page - 1)} disabled={pagination.page <= 1 || loading}>
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </Button>
                <Button size="sm" variant="outline" onClick={() => loadPage(pagination.page + 1)} disabled={pagination.page >= totalPages || loading}>
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
