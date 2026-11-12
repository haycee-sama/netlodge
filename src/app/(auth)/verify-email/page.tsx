"use client";

import * as React from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function VerifyEmailPage() {
  return (
    <Card>
      <CardContent className="space-y-4 p-6 text-center">
        <Mail className="mx-auto h-12 w-12 text-muted-foreground" aria-hidden />
        <h2 className="text-lg font-semibold">Verify your email</h2>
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
