"use client";

import * as React from "react";
import { ShieldCheck, UserPlus, UserMinus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { useAuth } from "@/lib/auth/auth-context";
import { useRouter } from "next/navigation";

type RootHolder = {
  assignment_id: string;
  user_id: string;
  email: string | null;
  account_status: string;
  assigned_at: string;
  expires_at: string | null;
};

export default function RootGovernancePage() {
  const { session, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const [holders, setHolders] = React.useState<RootHolder[]>([]);
  const [email, setEmail] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [revokeReason, setRevokeReason] = React.useState("");
  const [revokeTarget, setRevokeTarget] = React.useState<RootHolder | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/admin/root-governance", { credentials: "include", cache: "no-store" });
      const json = await response.json();
      if (!response.ok || !json?.data?.root_admins) throw new Error(json?.error?.message ?? "Could not load root-admin assignments.");
      setHolders(json.data.root_admins);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load root governance.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!authLoading && session?.role !== "root_admin") router.replace("/admin");
  }, [authLoading, session?.role, router]);

  React.useEffect(() => {
    if (!authLoading && session?.role === "root_admin") void load();
  }, [authLoading, session?.role, load]);

  if (authLoading) return <div className="mx-auto max-w-5xl p-6 text-sm text-muted-foreground">Verifying privileged session…</div>;
  if (session?.role !== "root_admin") return null;

  const assign = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setError(null); setNotice(null);
    try {
      const response = await fetch("/api/v1/admin/root-governance", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), reason }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json?.error?.message ?? "Root-admin assignment failed.");
      setEmail(""); setReason(""); setNotice("Root-admin access assigned and audited.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Root-admin assignment failed.");
    } finally { setSaving(false); }
  };

  const revoke = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!revokeTarget) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const response = await fetch("/api/v1/admin/root-governance", {
        method: "DELETE", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: revokeTarget.user_id, reason: revokeReason }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json?.error?.message ?? "Root-admin revocation failed.");
      setRevokeTarget(null); setRevokeReason(""); setNotice("Root-admin access revoked; assignment history retained.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Root-admin revocation failed.");
    } finally { setSaving(false); }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <WorkspaceHero eyebrow="Restricted break-glass access" title="Root governance" description="Manage only root-admin assignments. This workspace does not expose the user directory or general role catalogue." note="MFA, mandatory reasons, server-side role checks, immutable audit events and last-root protection remain enforced." onRefresh={() => void load()} refreshing={loading} />
      {error ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
      {notice ? <Alert><AlertDescription>{notice}</AlertDescription></Alert> : null}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Assign root-admin access</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={assign} className="grid gap-3">
            <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Exact account email" required maxLength={254} />
            <Textarea value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for break-glass root access" required maxLength={1000} />
            <div><Button type="submit" disabled={saving || !email.trim() || !reason.trim()}><ShieldCheck className="mr-2 h-4 w-4" />Assign root access</Button></div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Active root administrators ({holders.length})</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {loading ? <p className="text-sm text-muted-foreground">Loading root assignments…</p> : holders.length === 0 ? <p className="text-sm text-muted-foreground">No active root-admin assignments were returned.</p> : holders.map(holder => (
            <div key={holder.assignment_id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="break-all font-medium">{holder.email ?? "Email unavailable"}</p>
                <p className="mt-1 text-xs text-muted-foreground">Account: {holder.account_status} · Assigned {new Date(holder.assigned_at).toLocaleString()}</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => { setRevokeTarget(holder); setRevokeReason(""); }}>
                <UserMinus className="mr-2 h-4 w-4" />Revoke
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {revokeTarget ? <Card className="border-destructive/30">
        <CardHeader><CardTitle>Confirm revocation</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={revoke} className="grid gap-3">
            <p className="text-sm">Revoke root-admin access for <strong>{revokeTarget.email ?? revokeTarget.user_id}</strong>?</p>
            <Textarea value={revokeReason} onChange={e => setRevokeReason(e.target.value)} placeholder="Mandatory reason for revocation" required maxLength={1000} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="destructive" disabled={saving || !revokeReason.trim()}>Confirm revocation</Button>
              <Button type="button" variant="outline" onClick={() => setRevokeTarget(null)} disabled={saving}>Cancel</Button>
            </div>
          </form>
        </CardContent>
      </Card> : null}
    </div>
  );
}
