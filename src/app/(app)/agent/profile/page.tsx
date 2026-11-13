"use client";
import * as React from "react";
import { Loader2, AlertCircle, Save, BadgeCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Profile {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  account_status: string;
  professional_title: string | null;
  agency_name: string | null;
  verification_status: string;
  verified_at: string | null;
}

function verificationBadge(s: string) {
  if (s === "approved") return <Badge variant="default" className="gap-1"><BadgeCheck className="h-3 w-3" aria-hidden /> Verified</Badge>;
  if (s === "rejected") return <Badge variant="destructive">{s}</Badge>;
  if (s === "pending" || s === "under_review") return <Badge variant="secondary">{s.replace(/_/g, " ")}</Badge>;
  return <Badge variant="outline">{s.replace(/_/g, " ")}</Badge>;
}

export default function AgentProfilePage() {
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [professionalTitle, setProfessionalTitle] = React.useState("");
  const [agencyName, setAgencyName] = React.useState("");

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/agent/profile", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Profile; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else if (json?.data) {
          const d = json.data;
          setProfile(d);
          setFirstName(d.first_name ?? "");
          setLastName(d.last_name ?? "");
          setPhone(d.phone ?? "");
          setProfessionalTitle(d.professional_title ?? "");
          setAgencyName(d.agency_name ?? "");
        }
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/agent/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: firstName || undefined,
          last_name: lastName || undefined,
          phone: phone || undefined,
          professional_title: professionalTitle || undefined,
          agency_name: agencyName || undefined,
        }),
      });
      if (res.ok) toast.success("Profile updated");
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Update failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setSaving(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Profile" title="Agent profile" description="Manage your account and professional information." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> : profile ? (
        <>
          <Card><CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={profile.account_status === "active" ? "default" : "destructive"}>{profile.account_status}</Badge>
              {verificationBadge(profile.verification_status)}
            </div>
            {profile.email && <p className="text-sm text-muted-foreground">{profile.email}</p>}
            {profile.verified_at && <p className="text-xs text-muted-foreground">Verified on {new Date(profile.verified_at).toLocaleDateString()}</p>}
          </CardContent></Card>
          <Card><CardContent className="space-y-4 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="firstName">First name</Label><Input id="firstName" value={firstName} onChange={e => setFirstName(e.target.value)} disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="lastName">Last name</Label><Input id="lastName" value={lastName} onChange={e => setLastName(e.target.value)} disabled={saving} /></div>
            </div>
            <div className="space-y-1.5"><Label htmlFor="phone">Phone (optional)</Label><Input id="phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+234..." disabled={saving} /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="professionalTitle">Professional title</Label><Input id="professionalTitle" value={professionalTitle} onChange={e => setProfessionalTitle(e.target.value)} placeholder="e.g. Real Estate Agent" disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="agencyName">Agency name</Label><Input id="agencyName" value={agencyName} onChange={e => setAgencyName(e.target.value)} placeholder="e.g. Akoka Properties Ltd" disabled={saving} /></div>
            </div>
            <div className="flex justify-end"><Button onClick={save} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}Save changes</Button></div>
          </CardContent></Card>
        </>
      ) : null}
    </div>
  );
}
