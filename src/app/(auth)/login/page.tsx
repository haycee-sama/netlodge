"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogIn, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/lib/auth/auth-context";
import { homeRouteForRole } from "@/lib/auth/permissions";
import { toast } from "sonner";
import Link from "next/link";

export default function LoginPage() {
  const router = useRouter();
  const { session, isLoading, signOut } = useAuth();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Redirect if already logged in
  React.useEffect(() => {
    if (!isLoading && session) {
      router.replace(homeRouteForRole(session.role));
    }
  }, [isLoading, session, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const { signInWithEmail } = await import("@/lib/supabase/auth-service");
      const result = await signInWithEmail(email.trim(), password);
      if (!result.success) {
        setError(result.error ?? "Login failed");
        setSubmitting(false);
        return;
      }
      if (result.session) {
        const dest = homeRouteForRole(result.session.role);
        toast.success("Welcome back!");
        router.replace(dest);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  if (isLoading) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>;
  }

  return (
    <Card className="rounded-[1.5rem] border-border/70 bg-background/95 shadow-[0_24px_70px_-38px_rgba(8,38,31,.35)]">
      <CardHeader className="space-y-2 p-6 pb-3 sm:p-8 sm:pb-4">
        <><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Welcome back</p><CardTitle className="font-display text-left text-2xl tracking-tight sm:text-3xl">Sign in to NetLodge</CardTitle><p className="text-sm leading-6 text-muted-foreground">Continue to your bookings, property workspace and conversations.</p></>
      </CardHeader>
      <CardContent className="p-6 pt-2 sm:p-8 sm:pt-2">
        <form onSubmit={handleSubmit} className="space-y-4">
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
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" required disabled={submitting} autoComplete="current-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting || !email.trim() || !password}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <LogIn className="mr-2 h-4 w-4" aria-hidden />}
            Sign in
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            New to NetLodge? <Link href="/register" className="text-foreground font-medium hover:underline">Create an account</Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
