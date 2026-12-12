/**
 * Phase 5.4 — Verification API HTTP integration tests.
 * Tests authentication, case ownership, submission, resubmission, document upload,
 * cross-user denial, and private evidence isolation.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SVC = process.env.SUPABASE_SECRET_KEY!;
const BASE = "http://localhost:3001";
const admin = createClient(URL, SVC, { auth: { persistSession: false } });
let P = 0, F = 0;
function check(l: string, c: boolean, d = "") { if (c) { P++; console.log(`  PASS  ${l}`); } else { F++; console.log(`  FAIL  ${l}  ${d}`); } }

async function signIn(email: string, pw: string): Promise<string> {
  const jar = new Map<string, string>();
  const s = createServerClient(URL, ANON, { cookies: { getAll: () => Array.from(jar.entries()).map(([n, v]) => ({ name: n, value: v })), setAll: (ts) => ts.forEach(({ name, value }) => jar.set(name, value)) } });
  const { error } = await s.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`signin: ${error.message}`);
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}
async function req(method: string, path: string, cookie: string | null, body?: unknown) {
  const h: Record<string, string> = {};
  if (cookie) h["cookie"] = cookie;
  if (body) h["content-type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j: unknown = null; try { j = JSON.parse(await r.text()); } catch {}
  return { status: r.status, json: j };
}
async function reqMultipart(path: string, cookie: string, evidenceType: "identity" | "address" | "student_id" = "student_id") {
  const form = new FormData();
  form.append("file", new Blob(["NetLodge test evidence"], { type: "image/png" }), "student-id.png");
  form.append("evidence_type", evidenceType);
  const headers: Record<string, string> = { cookie };
  const response = await fetch(`${BASE}${path}`, { method: "POST", headers, body: form });
  let json: unknown = null; try { json = JSON.parse(await response.text()); } catch {}
  return { status: response.status, json };
}

async function reqAvatar(cookie: string) {
  const form = new FormData();
  const minPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  form.append("file", new Blob([minPng], { type: "image/png" }), "avatar.png");
  const response = await fetch(`${BASE}/api/v1/student/avatar`, { method: "POST", headers: { cookie }, body: form });
  let json: unknown = null; try { json = JSON.parse(await response.text()); } catch {}
  return { status: response.status, json };
}
async function main() {
  console.log("=== Phase 5.4 Verification API HTTP Tests ===\n");
  const ts = Date.now();
  const users: { email: string; pw: string; id: string }[] = [];
  for (const n of ["verA", "verB", "nonver", "officer", "officer2", "superAdmin", "landlord", "agent"]) {
    const e = `${n}_${ts}@test.netlodge`;
    const { data, error } = await admin.auth.admin.createUser({ email: e, password: "Test1234!", email_confirm: true });
    if (error) { console.log(`FAIL create ${n}: ${error.message}`); process.exit(1); }
    users.push({ email: e, pw: "Test1234!", id: data.user.id });
  }
  const [vA, vB, nonV, officer, officer2, superAdmin, landlord, agent] = users;
  const { data: roles } = await admin.from("roles").select("id, name") .in("name", ["student", "landlord", "agent", "verification_officer", "super_admin"]);
  const studentRoleId = roles?.find((r) => r.name === "student")?.id;
  const officerRoleId = roles?.find((r) => r.name === "verification_officer")?.id;
  const superAdminRoleId = roles?.find((r) => r.name === "super_admin")?.id;
  const landlordRoleId = roles?.find((r) => r.name === "landlord")?.id;
  const agentRoleId = roles?.find((r) => r.name === "agent")?.id;
  if (!studentRoleId || !officerRoleId || !superAdminRoleId || !landlordRoleId || !agentRoleId) {
    throw new Error("Required verification test roles are missing");
  }
  for (const u of users) {
    const { data: p, error: profileError } = await admin.from("profiles").select("id").eq("auth_user_id", u.id).single();
    if (profileError || !p) throw new Error(`Could not provision profile for ${u.email}: ${profileError?.message ?? "not found"}`);
    await admin.from("profiles").update({ account_status: "active", first_name: u.email.split("_")[0], last_name: "Applicant", email: u.email }).eq("id", p.id);
    if (u !== nonV) {
      const roleId = (u === officer || u === officer2) ? officerRoleId
        : u === superAdmin ? superAdminRoleId
        : u === landlord ? landlordRoleId
        : u === agent ? agentRoleId
        : studentRoleId;
      const { data: existingRole, error: existingRoleError } = await admin.from("user_roles").select("id").eq("user_id", p.id).eq("role_id", roleId).eq("status", "active").maybeSingle();
      if (existingRoleError) throw new Error(`Could not inspect test role for ${u.email}: ${existingRoleError.message}`);
      if (!existingRole) {
        const { error: roleError } = await admin.from("user_roles").insert({ user_id: p.id, role_id: roleId, status: "active" });
        if (roleError) throw new Error(`Could not assign test role for ${u.email}: ${roleError.message}`);
      }
      if (u === vA || u === vB) await admin.from("student_profiles").upsert({ user_id: p.id });
    }
  }

  const cA = await signIn(vA.email, vA.pw);
  const cB = await signIn(vB.email, vB.pw);
  const cN = await signIn(nonV.email, nonV.pw);
  const cO = await signIn(officer.email, officer.pw);
  const cO2 = await signIn(officer2.email, officer2.pw);
  const cSA = await signIn(superAdmin.email, superAdmin.pw);
  const cL = await signIn(landlord.email, landlord.pw);
  const cAgent = await signIn(agent.email, agent.pw);

  console.log("\\n=== Student profile photo persistence ===");
  const avatarUpload = await reqAvatar(cA);
  const uploadedAvatarUrl = (avatarUpload.json as { data?: { avatar_url?: string } })?.data?.avatar_url;
  const { data: persistedAvatar } = await admin.from("profiles").select("avatar_url").eq("auth_user_id", vA.id).single();
  check("student avatar upload returns a public image URL → 200", avatarUpload.status === 200 && typeof uploadedAvatarUrl === "string" && uploadedAvatarUrl.startsWith("http"), `got ${avatarUpload.status}`);
  check("student avatar upload persists the profile URL", !!uploadedAvatarUrl && persistedAvatar?.avatar_url === uploadedAvatarUrl);

  console.log("=== Authentication ===");
  check("unauthenticated GET verification → 401", (await req("GET", "/api/v1/verification", null)).status === 401);
  check("authenticated non-student GET verification → 200", (await req("GET", "/api/v1/verification", cN)).status === 200);
  check("student A GET verification → 200", (await req("GET", "/api/v1/verification", cA)).status === 200);
  check("student A GET requirements → 200", (await req("GET", "/api/v1/verification/requirements", cA)).status === 200);
  check("verification officer GET review queue → 200", (await req("GET", "/api/v1/admin/verification/cases", cO)).status === 200);
  check("student cannot access officer review queue → 403", (await req("GET", "/api/v1/admin/verification/cases", cA)).status === 403);
  const reviewerDirectory = await req("GET", "/api/v1/admin/verification/reviewers?entity_type=student", cO);
  check("verification officer can load eligible student reviewers → 200", reviewerDirectory.status === 200, `got ${reviewerDirectory.status}`);

  console.log("\n=== Case submission ===");
  const rSubmit = await req("POST", "/api/v1/verification/cases", cA, { entity_type: "student" });
  check("student A POST case → 201", rSubmit.status === 201, `got ${rSubmit.status}`);
  const caseId = (rSubmit.json as { data?: { id?: string } })?.data?.id;
  // Duplicate
  const rDup = await req("POST", "/api/v1/verification/cases", cA, { entity_type: "student" });
  check("duplicate case → 409", rDup.status === 409, `got ${rDup.status}`);

  console.log("\n=== Case listing + detail ===");
  check("student A GET cases → 200", (await req("GET", "/api/v1/verification/cases", cA)).status === 200);
  const studentRequirements = await req("GET", "/api/v1/verification/requirements", cA);
  const landlordRequirements = await req("GET", "/api/v1/verification/requirements", cL);
  const agentRequirements = await req("GET", "/api/v1/verification/requirements", cAgent);
  check("student requirements include identity, student ID and address", ((studentRequirements.json as { data?: { requirements?: { student?: { required_documents?: Array<{ evidence_type: string }> } } } })?.data?.requirements?.student?.required_documents ?? []).length === 3);
  check("landlord requirements include identity evidence", ((landlordRequirements.json as { data?: { requirements?: { landlord?: { required_documents?: Array<{ evidence_type: string }> } } } })?.data?.requirements?.landlord?.required_documents ?? []).map(d => d.evidence_type).join(",") === "identity");
  check("landlord property requirements include ownership evidence", ((landlordRequirements.json as { data?: { requirements?: { property?: { required_documents?: Array<{ evidence_type: string }> } } } })?.data?.requirements?.property?.required_documents ?? []).some(d => d.evidence_type === "ownership"));
  check("agent requirements include identity evidence", ((agentRequirements.json as { data?: { requirements?: { agent?: { required_documents?: Array<{ evidence_type: string }> } } } })?.data?.requirements?.agent?.required_documents ?? []).map(d => d.evidence_type).join(",") === "identity");
  check("student A GET own case → 200", (await req("GET", `/api/v1/verification/cases/${caseId}`, cA)).status === 200);
  // IDOR: student B tries student A's case
  check("student B CANNOT see student A's case → 404", (await req("GET", `/api/v1/verification/cases/${caseId}`, cB)).status === 404);
  const rSubmitB = await req("POST", "/api/v1/verification/cases", cB, { entity_type: "student" });
  const caseIdB = (rSubmitB.json as { data?: { id?: string } })?.data?.id;
  check("student B can create a separate case for bulk-assignment coverage", rSubmitB.status === 201 && !!caseIdB, `got ${rSubmitB.status}`);
  const { data: profileB } = await admin.from("profiles").select("id").eq("auth_user_id", vB.id).single();
  const directClientB = createClient(URL, ANON, { auth: { persistSession: false } });
  await directClientB.auth.signInWithPassword({ email: vB.email, password: vB.pw });
  const { error: crossCaseInsertError } = await directClientB.from("verification_documents").insert({
    verification_case_id: caseId,
    evidence_type: "identity",
    storage_path: `${caseId}/${crypto.randomUUID()}`,
    uploaded_by: profileB?.id,
  });
  check("student B cannot forge document metadata for student A's case via PostgREST", !!crossCaseInsertError);

  console.log("\n=== Documents ===");
  // Upload auth
  const rUpload = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
    content_type: "image/png", file_size: 50000, evidence_type: "identity",
  });
  check("upload auth → 200", rUpload.status === 200, `got ${rUpload.status}`);
  const storagePath = (rUpload.json as { data?: { storage_path?: string } })?.data?.storage_path;
  check("storage_path starts with caseId", storagePath?.startsWith(`${caseId}/`) ?? false, `got ${storagePath}`);

  // Upload actual file to Supabase Storage
  let identityDocumentId: string | undefined;
  let studentIdDocumentId: string | undefined;
  let addressDocumentId: string | undefined;
  if (storagePath) {
    const minPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const { error: upErr } = await admin.storage.from("verification-evidence").upload(storagePath, new Uint8Array(minPng), { contentType: "image/png" });
    check("file uploaded to storage", !upErr, `error: ${upErr?.message}`);
    // The signed URL is not a MIME enforcement boundary: inspect the stored
    // object's actual metadata when the client registers the evidence.
    const rMismatchAuth = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
      content_type: "image/png", file_size: minPng.length, evidence_type: "identity",
    });
    const mismatchPath = (rMismatchAuth.json as { data?: { storage_path?: string } })?.data?.storage_path;
    if (mismatchPath) {
      const { error: mismatchUploadErr } = await admin.storage.from("verification-evidence")
        .upload(mismatchPath, new Uint8Array(minPng), { contentType: "image/svg+xml" });
      if (mismatchUploadErr) {
        check("storage rejects unsupported SVG MIME upload", true);
      } else {
        const mismatchRegister = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
          storage_path: mismatchPath, evidence_type: "identity",
        });
        check("registration rejects actual SVG metadata → 400", mismatchRegister.status === 400 || mismatchRegister.status === 422, `got ${mismatchRegister.status}`);
        await admin.storage.from("verification-evidence").remove([mismatchPath]);
      }
    } else {
      check("mismatched MIME upload authorization created", false);
    }
    // Register
    const rReg = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
      storage_path: storagePath, evidence_type: "identity",
    });
    check("register document → 201", rReg.status === 201, `got ${rReg.status}`);
    identityDocumentId = (rReg.json as { data?: { id?: string } })?.data?.id;
    const rMultipart = await reqMultipart(`/api/v1/verification/cases/${caseId}/documents`, cA);
    check("same-origin multipart upload → 201", rMultipart.status === 201, `got ${rMultipart.status}`);
    studentIdDocumentId = (rMultipart.json as { data?: { id?: string } })?.data?.id;
    const rAddressMultipart = await reqMultipart(`/api/v1/verification/cases/${caseId}/documents`, cA, "address");
    check("address proof multipart upload → 201", rAddressMultipart.status === 201, `got ${rAddressMultipart.status}`);
    addressDocumentId = (rAddressMultipart.json as { data?: { id?: string } })?.data?.id;
    // List documents
    check("list documents → 200", (await req("GET", `/api/v1/verification/cases/${caseId}/documents`, cA)).status === 200);
    // Cross-user document access
    check("student B CANNOT list student A's documents → 404", (await req("GET", `/api/v1/verification/cases/${caseId}/documents`, cB)).status === 404);
    // Signed download URL
    if (identityDocumentId) {
      const rDl = await req("GET", `/api/v1/verification/cases/${caseId}/documents/${identityDocumentId}`, cA);
      check("signed download URL → 200", rDl.status === 200, `got ${rDl.status}`);
      // Cross-user download
      check("student B CANNOT download student A's doc → 404", (await req("GET", `/api/v1/verification/cases/${caseId}/documents/${identityDocumentId}`, cB)).status === 404);
      const officerDetail = await req("GET", `/api/v1/admin/verification/cases/${caseId}`, cO);
      check("verification officer GET authorized case detail → 200", officerDetail.status === 200, `got ${officerDetail.status}`);
      const officerCase = (officerDetail.json as { data?: { applicant?: { email?: string }; documents?: unknown[] } })?.data;
      check("officer case detail resolves applicant identity", officerCase?.applicant?.email?.toLowerCase() === vA.email.toLowerCase());
      check("officer case detail lists all required evidence", (officerCase?.documents?.length ?? 0) >= 3);
      const officerDownload = await req("GET", `/api/v1/admin/verification/cases/${caseId}/documents/${identityDocumentId}`, cO);
      check("verification officer can download authorized evidence → 200", officerDownload.status === 200, `got ${officerDownload.status}`);
      // Keep evidence attached for the document-by-document review lifecycle below.
    }
  }

  console.log("\n=== Invalid upload ===");
  // Invalid MIME type
  const rBadMime = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
    content_type: "image/svg+xml", file_size: 1000, evidence_type: "identity",
  });
  check("SVG rejected", rBadMime.status === 400 || rBadMime.status === 422, `got ${rBadMime.status}`);
  // Oversized
  const rBig = await req("POST", `/api/v1/verification/cases/${caseId}/documents`, cA, {
    content_type: "image/png", file_size: 20 * 1024 * 1024, evidence_type: "identity",
  });
  check("oversized rejected", rBig.status === 400 || rBig.status === 422, `got ${rBig.status}`);

  console.log("\n=== Resubmission ===");
  // Can't resubmit a pending case
  const rResub = await req("PATCH", `/api/v1/verification/cases/${caseId}`, cA, { resubmit: true });
  check("cannot resubmit pending case → 409", rResub.status === 409, `got ${rResub.status}`);

  const submitCase = await req("PATCH", `/api/v1/verification/cases/${caseId}`, cA, { submit_for_review: true });
  check("applicant submits complete evidence → 200", submitCase.status === 200, `got ${submitCase.status}`);
  const bIdentity = await reqMultipart(`/api/v1/verification/cases/${caseIdB}/documents`, cB, "identity");
  const bStudentId = await reqMultipart(`/api/v1/verification/cases/${caseIdB}/documents`, cB, "student_id");
  const bAddress = await reqMultipart(`/api/v1/verification/cases/${caseIdB}/documents`, cB, "address");
  check("student B uploads required evidence for bulk case", bIdentity.status === 201 && bStudentId.status === 201 && bAddress.status === 201);
  const submitCaseB = await req("PATCH", `/api/v1/verification/cases/${caseIdB}`, cB, { submit_for_review: true });
  check("student B submits second case for bulk assignment", submitCaseB.status === 200, `got ${submitCaseB.status}`);

      const { data: officerProfile } = await admin.from("profiles").select("id").eq("auth_user_id", officer.id).single();
      const metrics = await req("GET", "/api/v1/admin/verification/metrics", cO);
      const metricCounts = (metrics.json as { data?: { verification_cases?: Record<string, number> } })?.data?.verification_cases;
      check("verification metrics returns complete status counts", metrics.status === 200 && ["pending", "under_review", "approved", "rejected", "resubmission_required"].every(key => typeof metricCounts?.[key] === "number"), `got ${metrics.status}`);
      const assignment = await req("POST", "/api/v1/admin/verification/cases/bulk-assign", cO, { case_ids: [caseId, caseIdB!], reviewer_id: officerProfile?.id, note: "Bulk reviewer assignment test" });
      check("authorized reviewer can claim queue ownership", assignment.status === 200, `got ${assignment.status}`);
      const { data: applicantProfile } = await admin.from("profiles").select("first_name, last_name, email").eq("auth_user_id", vA.id).single();
      const fullApplicantName = [applicantProfile?.first_name, applicantProfile?.last_name].filter(Boolean).join(" ");
      const searchedQueue = await req("GET", `/api/v1/admin/verification/cases?status=pending&q=${encodeURIComponent(fullApplicantName)}&per_page=20`, cO);
      const searchedBody = searchedQueue.json as { data?: Array<{ id: string; assignment?: { reviewer?: { email?: string } } | null }>; meta?: { pagination?: { total?: number } } };
      check("queue search finds an applicant by full name", searchedQueue.status === 200 && (searchedBody.data?.some(item => item.id === caseId) ?? false));
      const emailSearch = await req("GET", `/api/v1/admin/verification/cases?status=pending&q=${encodeURIComponent(vA.email)}&per_page=20`, cO);
      const emailSearchBody = emailSearch.json as { data?: Array<{ id: string }> };
      check("queue search finds an applicant by email", emailSearch.status === 200 && (emailSearchBody.data?.some(item => item.id === caseId) ?? false));
      const today = new Date().toISOString().slice(0, 10);
      const dateFilteredQueue = await req("GET", `/api/v1/admin/verification/cases?status=pending&date_from=${today}&date_to=${today}&per_page=20`, cO);
      const dateFilteredBody = dateFilteredQueue.json as { data?: Array<{ id: string }> };
      check("queue date range includes cases submitted today", dateFilteredQueue.status === 200 && (dateFilteredBody.data?.some(item => item.id === caseId) ?? false));
      const assignedQueue = await req("GET", "/api/v1/admin/verification/cases?status=pending&per_page=20", cO);
      const assignedQueueBody = assignedQueue.json as { data?: Array<{ id: string; assignment?: { reviewer?: { email?: string } } | null }>; meta?: { pagination?: { total?: number } } };
      check("queue response includes reviewer ownership and pagination metadata", assignedQueue.status === 200 && assignedQueueBody.data?.find(item => item.id === caseId)?.assignment?.reviewer?.email === officer.email && typeof assignedQueueBody.meta?.pagination?.total === "number");
      check("different reviewer cannot start an assigned case", (await req("POST", `/api/v1/admin/verification/cases/${caseId}/start-review`, cO2)).status === 403);
      const assignedDetail = await req("GET", `/api/v1/admin/verification/cases/${caseId}`, cO);
      const assignedCase = (assignedDetail.json as { data?: { assignment?: { reviewer?: { email?: string } } | null; assignment_history?: unknown[] } })?.data;
      check("case detail shows current reviewer and ownership history", assignedCase?.assignment?.reviewer?.email === officer.email && (assignedCase.assignment_history?.length ?? 0) >= 1);
      const unassign = await req("POST", "/api/v1/admin/verification/cases/bulk-assign", cO, { case_ids: [caseId, caseIdB!], reviewer_id: null, note: "Release cases after ownership test" });
      check("reviewer can release ownership", unassign.status === 200, `got ${unassign.status}`);
      const unassignedDetail = await req("GET", `/api/v1/admin/verification/cases/${caseId}`, cO);
      const unassignedCase = (unassignedDetail.json as { data?: { assignment?: unknown; assignment_history?: unknown[] } })?.data;
      check("unassignment is retained in ownership history", unassignedCase?.assignment == null && (unassignedCase?.assignment_history?.length ?? 0) >= 2);


  console.log("\n=== Document-by-document review and targeted resubmission ===");
  const rStartReview = await req("POST", `/api/v1/admin/verification/cases/${caseId}/start-review`, cO);
  check("verification officer starts pending case review → 200", rStartReview.status === 200, `got ${rStartReview.status}`);

  const officerApprove = await req("POST", `/api/v1/admin/verification/cases/${caseId}/approve`, cO, { reason: "Officer must not approve" });
  check("verification officer cannot approve the whole case → 403", officerApprove.status === 403, `got ${officerApprove.status}`);

  const rejectOneDoc = studentIdDocumentId
    ? await req("POST", `/api/v1/admin/verification/cases/${caseId}/documents/${studentIdDocumentId}/decision`, cO, {
        decision: "rejected",
        reason: "The student ID image is blurry; upload a clear image showing your full name and institution.",
      })
    : { status: 0, json: null };
  check("officer can reject one document with a specific reason → 200", rejectOneDoc.status === 200, `got ${rejectOneDoc.status}`);

  const rejectedList = await req("GET", `/api/v1/verification/cases/${caseId}/documents`, cA);
  const rejectedDocs = (rejectedList.json as { data?: Array<{ id: string; review_status?: string; review_reason?: string }> })?.data ?? [];
  check("applicant sees rejected document and exact reason", rejectedDocs.some(d => d.id === studentIdDocumentId && d.review_status === "rejected" && (d.review_reason ?? "").includes("blurry")));

  const correctedStudentId = await reqMultipart(`/api/v1/verification/cases/${caseId}/documents`, cA, "student_id");
  check("applicant replaces only rejected student ID → 201", correctedStudentId.status === 201, `got ${correctedStudentId.status}`);
  const correctedStudentIdDocId = (correctedStudentId.json as { data?: { id?: string } })?.data?.id;

  const afterReplacement = await req("GET", `/api/v1/admin/verification/cases/${caseId}`, cO);
  check("replacement upload returns case to resubmission_required", (afterReplacement.json as { data?: { status?: string } })?.data?.status === "resubmission_required");

  const resubmit = await req("PATCH", `/api/v1/verification/cases/${caseId}`, cA, { resubmit: true });
  check("applicant resubmits after replacing only rejected document → 200", resubmit.status === 200, `got ${resubmit.status}`);

  const secondReview = await req("POST", `/api/v1/admin/verification/cases/${caseId}/start-review`, cO);
  check("officer restarts review after targeted resubmission → 200", secondReview.status === 200, `got ${secondReview.status}`);

  for (const [label, documentId] of [["identity", identityDocumentId], ["address", addressDocumentId], ["corrected student ID", correctedStudentIdDocId]] as const) {
    const decision = documentId
      ? await req("POST", `/api/v1/admin/verification/cases/${caseId}/documents/${documentId}/decision`, cO, { decision: "approved" })
      : { status: 0, json: null };
    check(`officer individually approves ${label} → 200`, decision.status === 200, `got ${decision.status}`);
  }

  const finalApproval = await req("POST", `/api/v1/admin/verification/cases/${caseId}/approve`, cSA, { reason: "All required documents individually reviewed and accepted." });
  check("authorized super admin approves only after every document is approved → 200", finalApproval.status === 200, `got ${finalApproval.status}`);
  const rFinalCase = await req("GET", `/api/v1/admin/verification/cases/${caseId}`, cO);
  check("officer sees final approved case state", (rFinalCase.json as { data?: { status?: string } })?.data?.status === "approved");
  const { data: approvedProfile } = await admin.from("profiles").select("id").eq("auth_user_id", vA.id).single();
  const { data: approvedStudent } = approvedProfile
    ? await admin.from("student_profiles").select("verification_status, verified_at").eq("user_id", approvedProfile.id).single()
    : { data: null };
  check("final approval updates student's verification status", approvedStudent?.verification_status === "approved" && !!approvedStudent?.verified_at);

  // Cleanup
  if (caseId) {
    await admin.from("verification_cases").delete().eq("id", caseId);
  }
  for (const u of users) await admin.auth.admin.deleteUser(u.id);

  console.log(`\n==== VERIFICATION HTTP RESULT: ${P} passed, ${F} failed ====`);
  return F === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(1); });
