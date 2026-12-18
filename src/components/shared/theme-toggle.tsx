"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Moon, Sun, Monitor } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

/**
 * Single-icon cycling theme toggle.
 *
 * Shows one icon representing the current mode. Each click advances to the
 * next mode in the cycle: Light → Dark → System → Light → …
 *
 * Behaviour:
 *  - Light / Dark are explicit user choices that override system preference.
 *  - System follows the OS and updates live when the OS preference changes.
 *  - The choice persists via next-themes (localStorage key "netlodge-theme").
 *  - An inline anti-flash script in layout.tsx applies the theme before paint.
 */

type ThemeMode = "light" | "dark" | "system";

const cycle: ThemeMode[] = ["light", "dark", "system"];

const modeMeta: Record<ThemeMode, { icon: React.ComponentType<{ className?: string }> }> = {
  light: { icon: Sun },
  dark: { icon: Moon },
  system: { icon: Monitor },
};

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  const current = (theme as ThemeMode) ?? "system";
  const Meta = mounted ? modeMeta[current] : modeMeta.system;
  const Icon = Meta.icon;
  const modeLabels: Record<ThemeMode, string> = {
    light: t("theme.light"),
    dark: t("theme.dark"),
    system: t("theme.system"),
  };
  const currentLabel = mounted ? modeLabels[current] : modeLabels.system;
  const nextLabel = modeLabels[cycle[(cycle.indexOf(current) + 1) % cycle.length]];

  function handleClick() {
    const idx = cycle.indexOf(current);
    const next = cycle[(idx + 1) % cycle.length];
    setTheme(next);
  }

  if (compact) {
    return (
      <button
        onClick={handleClick}
        aria-label={t("theme.ariaLabel", { mode: currentLabel })}
        title={t("theme.ariaLabel", { mode: currentLabel })}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
      >
        <Icon className="h-4 w-4 transition-transform duration-200" aria-hidden />
      </button>
    );
  }

  // Full variant for settings pages — shows label + icon.
  return (
    <button
      onClick={handleClick}
      aria-label={`Theme: ${Meta.label}. Click to change.`}
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
    >
      <Icon className="h-4 w-4 transition-transform duration-200" aria-hidden />
      <span>{currentLabel}</span>
      <span className="text-xs text-muted-foreground">{t("theme.nextMode", { mode: nextLabel })}</span>
    </button>
  );
}
