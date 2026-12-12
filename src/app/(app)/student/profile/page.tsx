"use client";
import * as React from "react";
import { Loader2, AlertCircle, Save, Camera, X, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface ProfileData {
  id?: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  account_status: string;
}
interface StudentData {
  university_id: string | null;
  matric_number: string | null;
  department: string | null;
  faculty: string | null;
  level: string | null;
  verification_status: string;
  verified_at: string | null;
}
interface ProfileResponse {
  profile?: ProfileData;
  student_profile?: StudentData | null;
}
interface University { id: string; name: string; short_name: string | null }

const LEVELS = ["100", "200", "300", "400", "500", "600", "Postgraduate", "Graduate"];

export default function StudentProfilePage() {
  const [profile, setProfile] = React.useState<ProfileData | null>(null);
  const [student, setStudent] = React.useState<StudentData | null>(null);
  const [universities, setUniversities] = React.useState<University[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  // Form fields
  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);
  const [universityId, setUniversityId] = React.useState<string>("__none__");
  const [matricNumber, setMatricNumber] = React.useState("");
  const [faculty, setFaculty] = React.useState("");
  const [department, setDepartment] = React.useState("");
  const [level, setLevel] = React.useState<string>("__none__");

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [profRes, unisRes] = await Promise.all([
          fetch("/api/v1/student/profile", { credentials: "include", headers: { Accept: "application/json" } }),
          fetch("/api/public/universities", { credentials: "include", headers: { Accept: "application/json" } }),
        ]);
        const profJson = (await profRes.json().catch(() => null)) as { data?: ProfileResponse; error?: { message?: string } } | null;
        if (!active) return;
        if (!profRes.ok) {
          setError(profJson?.error?.message ?? `HTTP ${profRes.status}`);
        } else if (profJson?.data) {
          const p = profJson.data.profile;
          const s = profJson.data.student_profile;
          if (p) {
            setProfile(p);
            setFirstName(p.first_name ?? "");
            setLastName(p.last_name ?? "");
            setPhone(p.phone ?? "");
            setAvatarUrl(p.avatar_url ?? null);
            if (p.avatar_url) {
              window.dispatchEvent(new CustomEvent("netlodge:avatar-updated", { detail: { avatarUrl: p.avatar_url } }));
            }
          }
          if (s) {
            setStudent(s);
            setUniversityId(s.university_id ?? "__none__");
            setMatricNumber(s.matric_number ?? "");
            setFaculty(s.faculty ?? "");
            setDepartment(s.department ?? "");
            setLevel(s.level ?? "__none__");
          }
        }
        if (unisRes.ok) {
          const unisJson = (await unisRes.json().catch(() => null)) as { data?: University[] } | null;
          if (unisJson?.data) setUniversities(unisJson.data);
        }
      } catch { if (active) setError("Network error"); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [reloadKey]);

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Client-side validation (server also validates)
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Unsupported file type", { description: "Accepted: JPEG, PNG, WebP." });
      e.target.value = "";
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("File too large", { description: "Maximum size is 2 MB for profile photos." });
      e.target.value = "";
      return;
    }
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/v1/student/avatar", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as { data?: { avatar_url: string }; error?: { message?: string } } | null;
      if (!res.ok) {
        throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
      }
      if (json?.data?.avatar_url) {
        setAvatarUrl(json.data.avatar_url);
        setProfile((p) => p ? { ...p, avatar_url: json.data!.avatar_url } : p);
        window.dispatchEvent(new CustomEvent("netlodge:avatar-updated", { detail: { avatarUrl: json.data.avatar_url } }));
        toast.success("Profile photo updated");
      }
    } catch (e) {
      toast.error("Upload failed", { description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  }

  const hasChanges = !!profile && (
    firstName !== profile.first_name || lastName !== profile.last_name ||
    phone !== (profile.phone ?? "") || avatarUrl !== profile.avatar_url ||
    universityId !== (student?.university_id ?? "__none__") ||
    matricNumber !== (student?.matric_number ?? "") ||
    faculty !== (student?.faculty ?? "") || department !== (student?.department ?? "") ||
    level !== (student?.level ?? "__none__")
  );

  function discardChanges() {
    if (!profile) return;
    setFirstName(profile.first_name ?? "");
    setLastName(profile.last_name ?? "");
    setPhone(profile.phone ?? "");
    setAvatarUrl(profile.avatar_url ?? null);
    setUniversityId(student?.university_id ?? "__none__");
    setMatricNumber(student?.matric_number ?? "");
    setFaculty(student?.faculty ?? "");
    setDepartment(student?.department ?? "");
    setLevel(student?.level ?? "__none__");
  }

  async function save() {
    setSaving(true);
    try {
      // Build the PATCH body — only fields the user can edit.
      const body: Record<string, unknown> = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
      };
      body.phone = phone.trim() || null;
      // Student-profile fields
      body.matric_number = matricNumber.trim() || null;
      body.faculty = faculty.trim() || null;
      body.department = department.trim() || null;
      body.level = level === "__none__" ? null : level;
      body.university_id = universityId === "__none__" ? null : universityId;

      const res = await fetch("/api/v1/student/profile", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast.success("Profile updated");
        setProfile((current) => current ? {
          ...current,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          phone: phone.trim() || null,
        } : current);
        // Keep the profile form and workspace header in sync without a page reload.
        setStudent((s) => s ? {
          ...s,
          university_id: universityId === "__none__" ? null : universityId,
          matric_number: matricNumber.trim() || null,
          faculty: faculty.trim() || null,
          department: department.trim() || null,
          level: level === "__none__" ? null : level,
        } : s);
      } else {
        const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
        toast.error("Update failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setSaving(false);
  }

  if (loading && !profile) return <WorkspaceLoadingScreen fullPage={false} message="Loading your profile" />;

  const initials = `${(firstName || "?")[0] ?? "?"}${(lastName || "?")[0] ?? "?"}`.toUpperCase();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Profile" title="Your profile" description="Manage your account information and academic details." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
      {error && !profile ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : profile ? (
        <>
          {error ? <Card className="border-destructive/20"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role="alert"><span>{`Showing your last successful profile data. ${error}`}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Retry</Button></CardContent></Card> : null}
          {/* Account summary + avatar */}
          <Card>
            <CardContent className="p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="relative">
                  <Avatar className="h-20 w-20 border-2 border-border">
                    {avatarUrl ? <AvatarImage src={avatarUrl} alt="Your profile photo" /> : null}
                    <AvatarFallback className="bg-muted text-lg font-semibold">{initials}</AvatarFallback>
                  </Avatar>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingAvatar}
                    aria-label="Change profile photo"
                    className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background shadow-sm hover:bg-muted disabled:opacity-50"
                  >
                    {uploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Camera className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleAvatarChange}
                    disabled={uploadingAvatar}
                  />
                </div>
                <div className="flex-1 space-y-1">
                  <p className="text-base font-medium">{firstName} {lastName}</p>
                  <p className="text-sm text-muted-foreground">{profile.email}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Badge variant={profile.account_status === "active" ? "default" : "secondary"}>{profile.account_status.replace(/_/g, " ")}</Badge>
                    {student?.verification_status && student.verification_status !== "not_submitted" ? (
                      <Badge variant={student.verification_status === "approved" ? "default" : "secondary"}>KYC: {student.verification_status.replace(/_/g, " ")}</Badge>
                    ) : <Badge variant="outline">Verification: not started</Badge>}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Personal information */}
          <Card>
            <CardContent className="space-y-4 p-6">
              <p className="text-sm font-semibold">Personal information</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="firstName">First name</Label>
                  <Input id="firstName" value={firstName} onChange={e => setFirstName(e.target.value)} disabled={saving} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lastName">Last name</Label>
                  <Input id="lastName" value={lastName} onChange={e => setLastName(e.target.value)} disabled={saving} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" value={profile.email} readOnly disabled className="bg-muted/50" />
                <p className="text-xs text-muted-foreground">Email is managed by Supabase Auth and cannot be changed here.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone (optional)</Label>
                <Input id="phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+234..." disabled={saving} />
              </div>
            </CardContent>
          </Card>

          {/* Academic information */}
          <Card>
            <CardContent className="space-y-4 p-6">
              <p className="text-sm font-semibold">Academic information</p>
              <p className="text-xs text-muted-foreground">Add the academic details that apply to you. Verification may request separate supporting documents.</p>
              <div className="space-y-1.5">
                <Label htmlFor="university">University / Institution</Label>
                <Select value={universityId} onValueChange={setUniversityId} disabled={saving || universities.length === 0}>
                  <SelectTrigger id="university"><SelectValue placeholder="Select your institution" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">— Not listed / prefer not to say —</SelectItem>
                    {universities.map(u => (
                      <SelectItem key={u.id} value={u.id}>{u.name}{u.short_name ? ` (${u.short_name})` : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {universities.length === 0 && (
                  <p className="text-xs text-muted-foreground">No institutions available. Contact support if yours is missing.</p>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="faculty">Faculty</Label>
                  <Input id="faculty" value={faculty} onChange={e => setFaculty(e.target.value)} placeholder="e.g. Science" disabled={saving} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="department">Department</Label>
                  <Input id="department" value={department} onChange={e => setDepartment(e.target.value)} placeholder="e.g. Computer Science" disabled={saving} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="level">Level</Label>
                  <Select value={level} onValueChange={setLevel} disabled={saving}>
                    <SelectTrigger id="level"><SelectValue placeholder="Select level" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">— Not set —</SelectItem>
                      {LEVELS.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="matric">Matric / Student ID (optional)</Label>
                  <Input id="matric" value={matricNumber} onChange={e => setMatricNumber(e.target.value)} placeholder="e.g. CSC/2020/001" disabled={saving} />
                  <p className="text-xs text-muted-foreground">Never displayed publicly.</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={discardChanges} disabled={saving || !hasChanges}>Discard</Button>
            <Button onClick={save} disabled={saving || !hasChanges || !firstName.trim() || !lastName.trim()}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Save changes
            </Button>
          </div>
        </>
      ) : (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-muted-foreground">Your profile details are not available yet. Try loading them again.</p>
          <Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button>
        </CardContent></Card>
      )}
    </div>
  );
}
