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
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: updError } = await supabase.auth.updateUser({ password: newPassword });
      if (updError) throw new Error(updError.message);
      toast.success("Password updated", { description: "Use your new password next time you sign in." });
      setNewPassword(""); setConfirmPassword("");
    } catch (e) {
      toast.error("Could not update password", { description: e instanceof Error ? e.message : "Please try again." });
    } finally { setSavingPassword(false); }
  }

  async function handleSignOutEverywhere() {
    try {
      const { signOut } = await import("@/lib/supabase/auth-service");
      const res = await signOut();
      if (res.success) { toast.success("Signed out"); router.push("/login"); }
      else { toast.error("Could not sign out", { description: res.error }); }
    } catch { toast.error("Could not sign out"); }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Security" title="Account security" description="Manage your password, phone, two-factor authentication, and session." />
      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : me ? (
        <>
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

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Key className="h-4 w-4 text-primary" aria-hidden /> Password</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">Use a strong, unique password. Supabase Auth handles hashing and storage.</p>
              <div className="space-y-1.5"><Label htmlFor="newPassword">New password</Label><Input id="newPassword" type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 8 characters" disabled={savingPassword} autoComplete="new-password" /></div>
              <div className="space-y-1.5"><Label htmlFor="confirmPassword">Confirm new password</Label><Input id="confirmPassword" type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={savingPassword} autoComplete="new-password" /></div>
              <div className="flex justify-end"><Button onClick={handleChangePassword} disabled={savingPassword || !newPassword || !confirmPassword}>{savingPassword ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Key className="mr-2 h-4 w-4" aria-hidden />}Update password</Button></div>
            </CardContent>
          </Card>

          <TwoFactorCard />

          <PhoneVerificationCard verified={!!me.profile?.phone_verified_at} />

          <NotificationPrefsCard />

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Monitor className="h-4 w-4 text-primary" aria-hidden /> Session</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Your session is managed by Supabase Auth. The session refreshes automatically on each request.</p>
              <Separator />
              <div className="flex items-center justify-between">
                <div><p className="text-sm font-medium">Sign out</p><p className="text-xs text-muted-foreground">Ends your current session and clears auth cookies.</p></div>
                <Button variant="outline" size="sm" onClick={handleSignOutEverywhere}><LogOut className="mr-2 h-4 w-4" aria-hidden /> Sign out</Button>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <div><p className="text-sm font-medium">Revoke other sessions</p><p className="text-xs text-muted-foreground">Sign out of all other devices.</p></div>
                <Button variant="outline" size="sm" onClick={async () => { try { const { createClient } = await import("@/lib/supabase/client"); const supabase = createClient(); const { error } = await supabase.auth.signOut({ scope: "others" }); if (error) throw new Error(error.message); toast.success("Other sessions revoked"); } catch (e) { toast.error("Could not revoke sessions", { description: e instanceof Error ? e.message : "" }); } }}>Revoke</Button>
              </div>
            </CardContent>
          </Card>

          <AccountDeletionCard />
        </>
      ) : null}
    </div>
  );
}

function PhoneVerificationCard({ verified }: { verified: boolean }) {
  const [phone, setPhone] = React.useState("");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  async function sendOtp() {
    if (!phone.trim()) { toast.error("Enter your phone number"); return; }
    setLoading(true);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({ phone: phone.trim(), options: { shouldCreateUser: false } });
      if (error) throw error;
      setSent(true);
      toast.success("Verification code sent");
    } catch (e) { toast.error("Could not send code", { description: e instanceof Error ? e.message : "" }); }
    setLoading(false);
  }

  async function verifyOtp() {
    if (!code.trim()) { toast.error("Enter the code"); return; }
    setLoading(true);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error } = await supabase.auth.verifyOtp({ phone: phone.trim(), token: code.trim(), type: "sms" });
      if (error) throw error;
      toast.success("Phone verified!");
      setSent(false); setPhone(""); setCode("");
    } catch (e) { toast.error("Verification failed", { description: e instanceof Error ? e.message : "" }); }
    setLoading(false);
  }

  if (verified) return null;

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Smartphone className="h-4 w-4 text-primary" aria-hidden /> Phone verification</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground">Verify your phone for SMS notifications and account recovery.</p>
        {!sent ? (
          <div className="flex gap-2"><Input placeholder="+234 803..." value={phone} onChange={e => setPhone(e.target.value)} disabled={loading} /><Button size="sm" onClick={sendOtp} disabled={loading}>Send code</Button></div>
        ) : (
          <div className="space-y-2"><Input placeholder="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} disabled={loading} inputMode="numeric" /><div className="flex gap-2"><Button size="sm" onClick={verifyOtp} disabled={loading || code.length !== 6}>Verify</Button><Button size="sm" variant="ghost" onClick={() => setSent(false)}>Cancel</Button></div></div>
        )}
      </CardContent>
    </Card>
  );
}

