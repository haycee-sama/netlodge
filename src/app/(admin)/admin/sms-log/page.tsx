"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import {
  Loader2,
  MessageSquare,
  Search,
  Download,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";

interface SmsLogRow {
  id: string;
  user_id: string | null;
  phone: string;
  message: string;
  category: string;
  status: string;
  provider: string;
  provider_message_id: string | null;
  queued_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  failure_reason: string | null;
  retry_count: number;
  created_at: string;
}

const STATUS_TONE: Record<string, string> = {
  queued: "bg-muted text-muted-foreground",
  sent: "bg-blue-100 text-blue-800",
  delivered: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

const CATEGORY_LABELS: Record<string, string> = {
  booking_confirmation: "Booking Confirmation",
  payment_failure: "Payment Failure",
  booking_cancellation: "Booking Cancellation",
  verification_decision: "Verification Decision",
  payout_settlement: "Payout Settlement",
  dispute_update: "Dispute Update",
  account_deletion_warning: "Account Deletion Warning",
  critical_alert: "Critical Alert",
};

const PAGE_SIZE = 50;

function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? "bg-muted text-muted-foreground";
  return (
    <span
      className={`inline-flex h-5 items-center rounded px-1.5 text-[11px] font-medium capitalize ${tone}`}
    >
      {status}
    </span>
  );
}

/** Mask the middle digits of a phone number for privacy. */
function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return phone;
  const head = phone.slice(0, Math.max(0, phone.length - digits.length + 3));
  const tail = digits.slice(-2);
  const masked = "*".repeat(Math.max(3, digits.length - 5));
  return `${head}${masked}${tail}`;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + "\u2026";
}

