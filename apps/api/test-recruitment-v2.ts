/**
 * Recruitment V2 regression checks (backend foundation). PREPARED, NOT YET RUN.
 *
 * Needs the migration 20261127100000_recruitment_v2_privacy applied and the Prisma client regenerated.
 * Run ONLY against a test copy of the database, never the real one:
 *   API on :4100 with DATABASE_URL=<test db>, then
 *   cd apps/api && DATABASE_URL=<test db> API_BASE=http://localhost:4100/api npx tsx test-recruitment-v2.ts
 *
 * Covers: four-stage resolver, independent reversible permissions (privacy never closes a case), offers need
 * both identities, revocation withdraws a pending offer but keeps answered ones, communication pause, chat
 * metadata, revealed-profile allowlist, documents restricted, hospital "not interested", explicit closure with
 * a reason, concurrent hire/close, legacy approve/reject/revoke compatibility, safe historical notifications,
 * admin recruitment list, doctor opportunities, public job identifying-text block and hidden city, DB CHECKs.
 */
import { prisma } from "./src/lib/prisma";
import { api, createTestSession, setup } from "./test-candidate-pipeline";

let passed = 0;
function assert(ok: unknown, label: string): asserts ok {
  if (!ok) throw new Error(`FAIL: ${label}`);
  passed++;
  console.log(`PASS: ${label}`);
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function doctor(ctx: Ctx, label: string, n: number) {
  const user = await prisma.user.create({
    data: { email: `zz_v2_${label}_${ctx.ts}@test.com`, passwordHash: "x", displayName: `ZZ V2 Doctor ${label}`, role: "DOCTOR", status: "APPROVED", mobileE164: `+9665${String(ctx.ts + n).slice(-8)}` },
  });
  const profile = await prisma.doctorProfile.create({
    data: { userId: user.id, fullName: `ZZ V2 Doctor ${label}`, primarySpecialtyId: ctx.specialty.id, yearsOfExperience: 8, jobTitle: "ZZ V2 Consultant", isAvailable: true },
  });
  return { user, profile, token: await createTestSession(user.id) };
}

/** Applicant -> forwarded -> hospital interested. Returns the open item and its release id. */
async function interested(ctx: Ctx, d: Awaited<ReturnType<typeof doctor>>) {
  const apply = await api(d.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ V2 Consultant", yearsOfExperience: 8 });
  assert(apply.status === 201, `apply 201 (got ${apply.status})`);
  const cand = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: apply.json.applicationId } });
  assert((await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [cand.id] })).status === 200, "forward");
  const hr = await api(ctx.facilityToken, "POST", "/facility/hire-requests", { jobId: ctx.job.id, candidateIds: [cand.id] });
  assert(hr.status === 201, `hospital interested 201 (got ${hr.status})`);
  const item = await prisma.hireRequestItem.findFirstOrThrow({ where: { jobCandidateId: cand.id, closedAt: null }, include: { identityRelease: true } });
  return { cand, item, releaseId: item.identityRelease!.id };
}

const perms = (releaseId: string, body: Record<string, unknown>, token: string) => api(token, "POST", `/admin/hire-requests/releases/${releaseId}/permissions`, body);
const facilityRow = async (ctx: Ctx, candidateId: string) => {
  const d = await api(ctx.facilityToken, "GET", "/facility/dashboard");
  return (d.json.jobsWithApplicants || []).flatMap((j: any) => j.applicants).find((a: any) => a.candidateId === candidateId);
};

