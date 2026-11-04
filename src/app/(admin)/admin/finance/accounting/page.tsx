"use client";
import * as React from "react";
import { BookOpen, Loader2, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

export default function FinanceJournalPage() {
  const { session } = useAuth();
  const [entries, setEntries] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [lines, setLines] = React.useState<any[]>([]);
  const isSupabaseAuth = session?.authenticated === true;
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    supabase.from("journal_entries").select("*").order("created_at", { ascending: false }).limit(100)
      .then(({ data, error: dbError }) => {
        if (dbError) setError(sanitizeError(dbError));
        else setEntries(data ?? []);
        setLoading(false);
      });
  }, [isSupabaseAuth]);

  const filtered = entries.filter(e => {
    if (q && !`${e.reference ?? ""} ${e.source_type ?? ""} ${e.description ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (statusFilter !== "all" && e.status !== statusFilter) return false;
    return true;
  });
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  React.useEffect(() => { setPage(1); }, [q, statusFilter]);

  async function toggleExpand(id: string) {
    if (expanded === id) { setExpanded(null); return; }
    setExpanded(id);
    const supabase = createClient();
    const { data } = await supabase.from("journal_lines").select("*, chart_of_accounts(code, name)").eq("journal_entry_id", id).order("line_number");
    setLines(data ?? []);
  }

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Journal" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader eyebrow="Finance operations" title="Journal entries" description="Double-entry accounting journal. Each entry has balanced debit and credit lines." breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Journal" }]} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search by reference or source…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All status</SelectItem>
            <SelectItem value="posted">Posted</SelectItem>
            <SelectItem value="reversed">Reversed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card> :
       paged.length === 0 ? <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No journal entries found. Entries are created automatically when payments are confirmed.</CardContent></Card> : (
        <>
          {paged.map((e) => (
            <Card key={e.id}>
              <CardContent className="p-4">
                <button onClick={() => toggleExpand(e.id)} className="flex w-full items-center justify-between text-left">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{e.reference ?? "—"}</p>
                      <Badge variant="outline" className="capitalize">{e.source_type ?? "—"}</Badge>
                      <Badge variant="outline" className={e.status === "posted" ? "text-success" : "text-destructive"}>{e.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{e.description ?? "—"} · {formatDateTime(e.created_at)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">{formatNgn(e.total_debit_kobo ?? 0)}</p>
                    <p className="text-xs text-muted-foreground">Dr / Cr</p>
                  </div>
                </button>
                {expanded === e.id && (
                  <div className="mt-3 border-t pt-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">Lines</p>
                    <ul className="space-y-1">
                      {lines.map((l) => (
                        <li key={l.id} className="flex items-center justify-between text-xs">
                          <span className="font-mono">{l.chart_of_accounts?.code ?? "—"} · {l.chart_of_accounts?.name ?? "—"}</span>
                          <span className="flex gap-4">
                            <span className="text-destructive">{l.debit_kobo ? formatNgn(l.debit_kobo) : "—"}</span>
                            <span className="text-success">{l.credit_kobo ? formatNgn(l.credit_kobo) : "—"}</span>
                          </span>
                        </li>
                      ))}
                      {lines.length === 0 && <li className="text-xs text-muted-foreground">No lines — entry may not be posted yet.</li>}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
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
