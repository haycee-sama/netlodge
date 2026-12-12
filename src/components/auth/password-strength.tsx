"use client";

import * as React from "react";
import { Check, Circle } from "lucide-react";

type CheckItem = {
  label: string;
  passed: boolean;
  required?: boolean;
};

export function PasswordStrength({ password }: { password: string }) {
  if (!password) {
    return (
      <p className="text-xs text-muted-foreground">
        Use at least 8 characters. A longer password with a mix of character types is stronger.
      </p>
    );
  }

  const checks: CheckItem[] = [
    { label: "At least 8 characters", passed: password.length >= 8, required: true },
    { label: "12 or more characters", passed: password.length >= 12 },
    { label: "An uppercase and a lowercase letter", passed: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: "At least one number", passed: /\d/.test(password) },
    { label: "At least one symbol", passed: /[^A-Za-z0-9]/.test(password) },
  ];

  const score = checks.filter((item) => item.passed).length;
  const strength = score <= 1
    ? { label: "Weak", tone: "bg-destructive" }
    : score === 2
      ? { label: "Fair", tone: "bg-amber-500" }
      : score === 3
        ? { label: "Good", tone: "bg-lime-600" }
        : { label: "Strong", tone: "bg-emerald-600" };

  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted-foreground">Password strength</span>
        <span className="text-xs font-semibold">{strength.label}</span>
      </div>
      <div className="grid grid-cols-5 gap-1" role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={5} aria-valuenow={score} aria-valuetext={strength.label}>
        {checks.map((item, index) => (
          <span key={item.label} className={`h-1.5 rounded-full ${index < score ? strength.tone : "bg-muted"}`} />
        ))}
      </div>
      <ul className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
        {checks.map((item) => (
          <li key={item.label} className={`flex items-center gap-1.5 text-[11px] ${item.passed ? "text-foreground" : "text-muted-foreground"}`}>
            {item.passed
              ? <Check className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden />
              : <Circle className="h-3 w-3 shrink-0 opacity-50" aria-hidden />}
            <span>{item.label}{item.required ? " (required)" : ""}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        Only the 8-character minimum is required to create an account; the other checks are recommendations.
      </p>
    </div>
  );
}
