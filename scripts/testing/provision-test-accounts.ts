import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { createClient, type User } from "@supabase/supabase-js";

loadEnv({ path: ".env.test.local" });

const TEST_PROJECT_REF = "mmepornkpjfuvsmbzrlg";
const CONFIRMATION = process.env.NETLODGE_TEST_PROVISION_CONFIRM;
const ONLY_EMAIL = process.env.NETLODGE_TEST_PROVISION_EMAIL?.trim().toLowerCase();
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SECRET =
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const CREDENTIALS_ENCRYPTION_KEY = process.env.NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY;

type Fixture = {
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  existingSyntheticIdentity?: boolean;
  studentUniversity?: "University of Lagos" | "Enugu State University of Science and Technology";
};

const FIXTURES: Fixture[] = [
  {
    email: "phase2-owner-20261209@netlodge.invalid",
    firstName: "TEST",
    lastName: "Landlord",
    role: "landlord",
    existingSyntheticIdentity: true,
  },
  {
    email: "phase2-coowner-20261209@netlodge.invalid",
    firstName: "TEST",
    lastName: "Co-Landlord",
    role: "landlord",
    existingSyntheticIdentity: true,
  },
  {
    email: "phase2-agent-20261209@netlodge.invalid",
    firstName: "TEST",
    lastName: "Agent",
    role: "agent",
    existingSyntheticIdentity: true,
  },
  {
    email: "qa-student-unilag@netlodge.invalid",
    firstName: "QA Student",
    lastName: "UNILAG",
    role: "student",
    studentUniversity: "University of Lagos",
  },
  {
    email: "qa-student-esut@netlodge.invalid",
    firstName: "QA Student",
    lastName: "ESUT",
    role: "student",
    studentUniversity: "Enugu State University of Science and Technology",
  },
  {
    email: "qa-support-admin@netlodge.invalid",
    firstName: "QA Support",
    lastName: "Administrator",
    role: "support_admin",
  },
  {
    email: "qa-finance-admin@netlodge.invalid",
    firstName: "QA Finance",
    lastName: "Administrator",
    role: "finance_admin",
  },
  {
    email: "qa-operations-admin@netlodge.invalid",
    firstName: "QA Operations",
    lastName: "Administrator",
    role: "operations_admin",
  },
  {
    email: "qa-verification-officer@netlodge.invalid",
    firstName: "QA Verification",
    lastName: "Officer",
    role: "verification_officer",
  },
  {
    email: "nessajoy2025@gmail.com",
    firstName: "Verification",
    lastName: "Officer",
    role: "verification_officer",
  },
  {
    email: "qa-risk-admin@netlodge.invalid",
    firstName: "QA Risk",
    lastName: "Administrator",
    role: "risk_admin",
  },
  {
    email: "qa-support-supervisor@netlodge.invalid",
    firstName: "QA Support",
    lastName: "Supervisor",
    role: "support_supervisor",
  },
  {
    email: "qa-super-admin@netlodge.invalid",
    firstName: "QA Super",
    lastName: "Administrator",
    role: "super_admin",
  },
];

function requireEnvironment(): void {
  if (CONFIRMATION !== TEST_PROJECT_REF) {
    throw new Error(
      `Refusing to provision accounts. Set NETLODGE_TEST_PROVISION_CONFIRM=${TEST_PROJECT_REF} only after checking the TEST project.`,
    );
  }

  if (!CREDENTIALS_ENCRYPTION_KEY || CREDENTIALS_ENCRYPTION_KEY.length < 32) {
    throw new Error("NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY must be set and contain at least 32 characters.");
  }

  if (!SUPABASE_URL || !SUPABASE_SECRET) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) in .env.test.local.",
    );
  }

  const url = new URL(SUPABASE_URL);
  if (
    url.protocol !== "https:" ||
    url.hostname !== `${TEST_PROJECT_REF}.supabase.co`
  ) {
    throw new Error(
      `Refusing to use non-TEST Supabase URL: ${url.hostname}`,
    );
  }
}

