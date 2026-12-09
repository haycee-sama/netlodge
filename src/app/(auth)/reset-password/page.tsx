"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, KeyRound, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import Link from "next/link";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [success, setSuccess] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) { setError("Password must be at least 8 characters"); return; }
    if (password !== confirmPassword) { setError("Passwords do not match"); return; }
    setSubmitting(true);
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        setSubmitting(false);
        return;
      }
      setSuccess(true);
      toast.success("Password updated successfully");
      setTimeout(() => router.push("/login"), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <Card className="rounded-[1.5rem] border-border/70 bg-background/95 shadow-[0_24px_70px_-38px_rgba(8,38,31,.35)]">
        <CardContent className="space-y-4 p-7 text-center sm:p-9">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" aria-hidden />
          <h2 className="text-lg font-semibold">Password updated</h2>
          <p className="text-sm text-muted-foreground">Redirecting to login...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="space-y-2 p-6 pb-3 sm:p-8 sm:pb-4"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Secure your account</p><CardTitle className="font-display text-left text-2xl tracking-tight sm:text-3xl">Set a new password</CardTitle><p className="text-sm leading-6 text-muted-foreground">Use a strong password you do not use on other websites.</p></CardHeader>
      <CardContent className="p-6 pt-2 sm:p-8 sm:pt-2">
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /><span>{error}</span>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="password">New password</Label>
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" required disabled={submitting} autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <Input id="confirmPassword" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required disabled={submitting} autoComplete="new-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting || !password || !confirmPassword}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <KeyRound className="mr-2 h-4 w-4" aria-hidden />}
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
