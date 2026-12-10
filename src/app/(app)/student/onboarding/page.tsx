"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, CheckCircle2, ChevronRight, ChevronLeft, GraduationCap, Building2, Camera, Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface ProfileData {
  first_name: string; last_name: string; email: string; phone: string | null; avatar_url: string | null; account_status: string;
}
interface StudentData {
  university_id: string | null; matric_number: string | null; department: string | null; faculty: string | null; level: string | null;
}
interface University { id: string; name: string; short_name: string | null }

const LEVELS = ["100", "200", "300", "400", "500", "600", "Postgraduate", "Graduate"];
const STEPS = ["welcome", "personal", "academic", "photo", "review"] as const;
type Step = typeof STEPS[number];

export default function StudentOnboardingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect") || "/student";

  const [profile, setProfile] = React.useState<ProfileData | null>(null);
  const [student, setStudent] = React.useState<StudentData | null>(null);
  const [universities, setUniversities] = React.useState<University[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [loadKey, setLoadKey] = React.useState(0);
  const [saving, setSaving] = React.useState(false);

  // Determine starting step from existing data completeness
  const [step, setStep] = React.useState<Step>("welcome");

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
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const [profRes, unisRes] = await Promise.all([
          fetch("/api/v1/student/profile", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
          fetch("/api/public/universities", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
        ]);
        const [profJson, unisJson] = await Promise.all([
          profRes.json().catch(() => null) as Promise<{ data?: { profile?: ProfileData; student_profile?: StudentData | null }; error?: { message?: string } } | null>,
          unisRes.json().catch(() => null) as Promise<{ data?: University[]; error?: { message?: string } } | null>,
        ]);
        if (!profRes.ok || !profJson?.data?.profile) {
          throw new Error(profJson?.error?.message ?? "Could not load your student profile");
        }
        if (!unisRes.ok || !Array.isArray(unisJson?.data)) {
          throw new Error(unisJson?.error?.message ?? "Institution list is temporarily unavailable");
        }
        if (!active) return;
        const p = profJson.data.profile;
        const s = profJson.data.student_profile ?? null;
        setProfile(p);
        setStudent(s);
        setUniversities(unisJson.data);
        setFirstName(p.first_name ?? "");
        setLastName(p.last_name ?? "");
        setPhone(p.phone ?? "");
        setAvatarUrl(p.avatar_url ?? null);
        if (s) {
          setUniversityId(s.university_id ?? "__none__");
          setMatricNumber(s.matric_number ?? "");
          setFaculty(s.faculty ?? "");
          setDepartment(s.department ?? "");
          setLevel(s.level ?? "__none__");
        }
        if (!p.first_name || !p.last_name) setStep("personal");
        else if (!s?.university_id) setStep("academic");
        else if (!p.avatar_url) setStep("photo");
        else setStep("review");
      } catch (cause) {
        if (active) setLoadError(cause instanceof Error ? cause.message : "Could not load onboarding information");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [loadKey]);

  async function saveProgress(body: Record<string, unknown>): Promise<boolean> {
    setSaving(true);
    try {
      const res = await fetch("/api/v1/student/profile", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
        toast.error("Save failed", { description: j?.error?.message });
        return false;
      }
      return true;
    } catch {
      toast.error("Network error");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) { toast.error("Unsupported file type", { description: "Accepted: JPEG, PNG, WebP." }); e.target.value = ""; return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("File too large", { description: "Maximum size is 5 MB." }); e.target.value = ""; return; }
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/v1/student/avatar", { method: "POST", credentials: "include", body: formData });
      const json = (await res.json().catch(() => null)) as { data?: { avatar_url: string }; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
      if (json?.data?.avatar_url) { setAvatarUrl(json.data.avatar_url); toast.success("Photo uploaded"); }
    } catch (e) {
      toast.error("Upload failed", { description: e instanceof Error ? e.message : "Please try again." });
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  }

  function stepIndex() { return STEPS.indexOf(step); }
  function nextStep() { const i = stepIndex(); if (i < STEPS.length - 1) setStep(STEPS[i + 1]); }
  function prevStep() { const i = stepIndex(); if (i > 0) setStep(STEPS[i - 1]); }

  async function handlePersonalNext() {
    if (!firstName.trim() || !lastName.trim()) { toast.error("First name and last name are required"); return; }
    const body: Record<string, unknown> = { first_name: firstName.trim(), last_name: lastName.trim() };
    if (phone.trim()) body.phone = phone.trim();
    if (await saveProgress(body)) nextStep();
  }
  async function handleAcademicNext() {
    if (universityId === "__none__") { toast.error("Please select your institution"); return; }
    const body: Record<string, unknown> = {
      university_id: universityId,
      faculty: faculty.trim() || undefined,
      department: department.trim() || undefined,
      level: level !== "__none__" ? level : undefined,
      matric_number: matricNumber.trim() || undefined,
    };
    if (await saveProgress(body)) nextStep();
  }
  function handlePhotoNext() {
    // Avatar is optional — allow skipping
    nextStep();
  }
  async function handleFinish() {
    // No additional save — all steps already persisted
    toast.success("Onboarding complete", { description: "Welcome to NetLodge." });
    router.push(redirect);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const initials = `${(firstName || "?")[0] ?? "?"}${(lastName || "?")[0] ?? "?"}`.toUpperCase();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Onboarding" title="Welcome to NetLodge" description="Let's set up your student profile. This takes about 2 minutes." />

      {loadError && (
        <Card><CardContent className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center">
          <p role="alert" className="flex-1 text-sm text-destructive"><AlertCircle className="mr-2 inline h-4 w-4" aria-hidden />{loadError}</p>
          <Button size="sm" variant="outline" onClick={() => setLoadKey(value => value + 1)}>Try again</Button>
        </CardContent></Card>
      )}

      {/* Step indicator */}
      <div className="flex items-center justify-between">
        {STEPS.map((s, i) => (
          <React.Fragment key={s}>
            <div className="flex flex-col items-center gap-1">
              <div className={`flex h-8 w-8 items-center justify-center rounded-full border-2 ${i <= stepIndex() ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground"}`}>
                {i < stepIndex() ? <Check className="h-4 w-4" aria-hidden /> : <span className="text-xs font-semibold">{i + 1}</span>}
              </div>
              <span className={`text-xs ${i === stepIndex() ? "font-medium text-foreground" : "text-muted-foreground"}`}>{s.charAt(0).toUpperCase() + s.slice(1)}</span>
            </div>
            {i < STEPS.length - 1 && <div className={`mx-1 h-0.5 flex-1 ${i < stepIndex() ? "bg-primary" : "bg-border"}`} />}
          </React.Fragment>
        ))}
      </div>

      {!loadError && step === "welcome" && (
        <Card><CardContent className="space-y-4 p-6 text-center">
          <GraduationCap className="mx-auto h-12 w-12 text-primary" aria-hidden />
          <h2 className="text-lg font-semibold">Welcome{firstName ? `, ${firstName}` : ""}!</h2>
          <p className="text-sm text-muted-foreground">Let's complete your profile so you can find accommodation, book rooms, and verify your identity.</p>
          <div className="flex justify-center gap-2 pt-2">
            <Button asChild variant="outline"><Link href="/student">Skip for now</Link></Button>
            <Button onClick={() => setStep("personal")}>Get started <ChevronRight className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </CardContent></Card>
      )}

      {!loadError && step === "personal" && (
        <Card><CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2"><GraduationCap className="h-5 w-5 text-primary" aria-hidden /><p className="text-sm font-semibold">Personal information</p></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="firstName">First name <span className="text-destructive">*</span></Label><Input id="firstName" value={firstName} onChange={e => setFirstName(e.target.value)} disabled={saving} /></div>
            <div className="space-y-1.5"><Label htmlFor="lastName">Last name <span className="text-destructive">*</span></Label><Input id="lastName" value={lastName} onChange={e => setLastName(e.target.value)} disabled={saving} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="phone">Phone (optional)</Label><Input id="phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+234..." disabled={saving} /></div>
          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={prevStep} disabled={saving}><ChevronLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
            <Button onClick={handlePersonalNext} disabled={saving}>Save & continue <ChevronRight className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </CardContent></Card>
      )}

      {!loadError && step === "academic" && (
        <Card><CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2"><Building2 className="h-5 w-5 text-primary" aria-hidden /><p className="text-sm font-semibold">Academic information</p></div>
          <p className="text-xs text-muted-foreground">Required for KYC verification and matching you with nearby accommodation.</p>
          <div className="space-y-1.5">
            <Label htmlFor="university">University / Institution <span className="text-destructive">*</span></Label>
            <Select value={universityId} onValueChange={setUniversityId} disabled={saving || universities.length === 0}>
              <SelectTrigger id="university"><SelectValue placeholder="Select your institution" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">— Not listed / prefer not to say —</SelectItem>
                {universities.map(u => <SelectItem key={u.id} value={u.id}>{u.name}{u.short_name ? ` (${u.short_name})` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
            {universities.length === 0 && <p className="text-xs text-muted-foreground">The institution directory has no available entries right now. Please try again later or contact support before completing this step.</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="faculty">Faculty</Label><Input id="faculty" value={faculty} onChange={e => setFaculty(e.target.value)} disabled={saving} /></div>
            <div className="space-y-1.5"><Label htmlFor="department">Department</Label><Input id="department" value={department} onChange={e => setDepartment(e.target.value)} disabled={saving} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="level">Level</Label>
              <Select value={level} onValueChange={setLevel} disabled={saving}><SelectTrigger id="level"><SelectValue placeholder="Select level" /></SelectTrigger><SelectContent>
                <SelectItem value="__none__">— Not set —</SelectItem>
                {LEVELS.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}
              </SelectContent></Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="matric">Matric / Student ID (optional)</Label><Input id="matric" value={matricNumber} onChange={e => setMatricNumber(e.target.value)} disabled={saving} /></div>
          </div>
          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={prevStep} disabled={saving}><ChevronLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
            <Button onClick={handleAcademicNext} disabled={saving}>Save & continue <ChevronRight className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </CardContent></Card>
      )}

      {!loadError && step === "photo" && (
        <Card><CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2"><Camera className="h-5 w-5 text-primary" aria-hidden /><p className="text-sm font-semibold">Profile photograph (optional)</p></div>
          <p className="text-xs text-muted-foreground">A profile photo helps landlords and other students recognize you. You can skip this step.</p>
          <div className="flex flex-col items-center gap-4 py-4">
            <div className="relative">
              <Avatar className="h-24 w-24 border-2 border-border">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt="Profile photo" /> : null}
                <AvatarFallback className="bg-muted text-xl font-semibold">{initials}</AvatarFallback>
              </Avatar>
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploadingAvatar} aria-label="Upload photo" className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background shadow-sm hover:bg-muted disabled:opacity-50">
                {uploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Camera className="h-3.5 w-3.5" aria-hidden />}
              </button>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarChange} disabled={uploadingAvatar} />
            </div>
            <p className="text-xs text-muted-foreground">JPEG, PNG, or WebP. Max 5 MB.</p>
          </div>
          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={prevStep} disabled={saving}><ChevronLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
            <Button onClick={handlePhotoNext} disabled={saving}>Continue <ChevronRight className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </CardContent></Card>
      )}

      {!loadError && step === "review" && (
        <Card><CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-primary" aria-hidden /><p className="text-sm font-semibold">Review & complete</p></div>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Name</dt><dd className="font-medium">{firstName} {lastName}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Email</dt><dd className="font-medium">{profile?.email ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Phone</dt><dd className="font-medium">{phone || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Institution</dt><dd className="font-medium">{universities.find(u => u.id === universityId)?.name ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Faculty</dt><dd className="font-medium">{faculty || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Department</dt><dd className="font-medium">{department || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Level</dt><dd className="font-medium">{level === "__none__" ? "—" : level}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Profile photo</dt><dd className="font-medium">{avatarUrl ? "Uploaded" : "Not set"}</dd></div>
          </dl>
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Next step: verify your identity</p>
            <p className="mt-1">Complete <Link href="/student/kyc" className="text-primary underline">KYC verification</Link> to unlock booking and payment features.</p>
          </div>
          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={prevStep}><ChevronLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
            <Button onClick={handleFinish}>Finish onboarding <CheckCircle2 className="ml-2 h-4 w-4" aria-hidden /></Button>
          </div>
        </CardContent></Card>
      )}
    </div>
  );
}