function escapeCsvField(value: string): string {
  const needsQuote = /[",\n\r]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuote ? `"${escaped}"` : escaped;
}

function downloadCsv(rows: SmsLogRow[]) {
  if (rows.length === 0) {
    toast.error("Nothing to export", {
      description: "There are no SMS log rows on the current page.",
    });
    return;
  }
  const header = [
    "id",
    "queued_at",
    "phone",
    "category",
    "status",
    "provider",
    "retry_count",
    "sent_at",
    "delivered_at",
    "failure_reason",
    "message",
  ];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.queued_at,
        r.phone,
        r.category,
        r.status,
        r.provider,
        String(r.retry_count),
        r.sent_at ?? "",
        r.delivered_at ?? "",
        r.failure_reason ?? "",
        r.message,
      ]
        .map((v) => escapeCsvField(String(v)))
        .join(","),
    );
  }
  const csv = lines.join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  a.href = url;
  a.download = `sms-log-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success("CSV downloaded", {
    description: `${rows.length} row${rows.length === 1 ? "" : "s"} exported from this page.`,
  });
}

export default function AdminSmsLogPage() {
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;

  const [rows, setRows] = React.useState<SmsLogRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [q, setQ] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [sort, setSort] = React.useState("queued_at:desc");
  const [page, setPage] = React.useState(1);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  const fetchPage = React.useCallback(async () => {
    if (!isSupabaseAuth) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        sort,
      });
      if (q.trim()) params.set("q", q.trim());
      if (category !== "all") params.set("category", category);
      if (status !== "all") params.set("status", status);
      if (from) params.set("from", new Date(from).toISOString());
      if (to) {
        // Include the entire "to" day
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        params.set("to", end.toISOString());
      }
      const res = await fetch(`/api/admin/sms-log?${params}`, {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load SMS log");
      } else {
        setRows(data.items ?? []);
        setTotal(data.total ?? 0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [isSupabaseAuth, page, sort, q, category, status, from, to]);

  React.useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  // Debounced search: reset to page 1 when q changes after a brief delay
  React.useEffect(() => {
    const t = setTimeout(() => setPage(1), 300);
    return () => clearTimeout(t);
  }, [q]);

  function resetFilters() {
    setQ("");
    setCategory("all");
    setStatus("all");
    setFrom("");
    setTo("");
    setSort("queued_at:desc");
    setPage(1);
  }

  // Summary stats computed from the current page's rows (mirrors the pattern
  // used by the admin finance/payments page).
  const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const sentLast30 = rows.filter(
    (r) =>
      (r.status === "sent" || r.status === "delivered") &&
      new Date(r.queued_at).getTime() >= thirtyDaysAgoMs,
  ).length;
  const deliveredCount = rows.filter((r) => r.status === "delivered").length;
  const failedCount = rows.filter((r) => r.status === "failed").length;
  const queuedCount = rows.filter((r) => r.status === "queued").length;
  const settledTotal = deliveredCount + failedCount;
  const deliveredRate =
    settledTotal === 0 ? 0 : Math.round((deliveredCount / settledTotal) * 100);

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Super Admin" title="SMS Log" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin account to view the SMS log.
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Super Admin"
        title="SMS Log"
        description="Audit trail of every SMS message sent via Termii (or fallback provider). Track delivery status, retry attempts, and failures."
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "SMS Log" },
        ]}
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadCsv(rows)}
              disabled={loading || rows.length === 0}
            >
              <Download className="mr-1.5 h-4 w-4" aria-hidden />
              Export CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchPage}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                "Refresh"
              )}
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">Sent (last 30 days)</p>
            <p className="text-xl font-bold">{sentLast30}</p>
            <p className="text-[10px] text-muted-foreground">on current page</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">Delivered rate</p>
            <p className="text-xl font-bold text-success">{deliveredRate}%</p>
            <p className="text-[10px] text-muted-foreground">
              {deliveredCount} delivered of {settledTotal} settled
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">Failed</p>
            <p className="text-xl font-bold text-destructive">{failedCount}</p>
            <p className="text-[10px] text-muted-foreground">on current page</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-xs text-muted-foreground">Queued</p>
            <p className="text-xl font-bold">{queuedCount}</p>
            <p className="text-[10px] text-muted-foreground">awaiting send</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-2 p-4">
          <div className="flex h-9 w-full max-w-xs items-center gap-2 rounded-md border border-input bg-background pl-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="text"
              placeholder="Search phone or message…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-full w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              aria-label="Search phone or message"
            />
          </div>
          <Select value={category} onValueChange={(v) => { setCategory(v); setPage(1); }}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger className="h-9 w-36">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="queued">Queued</SelectItem>
              <SelectItem value="sent">Sent</SelectItem>
              <SelectItem value="delivered">Delivered</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-col gap-1">
            <label htmlFor="sms-from" className="text-[10px] text-muted-foreground">From</label>
            <Input
              id="sms-from"
              type="date"
              value={from}
              onChange={(e) => { setFrom(e.target.value); setPage(1); }}
              className="h-9 w-36"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sms-to" className="text-[10px] text-muted-foreground">To</label>
            <Input
              id="sms-to"
              type="date"
              value={to}
              onChange={(e) => { setTo(e.target.value); setPage(1); }}
              className="h-9 w-36"
            />
          </div>
          <Select value={sort} onValueChange={(v) => { setSort(v); setPage(1); }}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="queued_at:desc">Newest first</SelectItem>
              <SelectItem value="queued_at:asc">Oldest first</SelectItem>
              <SelectItem value="sent_at:desc">Sent time (newest)</SelectItem>
              <SelectItem value="delivered_at:desc">Delivered time (newest)</SelectItem>
              <SelectItem value="retry_count:desc">Retry count (high)</SelectItem>
              <SelectItem value="status:asc">Status (A–Z)</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="h-9"
            onClick={resetFilters}
          >
            Reset
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={fetchPage}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!error && (
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2
                  className="h-6 w-6 animate-spin text-muted-foreground"
                  aria-hidden
                />
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <MessageSquare
                  className="h-8 w-8 text-muted-foreground"
                  aria-hidden
                />
                <p className="text-sm font-medium">No SMS messages found</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  No messages match the current filters. Try widening your
                  search or date range, or check back after the next outbound
                  SMS batch.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((row) => {
                  const expanded = expandedId === row.id;
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId(expanded ? null : row.id)
                        }
                        className="flex w-full flex-col gap-2 p-4 text-left hover:bg-muted/40 sm:flex-row sm:items-start sm:justify-between"
                        aria-expanded={expanded}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {expanded ? (
                              <ChevronDown
                                className="h-3.5 w-3.5 text-muted-foreground"
                                aria-hidden
                              />
                            ) : (
                              <ChevronRight
                                className="h-3.5 w-3.5 text-muted-foreground"
                                aria-hidden
                              />
                            )}
                            <span className="font-mono text-sm font-medium">
                              {maskPhone(row.phone)}
                            </span>
                            <StatusBadge status={row.status} />
                            <Badge variant="outline" className="text-[11px]">
                              {CATEGORY_LABELS[row.category] ?? row.category}
                            </Badge>
                            {row.retry_count > 0 && (
                              <Badge
                                variant="outline"
                                className="text-[11px] text-warning-foreground"
                              >
                                {row.retry_count}{" "}
                                ret{row.retry_count === 1 ? "ry" : "ries"}
                              </Badge>
                            )}
                            <span
                              className="ml-auto text-xs text-muted-foreground"
                              title={formatDateTime(row.queued_at)}
                            >
                              {formatRelativeTime(row.queued_at)}
                            </span>
                          </div>
                          <p
                            className="text-sm text-foreground"
                            title={row.message}
                          >
                            {expanded
                              ? row.message
                              : truncate(row.message, 80)}
                          </p>
                          {!expanded && row.failure_reason && (
                            <p className="text-xs text-destructive">
                              {truncate(row.failure_reason, 120)}
                            </p>
                          )}
                        </div>
                      </button>
                      {expanded && (
                        <div className="space-y-2 border-t border-border bg-muted/20 px-4 py-3 text-xs">
                          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                              <dt className="text-muted-foreground">Provider</dt>
                              <dd className="font-medium">{row.provider}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Provider message ID</dt>
                              <dd className="font-mono break-all">
                                {row.provider_message_id ?? "\u2014"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Full phone</dt>
                              <dd className="font-mono">{row.phone}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Queued at</dt>
                              <dd>{formatDateTime(row.queued_at)}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Sent at</dt>
                              <dd>{row.sent_at ? formatDateTime(row.sent_at) : "\u2014"}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Delivered at</dt>
                              <dd>
                                {row.delivered_at
                                  ? formatDateTime(row.delivered_at)
                                  : "\u2014"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Retry count</dt>
                              <dd>{row.retry_count}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">User ID</dt>
                              <dd className="font-mono break-all">
                                {row.user_id ?? "\u2014"}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Record ID</dt>
                              <dd className="font-mono break-all">{row.id}</dd>
                            </div>
                          </dl>
                          {row.failure_reason && (
                            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2">
                              <p className="font-medium text-destructive">
                                Failure reason
                              </p>
                              <p className="mt-0.5 text-destructive">
                                {row.failure_reason}
                              </p>
                            </div>
                          )}
                          <div>
                            <p className="font-medium text-muted-foreground">
                              Full message
                            </p>
                            <p className="mt-0.5 whitespace-pre-wrap text-foreground">
                              {row.message}
                            </p>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">
            Showing {(page - 1) * PAGE_SIZE + 1}–
            {Math.min(page * PAGE_SIZE, total)} of {total}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <span className="flex h-9 items-center px-3 text-xs">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page === totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {total > 0 && total <= PAGE_SIZE && (
        <p className="text-center text-xs text-muted-foreground">
          {total} message{total === 1 ? "" : "s"} total
        </p>
      )}
    </div>
  );
}
