"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogIn, AlertCircle } from "lucide-react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/auth/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/lib/auth/auth-context";
import { homeRouteForRole } from "@/lib/auth/permissions";
import { toast } from "sonner";
import Link from "next/link";
import { safeReturnTo } from "@/lib/auth/return-to";

export default function LoginPage() {
  const router = useRouter();
  const { session, isLoading, authError, retrySession } = useAuth();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Redirect if already logged in
  React.useEffect(() => {
    if (!isLoading && session) {
      router.replace(safeReturnTo(new URLSearchParams(window.location.search).get("redirect"), homeRouteForRole(session.role)));
    }
  }, [isLoading, session, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const { signInWithEmail } = await import("@/lib/supabase/auth-service");
      const result = await signInWithEmail(email.trim().toLowerCase(), password);
      if (!result.success) {
        setError(result.error ?? "Login failed");
        setSubmitting(false);
        return;
      }
      if (!result.session) {
        setError("We couldn't complete sign-in. Please try again.");
        setSubmitting(false);
        return;
      }
      const dest = safeReturnTo(new URLSearchParams(window.location.search).get("redirect"), homeRouteForRole(result.session.role));
      toast.success("Welcome back!");
      router.replace(dest);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-12"><LoadingIndicator size="sm" /></div>;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-center text-xl">Sign in to NetLodge</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {authError ? (<div role="status" className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm"><p>{authError}</p><Button type="button" size="sm" variant="outline" onClick={retrySession}>Retry session check</Button></div>) : null}
          {error ? (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required disabled={submitting} autoComplete="email" />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground hover:underline">Forgot password?</Link>
            </div>
            <PasswordInput id="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required disabled={submitting} autoComplete="current-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting || !email.trim() || !password}>
            {submitting ? <LoadingIndicator size="sm" className="mr-2" /> : <LogIn className="mr-2 h-4 w-4" aria-hidden />}
            Sign in
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            New to NetLodge? <Link href={`/register?redirect=${encodeURIComponent(safeReturnTo(new URLSearchParams(typeof window !== "undefined" ? window.location.search : "").get("redirect"), "/"))}`} className="text-foreground font-medium hover:underline">Create an account</Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
