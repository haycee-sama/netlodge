"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  dictionaries,
  LOCALES,
  type Locale,
  type TranslationKey,
} from "./dictionaries";

export type { Locale, TranslationKey };
export { LOCALES };

// ─── Context ─────────────────────────────────────────────────────────

interface I18nContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = React.createContext<I18nContextValue | null>(null);

const STORAGE_KEY = "netlodge-locale";

// Language selection is intentionally limited to the public marketing and
// accommodation-discovery website. Authenticated workspaces and auth flows
// always remain English, regardless of the public-site preference.
const PUBLIC_WEBSITE_ROOTS = [
  "/", "/search", "/universities", "/properties", "/rooms",
  "/how-it-works", "/safety", "/help", "/contact", "/cookies",
  "/privacy", "/terms",
] as const;

function isPublicWebsitePath(pathname: string | null): boolean {
  if (!pathname) return false;
  if (pathname === "/") return true;
  return PUBLIC_WEBSITE_ROOTS.some(
    (root) => root !== "/" && (pathname === root || pathname.startsWith(root + "/")),
  );
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicWebsite = isPublicWebsitePath(pathname);
  const [locale, setLocaleState] = React.useState<Locale>("en");
  // The effective locale is always English outside the public website.
  const activeLocale: Locale = isPublicWebsite ? locale : "en";

  // Keep <html lang="..."> in sync with the selected locale so screen
  // readers announce the page in the correct language. Without this,
  // the visible text could be Igbo/Yoruba/Hausa while the html lang
  // attribute stays "en" — an accessibility (WCAG 2.1 SC 3.1.1) defect.
  React.useEffect(() => {
    document.documentElement.lang = activeLocale;
  }, [activeLocale]);

  // Read the saved preference only while visiting the public website. When
  // navigating into any dashboard or auth route, the effective locale resets
  // to English without deleting the public-site preference.
  React.useEffect(() => {
    if (!isPublicWebsite) return;
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Locale | null;
      if (saved && ["en", "ig", "yo", "ha"].includes(saved)) {
        setLocaleState(saved);
      }
    } catch {
      // localStorage not available
    }
  }, [isPublicWebsite]);

  const setLocale = React.useCallback((l: Locale) => {
    if (!isPublicWebsite || !["en", "ig", "yo", "ha"].includes(l)) return;
    setLocaleState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // ignore
    }
  }, [isPublicWebsite]);

  const t = React.useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      const raw = dictionaries[activeLocale]?.[key] ?? dictionaries.en[key] ?? key;
      if (!vars) return raw;
      // Substitute {placeholder} tokens with provided values
      return raw.replace(/\{(\w+)\}/g, (_, name: string) =>
        vars[name] !== undefined ? String(vars[name]) : `{${name}}`,
      );
    },
    [activeLocale],
  );

  const value = React.useMemo(
    () => ({ locale: activeLocale, setLocale, t }),
    [activeLocale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = React.useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within an I18nProvider");
  return ctx;
}
