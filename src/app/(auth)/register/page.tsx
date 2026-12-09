"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, UserPlus, AlertCircle, GraduationCap, Building2, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import Link from "next/link";

type Role = "student" | "landlord" | "agent";

export default function RegisterPage() {
  const router = useRouter();
  const [role, setRole] = React.useState<Role>("student");
  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !password) {
      setError("All fields are required");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    setSubmitting(true);
    try {
      const { signUpWithEmail } = await import("@/lib/supabase/auth-service");
      const result = await signUpWithEmail({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        role,
      });
      if (!result.success) {
        setError(result.error ?? "Registration failed");
        setSubmitting(false);
        return;
      }
      toast.success("Account created! Check your email to verify your account.");
      router.push("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  const roleOptions: { value: Role; label: string; icon: React.ReactNode; description: string }[] = [
    { value: "student", label: "Student", icon: <GraduationCap className="h-5 w-5" aria-hidden />, description: "Find and book accommodation" },
    { value: "landlord", label: "Landlord", icon: <Building2 className="h-5 w-5" aria-hidden />, description: "List and manage properties" },
    { value: "agent", label: "Agent", icon: <Briefcase className="h-5 w-5" aria-hidden />, description: "Manage assigned properties" },
  ];

  return (
    <Card className="rounded-[1.5rem] border-border/70 bg-background/95 shadow-[0_24px_70px_-38px_rgba(8,38,31,.35)]">
      <CardHeader className="space-y-2 p-6 pb-3 sm:p-8 sm:pb-4">
        <><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Get started</p><CardTitle className="font-display text-left text-2xl tracking-tight sm:text-3xl">Create your account</CardTitle><p className="text-sm leading-6 text-muted-foreground">Choose how you will use NetLodge. You can complete your profile after signing up.</p></>
      </CardHeader>
      <CardContent className="p-6 pt-2 sm:p-8 sm:pt-2">
        <form onSubmit={handleSubmit} method="post" className="space-y-4">
          {/* Role selection */}
          <div className="space-y-2">
            <Label>I am a...</Label>
            <div className="grid grid-cols-3 gap-2">
              {roleOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRole(opt.value)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm ${
                    role === opt.value ? "border-primary bg-primary/10 text-primary shadow-sm" : "border-border hover:bg-muted/40"
                  }`}
                  aria-pressed={role === opt.value}
                >
                  {opt.icon}
                  <span className="text-sm font-medium">{opt.label}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{roleOptions.find(o => o.value === role)?.description}</p>
          </div>

          {error ? (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="firstName">First name</Label>
              <Input id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} required disabled={submitting} autoComplete="given-name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lastName">Last name</Label>
              <Input id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} required disabled={submitting} autoComplete="family-name" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required disabled={submitting} autoComplete="email" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" required disabled={submitting} autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <Input id="confirmPassword" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required disabled={submitting} autoComplete="new-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="mr-2 h-4 w-4" aria-hidden />}
            Create account
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account? <Link href="/login" className="text-foreground font-medium hover:underline">Sign in</Link>
          </p>
          <p className="text-center text-xs text-muted-foreground">
            By creating an account, you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
