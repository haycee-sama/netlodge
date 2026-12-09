"use client";

import * as React from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function VerifyEmailPage() {
  return (
    <Card className="rounded-[1.5rem] border-border/70 bg-background/95 shadow-[0_24px_70px_-38px_rgba(8,38,31,.35)]">
      <CardContent className="space-y-4 p-7 text-center sm:p-9">
        <Mail className="mx-auto h-12 w-12 text-muted-foreground" aria-hidden />
        <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">One last step</p><h2 className="font-display text-2xl font-bold tracking-tight">Verify your email</h2>
        <p className="text-sm text-muted-foreground">
          We sent a verification link to your email address. Click the link to activate your account.
        </p>
        <p className="text-xs text-muted-foreground">
          Didn&apos;t receive an email? Check your spam folder or try again in a few minutes.
        </p>
        <Button asChild variant="outline"><Link href="/login">Back to login</Link></Button>
      </CardContent>
    </Card>
  );
}
