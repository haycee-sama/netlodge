"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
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
import { Switch } from "@/components/ui/switch";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { Loader2, FileText, Search, ChevronRight, AlertTriangle, Clock } from "lucide-react";
import Link from "next/link";

type DsarStatus = "pending" | "processing" | "fulfilled" | "rejected" | "cancelled";
type DsarRequestType = "access" | "export" | "rectification" | "erasure" | "objection";

interface Requester {
  email: string;
  first_name: string | null;
  last_name: string | null;
}

interface DsarRow {
  id: string;
  user_id: string;
  request_type: DsarRequestType;
  description: string;
  status: DsarStatus;
  submitted_at: string;
  sla_deadline: string;
  processing_started_at: string | null;
  fulfilled_at: string | null;
  export_storage_path: string | null;
  rejection_reason: string | null;
  fulfillment_notes: string | null;
  created_at: string;
  updated_at: string;
  requester: Requester | null;
}

interface DsarStats {
  pending: number;
  processing: number;
  overdue: number;
  fulfilledThisMonth: number;
}

interface DsarListResponse {
  items: DsarRow[];
  total: number;
  stats?: DsarStats;
}

const STATUS_TONE: Record<DsarStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  processing: "bg-blue-100 text-blue-800",
  fulfilled: "bg-green-100 text-green-800",
  rejected: "bg-red-100 text-red-800",
  cancelled: "bg-muted text-muted-foreground",
};

const TYPE_LABEL: Record<DsarRequestType, string> = {
  access: "Access",
  export: "Export",
  rectification: "Rectification",
  erasure: "Erasure",
  objection: "Objection",
};

const STATUSES: { value: DsarStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "fulfilled", label: "Fulfilled" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

const TYPES: { value: DsarRequestType | "all"; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "access", label: "Access" },
  { value: "export", label: "Export" },
  { value: "rectification", label: "Rectification" },
  { value: "erasure", label: "Erasure" },
  { value: "objection", label: "Objection" },
];

function isOverdue(row: DsarRow): boolean {
  if (row.status !== "pending" && row.status !== "processing") return false;
  return new Date(row.sla_deadline).getTime() < Date.now();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + "\u2026";
}

