"use client";

import Link from "next/link";
import { Banknote, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-components";

export default function StudentBankDetailsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Finance" title="Refund destination" description="Bank details are collected separately for each refund." />
      <Card>
        <CardContent className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">No standing bank account is saved</h2>
              <p className="text-sm text-muted-foreground">NetLodge does not keep a reusable bank account on your student profile. If a refund is available, provide the destination account as part of that refund request.</p>
            </div>
          </div>
          <div className="rounded-lg bg-muted/40 p-4">
            <p className="text-sm font-medium">How it works</p>
            <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-muted-foreground">
              <li>Open the relevant refund request.</li>
              <li>Enter the bank and 10-digit account number for that refund.</li>
              <li>Review the details before submitting.</li>
            </ol>
          </div>
          <p className="text-xs text-muted-foreground">Submitted refund destination details should only be used to process that specific refund. They are not profile payment settings.</p>
          <Button asChild><Link href="/student/refunds"><Banknote className="mr-2 h-4 w-4" aria-hidden />View refund requests</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}
