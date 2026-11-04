"use client";

import * as React from "react";
import { Percent, Loader2, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn, formatDateTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const PAGE_SIZE = 20;

export default function FinanceCommissionsListPage() {
  const { session } = useAuth();
  const [rows, setRows] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    supabase
      .from("agent_commissions")
      .select("*, bookings(reference, properties(name)), profiles!agent_id(first_name, last_name, email)")
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data, error: dbError }) => {
        if (dbError) setError(sanitizeError(dbError));
        else setRows(data ?? []);
        setLoading(false);
      });
  }, [isSupabaseAuth]);

  const filtered = React.useMemo(() => {
    let result = [...rows];
    if (q) {
      const ql = q.toLowerCase();
      result = result.filter(r => `${r.reference ?? ""} ${r.bookings?.reference ?? ""} ${r.bookings?.properties?.name ?? ""} ${r.profiles?.email ?? ""}`.toLowerCase().includes(ql));
    }
    if (statusFilter !== "all") result = result.filter(r => r.status === statusFilter);
    return result;
  }, [rows, q, statusFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  React.useEffect(() => { setPage(1); }, [q, statusFilter]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Commissions" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader eyebrow="Finance operations" title="Agent commissions" description="Per-booking commission records showing agent referrals and NetLodge acquisition fees." breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Commissions" }]} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search by ref, agent, or property…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All status</SelectItem>
            <SelectItem value="earned">Earned</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="paid">Paid</SelectItem>
            <SelectItem value="reversed">Reversed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card> :
       paged.length === 0 ? <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No commission records found. Commissions are created automatically when bookings are confirmed.</CardContent></Card> : (
        <>
          <Card><CardContent className="p-0">
            <ul className="divide-y divide-border">
              {paged.map((r) => (
                <li key={r.id} className="flex items-center justify-between p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-sm">{r.reference ?? "—"}</p>
                      <Badge variant="outline" className="text-xs capitalize">{r.status}</Badge>
                      <Badge variant="outline" className="text-xs capitalize">{r.beneficiary}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{r.bookings?.reference ?? "—"} · {r.bookings?.properties?.name ?? "—"}</p>
                    {r.profiles && <p className="text-xs text-muted-foreground">Agent: {r.profiles.first_name} {r.profiles.last_name} ({r.profiles.email})</p>}
                    <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">{formatNgn(r.amount_kobo)}</p>
                    <p className="text-xs text-muted-foreground">{r.commission_rate_pct}% of rent</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent></Card>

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
