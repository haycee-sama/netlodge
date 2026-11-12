"use client";
import Link from "next/link";
import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function UnauthorizedPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center space-y-4 p-4">
      <ShieldX className="h-12 w-12 text-muted-foreground" aria-hidden />
      <h1 className="text-xl font-semibold">Access denied</h1>
      <p className="text-sm text-muted-foreground">You do not have permission to access this page.</p>
      <Button asChild variant="outline"><Link href="/">Go home</Link></Button>
    </div>
  );
}
