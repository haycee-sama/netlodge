"use client";

import * as React from "react";
import { Activity, Loader2, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatDateTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const SEVERITY_COLORS: Record<string, string> = {
  info: "text-muted-foreground", warning: "text-warning-foreground", critical: "text-destructive",
};

const PAGE_SIZE = 20;

export default function AdminFinanceAuditPage() {
  const { session } = useAuth();
  const [rows, setRows] = React.useState<any[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  // Filter state
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [severity, setSeverity] = React.useState("all");
  const [category, setCategory] = React.useState("all");
  const [page, setPage] = React.useState(1);

  // Debounce search input
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true); setError(null);
    const params = new URLSearchParams({
      category,
      severity,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (debouncedQ) params.set("q", debouncedQ);

    fetch(`/api/admin/audit-logs?${params}`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else {
          setRows(data.items ?? []);
          setTotal(data.total ?? 0);
        }
        setLoading(false);
      })
      .catch((e) => { setError(sanitizeError(e)); setLoading(false); });
  }, [isSupabaseAuth, debouncedQ, severity, category, page]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Finance audit" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Finance operations"
        title="Finance audit trail"
        description="Immutable record of financial decisions (refunds, payouts, reconciliation, disputes)."
        breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Audit" }]}
      />

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search by action, summary, or actor…"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={category} onValueChange={(v) => { setCategory(v); setPage(1); }}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            <SelectItem value="finance">Finance</SelectItem>
            <SelectItem value="payout">Payout</SelectItem>
            <SelectItem value="refund">Refund</SelectItem>
            <SelectItem value="reconciliation">Reconciliation</SelectItem>
            <SelectItem value="dispute">Dispute</SelectItem>
            <SelectItem value="configuration">Configuration</SelectItem>
          </SelectContent>
        </Select>
        <Select value={severity} onValueChange={(v) => { setSeverity(v); setPage(1); }}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All severity</SelectItem>
            <SelectItem value="info">Info</SelectItem>
            <SelectItem value="warning">Warning</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : error ? (
        <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      ) : rows.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No audit entries match your filters.</CardContent></Card>
      ) : (
        <>
          <Card><CardContent className="p-0">
            <ul className="divide-y divide-border">
              {rows.map((a) => (
                <li key={a.id} className="space-y-1 p-4">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-medium ${SEVERITY_COLORS[a.severity] ?? ""}`}>{a.severity.toUpperCase()}</span>
                    <Badge variant="outline" className="text-xs capitalize">{a.category}</Badge>
                    <span className="font-mono text-xs">{a.action}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(a.timestamp)}</span>
                  </div>
                  <p className="text-sm">{a.summary}</p>
                  <p className="text-xs text-muted-foreground">By {a.actor_email} ({a.actor_role})</p>
                </li>
              ))}
            </ul>
          </CardContent></Card>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                  <ChevronLeft className="mr-1 h-3.5 w-3.5" /> Prev
                </Button>
                <span className="flex items-center px-2 text-sm">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                  Next <ChevronRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
