import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

/** Fields a student is permitted to edit on their own profile.
 *  Privileged fields (account_status, verification_status, user_id, email,
 *  verified_at, roles, permissions) are NEVER in this allowlist. */
const profileUpdateSchema = z.object({
  first_name: z.string().min(1).max(100).optional(),
  last_name: z.string().min(1).max(100).optional(),
  phone: z.string().max(30).nullable().optional(),
  avatar_url: z.string().url().max(500).optional(),
  // student-profile fields
  matric_number: z.string().max(50).nullable().optional(),
  department: z.string().max(200).nullable().optional(),
  faculty: z.string().max(200).nullable().optional(),
  level: z.string().max(50).nullable().optional(),
  university_id: z.string().uuid().optional().nullable(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "no updatable fields provided" });

/** GET /api/v1/student/profile — read own student profile. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:profile:read`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, email, first_name, last_name, phone, avatar_url, account_status, email_verified_at, phone_verified_at")
      .eq("id", profileId)
      .maybeSingle();
    const { data: student, error: studentError } = await supabase
      .from("student_profiles")
      .select("university_id, matric_number, department, faculty, level, verification_status, verified_at")
      .eq("user_id", profileId)
      .maybeSingle();
    if (profileError || studentError) {
      return fail("internal_error", "Could not load student profile");
    }
    if (!profile) return fail("not_found", "Student profile is unavailable");
    return ok({ profile, student_profile: student ?? null });
  });
}

/** PATCH /api/v1/student/profile — update own profile (allowlisted fields only). */
export function PATCH(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:profile:mutation`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    }
    const supabase = await createTypedClient();
    // Split into profiles vs student_profiles fields (typed).
    type ProfileUpdate = { first_name?: string; last_name?: string; phone?: string | null; avatar_url?: string };
    type StudentUpdate = { matric_number?: string | null; department?: string | null; faculty?: string | null; level?: string | null; university_id?: string | null };
    const profileFields: ProfileUpdate = {};
    const studentFields: StudentUpdate = {};
    for (const [k, v] of Object.entries(parsed.data)) {
      if (k === "first_name" || k === "last_name") (profileFields as Record<string, string>)[k] = v as string;
      else if (k === "phone") profileFields.phone = v as string | null;
      else if (k === "avatar_url") profileFields.avatar_url = v as string;
      else if (k === "matric_number" || k === "department" || k === "faculty" || k === "level") (studentFields as Record<string, string | null>)[k] = v as string | null;
      else if (k === "university_id") studentFields.university_id = (v as string | null) ?? null;
    }
    if (Object.keys(profileFields).length > 0) {
      const { error } = await supabase.from("profiles").update(profileFields).eq("id", profileId);
      if (error) return fail("internal_error", "Update failed");
    }
    if (Object.keys(studentFields).length > 0) {
      // Phase 2 fix: use upsert instead of update. The student_profiles row
      // may not exist yet (no trigger creates it at registration — only
      // profiles + user_roles are auto-provisioned). Upsert with
      // onConflict:'user_id' inserts a new row if none exists, or updates
      // the existing one. The unique index student_profiles_user_id_key
      // backs the conflict target.
      const { error } = await supabase
        .from("student_profiles")
        .upsert({ user_id: profileId, ...studentFields }, { onConflict: "user_id" });
      if (error) {
        if (error.code === "23503") return fail("validation_failed", "Invalid foreign key reference", { details: error.message });
        return fail("internal_error", "Update failed");
      }
    }
    // Audit the profile update via the trusted function (user-level event).
    await supabase.rpc("log_audit_event", {
      p_action: "user.profile_update",
      p_resource_type: "profile",
      p_resource_id: profileId,
      p_severity: "info",
    });
    return ok({ updated: true });
  });
}