function NotificationPrefsCard() {
  const { prefs, loading, updatePref, savingKey } = useNotificationPrefs();
  if (loading) return null;
  const rows: Array<{ key: keyof typeof prefs; label: string; desc: string }> = [
    { key: "email_enabled", label: "Email notifications", desc: "Booking, payment, and verification updates" },
    { key: "sms_enabled", label: "SMS alerts", desc: "Critical security alerts (requires phone verification)" },
    { key: "push_enabled", label: "Push notifications", desc: "Real-time browser notifications" },
    { key: "urgent_alerts", label: "Urgent alerts", desc: "Time-sensitive booking deadlines" },
    { key: "daily_digest", label: "Daily digest", desc: "Summary of notifications once per day" },
  ];
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Bell className="h-4 w-4 text-primary" aria-hidden /> Notification preferences</CardTitle></CardHeader>
      <CardContent className="space-y-1">
        {rows.map(r => (
          <div key={r.key} className="flex items-center justify-between py-3">
            <div className="pr-4"><p className="text-sm font-medium">{r.label}</p><p className="text-xs text-muted-foreground">{r.desc}</p></div>
            <Switch checked={prefs[r.key] as boolean} onCheckedChange={v => updatePref(r.key, v === true)} disabled={savingKey === r.key} aria-label={r.label} />
          </div>
        ))}
        <Separator className="my-2" />
        <p className="pt-1 text-xs text-muted-foreground">Security notifications (password changes, MFA) are always sent.</p>
      </CardContent>
    </Card>
  );
}

function AccountDeletionCard() {
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState<{ id: string; scheduled_deletion_at: string; status: string } | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [showForm, setShowForm] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/v1/student/account/deletion-request", { credentials: "include" }).then(r => r.json()).then(d => { if (d.data) setPending(d.data); }).catch(() => {});
  }, []);

  async function requestDeletion() {
    if (reason.trim().length < 10) { toast.error("Please provide a reason (min 10 characters)"); return; }
    setLoading(true);
    try {
      const res = await fetch("/api/v1/student/account/deletion-request", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: reason.trim() }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed");
      setPending(json.data); setShowForm(false);
      toast.success("Deletion requested", { description: `Scheduled for ${new Date(json.data.scheduled_deletion_at).toLocaleDateString()}` });
    } catch (e) { toast.error("Could not submit", { description: e instanceof Error ? e.message : "" }); }
    setLoading(false);
  }

  async function cancelDeletion() {
    setLoading(true);
    try { const res = await fetch("/api/v1/student/account/deletion-request", { method: "DELETE", credentials: "include" }); if (!res.ok) throw new Error("Failed"); setPending(null); toast.success("Deletion cancelled"); } catch { toast.error("Could not cancel"); }
    setLoading(false);
  }

  return (
    <Card className="border-destructive/20">
      <CardHeader><CardTitle className="flex items-center gap-2 text-base text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> Account deletion</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {pending ? (
          <div className="space-y-2">
            <p className="text-amber-600">Deletion scheduled for <strong>{new Date(pending.scheduled_deletion_at).toLocaleDateString()}</strong>.</p>
            <Button variant="outline" size="sm" onClick={cancelDeletion} disabled={loading}>Cancel deletion</Button>
          </div>
        ) : showForm ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Permanent deletion. Bookings and payment records retained per legal requirements. Cannot be undone after the scheduled date.</p>
            <Label htmlFor="del-reason">Reason</Label>
            <Input id="del-reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="I no longer need..." disabled={loading} />
            <div className="flex gap-2"><Button variant="destructive" size="sm" onClick={requestDeletion} disabled={loading || reason.trim().length < 10}>Submit</Button><Button variant="ghost" size="sm" onClick={() => setShowForm(false)}>Cancel</Button></div>
          </div>
        ) : (
          <div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">Permanently delete your account.</p><Button variant="outline" size="sm" className="text-destructive" onClick={() => setShowForm(true)}>Request</Button></div>
        )}
      </CardContent>
    </Card>
  );
}
