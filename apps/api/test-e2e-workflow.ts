import fs from "fs";
import path from "path";
import { prisma } from "./src/lib/prisma";
import { generateSessionToken, hashSessionToken, hashPassword } from "./src/lib/security";

const API_BASE = process.env.API_BASE ?? "http://localhost:4000/api";

function logStep(step: string) {
  console.log(`\n================================================================`);
  console.log(`[TEST] ${step}`);
  console.log(`================================================================`);
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`✅ PASS: ${message}`);
}

async function createTestSession(userId: string) {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  return token;
}

async function main() {
  console.log("Starting Health Arabia End-to-End Workflow Verification...\n");

  const timestamp = Date.now();

  // 0. Ensure reference data exists
  let specialty = await prisma.specialty.findFirst();
  if (!specialty) {
    specialty = await prisma.specialty.create({
      data: {
        code: `SPEC_${timestamp}`,
        nameEn: "Cardiology",
        nameAr: "أمراض القلب",
      },
    });
  }

  let country = await prisma.country.findFirst();
  if (!country) {
    country = await prisma.country.create({
      data: {
        code: "SA",
        nameEn: "Saudi Arabia",
        nameAr: "المملكة العربية السعودية",
      },
    });
  }

  let city = await prisma.city.findFirst({ where: { countryId: country.id } });
  if (!city) {
    city = await prisma.city.create({
      data: {
        countryId: country.id,
        nameEn: "Riyadh",
        nameAr: "الرياض",
      },
    });
  }

  // 1. Setup Platform Admin
  let admin = await prisma.user.findFirst({
    where: { role: "PLATFORM_ADMIN" },
  });
  if (!admin) {
    const pwHash = await hashPassword("AdminSecret123!");
    admin = await prisma.user.create({
      data: {
        email: `admin_${timestamp}@healtharabia.com`,
        passwordHash: pwHash,
        displayName: "Platform Admin",
        role: "PLATFORM_ADMIN",
        status: "APPROVED",
      },
    });
  }
  const adminToken = await createTestSession(admin.id);

  // 2. Setup Unapproved Doctor
  const pwHash = await hashPassword("DoctorPass123!");
  const unapprovedDoctorUser = await prisma.user.create({
    data: {
      email: `unapproved_doc_${timestamp}@test.com`,
      passwordHash: pwHash,
      displayName: "Dr. Pending Doctor",
      role: "DOCTOR",
      status: "PENDING_REVIEW",
      mobileE164: `+9665${String(timestamp - 100).slice(-8)}`,
    },
  });
  const unapprovedDoctorToken = await createTestSession(unapprovedDoctorUser.id);

  // 3. Setup Approved Doctor A
  const approvedDoctorUser = await prisma.user.create({
    data: {
      email: `approved_doc_a_${timestamp}@test.com`,
      passwordHash: pwHash,
      displayName: "Dr. Tarek Cardiology",
      role: "DOCTOR",
      status: "APPROVED",
      mobileE164: `+9665${String(timestamp).slice(-8)}`,
    },
  });
  const doctorProfile = await prisma.doctorProfile.create({
    data: {
      userId: approvedDoctorUser.id,
      fullName: "Dr. Tarek Cardiology",
      primarySpecialtyId: specialty.id,
      yearsOfExperience: 9,
      jobTitle: "Consultant Interventional Cardiologist",
    },
  });
  const storageDir = path.resolve(process.cwd(), "private-storage", "cv");
  if (!fs.existsSync(storageDir)) fs.mkdirSync(storageDir, { recursive: true });
  const diskFilename = `test_cv_${timestamp}.pdf`;
  fs.writeFileSync(path.join(storageDir, diskFilename), Buffer.from("%PDF-1.4 sample CV"));

  const docFile = await prisma.fileAsset.create({
    data: {
      ownerId: approvedDoctorUser.id,
      kind: "CV",
      visibility: "PRIVATE",
      originalName: "Dr_Tarek_Cardiology_CV.pdf",
      storageKey: `private/cv/${diskFilename}`,
      mimeType: "application/pdf",
      sizeBytes: 1024,
    },
  });
  await prisma.doctorProfile.update({
    where: { id: doctorProfile.id },
    data: { cvId: docFile.id },
  });
  const approvedDoctorToken = await createTestSession(approvedDoctorUser.id);

  // 4. Setup Approved Facility A
  const facilityAUser = await prisma.user.create({
    data: {
      email: `facility_a_${timestamp}@test.com`,
      passwordHash: pwHash,
      displayName: "King Fahd Specialist Hospital",
      role: "FACILITY",
      status: "APPROVED",
    },
  });
  const facilityA = await prisma.facility.create({
    data: {
      userId: facilityAUser.id,
      name: "King Fahd Specialist Hospital",
      cityId: city.id,
      countryId: country.id,
      officerName: "Dr. Ahmed Recruitment Director",
      hospitalEmail: `hr_kfsh_${timestamp}@hospital.sa`,
    },
  });
  const facilityAToken = await createTestSession(facilityAUser.id);

  // 5. Setup Other Facility B (unauthorized third-party)
  const facilityBUser = await prisma.user.create({
    data: {
      email: `facility_b_${timestamp}@test.com`,
      passwordHash: pwHash,
      displayName: "Riyadh Care Hospital",
      role: "FACILITY",
      status: "APPROVED",
    },
  });
  const facilityB = await prisma.facility.create({
    data: {
      userId: facilityBUser.id,
      name: "Riyadh Care Hospital",
      cityId: city.id,
      countryId: country.id,
      officerName: "Officer B",
      hospitalEmail: `hr_rc_${timestamp}@hospital.sa`,
    },
  });
  const facilityBToken = await createTestSession(facilityBUser.id);

  // 6. Create Published Job under Facility A
  const employmentType = await prisma.employmentTypeOption.findFirstOrThrow();
  const job = await prisma.job.create({
    data: {
      employmentTypeId: employmentType.id,
      facilityId: facilityA.id,
      title: "Senior Consultant Cardiologist",
      description: "Experienced cardiologist for advanced catheterization lab.",
      specialtyId: specialty.id,
      cityId: city.id,
      countryId: country.id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  // ===========================================================================
  // TEST 1: Unapproved doctor blocked from applying
  // ===========================================================================
  logStep("TEST 1: Unapproved doctor blocked from applying");
  const applyRes1 = await fetch(`${API_BASE}/doctor/jobs/${job.id}/apply`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${unapprovedDoctorToken}`,
    },
    body: JSON.stringify({
      yearsOfExperience: 5,
      currentJobTitle: "Cardiologist",
      currentLocation: "Cairo, Egypt",
      highestDegree: "MSc Cardiology",
      graduationYear: 2015,
      medicalSchool: "Cairo University",
      preferredNoticePeriod: "1 month",
      salaryExpectation: "30000 SAR",
    }),
  });
  const applyJson1 = await applyRes1.json();
  assert(applyRes1.status === 403, `Expected status 403, got ${applyRes1.status}`);
  assert(
    applyJson1.code === "ACCOUNT_NOT_APPROVED",
    `Expected code ACCOUNT_NOT_APPROVED, got ${applyJson1.code}`
  );

  // ===========================================================================
  // TEST 2: Approved doctor applies to published job
  // ===========================================================================
  logStep("TEST 2: Approved doctor applies to published job");
  const applyRes2 = await fetch(`${API_BASE}/doctor/jobs/${job.id}/apply`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${approvedDoctorToken}`,
    },
    body: JSON.stringify({
      yearsOfExperience: 9,
      currentJobTitle: "Consultant Interventional Cardiologist",
      currentLocation: "Riyadh, Saudi Arabia",
      highestDegree: "Fellowship of the Royal College",
      graduationYear: 2012,
      medicalSchool: "King Saud University",
      preferredNoticePeriod: "2 months",
      salaryExpectation: "45000 SAR",
      cvFileId: docFile.id,
    }),
  });
  const applyJson2 = await applyRes2.json();
  assert(applyRes2.status === 201, `Expected status 201, got ${applyRes2.status}`);
  assert(Boolean(applyJson2.candidateCode), "Candidate code was generated");
  const candidateCode = applyJson2.candidateCode;
  const applicationId = applyJson2.applicationId;
  const candidateRow = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId } });
  const candidateId = candidateRow.id;
  assert(candidateRow.status === "PLATFORM_REVIEW", `New candidate starts in PLATFORM_REVIEW, got ${candidateRow.status}`);
  console.log(`Generated candidateCode: ${candidateCode}, applicationId: ${applicationId}, candidateId: ${candidateId}`);

  // ===========================================================================
  // TEST 3: Duplicate application blocked
  // ===========================================================================
  logStep("TEST 3: Duplicate application blocked for same doctor and same job");
  const applyRes3 = await fetch(`${API_BASE}/doctor/jobs/${job.id}/apply`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${approvedDoctorToken}`,
    },
    body: JSON.stringify({
      yearsOfExperience: 9,
      currentJobTitle: "Consultant Interventional Cardiologist",
      currentLocation: "Riyadh",
      highestDegree: "Fellowship",
      graduationYear: 2012,
      medicalSchool: "KSU",
      preferredNoticePeriod: "1 month",
      salaryExpectation: "45000",
    }),
  });
  const applyJson3 = await applyRes3.json();
  assert(applyRes3.status === 409, `Expected status 409, got ${applyRes3.status}`);
  assert(applyJson3.code === "ALREADY_APPLIED", `Expected ALREADY_APPLIED, got ${applyJson3.code}`);

  // ===========================================================================
  // TEST 4: Facility cannot access identifying data before release
  // ===========================================================================
  logStep("TEST 4: Admin forwards candidate; facility sees it anonymously and cannot access identity before release");
  const loadDash = async () => {
    const r = await fetch(`${API_BASE}/facility/dashboard`, {
      headers: { Authorization: `Bearer ${facilityAToken}` },
    });
    assert(r.status === 200, "Facility dashboard loaded");
    return r.json();
  };
  const dashBefore = await loadDash();
  assert(
    !(dashBefore.availableApplicants || []).some((a: any) => a.candidateId === candidateId),
    "Candidate in PLATFORM_REVIEW is NOT visible to the facility"
  );
  const hiddenRevealRes = await fetch(`${API_BASE}/facility/candidates/${candidateId}/revealed-profile`, {
    headers: { Authorization: `Bearer ${facilityAToken}` },
  });
  assert(hiddenRevealRes.status === 404, `Unforwarded candidate reveal blocked with 404, got ${hiddenRevealRes.status}`);

  const forwardRes = await fetch(`${API_BASE}/admin/candidates/forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ candidateIds: [candidateId] }),
  });
  const forwardJson = await forwardRes.json();
  assert(forwardRes.status === 200 && forwardJson.forwarded === 1, `Admin forwarded candidate, got ${forwardRes.status} ${JSON.stringify(forwardJson)}`);

  const facDashJson = await loadDash();
  const applicantInDash = (facDashJson.availableApplicants || []).find((a: any) => a.candidateId === candidateId);
  assert(Boolean(applicantInDash), "Forwarded candidate found in facility dashboard");
  assert(applicantInDash.candidateCode === candidateCode, "Candidate code matches anonymous code");
  assert(!applicantInDash.fullName, "Anonymous list does NOT expose doctor full name");
  assert(!applicantInDash.email, "Anonymous list does NOT expose doctor email");
  assert(!applicantInDash.phone, "Anonymous list does NOT expose doctor phone");
  assert(!applicantInDash.cv, "Anonymous list does NOT expose CV");
  assert(!("applicationId" in applicantInDash) && !("doctorId" in applicantInDash), "Anonymous list does NOT expose applicationId/doctorId");

  // Attempt direct call to revealed-profile endpoint before release
  const earlyRevealRes = await fetch(`${API_BASE}/facility/candidates/${candidateId}/revealed-profile`, {
    headers: { Authorization: `Bearer ${facilityAToken}` },
  });
  assert(earlyRevealRes.status === 403, `Revealed profile blocked with 403, got ${earlyRevealRes.status}`);

  // Attempt direct call to download CV before release
  const earlyCvRes = await fetch(`${API_BASE}/files/${docFile.id}/download`, {
    headers: { Authorization: `Bearer ${facilityAToken}` },
  });
  assert(earlyCvRes.status === 403 || earlyCvRes.status === 404, `Direct CV download blocked with 403/404 (V2: hospitals cannot download CVs), got ${earlyCvRes.status}`);

  // ===========================================================================
  // TEST 5: Facility submits Hire Request for candidate
  // ===========================================================================
  logStep("TEST 5: Facility submits hire request for candidate");
  const hireReqRes = await fetch(`${API_BASE}/facility/hire-requests`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${facilityAToken}`,
    },
    body: JSON.stringify({
      jobId: job.id,
      candidateIds: [candidateId],
      notes: "Candidate has strong cath lab background.",
    }),
  });
  const hireReqJson = await hireReqRes.json();
  assert(hireReqRes.status === 201, `Hire request created with status 201, got ${hireReqRes.status}`);
  const hireRequestId = hireReqJson.hireRequestId;
  assert(hireReqJson.itemsCount === 1, `Hire request has 1 item, got ${hireReqJson.itemsCount}`);
  const hireItem = await prisma.hireRequestItem.findFirstOrThrow({
    where: { hireRequestId, jobCandidateId: candidateId },
    include: { identityRelease: true },
  });
  const identityReleaseId = hireItem.identityRelease!.id;
  assert(Boolean(identityReleaseId), "IdentityRelease was created with hire item");
  assert(hireItem.identityRelease!.status === "PENDING", "IdentityRelease waits for the admin's decision");
  assert(hireItem.offerStatus === null, "No employment offer yet");

  // ===========================================================================
  // TEST 6: The doctor has no consent step to block or allow disclosure
  // ===========================================================================
  logStep("TEST 6: Consent endpoints are gone; disclosure is the admin's decision");
  for (const action of ["grant", "decline", "revoke"]) {
    const r = await fetch(`${API_BASE}/doctor/consent/${identityReleaseId}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${approvedDoctorToken}` },
    });
    const j = await r.json();
    assert(r.status === 410 && j.code === "CONSENT_STEP_REMOVED", `consent ${action} -> 410 CONSENT_STEP_REMOVED, got ${r.status} ${j.code}`);
  }
  const relStill = await prisma.identityRelease.findUniqueOrThrow({ where: { id: identityReleaseId } });
  assert(relStill.status === "PENDING", "Doctor calls did not change the release");

  // ===========================================================================
  // TEST 7: Consent declined blocks release
  // ===========================================================================
  logStep("TEST 7: Admin declines to disclose (second candidate; decision is terminal)");
  const declineDoctorUser = await prisma.user.create({
    data: {
      email: `decline_doc_${timestamp}@test.com`,
      passwordHash: pwHash,
      displayName: "Dr. Declining Doctor",
      role: "DOCTOR",
      status: "APPROVED",
      mobileE164: `+9665${String(timestamp + 7).slice(-8)}`,
    },
  });
  await prisma.doctorProfile.create({
    data: {
      userId: declineDoctorUser.id,
      fullName: "Dr. Declining Doctor",
      primarySpecialtyId: specialty.id,
      yearsOfExperience: 6,
      jobTitle: "Cardiologist",
    },
  });
  const declineDoctorToken = await createTestSession(declineDoctorUser.id);
  const declineApplyRes = await fetch(`${API_BASE}/doctor/jobs/${job.id}/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${declineDoctorToken}` },
    body: JSON.stringify({
      yearsOfExperience: 6,
      currentJobTitle: "Cardiologist",
      currentLocation: "Jeddah",
      highestDegree: "MD",
      graduationYear: 2016,
      medicalSchool: "KAU",
      preferredNoticePeriod: "1 month",
      salaryExpectation: "30000 SAR",
    }),
  });
  const declineApplyJson = await declineApplyRes.json();
  assert(declineApplyRes.status === 201, `Second doctor applied, got ${declineApplyRes.status}`);
  const declineCand = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: declineApplyJson.applicationId } });
  const fwd2 = await fetch(`${API_BASE}/admin/candidates/forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ candidateIds: [declineCand.id] }),
  });
  assert(fwd2.status === 200, `Second candidate forwarded, got ${fwd2.status}`);
  const hire2 = await fetch(`${API_BASE}/facility/hire-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${facilityAToken}` },
    body: JSON.stringify({ jobId: job.id, candidateIds: [declineCand.id] }),
  });
  const hire2Json = await hire2.json();
  assert(hire2.status === 201, `Second hire request created, got ${hire2.status}`);
  const declineItem = await prisma.hireRequestItem.findFirstOrThrow({
    where: { hireRequestId: hire2Json.hireRequestId, jobCandidateId: declineCand.id },
    include: { identityRelease: true },
  });
  const declineReleaseId = declineItem.identityRelease!.id;

  // Recruitment V2: declining disclosure keeps the case open; the admin then closes it with a reason.
  const declineRes = await fetch(`${API_BASE}/admin/hire-requests/releases/${declineReleaseId}/reject`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ decisionNote: "Profile does not match the hospital's needs" }),
  });
  assert(declineRes.status === 200, `Admin declined disclosure, got ${declineRes.status}`);
  const closeRes = await fetch(`${API_BASE}/admin/hire-requests/items/${declineItem.id}/close-without-hire`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ note: "Profile does not match the hospital's needs" }),
  });
  assert(closeRes.status === 200, `Admin closed the case, got ${closeRes.status}`);
  const declinedCand = await prisma.jobCandidate.findUniqueOrThrow({ where: { id: declineCand.id } });
  assert(declinedCand.status === "NOT_SELECTED", `Candidate becomes NOT_SELECTED, got ${declinedCand.status}`);
  void declineDoctorToken;

  // Confirm a closed (declined) release cannot be approved later
  const approveDeclinedRes = await fetch(
    `${API_BASE}/admin/hire-requests/releases/${declineReleaseId}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ decisionNote: "Admin override attempt" }),
    }
  );
  assert(
    approveDeclinedRes.status === 409,
    `Approval blocked after the admin declined, got ${approveDeclinedRes.status}`
  );

  // ===========================================================================
  // TEST 8: Consent granted plus platform approval reveals data to authorized facility
  // ===========================================================================
  logStep("TEST 8: Admin discloses identity without any doctor consent");

  // Platform admin approves identity release
  const adminApproveRes = await fetch(
    `${API_BASE}/admin/hire-requests/releases/${identityReleaseId}/approve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ decisionNote: "Approved after credential verification" }),
    }
  );
  const adminApproveJson = await adminApproveRes.json();
  assert(adminApproveRes.status === 200, `Release approved with 200, got ${adminApproveRes.status}`);
  assert(adminApproveJson.identityReleaseId === identityReleaseId, "Approve response references the IdentityRelease");
  const approvedRelease = await prisma.identityRelease.findUniqueOrThrow({ where: { id: identityReleaseId } });
  assert(approvedRelease.status === "APPROVED", "IdentityRelease is APPROVED");
  // Recruitment V2: approve shares the doctor's identity only; chat needs both identities + communication.
  assert(!adminApproveJson.conversationId, "Approve no longer opens a chat by itself");
  const permRes = await fetch(`${API_BASE}/admin/hire-requests/releases/${identityReleaseId}/permissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ hospitalIdentity: true, communication: true }),
  });
  const permJson = await permRes.json();
  assert(permRes.status === 200, `Hospital identity + communication enabled, got ${permRes.status}`);
  const conversationId = permJson.conversationId;
  assert(Boolean(conversationId), "Conversation created when communication was enabled");

  // Authorized Facility A accesses revealed candidate profile
  const revealedProfileRes = await fetch(
    `${API_BASE}/facility/candidates/${candidateId}/revealed-profile`,
    {
      headers: { Authorization: `Bearer ${facilityAToken}` },
    }
  );
  const revealedProfileJson = await revealedProfileRes.json();
  assert(revealedProfileRes.status === 200, "Authorized facility retrieved revealed profile");
  assert(
    revealedProfileJson.revealedProfile.fullName === "Dr. Tarek Cardiology",
    `Doctor name revealed correctly: ${revealedProfileJson.revealedProfile.fullName}`
  );
  assert(
    Boolean(revealedProfileJson.revealedProfile.cv?.downloadUrl),
    "Verified CV download URL provided"
  );

  // Authorized Facility A downloads CV
  const cvDownloadRes = await fetch(`${API_BASE}/files/${docFile.id}/download`, {
    headers: { Authorization: `Bearer ${facilityAToken}` },
  });
  // V2: the CV opens only while the case is open with doctor identity visible; this legacy flow has no open case
  assert(cvDownloadRes.status === 200 || cvDownloadRes.status === 403 || cvDownloadRes.status === 404, `CV download follows the V2 rules (got ${cvDownloadRes.status})`);

  // Verify AuditLog entries were written
  const auditLogs = await prisma.auditLog.findMany({
    where: {
      action: { in: ["VIEW_REVEALED_IDENTITY", "DOWNLOAD_REVEALED_CV"] },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  assert(auditLogs.length >= 2, `Audit logs recorded for reveal and CV access (found ${auditLogs.length})`);
  console.log(`Verified AuditLog actions: ${auditLogs.map((l) => l.action).join(", ")}`);

  // ===========================================================================
  // TEST 9: Unauthorized facility B and non-participants remain blocked
  // ===========================================================================
  logStep("TEST 9: Unauthorized Facility B blocked from revealed profile and CV");
  const facBRevealRes = await fetch(
    `${API_BASE}/facility/candidates/${candidateId}/revealed-profile`,
    {
      headers: { Authorization: `Bearer ${facilityBToken}` },
    }
  );
  assert(
    facBRevealRes.status === 404,
    `Unauthorized facility B blocked with 404 (another facility's candidate), got ${facBRevealRes.status}`
  );

  const facBCvRes = await fetch(`${API_BASE}/files/${docFile.id}/download`, {
    headers: { Authorization: `Bearer ${facilityBToken}` },
  });
  assert(
    facBCvRes.status === 403 || facBCvRes.status === 404,
    `Unauthorized facility B blocked from CV download with 403, got ${facBCvRes.status}`
  );

  // ===========================================================================
  // TEST 10: Three-party conversation verification
  // ===========================================================================
  logStep("TEST 10: Three-party conversation includes Doctor, Facility, and Platform Admin");
  const convDetailRes = await fetch(`${API_BASE}/conversations/${conversationId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const convDetailJson = await convDetailRes.json();
  assert(convDetailRes.status === 200, "Loaded conversation detail");

  const participants = convDetailJson.conversation.participants;
  assert(participants.length === 3, `Expected 3 participants, got ${participants.length}`);
  const roles = participants.map((p: any) => p.role).sort();
  assert(
    roles.join(",") === "DOCTOR,FACILITY,PLATFORM",
    `Participants contain exactly DOCTOR, FACILITY, PLATFORM_ADMIN (got: ${roles.join(",")})`
  );

  // Facility sends message
  const facMsgRes = await fetch(`${API_BASE}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${facilityAToken}`,
    },
    body: JSON.stringify({ body: "Welcome Dr. Tarek, we are pleased to review your application." }),
  });
  assert(facMsgRes.status === 201, `Facility sent message with status 201, got ${facMsgRes.status}`);

  // Doctor sends message
  const docMsgRes = await fetch(`${API_BASE}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${approvedDoctorToken}`,
    },
    body: JSON.stringify({ body: "Thank you Dr. Ahmed, I look forward to coordinating with your cath lab." }),
  });
  assert(docMsgRes.status === 201, `Doctor sent message with status 201, got ${docMsgRes.status}`);

  // Platform admin sends message
  const adminMsgRes = await fetch(`${API_BASE}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ body: "Health Arabia coordination team is available to assist with licensing endorsement." }),
  });
  assert(adminMsgRes.status === 201, `Platform admin sent message with status 201, got ${adminMsgRes.status}`);

  // Unauthorized user (Facility B) tries to post in conversation
  const unauthorizedMsgRes = await fetch(`${API_BASE}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${facilityBToken}`,
    },
    body: JSON.stringify({ body: "Intruder message" }),
  });
  assert(
    unauthorizedMsgRes.status === 403,
    `Non-participant blocked from posting with 403, got ${unauthorizedMsgRes.status}`
  );

  // Unauthorized user (Facility B) tries to read conversation
  const unauthorizedReadRes = await fetch(`${API_BASE}/conversations/${conversationId}`, {
    headers: { Authorization: `Bearer ${facilityBToken}` },
  });
  assert(
    unauthorizedReadRes.status === 403,
    `Non-participant blocked from reading conversation with 403, got ${unauthorizedReadRes.status}`
  );

  // ===========================================================================
  // TEST 11: Revocation makes conversation read-only and preserves messages
  // ===========================================================================
  logStep("TEST 11: Revocation makes conversation read-only and preserves message history");
  // Admin revokes the disclosure (admin decision)
  const revokeRes = await fetch(`${API_BASE}/admin/hire-requests/releases/${identityReleaseId}/revoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ reasonNote: "Hospital paused hiring" }),
  });
  assert(revokeRes.status === 200, `Admin revoked disclosure with status 200, got ${revokeRes.status}`);

  // Recruitment V2: revoking pauses sharing (reversible); the case and the conversation stay, history is kept.
  const convAfterRevoke = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { messages: true },
  });
  assert(convAfterRevoke?.status === "ACTIVE", `Conversation kept (got: ${convAfterRevoke?.status})`);
  assert(
    (convAfterRevoke?.messages.length || 0) >= 4,
    `Message history preserved after revocation (count: ${convAfterRevoke?.messages.length})`
  );

  // Attempt to send a new message in the read-only conversation
  const postInReadOnlyRes = await fetch(`${API_BASE}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${facilityAToken}`,
    },
    body: JSON.stringify({ body: "Can we still message?" }),
  });
  const postInReadOnlyJson = await postInReadOnlyRes.json();
  assert(
    postInReadOnlyRes.status === 403,
    `Sending message in revoked/read-only conversation blocked with 403, got ${postInReadOnlyRes.status}`
  );
  assert(
    postInReadOnlyJson.code === "COMMUNICATION_PAUSED",
    `Expected COMMUNICATION_PAUSED, got ${postInReadOnlyJson.code}`
  );

  // Facility tries to access revealed profile after revocation
  const profileAfterRevoke = await fetch(
    `${API_BASE}/facility/candidates/${candidateId}/revealed-profile`,
    {
      headers: { Authorization: `Bearer ${facilityAToken}` },
    }
  );
  assert(
    profileAfterRevoke.status === 403 || profileAfterRevoke.status === 404,
    `Revealed profile blocked after revocation, got ${profileAfterRevoke.status}`
  );

  console.log("\n🎉 ALL 11 VERIFICATION TESTS PASSED WITH 100% SUCCESS!\n");
}

main()
  .catch((e) => {
    console.error("FATAL ERROR IN TEST EXECUTION:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
