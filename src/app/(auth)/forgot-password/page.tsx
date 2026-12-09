"use client";

import * as React from "react";
import { Loader2, Mail, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import Link from "next/link";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const { resetPasswordForEmail } = await import("@/lib/supabase/auth-service");
      const result = await resetPasswordForEmail(email.trim());
      if (!result.success) {
        setError(result.error ?? "Could not send reset email");
        setSubmitting(false);
        return;
      }
      setSent(true);
      toast.success("Password reset email sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <Card className="rounded-[1.5rem] border-border/70 bg-background/95 shadow-[0_24px_70px_-38px_rgba(8,38,31,.35)]">
        <CardContent className="space-y-4 p-7 text-center sm:p-9">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" aria-hidden />
          <h2 className="text-lg font-semibold">Check your email</h2>
          <p className="text-sm text-muted-foreground">
            We sent a password reset link to <span className="font-medium text-foreground">{email}</span>.
            Click the link in the email to reset your password.
          </p>
          <Button asChild variant="outline"><Link href="/login">Back to login</Link></Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="space-y-2 p-6 pb-3 sm:p-8 sm:pb-4"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Account recovery</p><CardTitle className="font-display text-left text-2xl tracking-tight sm:text-3xl">Reset your password</CardTitle><p className="text-sm leading-6 text-muted-foreground">We will send a secure reset link to the email address on your account.</p></CardHeader>
      <CardContent className="p-6 pt-2 sm:p-8 sm:pt-2">
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /><span>{error}</span>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required disabled={submitting} autoComplete="email" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting || !email.trim()}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Mail className="mr-2 h-4 w-4" aria-hidden />}
            Send reset link
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Remember your password? <Link href="/login" className="text-foreground font-medium hover:underline">Sign in</Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
