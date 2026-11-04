"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Loader2,
  Mail,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  User,
  Phone,
  GraduationCap,
  Building2,
  Briefcase,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Logo } from "@/components/shared/logo";
import { registerSchema, type RegisterInput } from "@/lib/validators";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/auth-context";
import { homeRouteForRole } from "@/lib/auth/permissions";

const roleOptions: {
  role: "student" | "landlord" | "manager" | "agent";
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { role: "student", label: "Student", description: "Find and book accommodation", icon: GraduationCap },
  { role: "landlord", label: "Landlord", description: "List and manage properties", icon: Building2 },
  { role: "manager", label: "Manager", description: "Operate assigned properties", icon: Briefcase },
  { role: "agent", label: "Agent", description: "Manage enquiries and referrals", icon: User },
];

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<div className="h-32 animate-pulse rounded-md bg-muted/40" />}>
      <RegisterForm />
    </React.Suspense>
  );
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const referralCode = searchParams.get("ref");
  const { session, isLoading: authLoading } = useAuth();
  const [showPw, setShowPw] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);

  // ALL hooks must be called before any early return — React requires
  // the same number of hooks on every render (Error #310 if violated).
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: "student", acceptTerms: false as unknown as true },
  });

  const selectedRole = watch("role");

  // Client-side redirect: if already authenticated, go to dashboard.
  React.useEffect(() => {
    if (!authLoading && session) {
      router.replace(homeRouteForRole(session.role));
    }
  }, [authLoading, session, router]);

  // Log the referral click on mount if a ref code is present
  React.useEffect(() => {
    if (referralCode) {
      fetch("/api/referral/click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: referralCode }),
      }).catch(() => {
        // Non-fatal — don't block registration if click tracking fails
      });
    }
  }, [referralCode]);

  // Show loading state while checking auth. This early return is safe
  // because ALL hooks have been called above.
  if (authLoading || session) {
    return (
      <div className="flex h-32 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  async function onSubmit(values: RegisterInput) {
    setSubmitting(true);
    setAuthError(null);
    try {
      // Try real Supabase Auth registration
      const { signUpWithEmail } = await import("@/lib/supabase/auth-service");
      const result = await signUpWithEmail({
        email: values.email,
        password: values.password,
        firstName: values.firstName,
        lastName: values.lastName,
        role: values.role,
        referralCode: referralCode ?? undefined,
      });

      if (result.success) {
        const roleLabel = values.role.charAt(0).toUpperCase() + values.role.slice(1);
        toast.success("Account created", {
          description: `Welcome to NetLodge as a ${roleLabel}. Please check your email to verify your account.`,
        });
        // Students go to onboarding after email verification; others go to login
        if (values.role === "student") {
          router.push("/login?registered=true&redirect=/student/onboarding");
        } else {
          router.push("/login?registered=true");
        }
        return;
      }

      // Supabase registration failed — show error (no demo fallback)
      setAuthError(result.error ?? "Registration failed. Please try again.");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <div className="flex justify-center lg:hidden">
          <Logo />
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Create your account</h1>
        <p className="text-sm text-muted-foreground">
          Join NetLodge as a student, landlord, manager or agent.
        </p>
      </div>

      {authError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{authError}</span>
        </div>
      )}

      {/* Google OAuth */}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        size="lg"
        onClick={async () => {
          try {
            const { signInWithGoogle } = await import("@/lib/supabase/auth-service");
            const result = await signInWithGoogle();
            if (!result.success) {
              toast.error("Google sign-up failed", {
                description: result.error ?? "Please try again.",
              });
            }
          } catch (e) {
            toast.error("Google sign-up failed", {
              description: e instanceof Error ? e.message : "Please try again.",
            });
          }
        }}
      >
        <svg className="mr-2" viewBox="0 0 24 24" width="20" height="20" aria-hidden>
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
        Continue with Google
      </Button>

      {/* Divider */}
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-2 text-muted-foreground">or sign up with email</span>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {/* Role selector */}
        <div className="space-y-2">
          <Label>I am registering as a…</Label>
          <div className="grid grid-cols-2 gap-2">
            {roleOptions.map((opt) => (
              <button
                key={opt.role}
                type="button"
                onClick={() => setValue("role", opt.role)}
                className={cn(
                  "flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-all",
                  selectedRole === opt.role
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border hover:border-primary/40 hover:bg-muted/40",
                )}
                aria-pressed={selectedRole === opt.role}
              >
                <opt.icon className={cn("mt-0.5 h-5 w-5", selectedRole === opt.role ? "text-primary" : "text-muted-foreground")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{opt.label}</p>
                  <p className="text-xs text-muted-foreground">{opt.description}</p>
                </div>
                {selectedRole === opt.role && (
                  <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-primary" aria-hidden />
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="firstName">First name</Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input id="firstName" className="pl-9" placeholder="Adaeze" {...register("firstName")} />
            </div>
            {errors.firstName && <p role="alert" className="text-xs text-destructive">{errors.firstName.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lastName">Last name</Label>
            <Input id="lastName" placeholder="Okonkwo" {...register("lastName")} />
            {errors.lastName && <p role="alert" className="text-xs text-destructive">{errors.lastName.message}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="email" type="email" autoComplete="email" className="pl-9" placeholder="you@example.com" {...register("email")} />
          </div>
          {errors.email && <p role="alert" className="text-xs text-destructive">{errors.email.message}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="phone">Phone (optional)</Label>
          <div className="relative">
            <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="phone" type="tel" autoComplete="tel" className="pl-9" placeholder="+234 800 000 0000" {...register("phone")} />
          </div>
          {errors.phone && <p role="alert" className="text-xs text-destructive">{errors.phone.message}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="password"
                type={showPw ? "text" : "password"}
                autoComplete="new-password"
                className="pl-9 pr-10"
                placeholder="••••••••"
                {...register("password")}
              />
              <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showPw ? "Hide password" : "Show password"}>
                {showPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
            {errors.password && <p role="alert" className="text-xs text-destructive">{errors.password.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="confirmPassword"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                className="pl-9 pr-10"
                placeholder="••••••••"
                {...register("confirmPassword")}
              />
              <button type="button" onClick={() => setShowConfirm((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={showConfirm ? "Hide password" : "Show password"}>
                {showConfirm ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
            {errors.confirmPassword && <p role="alert" className="text-xs text-destructive">{errors.confirmPassword.message}</p>}
          </div>
        </div>

        <label className="flex items-start gap-2 text-sm" htmlFor="acceptTerms">
          <Checkbox
            id="acceptTerms"
            onCheckedChange={(v) => setValue("acceptTerms", (v === true) as never, { shouldValidate: true })}
          />
          <span className="text-muted-foreground">
            I agree to the{" "}
            <Link href="/terms" className="text-primary hover:underline">Terms of Service</Link>,{" "}
            <Link href="/privacy" className="text-primary hover:underline">Privacy Policy</Link>, and{" "}
            <Link href="/cookies" className="text-primary hover:underline">Cookie Policy</Link>.
          </span>
        </label>
        {errors.acceptTerms && <p role="alert" className="-mt-3 text-xs text-destructive">{errors.acceptTerms.message}</p>}

        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Creating account…
            </>
          ) : (
            <>
              Create account
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </>
          )}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
