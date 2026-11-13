"use client";
import * as React from "react";
import { Loader2, AlertCircle, Users, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface UserItem {
  id: string; email: string; first_name: string | null; last_name: string | null;
  account_status: string; email_verified_at: string | null; created_at: string;
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    active: "default", pending_verification: "secondary", suspended: "destructive", deactivated: "secondary", banned: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}
function fmtDate(d: string): string { return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }); }

export default function AdminUsersPage() {
  const [users, setUsers] = React.useState<UserItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const perPage = 20;

  async function loadPage(p: number, s: string, st: string) {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(p)); params.set("per_page", String(perPage));
      if (s.trim()) params.set("search", s.trim());
      if (st !== "all") params.set("account_status", st);
      const res = await fetch(`/api/v1/admin/users?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: UserItem[]; pagination?: { total: number }; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { setUsers(json?.data ?? []); if (json?.pagination?.total !== undefined) setTotal(json.pagination.total); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadPage(1, "", "all"); }, []);

  function onSearch() { setPage(1); loadPage(1, search, statusFilter); }
  function onStatusChange(v: string) { setStatusFilter(v); setPage(1); loadPage(1, search, v); }

  const totalPages = Math.ceil(total / perPage);

  if (loading && users.length === 0) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Admin" title="User management" description="Search, view, and manage all platform users." />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Enter") onSearch(); }} placeholder="Search by email or name..." className="pl-8" />
        </div>
        <Select value={statusFilter} onValueChange={onStatusChange}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="pending_verification">Pending</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="deactivated">Deactivated</SelectItem>
            <SelectItem value="banned">Banned</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" onClick={onSearch}>Search</Button>
        <span className="ml-auto text-xs text-muted-foreground">{total} users</span>
      </div>
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       users.length === 0 ? <EmptyState icon={<Users className="h-5 w-5" aria-hidden />} title="No users found" description="Try adjusting your search or filter." /> :
       <>
        <Card><CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Name</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Email</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Status</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Joined</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-3 py-2">{[u.first_name, u.last_name].filter(Boolean).join(" ") || "—"}</td>
                  <td className="px-3 py-2 text-xs">{u.email}</td>
                  <td className="px-3 py-2">{statusBadge(u.account_status)}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{fmtDate(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent></Card>
        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Page {page} of {totalPages}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { const p = Math.max(1, page - 1); setPage(p); loadPage(p, search, statusFilter); }} disabled={page <= 1 || loading}><ChevronLeft className="h-4 w-4" aria-hidden /></Button>
              <Button size="sm" variant="outline" onClick={() => { const p = Math.min(totalPages, page + 1); setPage(p); loadPage(p, search, statusFilter); }} disabled={page >= totalPages || loading}><ChevronRight className="h-4 w-4" aria-hidden /></Button>
            </div>
          </div>
        )}
       </>}
    </div>
  );
}
