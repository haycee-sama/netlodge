"use client";
import * as React from "react";
import { Loader2, AlertCircle, Shield, Key, Smartphone, Monitor, LogOut } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { TwoFactorCard } from "@/components/shared/two-factor-card";
import { PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

interface MeResponse {
  data?: {
    id: string;
    profile?: {
      email?: string;
      account_status?: string;
      email_verified_at?: string | null;
      phone_verified_at?: string | null;
      created_at?: string;
    };
  };
  error?: { message?: string };
}

export default function StudentSecurityPage() {
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse["data"] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Password form
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [savingPassword, setSavingPassword] = React.useState(false);
  const [deletionRequest, setDeletionRequest] = React.useState<{ id: string; status: string; requested_at: string; scheduled_deletion_at: string | null } | null>(null);
  const [deletionReason, setDeletionReason] = React.useState("");
  const [deletionConfirmed, setDeletionConfirmed] = React.useState(false);
  const [deletionLoading, setDeletionLoading] = React.useState(false);
  const [deletionLoaded, setDeletionLoaded] = React.useState(false);
  const [deletionError, setDeletionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/me", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as MeResponse | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else if (json?.data) setMe(json.data);
        else setError("Account security details are unavailable. Please try again.");
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);


  React.useEffect(() => {
    let active = true;
    fetch("/api/v1/student/account/deletion-request", { credentials: "include", cache: "no-store" })
      .then(async response => {
        const json = await response.json().catch(() => null);
        if (!response.ok) throw new Error(json?.error?.message ?? "Could not load deletion request");
        if (active) setDeletionRequest(json?.data ?? null);
      })
      .catch(error => { if (active) setDeletionError(error instanceof Error ? error.message : "Could not load deletion request"); })
      .finally(() => { if (active) setDeletionLoaded(true); });
    return () => { active = false; };
  }, []);

  async function submitDeletionRequest() {
    if (!deletionConfirmed || deletionReason.trim().length < 10) return;
    setDeletionLoading(true);
    try {
      const response = await fetch("/api/v1/student/account/deletion-request", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ reason: deletionReason.trim() }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.data) throw new Error(json?.error?.message ?? "Could not submit deletion request");
      setDeletionRequest({ id: json.data.request_id, status: json.data.status, requested_at: json.data.requested_at, scheduled_deletion_at: json.data.scheduled_deletion_at });
      setDeletionReason("");
      setDeletionConfirmed(false);
      toast.success("Deletion request submitted", { description: "Your request requires review. Your account has not been deleted." });
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not submit deletion request"); }
    finally { setDeletionLoading(false); }
  }

  async function cancelDeletionRequest() {
    setDeletionLoading(true);
    try {
      const response = await fetch("/api/v1/student/account/deletion-request", { method: "DELETE", credentials: "include" });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not cancel request");
      setDeletionRequest(null);
      toast.success("Deletion request cancelled");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not cancel request"); }
    finally { setDeletionLoading(false); }
  }

  async function handleChangePassword() {
    if (newPassword.length < 8) { toast.error("Password too short", { description: "Must be at least 8 characters." }); return; }
    if (newPassword !== confirmPassword) { toast.error("Passwords do not match"); return; }
    setSavingPassword(true);
    try {
      // Use Supabase Auth's updateUser — this respects the current session
      // and uses Supabase's secure password hashing.
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: updError } = await supabase.auth.updateUser({ password: newPassword });
      if (updError) throw new Error(updError.message);
      toast.success("Password updated", { description: "Use your new password next time you sign in." });
      setNewPassword("");
      setConfirmPassword("");
    } catch (e) {
      toast.error("Could not update password", { description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSignOutEverywhere() {
    try {
      const { signOut } = await import("@/lib/supabase/auth-service");
      const res = await signOut();
      if (res.success) {
        toast.success("Signed out");
        router.push("/login");
      } else {
        toast.error("Could not sign out", { description: res.error });
      }
    } catch (e) {
      toast.error("Could not sign out");
    }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading account security" />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Security" title="Account security" description="Manage your password, two-factor authentication, and session." />

      {error ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => window.location.reload()}>Try again</Button></CardContent></Card>
      ) : me ? (
        <>
          {/* Account status */}
          <Card>
            <CardContent className="p-6 space-y-2">
              <div className="flex items-center gap-2"><Shield className="h-4 w-4 text-primary" aria-hidden /><p className="text-sm font-semibold">Account status</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={me.profile?.account_status === "active" ? "default" : "secondary"}>{me.profile?.account_status?.replace(/_/g, " ") ?? "unknown"}</Badge>
                {me.profile?.email_verified_at && <Badge variant="outline">Email verified</Badge>}
                {me.profile?.phone_verified_at && <Badge variant="outline">Phone verified</Badge>}
              </div>
              <p className="text-xs text-muted-foreground">Member since {me.profile?.created_at ? new Date(me.profile.created_at).toLocaleDateString() : "—"}</p>
            </CardContent>
          </Card>

          {/* Password change */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Key className="h-4 w-4 text-primary" aria-hidden /> Password</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">Use a strong, unique password. Supabase Auth handles hashing and storage — your password is never stored in plaintext or logged.</p>
              <div className="space-y-1.5">
                <Label htmlFor="newPassword">New password</Label>
                <Input id="newPassword" type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 8 characters" disabled={savingPassword} autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input id="confirmPassword" type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={savingPassword} autoComplete="new-password" />
              </div>
              <div className="flex justify-end">
                <Button onClick={handleChangePassword} disabled={savingPassword || !newPassword || !confirmPassword}>
                  {savingPassword ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Key className="mr-2 h-4 w-4" aria-hidden />}
                  Update password
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* MFA */}
          <TwoFactorCard />

          {/* Session info */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Monitor className="h-4 w-4 text-primary" aria-hidden /> Session</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Your session is managed by Supabase Auth. The session refreshes automatically on each request. To end your session on this device, sign out below.</p>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Sign out</p>
                  <p className="text-xs text-muted-foreground">Ends your current session and clears auth cookies on this device.</p>
                </div>
                <Button variant="outline" size="sm" onClick={handleSignOutEverywhere}>
                  <LogOut className="mr-2 h-4 w-4" aria-hidden /> Sign out
                </Button>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Revoke other sessions</p>
                  <p className="text-xs text-muted-foreground">Sign out of all other devices where your account is signed in.</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      const { createClient } = await import("@/lib/supabase/client");
                      const supabase = createClient();
                      const { error } = await supabase.auth.signOut({ scope: "others" });
                      if (error) throw new Error(error.message);
                      toast.success("Other sessions revoked");
                    } catch (e) {
                      toast.error("Could not revoke sessions", { description: e instanceof Error ? e.message : "Please try again." });
                    }
                  }}
                >
                  Revoke
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-destructive/30">
            <CardHeader><CardTitle className="text-base text-destructive">Account deletion</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">You can request account deletion. The request is reviewed before anything is scheduled; submitting it does not immediately delete your account.</p>
              {!deletionLoaded ? <p className="text-sm text-muted-foreground">Checking request status…</p> : deletionError ? (
                <div className="space-y-2 rounded-lg border border-destructive/20 p-3"><p className="text-sm text-destructive">{deletionError}</p><Button size="sm" variant="outline" onClick={() => window.location.reload()}>Try again</Button></div>
              ) : deletionRequest ? (
                <div className="space-y-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">Request status</span><Badge variant="secondary">{(deletionRequest.status || "status unavailable").replace(/_/g, " ")}</Badge></div>
                  <p className="text-xs text-muted-foreground">Submitted {deletionRequest.requested_at && Number.isFinite(Date.parse(deletionRequest.requested_at)) ? new Date(deletionRequest.requested_at).toLocaleString() : "Date unavailable"}{deletionRequest.scheduled_deletion_at ? " · Scheduled " + (Number.isFinite(Date.parse(deletionRequest.scheduled_deletion_at)) ? new Date(deletionRequest.scheduled_deletion_at).toLocaleDateString() : "date unavailable") : ""}</p>
                  {deletionRequest.status === "pending" && <Button variant="outline" size="sm" onClick={cancelDeletionRequest} disabled={deletionLoading}>{deletionLoading ? "Please wait…" : "Cancel request"}</Button>}
                </div>
              ) : (
                <>
                  <div className="space-y-1.5"><Label htmlFor="deletion-reason">Why do you want to delete your account?</Label><Textarea id="deletion-reason" value={deletionReason} onChange={event => setDeletionReason(event.target.value)} maxLength={1000} rows={3} placeholder="Tell us briefly (at least 10 characters)." disabled={deletionLoading} /></div>
                  <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={deletionConfirmed} onChange={event => setDeletionConfirmed(event.target.checked)} className="mt-1 accent-primary" /><span>I understand this submits a deletion request for review and does not delete my account immediately.</span></label>
                  <Button variant="destructive" onClick={submitDeletionRequest} disabled={deletionLoading || !deletionConfirmed || deletionReason.trim().length < 10}>{deletionLoading ? "Submitting…" : "Request account deletion"}</Button>
                </>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
