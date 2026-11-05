"use client";

import * as React from "react";
import { Banknote, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, StatCard, EmptyState } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatNgn, formatRelativeTime } from "@/lib/utils/format";

const PAGE_SIZE = 20;

const STATUS_TONE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  paid: "bg-green-100 text-green-800",
  reversed: "bg-red-100 text-red-800",
};

interface CommissionBooking {
  reference: string | null;
}
interface CommissionProperty {
  name: string | null;
}
interface CommissionStudent {
  first_name: string | null;
  last_name: string | null;
}

interface CommissionItem {
  id: string;
  reference: string;
  base_rent_kobo: number;
  commission_rate_pct: number | string;
  commission_kobo: number;
  beneficiary: "agent" | "netlodge";
  status: "pending" | "approved" | "paid" | "reversed";
  paid_at: string | null;
  created_at: string;
  bookings: CommissionBooking | null;
  properties: CommissionProperty | null;
  student: CommissionStudent | null;
}

interface CommissionStats {
  totalEarnedKobo: number;
  totalPaidKobo: number;
  pendingKobo: number;
  count: number;
  latestRatePct: number;
}

interface CommissionListResponse {
  items: CommissionItem[];
  total: number;
  stats: CommissionStats;
}

export default function AgentCommissionsPage() {
  const { session } = useAuth();
  const [data, setData] = React.useState<CommissionListResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [sort, setSort] = React.useState("date");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!session?.userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", String(PAGE_SIZE));
    params.set("status", statusFilter);
    params.set("sort", sort);

    fetch(`/api/agent/commissions?${params.toString()}`)
      .then((r) => r.json())
      .then((d: unknown) => {
        const maybeError =
          d && typeof d === "object" && "error" in d
            ? (d as { error?: unknown }).error
            : undefined;
        if (typeof maybeError === "string") {
          setError(maybeError);
          setData(null);
        } else {
          setData(d as CommissionListResponse);
        }
        setLoading(false);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "Failed to load commissions");
        setData(null);
        setLoading(false);
      });
  }, [session?.userId, statusFilter, sort, page]);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const stats = data?.stats;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Changing filters resets to page 1. Done in the handlers (not a separate
  // effect) so we avoid a double fetch when both page and filter change.
  function changeStatus(value: string) {
    setStatusFilter(value);
    setPage(1);
  }
  function changeSort(value: string) {
    setSort(value);
    setPage(1);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Agent"
        title="Commissions"
        description="Track every commission you earn when students you refer complete bookings."
      />

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total earned"
          value={formatNgn(stats?.totalEarnedKobo ?? 0)}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
          hint={stats && stats.count > 0 ? `${stats.count} commissions` : undefined}
        />
        <StatCard
          label="Total paid"
          value={formatNgn(stats?.totalPaidKobo ?? 0)}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
        />
        <StatCard
          label="Pending"
          value={formatNgn(stats?.pendingKobo ?? 0)}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
        />
        <StatCard
          label="Commission rate"
          value={stats && stats.latestRatePct > 0 ? `${stats.latestRatePct}%` : "—"}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
        />
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={statusFilter} onValueChange={changeStatus}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="reversed">Reversed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={changeSort}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="date">Newest first</SelectItem>
              <SelectItem value="date_asc">Oldest first</SelectItem>
              <SelectItem value="amount">Highest amount</SelectItem>
              <SelectItem value="amount_asc">Lowest amount</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        </div>
      ) : error ? (
        <EmptyState
          icon={<Banknote className="h-5 w-5" aria-hidden />}
          title="Could not load commissions"
          description={error}
          action={
            <Button variant="outline" onClick={() => window.location.reload()}>
              Retry
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Banknote className="h-5 w-5" aria-hidden />}
          title="No commissions yet"
          description="You earn commissions when students you refer complete bookings."
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {items.map((c) => {
                  const studentName =
                    c.student &&
                    [c.student.first_name, c.student.last_name]
                      .filter(Boolean)
                      .join(" ");
                  return (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-4 p-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{c.reference}</p>
                          <Badge
                            variant="outline"
                            className={`capitalize border-transparent ${STATUS_TONE[c.status] ?? "bg-muted text-muted-foreground"}`}
                          >
                            {c.status}
                          </Badge>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {c.properties?.name ?? "Unknown property"}
                          {c.bookings?.reference
                            ? ` · Booking ${c.bookings.reference}`
                            : ""}
                        </p>
                        {studentName && (
                          <p className="truncate text-xs text-muted-foreground">
                            Student: {studentName}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          Created {formatRelativeTime(c.created_at)}
                          {c.paid_at
                            ? ` · Paid ${formatRelativeTime(c.paid_at)}`
                            : ""}
                        </p>
                      </div>
                      <div className="shrink-0 space-y-1 text-right">
                        <p className="text-sm font-semibold text-primary">
                          {formatNgn(c.commission_kobo)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Rent {formatNgn(c.base_rent_kobo)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {Number(c.commission_rate_pct)}% rate
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Showing {(page - 1) * PAGE_SIZE + 1}–
                {Math.min(page * PAGE_SIZE, total)} of {total}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden /> Prev
                </Button>
                <span className="px-2 text-sm">
                  {page} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
