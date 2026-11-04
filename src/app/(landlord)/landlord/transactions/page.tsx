"use client";

import * as React from "react";
import { Receipt, Download, Loader2, FileDown, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { PaymentStatusBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { fetchLandlordPayments, type LandlordPaymentWithRelations } from "@/lib/supabase/payment-service";
import { formatNgn, formatDateTime } from "@/lib/utils/format";
import { exportPaymentsCsv } from "@/lib/utils/csv-export";
import { downloadPaymentReceiptPdf } from "@/lib/utils/receipt-pdf";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const PAGE_SIZE = 10;

export default function LandlordTransactionsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [payments, setPayments] = React.useState<LandlordPaymentWithRelations[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  // Filter state
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [sort, setSort] = React.useState("date_desc");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    
  React.useEffect(() => { setPage(1); }, [q, statusFilter, sort]);

if (!isSupabaseAuth) { setLoading(false); return; }
    fetchLandlordPayments().then((res) => {
      if (res.error) setError(res.error);
      else if (res.data) setPayments(res.data);
      setLoading(false);
    });
  }, [isSupabaseAuth]);

  // RLS defense-in-depth filter
  const myPayments = payments.filter((p) => p.bookings?.properties?.landlord_id === session?.userId);

  // Stats from ALL payments
  const successful = myPayments.filter((p) => p.status === "successful");
  const totalGross = successful.reduce((s, p) => s + p.amount_kobo, 0);
  const totalFees = successful.reduce((s, p) => s + p.fee_kobo, 0);
  const totalNet = totalGross - totalFees;

  // Client-side filter + sort + paginate
  const filtered = React.useMemo(() => {
    let result = [...myPayments];
    if (q) {
      const ql = q.toLowerCase();
      result = result.filter(p => `${p.reference} ${p.bookings?.reference ?? ""} ${p.bookings?.properties?.name ?? ""} ${p.gateway_reference ?? ""}`.toLowerCase().includes(ql));
    }
    if (statusFilter !== "all") result = result.filter(p => p.status === statusFilter);
    result.sort((a, b) => {
      if (sort === "amount_desc") return (b.amount_kobo ?? 0) - (a.amount_kobo ?? 0);
      if (sort === "amount_asc") return (a.amount_kobo ?? 0) - (b.amount_kobo ?? 0);
      if (sort === "fee_desc") return (b.fee_kobo ?? 0) - (a.fee_kobo ?? 0);
      return new Date(b.initiated_at).getTime() - new Date(a.initiated_at).getTime();
    });
    return result;
  }, [myPayments, q, statusFilter, sort]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow={t("landlord.transactions.eyebrow")}
        title={t("landlord.transactions.title")}
        description={t("landlord.transactions.description")}
        actions={<Button variant="outline" size="sm" onClick={() => exportPaymentsCsv(filtered)} disabled={filtered.length === 0}><Download className="mr-2 h-4 w-4" aria-hidden /> {t("landlord.transactions.exportCsv")}</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">{t("landlord.transactions.grossReceived")}</p><p className="font-display text-2xl font-bold">{formatNgn(totalGross)}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">{t("landlord.transactions.paymentFees")}</p><p className="font-display text-2xl font-bold text-destructive">−{formatNgn(totalFees)}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-5"><p className="text-xs text-muted-foreground">{t("landlord.transactions.netBeforeFee")}</p><p className="font-display text-2xl font-bold text-success">{formatNgn(totalNet)}</p></CardContent></Card>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : !isSupabaseAuth ? (
        <EmptyState icon={<Receipt className="h-5 w-5" aria-hidden />} title={t("landlord.transactions.noTransactions.title")} description={t("landlord.transactions.signInPrompt")} />
      ) : error ? (
        <EmptyState icon={<Receipt className="h-5 w-5" aria-hidden />} title={t("landlord.transactions.couldNotLoad")} description={error} action={<Button variant="outline" onClick={() => window.location.reload()}>{t("common.retry")}</Button>} />
      ) : myPayments.length === 0 ? (
        <EmptyState icon={<Receipt className="h-5 w-5" aria-hidden />} title={t("landlord.transactions.noTransactions.title")} description={t("landlord.transactions.noTransactions.desc")} />
      ) : (
        <>
          {/* Filter bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search by reference or property…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="successful">Successful</SelectItem>
                <SelectItem value="initiated">Initiated</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="date_desc">Newest first</SelectItem>
                <SelectItem value="date_asc">Oldest first</SelectItem>
                <SelectItem value="amount_desc">Highest amount</SelectItem>
                <SelectItem value="amount_asc">Lowest amount</SelectItem>
                <SelectItem value="fee_desc">Highest fee</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {paged.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No transactions match your filters.</CardContent></Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {paged.map((p) => {
                    const booking = p.bookings;
                    return (
                      <li key={p.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium">{p.reference}</p>
                            <PaymentStatusBadge status={p.status} />
                            {p.confirmed_by_backend && <Badge variant="outline" className="text-xs text-success">{t("student.payments.backendVerified")}</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {p.channel.toUpperCase()} · {formatDateTime(p.initiated_at)}
                            {booking && ` · ${t("student.payments.bookingRef", { ref: booking.reference })}`}
                            {booking?.properties && ` · ${booking.properties.name}`}
                          </p>
                          {p.failure_reason && <p className="text-xs text-destructive">{t("student.payments.reason", { reason: p.failure_reason })}</p>}
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <p className="font-medium">{formatNgn(p.amount_kobo)}</p>
                            <p className="text-xs text-muted-foreground">{t("landlord.payouts.fee", { amount: formatNgn(p.fee_kobo) })}</p>
                          </div>
                          {p.status === "successful" && p.confirmed_by_backend && (
                            <Button variant="outline" size="sm" onClick={async () => { await downloadPaymentReceiptPdf(p, { recipientLabel: "landlord", recipientName: session ? `${session.firstName} ${session.lastName}`.trim() : undefined, recipientEmail: session?.email }); }} className="shrink-0">
                              <FileDown className="mr-2 h-3.5 w-3.5" aria-hidden /><span className="hidden sm:inline">{t("landlord.transactions.receipt")}</span><span className="sm:hidden">{t("landlord.transactions.receiptPdf")}</span>
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Prev</Button>
                <span className="flex items-center px-2 text-sm">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next <ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
