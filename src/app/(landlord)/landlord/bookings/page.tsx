"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarCheck, Loader2, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { BookingStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { formatRelativeTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface LandlordBooking {
  id: string;
  reference: string;
  status: string;
  total_kobo: number;
  outstanding_kobo: number;
  check_in: string;
  check_out: string;
  created_at: string;
  rentable_units?: { identifier: string }[];
  properties?: { name: string }[];
}

export default function LandlordBookingsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [bookings, setBookings] = React.useState<LandlordBooking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [sort, setSort] = React.useState("date_desc");
  const [page, setPage] = React.useState(1);
  const PAGE_SIZE = 10;

  React.useEffect(() => {
    
  React.useEffect(() => { setPage(1); }, [q, statusFilter, sort]);

if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    supabase
      .from("bookings")
      .select(`
        id, reference, status, total_kobo, outstanding_kobo,
        check_in, check_out, created_at,
        rentable_units ( identifier ),
        properties ( name )
      `)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(sanitizeError(error));
        else setBookings((data as LandlordBooking[]) ?? []);
        setLoading(false);
      });
  }, [isSupabaseAuth, session]);

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader eyebrow={t("landlord.bookings.eyebrow")} title={t("landlord.bookings.title")} />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          {t("landlord.bookings.signInPrompt")}
        </CardContent></Card>
      </div>
    );
  }

  if (loading) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader eyebrow={t("landlord.bookings.eyebrow")} title={t("landlord.bookings.title")} />
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      </div>
    );
  }

  // Client-side filter + sort + paginate
  const filtered = React.useMemo(() => {
    let result = [...bookings];
    if (q) {
      const ql = q.toLowerCase();
      result = result.filter(b => `${b.reference} ${b.properties?.[0]?.name ?? ""} ${b.rentable_units?.[0]?.identifier ?? ""}`.toLowerCase().includes(ql));
    }
    if (statusFilter !== "all") result = result.filter(b => b.status === statusFilter);
    result.sort((a, b) => {
      if (sort === "amount_desc") return (b.total_kobo ?? 0) - (a.total_kobo ?? 0);
      if (sort === "amount_asc") return (a.total_kobo ?? 0) - (b.total_kobo ?? 0);
      if (sort === "outstanding_desc") return (b.outstanding_kobo ?? 0) - (a.outstanding_kobo ?? 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return result;
  }, [bookings, q, statusFilter, sort]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader eyebrow={t("landlord.bookings.eyebrow")} title={t("landlord.bookings.title")} description={t("landlord.bookings.description")} />
      {bookings.length === 0 ? (
        <EmptyState icon={<CalendarCheck className="h-5 w-5" aria-hidden />} title={t("landlord.bookings.noBookings.title")} description={t("landlord.bookings.noBookings.desc")} />
      ) : (
        <>
          {/* Filter bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search by property or ref…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="pending_payment">Pending payment</SelectItem>
                <SelectItem value="confirmed">Confirmed</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="date_desc">Newest first</SelectItem>
                <SelectItem value="date_asc">Oldest first</SelectItem>
                <SelectItem value="amount_desc">Highest amount</SelectItem>
                <SelectItem value="outstanding_desc">Most outstanding</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {paged.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No bookings match your filters.</CardContent></Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y divide-border">
                  {paged.map((b) => (
                <li key={b.id} className="p-0">
                  <Link href={`/landlord/bookings/${b.id}`} className="flex flex-col gap-1 p-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium">{b.properties?.[0]?.name ?? "Property"}</p>
                        <BookingStatusBadge status={b.status as any} />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {b.reference} · {b.rentable_units?.[0]?.identifier ?? t("common.unit")} · {formatRelativeTime(b.created_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <Price kobo={b.total_kobo} />
                      <p className="text-xs text-muted-foreground">{b.outstanding_kobo > 0 ? t("student.dashboard.outstanding") : t("student.dashboard.paid")}</p>
                    </div>
                  </Link>
                </li>
              ))}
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
