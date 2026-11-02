"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Mail, Lock, ArrowRight, Eye, EyeOff, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Logo } from "@/components/shared/logo";
import { loginSchema, type LoginInput } from "@/lib/validators";
import { homeRouteForRole } from "@/lib/auth/permissions";
import { toast } from "sonner";
import { roleLabel as formatRoleLabel } from "@/lib/types";
import { signInWithEmail, signInWithGoogle } from "@/lib/supabase/auth-service";
import { useI18n } from "@/lib/i18n/context";
import { useAuth } from "@/lib/auth/auth-context";

export default function LoginPage() {
  return (
    <React.Suspense fallback={<div className="h-32 animate-pulse rounded-md bg-muted/40" />}>
      <LoginForm />
    </React.Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const redirect = params.get("redirect");
  const oauthError = params.get("error");
  const oauthErrorDescription = params.get("error_description");
  const { t } = useI18n();
  const { session, isLoading: authLoading } = useAuth();
  const [showPw, setShowPw] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  // Initialize authError with OAuth callback errors (e.g., PKCE verifier
  // missing, Google returned an error, no code in callback). These are
  // set by /auth/callback/route.ts when it redirects here on failure.
  const [authError, setAuthError] = React.useState<string | null>(
    oauthError
      ? oauthErrorDescription
        ? `${oauthErrorDescription} (code: ${oauthError})`
        : oauthError === "oauth_failed"
          ? "Google sign-in was cancelled or failed. Please try again."
          : oauthError === "exchange_failed"
            ? "Sign-in verification failed. This can happen if you opened the sign-in on a different device or browser. Please try again."
            : oauthError === "no_code"
              ? "Sign-in callback was missing required parameters. Please try again."
              : oauthError === "config"
                ? "Server configuration error. Please contact support."
                : `Sign-in failed (code: ${oauthError})`
      : null,
  );

  // ALL hooks must be called before any early return — React requires
  // the same number of hooks on every render (Error #310 if violated).
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // Client-side redirect: if the user is already authenticated, send
  // them to their dashboard (or the redirect URL).
  React.useEffect(() => {
    if (!authLoading && session) {
      const safeRedirect = redirect && redirect.startsWith("/") && !redirect.startsWith("//")
        ? redirect
        : homeRouteForRole(session.role);
      router.replace(safeRedirect);
    }
  }, [authLoading, session, router, redirect]);

  // Show a loading state while checking auth, or while redirecting
  // an already-authenticated user. This early return is safe because
  // ALL hooks (including useForm) have been called above.
  if (authLoading || session) {
    return (
      <div className="flex h-32 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  async function onSubmit(values: LoginInput) {
    setSubmitting(true);
    setAuthError(null);
    try {
      const result = await signInWithEmail(values.email, values.password);
      if (result.success && result.session) {
        toast.success("Signed in", {
          description: `Welcome back. You're now in the ${formatRoleLabel(result.session.role)} workspace.`,
        });
        const safeRedirect = redirect && redirect.startsWith("/") && !redirect.startsWith("//")
          ? redirect
          : homeRouteForRole(result.session.role);
        router.push(safeRedirect);
        return;
      }
      setAuthError(result.error ?? t("auth.invalidCredentials"));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-2 text-center">
        <div className="flex justify-center lg:hidden">
          <Logo />
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight">{t("auth.welcomeBack")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("auth.signInToContinue")}
        </p>
      </div>

      {/* Error alert */}
      {authError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{authError}</span>
        </div>
      )}

      {/* Google OAuth */}
      <GoogleSignInButton redirectPath={redirect ?? undefined} />

      {/* Divider */}
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-2 text-muted-foreground">or continue with email</span>
        </div>
      </div>

      {/* Email/password form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">{t("auth.email")}</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              className="pl-9"
              {...register("email")}
            />
          </div>
          {errors.email && <p role="alert" className="text-xs text-destructive">{errors.email.message}</p>}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("auth.password")}</Label>
            <Link href="/forgot-password" className="text-xs text-primary hover:underline">
              {t("auth.forgotPassword")}
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              id="password"
              type={showPw ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              className="pl-9 pr-10"
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
          {errors.password && <p role="alert" className="text-xs text-destructive">{errors.password.message}</p>}
        </div>

        <label className="flex items-center gap-2 text-sm text-muted-foreground" htmlFor="remember">
          <Checkbox id="remember" defaultChecked />
          <span>{t("auth.rememberMe")}</span>
        </label>

        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> {t("auth.signingIn")}
            </>
          ) : (
            <>
              {t("auth.signIn")}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </>
          )}
        </Button>
      </form>

      {/* Sign up link */}
      <p className="text-center text-sm text-muted-foreground">
        {t("auth.noAccount")}{" "}
        <Link href="/register" className="font-medium text-primary hover:underline">
          {t("auth.createOne")}
        </Link>
      </p>
    </div>
  );
}

// ─── Google Sign-In Button ───────────────────────────────────────────
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

function GoogleSignInButton({ redirectPath }: { redirectPath?: string }) {
  const [loading, setLoading] = React.useState(false);

  async function handleGoogleSignIn() {
    setLoading(true);
    try {
      const result = await signInWithGoogle(redirectPath);
      if (!result.success) {
        const { toast } = await import("sonner");
        toast.error("Google sign-in failed", {
          description: result.error ?? "Please try again.",
        });
        setLoading(false);
      }
    } catch (e) {
      const { toast } = await import("sonner");
      toast.error("Google sign-in failed", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      size="lg"
      onClick={handleGoogleSignIn}
      disabled={loading}
    >
      {loading ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
      ) : (
        <GoogleIcon className="mr-2" />
      )}
      Continue with Google
    </Button>
  );
}
