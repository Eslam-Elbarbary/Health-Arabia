/**
 * Recommend from a Healthcare list (dashboard Phase 2) against the running API (http://localhost:4000).
 * Run: npx tsx test-recommend-list.ts
 *
 * Covers GET /admin/jobs/:jobId/candidates/list-preview and POST /admin/jobs/:jobId/candidates/recommend-list.
 * Fixtures are named "ZZ RL ..."; at the end the job is closed, accounts deactivated and the list deleted
 * (audit rows are kept).
 */
import { prisma } from "./src/lib/prisma";
import { hashPassword } from "./src/lib/security";
import { api, assert, createTestSession, logStep } from "./test-candidate-pipeline";

async function main() {
  console.log("Recommend from a list verification\n");
  const ts = Date.now();
  const specialty = await prisma.specialty.findFirstOrThrow({ where: { isActive: true } });
  const country = await prisma.country.findFirstOrThrow();
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const employmentType = await prisma.employmentTypeOption.findFirstOrThrow();
  const pwHash = await hashPassword("ZzRlPass123!");
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const adminToken = await createTestSession(admin.id);
  const userIds: string[] = [];
  const extraJobIds: string[] = [];

  async function makeDoctor(label: string, n: number, opts: { status?: "APPROVED" | "PENDING_REVIEW"; available?: boolean; years?: number | null } = {}) {
    const user = await prisma.user.create({
      data: {
        email: `zz_rl_doc_${label.toLowerCase()}_${ts}@test.com`,
        passwordHash: pwHash,
        displayName: `ZZ RL Doctor ${label}`,
        role: "DOCTOR",
        status: opts.status ?? "APPROVED",
        mobileE164: `+9665${String(ts + n).slice(-8)}`,
      },
    });
    userIds.push(user.id);
    return prisma.doctorProfile.create({
      data: {
        userId: user.id,
        fullName: `ZZ RL Doctor ${label}`,
        primarySpecialtyId: specialty.id,
        yearsOfExperience: opts.years === undefined ? 5 : opts.years,
        isAvailable: opts.available ?? true,
        jobTitle: "ZZ RL Specialist",
      },
    });
  }

  const ok1 = await makeDoctor("Ok1", 11);
  const ok2 = await makeDoctor("Ok2", 12);
  const ok3 = await makeDoctor("Ok3", 13);
  const already = await makeDoctor("Already", 14);
  const unavailable = await makeDoctor("Unavailable", 15, { available: false });
  const noYears = await makeDoctor("NoYears", 16, { years: null });
  const pending = await makeDoctor("Pending", 17, { status: "PENDING_REVIEW" });
  const outsider = await makeDoctor("Outsider", 18);

  const facilityUser = await prisma.user.create({
    data: { email: `zz_rl_fac_${ts}@test.com`, passwordHash: pwHash, displayName: "ZZ RL Hospital", role: "FACILITY", status: "APPROVED" },
  });
  userIds.push(facilityUser.id);
  const facility = await prisma.facility.create({
    data: { userId: facilityUser.id, name: "ZZ RL Hospital", cityId: city.id, countryId: country.id, officerName: "ZZ RL Officer" },
  });
  const jobData = {
    facilityId: facility.id, description: "ZZ RL test job", specialtyId: specialty.id,
    cityId: city.id, countryId: country.id, employmentTypeId: employmentType.id,
  };
  const job = await prisma.job.create({ data: { ...jobData, title: "ZZ RL Job", status: "PUBLISHED", publishedAt: new Date() } });
  const pendingJob = await prisma.job.create({ data: { ...jobData, title: "ZZ RL Pending Job", status: "PENDING_REVIEW", submittedAt: new Date() } });

  const list = await prisma.healthcareList.create({ data: { name: `ZZ RL List ${ts}`, createdById: admin.id } });
  await prisma.healthcareListMember.createMany({
    data: [ok1, ok2, ok3, already, unavailable, noYears, pending].map((p) => ({ listId: list.id, doctorId: p.id, addedById: admin.id })),
  });

  try {
    // "already" is a candidate already (recommended through the existing endpoint).
    const pre = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend`, { doctorIds: [already.id] });
    assert(pre.status === 200 && pre.json?.created === 1, `existing recommend still works (got ${pre.status} ${JSON.stringify(pre.json)})`);

    logStep("list-preview");
    const bad = await api(adminToken, "GET", `/admin/jobs/${job.id}/candidates/list-preview?listId=nope`);
    assert(bad.status === 400, `invalid listId -> 400 (got ${bad.status})`);
    const missing = await api(adminToken, "GET", `/admin/jobs/${job.id}/candidates/list-preview?listId=00000000-0000-4000-8000-000000000000`);
    assert(missing.status === 404, `unknown list -> 404 (got ${missing.status})`);
    const preview = await api(adminToken, "GET", `/admin/jobs/${job.id}/candidates/list-preview?listId=${list.id}`);
    assert(preview.status === 200, `preview 200 (got ${preview.status})`);
    assert(preview.json.items.length === 7 && preview.json.list.memberCount === 7, `7 members (got ${preview.json.items.length})`);
    assert(preview.json.jobOpen === true, "jobOpen true for a published job");
    const reasonOf = (id: string) => preview.json.items.find((i: any) => i.doctorId === id)?.eligibility;
    assert(reasonOf(ok1.id) === "ELIGIBLE", "Ok1 eligible");
    assert(reasonOf(already.id) === "ALREADY_CANDIDATE", `Already -> ALREADY_CANDIDATE (got ${reasonOf(already.id)})`);
    assert(reasonOf(unavailable.id) === "NOT_AVAILABLE", `Unavailable -> NOT_AVAILABLE (got ${reasonOf(unavailable.id)})`);
    assert(reasonOf(noYears.id) === "NO_EXPERIENCE", `NoYears -> NO_EXPERIENCE (got ${reasonOf(noYears.id)})`);
    assert(reasonOf(pending.id) === "NOT_APPROVED", `Pending -> NOT_APPROVED (got ${reasonOf(pending.id)})`);
    assert(preview.json.eligibleCount === 3, `eligibleCount 3 (got ${preview.json.eligibleCount})`);
    const pendingPreview = await api(adminToken, "GET", `/admin/jobs/${pendingJob.id}/candidates/list-preview?listId=${list.id}`);
    assert(pendingPreview.status === 200 && pendingPreview.json.jobOpen === false, "preview works for an unpublished job with jobOpen false");

    logStep("recommend-list: validation");
    const notPublished = await api(adminToken, "POST", `/admin/jobs/${pendingJob.id}/candidates/recommend-list`, { listId: list.id });
    assert(notPublished.status === 409 && notPublished.json?.code === "NOT_ELIGIBLE", `unpublished job -> 409 NOT_ELIGIBLE (got ${notPublished.status})`);
    const noList = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend-list`, {});
    assert(noList.status === 400, `missing listId -> 400 (got ${noList.status})`);
    const emptySubset = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend-list`, { listId: list.id, doctorIds: [] });
    assert(emptySubset.status === 400, `empty doctorIds -> 400 (got ${emptySubset.status})`);

    logStep("recommend-list: subset");
    const notifBefore = await prisma.notification.count({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" } });
    const subset = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend-list`, {
      listId: list.id,
      doctorIds: [ok1.id, unavailable.id, outsider.id],
    });
    assert(subset.status === 200, `subset 200 (got ${subset.status} ${JSON.stringify(subset.json)})`);
    assert(subset.json.created === 1, `subset created 1 (got ${subset.json.created})`);
    const skipReasons = Object.fromEntries(subset.json.skipped.map((s: any) => [s.doctorId, s.reason]));
    assert(skipReasons[unavailable.id] === "NOT_AVAILABLE", "unavailable skipped as NOT_AVAILABLE");
    assert(skipReasons[outsider.id] === "NOT_IN_LIST", "non-member skipped as NOT_IN_LIST");
    assert(subset.json.skipped.find((s: any) => s.doctorId === unavailable.id)?.name === "ZZ RL Doctor Unavailable", "skipped entries carry the name");
    const c1 = await prisma.jobCandidate.findUnique({ where: { jobId_doctorId: { jobId: job.id, doctorId: ok1.id } } });
    assert(c1?.source === "RECOMMENDED" && c1?.status === "FORWARDED" && c1?.recommendedById === admin.id, "Ok1 row RECOMMENDED + FORWARDED by the admin");
    const audit1 = await prisma.auditLog.count({ where: { action: "CANDIDATE_RECOMMENDED", entityType: "JobCandidate", entityId: c1!.id } });
    assert(audit1 === 1, "audit row written for Ok1");

    logStep("recommend-list: whole list");
    const all = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend-list`, { listId: list.id });
    assert(all.status === 200, `whole list 200 (got ${all.status})`);
    assert(all.json.created === 2, `whole list created 2 (Ok2, Ok3) (got ${all.json.created})`);
    const reasons = all.json.skipped.map((s: any) => s.reason).sort();
    assert(
      JSON.stringify(reasons) === JSON.stringify(["ALREADY_CANDIDATE", "ALREADY_CANDIDATE", "NOT_APPROVED", "NOT_AVAILABLE", "NO_EXPERIENCE"]),
      `skipped reasons (got ${JSON.stringify(reasons)})`,
    );
    const notifAfter = await prisma.notification.count({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" } });
    assert(notifAfter - notifBefore === 2, `one hospital notification per request (got ${notifAfter - notifBefore})`);
    const latest = await prisma.notification.findFirst({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" }, orderBy: { createdAt: "desc" } });
    const body = JSON.stringify(latest?.data ?? {});
    assert(!/ZZ RL Doctor|list|recommend/i.test(body), "hospital notification has no names, list or source");

    logStep("recommend-list: nothing eligible");
    const again = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend-list`, { listId: list.id });
    assert(again.status === 200 && again.json.created === 0 && again.json.skipped.length === 7, `second run creates 0, skips 7 (got ${again.json?.created}/${again.json?.skipped?.length})`);
    const notifFinal = await prisma.notification.count({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" } });
    assert(notifFinal === notifAfter, "no notification when nothing was sent");

    logStep("existing endpoint unchanged");
    const strict = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend`, { doctorIds: [ok1.id] });
    assert(strict.status === 409 && strict.json?.code === "ALREADY_CANDIDATE", `recommend still all-or-nothing (got ${strict.status} ${strict.json?.code})`);
    const strictBad = await api(adminToken, "POST", `/admin/jobs/${job.id}/candidates/recommend`, { doctorIds: [outsider.id, unavailable.id] });
    assert(strictBad.status === 409 && strictBad.json?.code === "NOT_ELIGIBLE", `recommend rejects ineligible (got ${strictBad.status} ${strictBad.json?.code})`);

    logStep("job list + detail fields");
    const listRes = await api(adminToken, "GET", `/admin/jobs?search=${encodeURIComponent("ZZ RL Job")}&status=PUBLISHED`);
    const row = listRes.json.jobs.find((j: any) => j.id === job.id);
    assert(row?.candidateCounts?.withHospital === 4 && row?.candidateCounts?.toReview === 0, `list candidateCounts (got ${JSON.stringify(row?.candidateCounts)})`);
    assert(typeof listRes.json.meta.counts.closed === "number" && typeof listRes.json.meta.counts.draft === "number", "meta has closed and draft counts");
    const detail = await api(adminToken, "GET", `/admin/jobs/${job.id}`);
    const hist = detail.json.job.history as any[];
    const recEvents = hist.filter((h) => h.action === "CANDIDATE_RECOMMENDED");
    assert(recEvents.reduce((n, h) => n + h.count, 0) === 4, `history counts 4 recommended (got ${JSON.stringify(recEvents)})`);
    assert(detail.json.job.facility.userId === facilityUser.id, "detail has facility.userId");
    const cands = await api(adminToken, "GET", `/admin/jobs/${job.id}/candidates`);
    assert(cands.json.items.every((c: any) => "applicationId" in c), "candidates carry applicationId");

    logStep("recommend-to-job (Talent pool)");
    const job2 = await prisma.job.create({ data: { ...jobData, title: "ZZ RL Job Two", status: "PUBLISHED", publishedAt: new Date() } });
    extraJobIds.push(job2.id);
    const rtjBad = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: "nope", doctorIds: [ok1.id] });
    assert(rtjBad.status === 400, `invalid jobId -> 400 (got ${rtjBad.status})`);
    const rtjEmpty = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: job2.id, doctorIds: [] });
    assert(rtjEmpty.status === 400, `empty doctorIds -> 400 (got ${rtjEmpty.status})`);
    const rtjPending = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: pendingJob.id, doctorIds: [ok1.id] });
    assert(rtjPending.status === 409 && rtjPending.json?.code === "NOT_ELIGIBLE", `unpublished job -> 409 (got ${rtjPending.status})`);
    const rtjMissing = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: "00000000-0000-4000-8000-000000000000", doctorIds: [ok1.id] });
    assert(rtjMissing.status === 404, `unknown job -> 404 (got ${rtjMissing.status})`);
    const n2Before = await prisma.notification.count({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" } });
    const ghost = "00000000-0000-4000-8000-000000000001";
    const rtj = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: job2.id, doctorIds: [ok1.id, ok2.id, unavailable.id, pending.id, ghost] });
    assert(rtj.status === 200 && rtj.json.created === 2, `recommend-to-job creates 2 (got ${rtj.status} ${JSON.stringify(rtj.json)})`);
    const rtjReasons = Object.fromEntries(rtj.json.skipped.map((s: any) => [s.doctorId, s.reason]));
    assert(rtjReasons[unavailable.id] === "NOT_AVAILABLE" && rtjReasons[pending.id] === "NOT_APPROVED" && rtjReasons[ghost] === "NOT_FOUND", `skip reasons (got ${JSON.stringify(rtjReasons)})`);
    const rc = await prisma.jobCandidate.findUnique({ where: { jobId_doctorId: { jobId: job2.id, doctorId: ok2.id } } });
    assert(rc?.source === "RECOMMENDED" && rc?.status === "FORWARDED" && rc?.recommendedById === admin.id, "recommend-to-job row RECOMMENDED + FORWARDED");
    assert((await prisma.auditLog.count({ where: { action: "CANDIDATE_RECOMMENDED", entityId: rc!.id } })) === 1, "recommend-to-job audit row");
    const n2After = await prisma.notification.count({ where: { userId: facilityUser.id, type: "CANDIDATES_FORWARDED" } });
    assert(n2After - n2Before === 1, `one notification for recommend-to-job (got ${n2After - n2Before})`);
    const rtjAgain = await api(adminToken, "POST", `/admin/candidates/recommend-to-job`, { jobId: job2.id, doctorIds: [ok1.id] });
    assert(rtjAgain.status === 200 && rtjAgain.json.created === 0 && rtjAgain.json.skipped[0]?.reason === "ALREADY_CANDIDATE", `repeat -> skipped ALREADY_CANDIDATE (got ${JSON.stringify(rtjAgain.json)})`);

    logStep("Talent pool fields: list filter, profile candidacies");
    const inList = await api(adminToken, "GET", `/admin/healthcare/profiles?listId=${list.id}&limit=50`);
    assert(inList.status === 200 && inList.json.meta.total === 7, `listId filter -> 7 members (got ${inList.status} ${inList.json?.meta?.total})`);
    const inListQ = await api(adminToken, "GET", `/admin/healthcare/profiles?listId=${list.id}&available=false`);
    assert(inListQ.json.meta.total === 1, `listId + filter -> 1 (got ${inListQ.json?.meta?.total})`);
    const badList = await api(adminToken, "GET", `/admin/healthcare/profiles?listId=nope`);
    assert(badList.status === 400, `bad listId -> 400 (got ${badList.status})`);
    const prof = await api(adminToken, "GET", `/admin/healthcare/profiles/${ok1.id}`);
    const cs = prof.json.profile.candidacies as any[];
    assert(cs.length === 2 && cs.every((c) => c.job?.title && c.job?.hospital === "ZZ RL Hospital" && c.status === "FORWARDED"), `profile candidacies (got ${JSON.stringify(cs)})`);
    assert(Array.isArray(prof.json.profile.activity) && prof.json.profile.activity.some((a: any) => a.action === "CANDIDATE_RECOMMENDED"), "profile activity has the recommendation");

    console.log("\nALL RECOMMEND-LIST CHECKS PASSED");
  } finally {
    await prisma.job.updateMany({ where: { id: { in: [job.id, pendingJob.id, ...extraJobIds] } }, data: { status: "CLOSED", closedAt: new Date() } });
    await prisma.healthcareList.delete({ where: { id: list.id } }).catch(() => undefined);
    await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: "DEACTIVATED", deactivatedAt: new Date() } });
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
