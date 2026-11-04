"use client";

import * as React from "react";
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  Info,
  Loader2,
  Save,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { PageHeader } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { sanitizeError } from "@/lib/utils/error-sanitize";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ManagerProfile {
  user_id: string;
  display_name: string;
  employer_user_id: string | null;
  active: boolean;
  created_at: string;
}

interface ProfileResponse {
  profile: ManagerProfile;
  permissions: string[];
}

const PERMISSION_KEYS = [
  "manage_inventory",
  "manage_bookings",
  "manage_availability",
  "record_inspections",
  "view_assigned_finances",
] as const;

type PermissionKey = (typeof PERMISSION_KEYS)[number];

const PERMISSION_LABELS: Record<PermissionKey, { label: string; description: string }> = {
  manage_inventory: {
    label: "Manage inventory",
    description: "Create, edit, and archive properties and rooms",
  },
  manage_bookings: {
    label: "Manage bookings",
    description: "View, approve, and reject bookings on assigned properties",
  },
  manage_availability: {
    label: "Manage availability",
    description: "Set booking periods and unit availability",
  },
  record_inspections: {
    label: "Record inspections",
    description: "Log inspection findings and recommendations",
  },
  view_assigned_finances: {
    label: "View assigned finances",
    description: "View payouts and transactions for assigned properties",
  },
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ManagerSettingsPage() {
  const { session } = useAuth();
  const isAuthenticated = session?.authenticated === true;

  const [loading, setLoading] = React.useState(true);
  const [profile, setProfile] = React.useState<ManagerProfile | null>(null);
  const [permissions, setPermissions] = React.useState<Set<string>>(new Set());

  const [displayName, setDisplayName] = React.useState("");
  const [active, setActive] = React.useState(true);
  const [dirty, setDirty] = React.useState(false);

  const [savingProfile, setSavingProfile] = React.useState(false);
  const [togglingPermission, setTogglingPermission] = React.useState<string | null>(null);

  // --- Load profile + permissions on mount ----------------------------------
  React.useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/manager/profile", { method: "GET" });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `Failed to load profile (HTTP ${res.status})`);
        }
        const data = (await res.json()) as ProfileResponse;
        if (cancelled) return;
        setProfile(data.profile);
        setPermissions(new Set(data.permissions));
        setDisplayName(data.profile.display_name);
        setActive(data.profile.active);
        setDirty(false);
      } catch (err) {
        if (!cancelled) {
          toast.error("Could not load settings", {
            description: sanitizeError(err),
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // --- Track profile form dirtiness -----------------------------------------
  React.useEffect(() => {
    if (!profile) {
      setDirty(false);
      return;
    }
    const nameChanged = displayName !== profile.display_name;
    const activeChanged = active !== profile.active;
    setDirty(nameChanged || activeChanged);
  }, [displayName, active, profile]);

  // --- Save profile via PATCH -----------------------------------------------
  async function handleSaveProfile() {
    const trimmed = displayName.trim();
    if (trimmed.length === 0) {
      toast.error("Display name is required");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await fetch("/api/manager/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed, active }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to save profile (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { profile: ManagerProfile };
      setProfile(data.profile);
      setDisplayName(data.profile.display_name);
      setActive(data.profile.active);
      setDirty(false);
      toast.success("Profile saved");
    } catch (err) {
      toast.error("Could not save profile", {
        description: sanitizeError(err),
      });
    } finally {
      setSavingProfile(false);
    }
  }

  // --- Toggle a single permission via PUT (replaces full set) ---------------
  async function handleTogglePermission(key: PermissionKey, next: boolean) {
    const current = new Set(permissions);
    if (next) current.add(key);
    else current.delete(key);
    const nextList = Array.from(current);

    // Optimistic update
    setPermissions(current);
    setTogglingPermission(key);
    try {
      const res = await fetch("/api/manager/permissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions: nextList }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Failed to update permissions (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { permissions: string[] };
      setPermissions(new Set(data.permissions));
      toast.success(
        next ? `${PERMISSION_LABELS[key].label} enabled` : `${PERMISSION_LABELS[key].label} disabled`,
      );
    } catch (err) {
      // Revert on failure
      setPermissions(permissions);
      toast.error("Could not update permission", {
        description: sanitizeError(err),
      });
    } finally {
      setTogglingPermission(null);
    }
  }

  // --- Render: not authenticated --------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Settings" title="Manager settings" />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            Sign in to manage your settings.
          </CardContent>
        </Card>
      </div>
    );
  }

  // --- Render: loading ------------------------------------------------------
  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading settings</span>
      </div>
    );
  }

  // --- Render: main ---------------------------------------------------------
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="Manager settings"
        description="Manage your manager profile and the permissions your employer has granted you."
      />

      {/* Profile section ----------------------------------------------------- */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-primary" aria-hidden />
            Profile
          </CardTitle>
          <CardDescription>
            The display name shown on actions you take (inspections, bookings).
            Inactive managers cannot perform operations on assigned properties.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="displayName">Display name</Label>
            <Input
              id="displayName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Jane Doe"
              maxLength={120}
              autoComplete="name"
            />
            <p className="text-xs text-muted-foreground">
              Visible to your landlord and students on shared records.
            </p>
          </div>

          <Separator />

          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Label htmlFor="active">Active manager</Label>
              <p className="text-xs text-muted-foreground">
                When off, you are listed as inactive and cannot perform
                privileged actions on assigned properties.
              </p>
            </div>
            <Switch
              id="active"
              checked={active}
              onCheckedChange={setActive}
              disabled={savingProfile}
              aria-label="Toggle active manager status"
            />
          </div>

          {profile?.employer_user_id && (
            <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                You are employed by a landlord. They can also update your
                profile and permissions from their staff dashboard.
              </span>
            </div>
          )}

          <div className="flex justify-end">
            <Button onClick={handleSaveProfile} disabled={savingProfile || !dirty}>
              {savingProfile ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-4 w-4" aria-hidden />
                  Save profile
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Permissions section ------------------------------------------------- */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
            Permissions
          </CardTitle>
          <CardDescription>
            Capabilities available to you across assigned properties. Changes
            here replace your full permission set.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start gap-2 rounded-md border border-info/30 bg-info/5 p-3 text-xs text-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden />
            <span>
              Your employer (the landlord who assigned you) can also grant or
              revoke these permissions from their staff dashboard. If a
              permission is unavailable here, it was likely disabled by them.
            </span>
          </div>

          <ul className="space-y-1">
            {PERMISSION_KEYS.map((key) => {
              const meta = PERMISSION_LABELS[key];
              const checked = permissions.has(key);
              const isSaving = togglingPermission === key;
              return (
                <li key={key}>
                  <label
                    htmlFor={`perm-${key}`}
                    className="flex cursor-pointer items-start gap-3 rounded-lg p-3 transition-colors hover:bg-muted/50"
                  >
                    <Checkbox
                      id={`perm-${key}`}
                      checked={checked}
                      disabled={isSaving}
                      onCheckedChange={(value) =>
                        handleTogglePermission(key, value === true)
                      }
                      className="mt-0.5"
                      aria-label={meta.label}
                    />
                    <div className="flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{meta.label}</span>
                        {checked && (
                          <BadgeCheck
                            className="h-3.5 w-3.5 text-success"
                            aria-hidden
                          />
                        )}
                        {isSaving && (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                            aria-hidden
                          />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {meta.description}
                      </p>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>

          {permissions.size === 0 && (
            <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning-foreground">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                You currently have no permissions enabled. Enable at least one
                above to begin managing assigned properties.
              </span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
