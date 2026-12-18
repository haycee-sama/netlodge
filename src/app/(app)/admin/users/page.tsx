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
interface RoleOption { id: string; name: string; display_name: string; is_administrative: boolean; is_assignable_via_api: boolean; }
interface RoleAssignment { id: string; role_id: string; role_name: string; role_display_name: string; status: string; assigned_at: string; expires_at: string | null; }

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
  const [selectedUser, setSelectedUser] = React.useState<UserItem | null>(null);
  const [assignments, setAssignments] = React.useState<RoleAssignment[]>([]);
  const [roleOptions, setRoleOptions] = React.useState<RoleOption[]>([]);
  const [accessLoading, setAccessLoading] = React.useState(false);
  const [accessBusy, setAccessBusy] = React.useState(false);
  const [accessError, setAccessError] = React.useState<string | null>(null);
  const [selectedRole, setSelectedRole] = React.useState("");
  const [accessReason, setAccessReason] = React.useState("");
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

  React.useEffect(() => {
    void loadPage(1, "", "all");
    void (async () => {
      try {
        const res = await fetch("/api/v1/admin/roles", { credentials: "include", headers: { Accept: "application/json" } });
        const json = await res.json().catch(() => null) as { data?: RoleOption[] } | null;
        if (res.ok) setRoleOptions(json?.data ?? []);
      } catch { /* The access panel reports unavailable role data when opened. */ }
    })();
  }, []);

  async function openAccess(user: UserItem) {
    if (selectedUser?.id === user.id) { setSelectedUser(null); return; }
    setSelectedUser(user);
    setAssignments([]);
    setAccessError(null);
    setAccessLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}/roles`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = await res.json().catch(() => null) as { data?: { assignments?: RoleAssignment[] }; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load role history (HTTP ${res.status}).`);
      setAssignments(json?.data?.assignments ?? []);
    } catch (cause) {
      setAccessError(cause instanceof Error ? cause.message : "Could not load role history.");
    } finally { setAccessLoading(false); }
  }

  async function submitRoleChange(method: "POST" | "DELETE", roleId: string) {
    if (!selectedUser || !accessReason.trim()) { setAccessError("A reason is required for every role change."); return; }
    if (method === "DELETE" && !window.confirm("Revoke this role from " + selectedUser.email + "? This action will be recorded in the audit trail.")) return;
    setAccessBusy(true); setAccessError(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedUser.id}/roles${method === "DELETE" ? `/${roleId}` : ""}`, {
        method, credentials: "include", headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(method === "POST" ? { role_id: roleId, reason: accessReason.trim() } : { reason: accessReason.trim() }),
      });
      const json = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Role change failed (HTTP ${res.status}).`);
      setAccessReason("");
      setSelectedRole("");
      const refreshed = await fetch(`/api/v1/admin/users/${selectedUser.id}/roles`, { credentials: "include", headers: { Accept: "application/json" } });
      const refreshedJson = await refreshed.json().catch(() => null) as { data?: { assignments?: RoleAssignment[] }; error?: { message?: string } } | null;
      if (!refreshed.ok) throw new Error(refreshedJson?.error?.message ?? "Role change succeeded, but the refreshed role history could not be loaded.");
      setAssignments(refreshedJson?.data?.assignments ?? []);
    } catch (cause) {
      setAccessError(cause instanceof Error ? cause.message : "Role change failed.");
    } finally { setAccessBusy(false); }
  }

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
                <th className="px-3 py-2 text-right font-medium text-muted-foreground">Access</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <React.Fragment key={u.id}>
                  <tr className="border-b last:border-0 hover:bg-muted/30">
                    <td className="px-3 py-2">{[u.first_name, u.last_name].filter(Boolean).join(" ") || "—"}</td>
                    <td className="px-3 py-2 text-xs">{u.email}</td>
                    <td className="px-3 py-2">{statusBadge(u.account_status)}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{fmtDate(u.created_at)}</td>
                    <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" onClick={() => void openAccess(u)}>{selectedUser?.id === u.id ? "Close" : "Manage roles"}</Button></td>
                  </tr>
                  {selectedUser?.id === u.id ? (
                    <tr className="border-b bg-muted/20">
                      <td colSpan={5} className="p-4">
                        <div className="space-y-4">
                          <div><p className="text-sm font-semibold">Role assignments · {u.email}</p><p className="mt-1 text-xs text-muted-foreground">Changes require a reason and are processed by the protected role-management API and database RPCs.</p></div>
                          {accessLoading ? <p className="text-sm text-muted-foreground">Loading role history…</p> : assignments.length ? (
                            <div className="space-y-2">
                              {assignments.map(a => <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-3">
                                <div><p className="text-sm font-medium">{a.role_display_name}</p><p className="text-xs text-muted-foreground">{a.role_name} · Assigned {fmtDate(a.assigned_at)}{a.expires_at ? ` · Expires ${fmtDate(a.expires_at)}` : ""}</p></div>
                                <div className="flex items-center gap-2"><Badge variant={a.status === "active" ? "default" : "secondary"}>{a.status}</Badge>
                                  {a.status === "active" && !["root_admin", "super_admin"].includes(a.role_name) ? <Button size="sm" variant="outline" disabled={accessBusy || !accessReason.trim()} onClick={() => void submitRoleChange("DELETE", a.role_id)}>Revoke</Button> : null}
                                </div>
                              </div>)}
                            </div>
                          ) : <p className="text-sm text-muted-foreground">No role assignment history was returned.</p>}
                          <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                            <select aria-label="Administrative role" value={selectedRole} onChange={e => setSelectedRole(e.target.value)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                              <option value="">Select assignable admin role</option>
                              {roleOptions.filter(r => r.is_administrative && r.is_assignable_via_api && !assignments.some(a => a.role_id === r.id && a.status === "active")).map(r => <option key={r.id} value={r.id}>{r.display_name}</option>)}
                            </select>
                            <Input value={accessReason} onChange={e => setAccessReason(e.target.value)} placeholder="Reason for assigning or revoking access" maxLength={1000} />
                            <Button size="sm" disabled={accessBusy || !selectedRole || !accessReason.trim()} onClick={() => void submitRoleChange("POST", selectedRole)}>{accessBusy ? "Saving…" : "Assign role"}</Button>
                          </div>
                          <p className="text-xs text-muted-foreground">Super Admin and Root Admin are restricted roles and cannot be assigned through this ordinary API flow. Root-level changes require the separate break-glass authorization path. Self-assignment, self-revocation and removal of the last root administrator are blocked server-side.</p>
                          {accessError ? <p role="alert" className="text-sm text-destructive">{accessError}</p> : null}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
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
