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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { Loader2, LogIn, Search, RefreshCw } from "lucide-react";

interface LoginEventRow {
  id: string;
  user_id: string | null;
  email: string;
  ip_address: string | null;
  user_agent: string | null;
  country: string | null;
  city: string | null;
  success: boolean;
  created_at: string;
}

interface LoginEventStats {
  totalToday: number;
  successfulToday: number;
  failedToday: number;
  uniqueIpsToday: number;
}

interface LoginEventsResponse {
  items: LoginEventRow[];
  total: number;
  stats: LoginEventStats;
  error?: string;
}

const SUCCESS_OPTIONS: { value: "all" | "true" | "false"; label: string }[] = [
  { value: "all", label: "All outcomes" },
  { value: "true", label: "Successful" },
  { value: "false", label: "Failed" },
];

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "created_at:desc", label: "Newest first" },
  { value: "created_at:asc", label: "Oldest first" },
  { value: "email:asc", label: "Email A-Z" },
  { value: "email:desc", label: "Email Z-A" },
  { value: "country:asc", label: "Country A-Z" },
  { value: "success:desc", label: "Success first" },
  { value: "success:asc", label: "Failed first" },
];

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + "\u2026";
}

export default function AdminLoginEventsPage() {
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [rows, setRows] = React.useState<LoginEventRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [stats, setStats] = React.useState<LoginEventStats>({
    totalToday: 0,
    successfulToday: 0,
    failedToday: 0,
    uniqueIpsToday: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [successFilter, setSuccessFilter] = React.useState<"all" | "true" | "false">("all");
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [country, setCountry] = React.useState("");
  const [debouncedCountry, setDebouncedCountry] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [sort, setSort] = React.useState("created_at:desc");
  const [page, setPage] = React.useState(1);
  const pageSize = 25;

  // Debounce search inputs so we don't fire a request on every keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setDebouncedCountry(country);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q, country]);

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
        sort,
      });
      if (successFilter !== "all") params.set("success", successFilter);
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
      if (debouncedCountry.trim()) params.set("country", debouncedCountry.trim());
      if (from) params.set("from", new Date(from).toISOString());
      if (to) params.set("to", new Date(to).toISOString());

      const res = await fetch(`/api/admin/login-events?${params.toString()}`, {
        credentials: "include",
      });
      const data = (await res.json()) as LoginEventsResponse;
      if (!res.ok) {
        setError(data.error ?? `Failed (${res.status})`);
        setRows([]);
        setTotal(0);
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
  }, [isAuthenticated, page, pageSize, sort, successFilter, debouncedQ, debouncedCountry, from, to]);

  React.useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="Trust & system" title="Login events" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in with a Super Admin or Support Staff account to view login events.
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statCards: {
    label: string;
    value: number;
    tone: string;
  }[] = [
    { label: "Total today", value: stats.totalToday, tone: "text-foreground" },
    { label: "Successful today", value: stats.successfulToday, tone: "text-green-700" },
    { label: "Failed today", value: stats.failedToday, tone: "text-red-700" },
    { label: "Unique IPs today", value: stats.uniqueIpsToday, tone: "text-blue-700" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Trust & system"
        title="Login events"
        description="Audit every login attempt, filter by email, IP, country, or success outcome. Super Admin and Support Staff only."
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Security", href: "/admin/security" },
          { label: "Login events" },
        ]}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {statCards.map((card) => (
          <Card key={card.label}>
            <CardContent className="flex flex-col gap-1 p-4">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {card.label}
              </span>
              <span className={`text-2xl font-bold ${card.tone}`}>{card.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search email…"
              className="h-9 pl-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search by email"
            />
          </div>
          <Select
            value={successFilter}
            onValueChange={(v) => {
              setSuccessFilter(v as "all" | "true" | "false");
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-40" aria-label="Filter by outcome">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUCCESS_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="search"
            placeholder="Country"
            className="h-9 w-36"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            aria-label="Filter by country"
          />
          <div className="flex flex-col gap-1">
            <label htmlFor="from" className="text-xs text-muted-foreground">From</label>
            <Input
              id="from"
              type="date"
              className="h-9 w-40"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="to" className="text-xs text-muted-foreground">To</label>
            <Input
              id="to"
              type="date"
              className="h-9 w-40"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={sort}
            onValueChange={(v) => {
              setSort(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-44" aria-label="Sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="h-9 ml-auto"
            onClick={fetchPage}
            disabled={loading}
            aria-label="Refresh"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={fetchPage}>Retry</Button>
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
                <LogIn className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="text-sm font-medium">No login events match your filters</p>
                <p className="text-xs text-muted-foreground max-w-md">
                  Adjust the filters above or wait for new login attempts to be recorded.
                </p>
              </div>
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[180px]">Email</TableHead>
                      <TableHead className="w-[140px]">IP address</TableHead>
                      <TableHead className="w-[160px]">Location</TableHead>
                      <TableHead className="w-[100px]">Outcome</TableHead>
                      <TableHead>User agent</TableHead>
                      <TableHead className="w-[160px] text-right">When</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium break-all">
                          {row.email}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {row.ip_address ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.country || row.city ? (
                            <span>
                              {row.country ?? "—"}
                              {row.city ? `, ${row.city}` : ""}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {row.success ? (
                            <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                              Success
                            </Badge>
                          ) : (
                            <Badge className="bg-red-100 text-red-800 hover:bg-red-100">
                              Failed
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell
                          className="max-w-[280px] truncate text-xs text-muted-foreground"
                          title={row.user_agent ?? undefined}
                        >
                          {row.user_agent ? truncate(row.user_agent, 60) : "—"}
                        </TableCell>
                        <TableCell
                          className="text-right text-xs text-muted-foreground"
                          title={formatDateTime(row.created_at)}
                        >
                          {formatRelativeTime(row.created_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm">
                  <p className="text-muted-foreground">
                    Showing {(page - 1) * pageSize + 1}–
                    {Math.min(page * pageSize, total)} of {total}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page === 1 || loading}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <span className="self-center text-xs text-muted-foreground">
                      Page {page} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
