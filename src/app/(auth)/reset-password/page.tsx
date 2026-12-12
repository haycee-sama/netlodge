"use client";

import * as React from "react";
import { KeyRound, AlertCircle, CheckCircle2 } from "lucide-react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/auth/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import Link from "next/link";

export default function ResetPasswordPage() {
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
      const { updatePassword } = await import("@/lib/supabase/auth-service");
      const result = await updatePassword(password);
      if (!result.success) {
        setError(result.error ?? "Unable to update your password. Please try again.");
        setSubmitting(false);
        return;
      }
      setSuccess(true);
      toast.success("Password updated successfully");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred");
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" aria-hidden />
          <h2 className="text-lg font-semibold">Password updated</h2>
          <p className="text-sm text-muted-foreground">Your password has been changed. You can now sign in with your new password.</p>
          <Button asChild className="w-full"><Link href="/login">Continue to sign in</Link></Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-center text-xl">Set a new password</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /><span>{error}</span>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="password">New password</Label>
            <PasswordInput id="password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" required disabled={submitting} autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <PasswordInput id="confirmPassword" name="confirmPassword" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required disabled={submitting} autoComplete="new-password" />
          </div>
          <Button type="submit" className="w-full" disabled={submitting || !password || !confirmPassword}>
            {submitting ? <LoadingIndicator size="sm" className="mr-2" /> : <KeyRound className="mr-2 h-4 w-4" aria-hidden />}
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