function requesterName(row: DsarRow): string {
  const r = row.requester;
  if (!r) return "Unknown user";
  const name = `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim();
  return name || r.email;
}

export default function DsarListPage() {
  const router = useRouter();
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [rows, setRows] = React.useState<DsarRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [stats, setStats] = React.useState<DsarStats>({
    pending: 0,
    processing: 0,
    overdue: 0,
    fulfilledThisMonth: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [status, setStatus] = React.useState<DsarStatus | "all">("all");
  const [type, setType] = React.useState<DsarRequestType | "all">("all");
  const [overdueOnly, setOverdueOnly] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 25;

  // Debounce the search input so we don't fire a request on every keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const fetchPage = React.useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (status !== "all") params.set("status", status);
      if (type !== "all") params.set("type", type);
      if (overdueOnly) params.set("overdue", "true");
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim());

      const res = await fetch(`/api/admin/dsar?${params.toString()}`, {
        credentials: "include",
      });
      const data = (await res.json()) as DsarListResponse & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to load DSAR requests");
      } else {
        setRows(data.items ?? []);
        setTotal(data.total ?? 0);
        if (data.stats) setStats(data.stats);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, page, pageSize, status, type, overdueOnly, debouncedQ]);

  React.useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Privacy operations" title="Data Subject Access Requests" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin or Support Staff account to view DSAR requests.
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statCards: {
    label: string;
    value: number;
    icon: React.ReactNode;
    tone: string;
  }[] = [
    {
      label: "Pending",
      value: stats.pending,
      icon: <Clock className="h-4 w-4 text-amber-600" />,
      tone: "text-amber-700",
    },
    {
      label: "Processing",
      value: stats.processing,
      icon: <Loader2 className="h-4 w-4 text-blue-600" />,
      tone: "text-blue-700",
    },
    {
      label: "Overdue",
      value: stats.overdue,
      icon: <AlertTriangle className="h-4 w-4 text-red-600" />,
      tone: "text-red-700",
    },
    {
      label: "Fulfilled this month",
      value: stats.fulfilledThisMonth,
      icon: <FileText className="h-4 w-4 text-green-600" />,
      tone: "text-green-700",
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Privacy operations"
        title="Data Subject Access Requests"
        description="Review and process NDPA data subject access requests. Each request has a 30-day SLA from submission."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "DSAR queue" }]}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {statCards.map((card) => (
          <Card key={card.label}>
            <CardContent className="flex flex-col gap-1 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {card.label}
                </span>
                {card.icon}
              </div>
              <span className={`text-2xl font-bold ${card.tone}`}>{card.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search description..."
              className="h-9 pl-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search by description"
            />
          </div>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as DsarStatus | "all");
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-40" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={type}
            onValueChange={(v) => {
              setType(v as DsarRequestType | "all");
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-40" aria-label="Filter by type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch
              checked={overdueOnly}
              onCheckedChange={(checked) => {
                setOverdueOnly(checked);
                setPage(1);
              }}
              aria-label="Show only overdue requests"
            />
            Overdue only
          </label>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-9"
            onClick={fetchPage}
            disabled={loading}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Refresh"}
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
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-16 text-center">
                <FileText className="h-10 w-10 text-muted-foreground" aria-hidden />
                <div className="space-y-1">
                  <p className="text-sm font-medium">No DSAR requests found</p>
                  <p className="text-xs text-muted-foreground">
                    Try adjusting your filters or check back later.
                  </p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3 font-medium">Requester</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Submitted</th>
                      <th className="px-4 py-3 font-medium">SLA deadline</th>
                      <th className="px-4 py-3 font-medium">Description</th>
                      <th className="px-4 py-3 font-medium text-right">
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((row) => {
                      const overdue = isOverdue(row);
                      return (
                        <tr
                          key={row.id}
                          className="cursor-pointer transition-colors hover:bg-muted/40"
                          onClick={() => router.push(`/admin/dsar/${row.id}`)}
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="space-y-0.5">
                              <p className="font-medium text-foreground">
                                {requesterName(row)}
                              </p>
                              {row.requester && (
                                <p className="text-xs text-muted-foreground">
                                  {row.requester.email}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <Badge variant="outline" className="capitalize">
                              {TYPE_LABEL[row.request_type]}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_TONE[row.status]}`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="space-y-0.5">
                              <p className="text-foreground">
                                {formatRelativeTime(row.submitted_at)}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatDateTime(row.submitted_at)}
                              </p>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="space-y-0.5">
                              <p
                                className={
                                  overdue ? "font-medium text-red-600" : "text-foreground"
                                }
                              >
                                {formatDateTime(row.sla_deadline)}
                              </p>
                              {overdue && (
                                <p className="flex items-center gap-1 text-xs font-medium text-red-600">
                                  <AlertTriangle className="h-3 w-3" aria-hidden />
                                  Overdue
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-3 align-top">
                            <p className="text-muted-foreground">
                              {truncate(row.description, 60)}
                            </p>
                          </td>
                          <td className="px-4 py-3 align-top text-right">
                            <ChevronRight
                              className="ml-auto h-4 w-4 text-muted-foreground"
                              aria-hidden
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!error && total > pageSize && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">
            Showing {(page - 1) * pageSize + 1}-{Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <span className="flex h-9 items-center px-3 text-xs text-muted-foreground">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page === totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
        </div>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Need to submit a request on behalf of a user? Visit the{" "}
        <Link href="/admin" className="underline hover:text-foreground">
          admin dashboard
        </Link>
        .
      </p>
    </div>
  );
}
