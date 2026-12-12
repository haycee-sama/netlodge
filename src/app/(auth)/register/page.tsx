"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { UserPlus, AlertCircle, GraduationCap, Building2, Briefcase } from "lucide-react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/auth/password-input";
import { PasswordStrength } from "@/components/auth/password-strength";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import Link from "next/link";
import { safeReturnTo } from "@/lib/auth/return-to";

type Role = "student" | "landlord" | "agent";

export default function RegisterPage() {
  const router = useRouter();
  const [referralCode, setReferralCode] = React.useState("");
  React.useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ref") ?? "";
    setReferralCode(code.trim().toUpperCase().slice(0, 32));
  }, []);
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
        email: email.trim().toLowerCase(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        role,
        referralCode: referralCode || undefined,
        redirectPath: safeReturnTo(new URLSearchParams(window.location.search).get("redirect"), "/"),
      });
      if (!result.success) {
        setError(result.error ?? "Registration failed");
        setSubmitting(false);
        return;
      }
      toast.success("Account created! Check your email to verify your account.");
      const redirect = safeReturnTo(new URLSearchParams(window.location.search).get("redirect"), "/");
      router.push(`/login?redirect=${encodeURIComponent(redirect)}`);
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
    <Card>
      <CardHeader>
        <CardTitle className="text-center text-xl">Create your NetLodge account</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} method="post" className="space-y-4">
          {referralCode ? <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary">You are joining NetLodge through a referral link.</div> : null}

          {/* Role selection */}
          <div className="space-y-2">
            <fieldset disabled={submitting} className="space-y-2">
            <legend className="text-sm font-medium">I am a...</legend>
            <div className="grid grid-cols-3 gap-2">
              {roleOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRole(opt.value)}
                  className={`flex flex-col items-center gap-1 rounded-lg border p-3 text-center transition-colors ${
                    role === opt.value ? "border-primary bg-primary/5 text-primary" : "border-border hover:bg-muted/40"
                  }`}
                  aria-pressed={role === opt.value}
                >
                  {opt.icon}
                  <span className="text-sm font-medium">{opt.label}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{roleOptions.find(o => o.value === role)?.description}</p>
            </fieldset>
          </div>

          {error ? (
            <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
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
            <PasswordInput id="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" required disabled={submitting} autoComplete="new-password" />
            <PasswordStrength password={password} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <PasswordInput id="confirmPassword" name="confirmPassword" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required disabled={submitting} autoComplete="new-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? <LoadingIndicator size="xs" className="mr-2" /> : <UserPlus className="mr-2 h-4 w-4" aria-hidden />}
            Create account
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account? <Link href={`/login?redirect=${encodeURIComponent(safeReturnTo(new URLSearchParams(typeof window !== "undefined" ? window.location.search : "").get("redirect"), "/"))}`} className="text-foreground font-medium hover:underline">Sign in</Link>
          </p>
          <p className="text-center text-xs text-muted-foreground">
            By creating an account, you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