async function main(): Promise<void> {
  requireEnvironment();

  const supabase = createClient(SUPABASE_URL!, SUPABASE_SECRET!, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const [{ data: roleRows, error: roleError }, { data: universities, error: universityError }] =
    await Promise.all([
      supabase.from("roles").select("id, name"),
      supabase
        .from("universities")
        .select("id, name")
        .in("name", [
          "University of Lagos",
          "Enugu State University of Science and Technology",
        ]),
    ]);

  if (roleError) throw roleError;
  if (universityError) throw universityError;

  const roleIds = new Map((roleRows ?? []).map((role) => [role.name, role.id]));
  const universityIds = new Map(
    (universities ?? []).map((university) => [university.name, university.id]),
  );

  const selectedFixtures = ONLY_EMAIL
    ? FIXTURES.filter((fixture) => fixture.email.toLowerCase() === ONLY_EMAIL)
    : FIXTURES;
  if (ONLY_EMAIL && selectedFixtures.length === 0) {
    throw new Error(`No TEST account fixture found for ${ONLY_EMAIL}.`);
  }

  for (const fixture of selectedFixtures) {
    if (!roleIds.has(fixture.role)) {
      throw new Error(`Required role is missing from TEST: ${fixture.role}`);
    }
    if (
      fixture.studentUniversity &&
      !universityIds.has(fixture.studentUniversity)
    ) {
      throw new Error(
        `Required TEST university is missing: ${fixture.studentUniversity}`,
      );
    }
  }

  const existingUsers: User[] = [];
  const usersPerPage = 500;
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: usersPerPage,
    });
    if (error) throw error;
    existingUsers.push(...data.users);
    if (data.users.length < usersPerPage) break;
  }
  const credentials: Array<{
    email: string;
    password: string;
    role: string;
    note: string;
  }> = [];

  for (const fixture of selectedFixtures) {
    let authUser = existingUsers.find(
      (user) => user.email?.toLowerCase() === fixture.email.toLowerCase(),
    );
    const password = randomBytes(32).toString("base64url");

    if (fixture.existingSyntheticIdentity && !authUser) {
      throw new Error(
        `Expected existing synthetic TEST identity is missing: ${fixture.email}. No replacement was created.`,
      );
    }

    if (authUser && !fixture.existingSyntheticIdentity) {
      if (authUser.app_metadata?.netlodge_test_fixture !== true) {
        throw new Error(
          `Refusing to modify an existing non-fixture Auth user: ${fixture.email}`,
        );
      }
    }

    if (!authUser) {
      const { data, error } = await supabase.auth.admin.createUser({
        email: fixture.email,
        password,
        email_confirm: true,
        user_metadata: {
          first_name: fixture.firstName,
          last_name: fixture.lastName,
        },
        app_metadata: {
          netlodge_test_fixture: true,
          netlodge_test_project_ref: TEST_PROJECT_REF,
        },
      });
      if (error) throw error;
      authUser = data.user;
    } else {
      const { data: profileBeforeRotation, error: profileCheckError } =
        await supabase
          .from("profiles")
          .select("id, account_status")
          .eq("auth_user_id", authUser.id)
          .maybeSingle();

      if (profileCheckError) throw profileCheckError;
      if (!profileBeforeRotation || profileBeforeRotation.account_status !== "active") {
        throw new Error(
          `Existing synthetic account is not linked to an active profile: ${fixture.email}`,
        );
      }

      const { data: activeRole, error: activeRoleError } = await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", profileBeforeRotation.id)
        .eq("role_id", roleIds.get(fixture.role)!)
        .eq("status", "active")
        .maybeSingle();

      if (activeRoleError) throw activeRoleError;
      if (!activeRole) {
        throw new Error(
          `Existing synthetic identity does not already hold expected role ${fixture.role}: ${fixture.email}`,
        );
      }

      const { data, error } = await supabase.auth.admin.updateUserById(
        authUser.id,
        {
          password,
          email_confirm: true,
          app_metadata: {
            ...authUser.app_metadata,
            netlodge_test_fixture: true,
            netlodge_test_project_ref: TEST_PROJECT_REF,
          },
        },
      );
      if (error) throw error;
      authUser = data.user;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, account_status")
      .eq("auth_user_id", authUser.id)
      .single();

    if (profileError) throw profileError;

    // These accounts are deliberately synthetic and TEST-only. Activate their
    // application profile so authenticated board tests can exercise real guards.
    if (profile.account_status !== "active") {
      const { error: activateError } = await supabase
        .from("profiles")
        .update({
          account_status: "active",
          email_verified_at: new Date().toISOString(),
        })
        .eq("id", profile.id)
        .eq("auth_user_id", authUser.id);
      if (activateError) throw activateError;
    }

    const roleId = roleIds.get(fixture.role)!;
    const { data: currentAssignment, error: assignmentReadError } =
      await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", profile.id)
        .eq("role_id", roleId)
        .eq("status", "active")
        .maybeSingle();

    if (assignmentReadError) throw assignmentReadError;

    if (!currentAssignment) {
      const { error } = await supabase.from("user_roles").insert({
        user_id: profile.id,
        role_id: roleId,
        status: "active",
        assigned_by: null,
      });
      if (error) throw error;
    }

    if (fixture.role === "student") {
      const { error } = await supabase.from("student_profiles").upsert(
        {
          user_id: profile.id,
          university_id: universityIds.get(fixture.studentUniversity!)!,
          department: "TEST DATA — Mechanical Engineering",
          faculty: "TEST DATA — Engineering",
          level: "TEST",
          verification_status: "not_submitted",
        },
        { onConflict: "user_id", ignoreDuplicates: true },
      );
      if (error) throw error;
    } else if (fixture.role === "landlord") {
      const { error } = await supabase.from("landlord_profiles").upsert(
        { user_id: profile.id, company_name: "NetLodge TEST Landlord" },
        { onConflict: "user_id", ignoreDuplicates: true },
      );
      if (error) throw error;
    } else if (fixture.role === "agent") {
      const { error } = await supabase.from("agent_profiles").upsert(
        { user_id: profile.id, professional_title: "TEST Property Agent" },
        { onConflict: "user_id", ignoreDuplicates: true },
      );
      if (error) throw error;
    }

    credentials.push({
      email: fixture.email,
      password,
      role: fixture.role,
      note: fixture.existingSyntheticIdentity
        ? "Existing synthetic TEST identity; password rotated for this provisioning run."
        : "Synthetic TEST-only identity; email confirmation is pre-confirmed and no email is sent.",
    });
  }

  const outputDirectory = resolve(".local");
  mkdirSync(outputDirectory, { recursive: true, mode: 0o700 });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputPath = resolve(
    outputDirectory,
    `netlodge-test-accounts-${timestamp}.json.enc`,
  );
  const payload = Buffer.from(
    JSON.stringify(
      {
        environment: "TEST ONLY",
        projectRef: TEST_PROJECT_REF,
        generatedAt: new Date().toISOString(),
        warning:
          "Contains privileged TEST credentials. Decrypt locally; never commit or reuse in Production.",
        accounts: credentials,
      },
      null,
      2,
    ),
    "utf8",
  );
  const encryptionKey = createHash("sha256")
    .update(CREDENTIALS_ENCRYPTION_KEY!, "utf8")
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
  const encryptedEnvelope = {
    algorithm: "aes-256-gcm",
    keyDerivation: "sha256",
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };

  writeFileSync(outputPath, JSON.stringify(encryptedEnvelope, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
  chmodSync(outputPath, 0o600);

  console.info(`Provisioned and role-checked ${credentials.length} TEST accounts.`);
  console.info(`Encrypted credential file written with owner-only permissions: ${outputPath}`);
  console.info("Passwords were encrypted with AES-256-GCM and were not printed.");
  console.info("root_admin and service_worker were intentionally excluded.");
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Unknown provisioning failure";
  console.error(`TEST account provisioning failed: ${message}`);
  process.exitCode = 1;
});
