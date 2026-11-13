"use client";
import * as React from "react";
import { Loader2, AlertCircle, Shield, Key, Smartphone, Monitor, LogOut, Bell } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { TwoFactorCard } from "@/components/shared/two-factor-card";
import { PageHeader } from "@/components/shared/page-components";
import { useNotificationPrefs } from "@/lib/hooks/use-notification-prefs";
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

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/me", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as MeResponse | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setMe(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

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

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Security" title="Account security" description="Manage your password, two-factor authentication, and session." />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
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

          {/* Notification preferences */}
          <NotificationPrefsCard />
        </>
      ) : null}
    </div>
  );
}

function NotificationPrefsCard() {
  const { prefs, loading, updatePref, savingKey } = useNotificationPrefs();

  if (loading) return null;

  const prefRows: Array<{ key: keyof typeof prefs; label: string; description: string; locked?: boolean }> = [
    { key: "email_enabled", label: "Email notifications", description: "Receive booking, payment, and verification updates by email" },
    { key: "sms_enabled", label: "SMS alerts", description: "Critical security alerts via SMS (requires phone verification)" },
    { key: "push_enabled", label: "Push notifications", description: "Real-time notifications in your browser" },
    { key: "urgent_alerts", label: "Urgent alerts", description: "Time-sensitive booking and payment deadline alerts" },
    { key: "daily_digest", label: "Daily digest", description: "A summary of your notifications once per day" },
  ];

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Bell className="h-4 w-4 text-primary" aria-hidden /> Notification preferences</CardTitle></CardHeader>
      <CardContent className="space-y-1">
        {prefRows.map((row) => (
          <div key={row.key} className="flex items-center justify-between py-3">
            <div className="pr-4">
              <p className="text-sm font-medium">{row.label}</p>
              <p className="text-xs text-muted-foreground">{row.description}</p>
            </div>
            <Switch
              checked={prefs[row.key] as boolean}
              onCheckedChange={(v) => updatePref(row.key, v === true)}
              disabled={savingKey === row.key}
              aria-label={row.label}
            />
          </div>
        ))}
        <Separator className="my-2" />
        <p className="pt-1 text-xs text-muted-foreground">Security-critical notifications (password changes, MFA, account suspension) are always sent regardless of preferences.</p>
      </CardContent>
    </Card>
  );
}