async function main() {
  const ctx = await setup();

  console.log("\n[V2] Stage + default privacy");
  const dA = await doctor(ctx, "a", 101);
  const A = await interested(ctx, dA);
  let row = await facilityRow(ctx, A.cand.id);
  assert(row.stage === "DISCUSSION" && row.outcome === null, `interested -> DISCUSSION (got ${row.stage})`);
  assert(!row.permissions.doctorIdentityVisible && !row.permissions.hospitalIdentityVisible && !row.permissions.communicationEnabled, "all permissions off by default");
  assert(!("source" in row) && !("applicationId" in row), "hospital row never carries the source");
  assert((await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${A.item.id}/offer`, {})).json?.code === "OFFER_NOT_ALLOWED", "no offer before disclosure");

  console.log("\n[V2] Legacy approve grants the doctor's identity only");
  const appr = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${A.releaseId}/approve`, { decisionNote: "ZZ" });
  assert(appr.status === 200 && appr.json.permissions.doctorIdentityVisible && !appr.json.permissions.hospitalIdentityVisible && !appr.json.permissions.communicationEnabled, "approve -> doctor identity only");
  assert(appr.json.conversationId === null, "approve no longer opens a chat");
  const rev = await api(ctx.facilityToken, "GET", `/facility/candidates/${A.cand.id}/revealed-profile`);
  assert(rev.status === 200 && rev.json.revealedProfile.fullName === dA.profile.fullName, "hospital sees the name");
  assert(rev.json.revealedProfile.email === null && rev.json.revealedProfile.phone === null, "profile API never adds email/phone");
  assert(rev.json.revealedProfile.documentsShared === true && rev.json.revealedProfile.cv === null, "documents shared after disclosure; this doctor has no profile CV -> consistent empty state");
  assert(!("dateOfBirth" in rev.json.revealedProfile) && !("about" in rev.json.revealedProfile), "no date of birth or free-text bio");
  const offersA0 = await api(dA.token, "GET", "/doctor/offers");
  const oA0 = (offersA0.json.offers || []).find((o: any) => o.hireRequestItemId === A.item.id);
  assert(oA0 && oA0.facilityName === "Confidential Client Institution" && oA0.hospital.identityVisible === false, "doctor still cannot see the hospital");
  assert((await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${A.item.id}/offer`, {})).json?.code === "OFFER_NOT_ALLOWED", "no offer with only the doctor's identity");

  console.log("\n[V2] Hospital identity + offer + communication");
  assert((await perms(A.releaseId, { communication: true }, ctx.adminToken)).json?.code === "COMMUNICATION_REQUIRES_IDENTITIES", "chat needs both identities");
  const h = await perms(A.releaseId, { hospitalIdentity: true }, ctx.adminToken);
  assert(h.status === 200 && h.json.permissions.hospitalIdentityVisible, "hospital identity granted");
  const oA1 = (await api(dA.token, "GET", "/doctor/offers")).json.offers.find((o: any) => o.hireRequestItemId === A.item.id);
  assert(oA1.hospital.identityVisible === true && oA1.facilityName === ctx.facility.name, "doctor now sees the hospital name");
  const offer = await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${A.item.id}/offer`, { note: "ZZ start Jan" });
  assert(offer.status === 201, `offer 201 with both identities (got ${offer.status})`);
  row = await facilityRow(ctx, A.cand.id);
  assert(row.stage === "OFFER" && row.availableActions.includes("WITHDRAW_OFFER"), "OFFER stage, hospital can withdraw");
  const chatOn = await perms(A.releaseId, { communication: true }, ctx.adminToken);
  assert(chatOn.status === 200 && chatOn.json.conversationId, "communication enabled creates the chat");
  const convId = chatOn.json.conversationId as string;
  const conv = await api(ctx.facilityToken, "GET", `/conversations/${convId}`);
  assert(conv.status === 200 && !JSON.stringify(conv.json).includes("@"), "chat readable; no email anywhere in the payload");
  assert((await api(dA.token, "POST", `/conversations/${convId}/messages`, { body: "ZZ hello" })).status === 201, "doctor can message");
  assert((await perms(A.releaseId, { communication: false }, ctx.adminToken)).status === 200, "pause communication");
  const paused = await api(dA.token, "POST", `/conversations/${convId}/messages`, { body: "ZZ again" });
  assert(paused.status === 403 && paused.json.code === "COMMUNICATION_PAUSED", "paused chat refuses messages");
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: A.item.id } })).closedAt === null, "pausing never closes the case");
  assert((await perms(A.releaseId, { communication: true }, ctx.adminToken)).json?.conversationId === convId, "resume reuses the same chat");

  console.log("\n[V2] Revoking an identity: pending offer withdrawn, case stays open");
  const revoke = await perms(A.releaseId, { doctorIdentity: false }, ctx.adminToken);
  assert(revoke.status === 200 && revoke.json.offerWithdrawn === true && revoke.json.permissions.communicationEnabled === false, "revoke withdraws the pending offer and pauses chat");
  const itemA = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: A.item.id } });
  assert(itemA.offerStatus === "WITHDRAWN" && itemA.closedAt === null, "case open, offer WITHDRAWN");
  assert((await prisma.jobCandidate.findUniqueOrThrow({ where: { id: A.cand.id } })).status === "SELECTED", "candidate still SELECTED");
  assert((await api(ctx.facilityToken, "GET", `/facility/candidates/${A.cand.id}/revealed-profile`)).status === 403, "hospital loses the profile");
  assert((await api(ctx.facilityToken, "GET", `/conversations/${convId}`)).json?.code === "CHAT_NOT_AVAILABLE", "hospital cannot read the chat history");
  row = await facilityRow(ctx, A.cand.id);
  assert(row.stage === "DISCUSSION", "withdrawn offer -> back to DISCUSSION");
  const n = await prisma.notification.count({ where: { userId: dA.user.id, data: { path: ["title"], equals: "Offer withdrawn" } } });
  assert(n >= 1, "doctor notified of the withdrawn offer");

  console.log("\n[V2] Accepted answers are history: revocation keeps them; hire needs acceptance");
  assert((await perms(A.releaseId, { doctorIdentity: true }, ctx.adminToken)).status === 200, "re-grant doctor identity");
  assert((await api(ctx.facilityToken, "POST", `/facility/hire-requests/items/${A.item.id}/offer`, {})).status === 201, "re-offer after withdrawal");
  assert((await api(dA.token, "POST", `/doctor/offers/${A.item.id}/accept`)).status === 200, "candidate accepts");
  assert((await api(ctx.adminToken, "POST", `/doctor/offers/${A.item.id}/decline`)).status === 403, "admin cannot answer for the candidate");
  const revokeAfter = await perms(A.releaseId, { doctorIdentity: false, hospitalIdentity: false }, ctx.adminToken);
  assert(revokeAfter.json.offerWithdrawn === false, "accepted offer is not withdrawn");
  assert((await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: A.item.id } })).offerStatus === "ACCEPTED", "acceptance preserved");
  const hire = await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${A.item.id}/complete-placement`, {});
  assert(hire.status === 200, `record hire after acceptance (got ${hire.status} ${JSON.stringify(hire.json)})`);
  row = await facilityRow(ctx, A.cand.id);
  assert(row.stage === "COMPLETED" && row.outcome === "HIRED", "COMPLETED / HIRED");

  console.log("\n[V2] Explicit closure, concurrency, legacy reject/revoke");
  const dB = await doctor(ctx, "b", 102);
  const B = await interested(ctx, dB);
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${B.item.id}/close-without-hire`, {})).json?.code === "NOTE_REQUIRED", "closing needs a reason");
  const legacyRevoke = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${B.releaseId}/revoke`, {});
  assert(legacyRevoke.status === 200 && (await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: B.item.id } })).closedAt === null, "legacy revoke keeps the case open");
  const reject = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${B.releaseId}/reject`, { decisionNote: "ZZ" });
  assert(reject.status === 200 && (await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: B.item.id } })).closedAt === null, "legacy reject keeps the case open");
  assert((await perms(B.releaseId, { doctorIdentity: true }, ctx.adminToken)).status === 200, "grant after decline is still possible");
  const badReject = await api(ctx.adminToken, "POST", `/admin/hire-requests/releases/${B.releaseId}/reject`, {});
  assert(badReject.status === 409 && badReject.json.code === "INVALID_TRANSITION", "reject on a disclosed release -> 409 (was a broken transition)");
  const [c1, c2] = await Promise.all([
    api(ctx.adminToken, "POST", `/admin/hire-requests/items/${B.item.id}/close-without-hire`, { note: "ZZ no longer available" }),
    api(ctx.adminToken, "POST", `/admin/hire-requests/items/${B.item.id}/close-without-hire`, { note: "ZZ duplicate" }),
  ]);
  const codes = [c1.status, c2.status].sort();
  assert(codes[0] === 200 && codes[1] === 409, `concurrent closes: one 200, one 409 (got ${c1.status}/${c2.status})`);
  assert((await api(ctx.adminToken, "POST", `/admin/hire-requests/items/${B.item.id}/complete-placement`, {})).status === 409, "hire after close -> 409");
  assert((await perms(B.releaseId, { hospitalIdentity: true }, ctx.adminToken)).status === 409, "no grants on a closed case");
  const closedNotes = await prisma.notification.count({ where: { userId: { in: [dB.user.id, ctx.facilityUser.id] }, data: { path: ["hireRequestItemId"], equals: B.item.id } } });
  assert(closedNotes >= 2, "doctor and hospital notified of the closure");
  const dBDash = await api(dB.token, "GET", "/doctor/dashboard");
  assert(!JSON.stringify(dBDash.json).includes("ZZ no longer available"), "internal reason never reaches the doctor");

  console.log("\n[V2] Hospital not interested");
  const dC = await doctor(ctx, "c", 103);
  const applyC = await api(dC.token, "POST", `/doctor/jobs/${ctx.job.id}/apply`, { currentJobTitle: "ZZ", yearsOfExperience: 8 });
  const candC = await prisma.jobCandidate.findUniqueOrThrow({ where: { applicationId: applyC.json.applicationId } });
  assert((await api(ctx.facilityToken, "POST", `/facility/candidates/${candC.id}/not-interested`, {})).status === 404, "not visible before forwarding -> 404");
  await api(ctx.adminToken, "POST", "/admin/candidates/forward", { candidateIds: [candC.id] });
  const ni = await api(ctx.facilityToken, "POST", `/facility/candidates/${candC.id}/not-interested`, { reason: "ZZ secret reason" });
  assert(ni.status === 200, "not interested 200");
  // Final: the candidate leaves the hospital's visible set (NOT_SELECTED), so a repeat is 404, not 409.
  assert((await api(ctx.facilityToken, "POST", `/facility/candidates/${candC.id}/not-interested`, {})).status === 404, "final: second time 404 (no longer visible)");
  const cDash = await api(dC.token, "GET", "/doctor/dashboard");
  assert(!JSON.stringify(cDash.json).includes("ZZ secret reason"), "reason not shown to the doctor");
  const opp = (await api(dC.token, "GET", "/doctor/opportunities")).json.opportunities.find((o: any) => o.candidateId === candC.id);
  assert(opp?.stage === "COMPLETED" && opp?.outcome === "CLOSED_WITHOUT_HIRE" && !("source" in opp), "opportunity shows COMPLETED, no source");

  console.log("\n[V2] Admin recruitment list");
  const list = await api(ctx.adminToken, "GET", `/admin/recruitment?jobId=${ctx.job.id}`);
  assert(list.status === 200 && typeof list.json.meta.stages.MATCHING === "number", "list with stage counts");
  const rowC = list.json.items.find((i: any) => i.id === candC.id);
  assert(rowC?.stage === "COMPLETED" && rowC?.source === "APPLIED", "admin row has stage and source");
  assert((await api(ctx.facilityToken, "GET", "/admin/recruitment")).status === 401 || (await api(ctx.facilityToken, "GET", "/admin/recruitment")).status === 403, "hospital cannot use the admin list");

  console.log("\n[V2] Documents restricted, notifications safe");
  const cvFile = await prisma.fileAsset.findFirst({ where: { ownerId: dA.user.id } });
  if (cvFile) {
    const dl = await api(ctx.facilityToken, "GET", `/files/${cvFile.id}/download`);
    assert(dl.status === 403, "hospital cannot download candidate files");
  }
  await prisma.notification.create({
    data: { userId: dB.user.id, type: "IDENTITY_RELEASE", data: { title: "Legacy", body: `Shared with ${ctx.facility.name}`, hireRequestItemId: B.item.id } },
  });
  const dBDash2 = await api(dB.token, "GET", "/doctor/dashboard");
  assert(!JSON.stringify(dBDash2.json.notifications).includes(ctx.facility.name), "historical notification with the hospital name is neutralised");

  console.log("\n[V2] Database CHECKs");
  const stray = await prisma.identityRelease.update({ where: { id: B.releaseId }, data: { communicationEnabled: true } }).then(() => "updated", (e: any) => String(e?.message ?? e));
  assert(stray !== "updated", "database refuses communication without both identities / on a closed case");

  console.log(`\nALL RECRUITMENT V2 CHECKS PASSED (${passed})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
