"use client";
import * as React from "react";
import { Loader2, AlertCircle, KeyRound } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface RoleItem {
  id: string; name: string; display_name: string; description: string;
  is_administrative: boolean; is_assignable_via_api: boolean;
  permission_count: number; active_user_count: number;
}

export default function AdminRolesPage() {
  const [roles, setRoles] = React.useState<RoleItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/roles", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: RoleItem[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setRoles(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Admin" title="Roles & permissions" description="Review delegated platform roles and their permissions. Super Admin handles routine platform governance; Root Admin is reserved for exceptional break-glass control." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       roles.length === 0 ? <EmptyState icon={<KeyRound className="h-5 w-5" aria-hidden />} title="No roles found" description="Role data will appear here." /> :
       <div className="space-y-3">
         {roles.map(r => (
           <Card key={r.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{r.display_name}</span>
                   {r.is_administrative && <Badge variant="secondary">Admin</Badge>}
                   {r.name === "super_admin" ? <Badge variant="outline">Platform governance</Badge> : null}
                   {r.name === "root_admin" ? <Badge variant="destructive">Break-glass</Badge> : null}
                   {!r.is_assignable_via_api && <Badge variant="outline">Restricted assignment</Badge>}
                 </div>
                 <p className="text-xs text-muted-foreground">{r.description}</p>
                 <p className="text-xs text-muted-foreground">{r.name}</p>
               </div>
               <div className="flex flex-col items-end gap-1 text-xs text-muted-foreground">
                 <span><span className="font-bold text-foreground">{r.permission_count}</span> permissions</span>
                 <span><span className="font-bold text-foreground">{r.active_user_count}</span> active users</span>
               </div>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
