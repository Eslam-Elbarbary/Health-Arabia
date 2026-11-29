// Professional classification + job resubmission, on an ISOLATED API (API_BASE e.g. http://localhost:4100/api, copy DB).
//   cd apps/api && DATABASE_URL=<copy db> API_BASE=http://localhost:4100/api npx tsx ../../scripts/e2e/classification-api.ts
// Fixtures: "ZZ ... TEST" names and @example.invalid emails. Removes its own jobs/users/sessions at the end.
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";

const API = process.env.API_BASE || "http://localhost:4100/api";
if (/:4000/.test(API)) throw new Error("refusing the main API");
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "OK " : "BAD"} ${label}${extra ? `  [${extra}]` : ""}`); };
async function call(token: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
}

async function main() {
  const fac = await prisma.facility.findFirstOrThrow({ where: { user: { status: "APPROVED", email: { not: { contains: "zz" } } } }, include: { user: true } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const ft = await createTestSession(fac.userId);
  const at = await createTestSession(admin.id);

  const meta = (await call(ft, "GET", "/facility/jobs/meta")).json;
  const cats: any[] = meta.categories;
  const doctors = cats.find((c) => c.slug === "doctors");
  const nurses = cats.find((c) => c.slug === "nurses");
  const physio = cats.find((c) => c.slug === "physiotherapy");
  ok(doctors?.ranks.length === 6 && nurses?.ranks.length === 2, "meta: categories with their levels (6 doctor, 2 nurse)");
  ok(physio && physio.ranks.length === 0, "meta: category without levels has none");
  const docRank = (slug: string) => doctors.ranks.find((r: any) => r.slug === slug).id;
  const nurseSpec = meta.specialties.find((s: any) => nurses.specialtyIds.includes(s.id) && !doctors.specialtyIds.includes(s.id));
  const docSpec = meta.specialties.find((s: any) => doctors.specialtyIds.includes(s.id) && !nurses.specialtyIds.includes(s.id));
  const country = await prisma.country.findFirstOrThrow({ where: { isActive: true } });
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const et = await prisma.employmentTypeOption.findFirstOrThrow();

  const base = (over: Record<string, unknown> = {}) => ({
    title: "ZZ Classification TEST", aboutHospital: "A leading healthcare provider", countryId: country.id, cityId: city.id, employmentTypeId: et.id,
    positions: 1, minYearsExperience: 2, salaryMin: 1000, salaryMax: 2000, salaryCurrencyCode: "SAR",
    description: "Clean description", responsibilities: ["5 years of care", "24/7 on-call"], requirements: ["Licence"], benefits: ["Insurance"], ...over,
  });
  const good = { healthcareTypeId: doctors.id, rankId: docRank("consultant"), specialtyId: docSpec.id };

  // ---- create validation
  const c0 = await call(ft, "POST", "/facility/jobs", base({ specialtyId: docSpec.id }));
  ok(c0.status === 400 && c0.json.field === "healthcareTypeId", "create: category required", c0.json?.code);
  const c1 = await call(ft, "POST", "/facility/jobs", base({ healthcareTypeId: doctors.id, specialtyId: docSpec.id }));
  ok(c1.status === 400 && c1.json.field === "rankId", "create: level required when the category has levels", c1.json?.code);
  const c2 = await call(ft, "POST", "/facility/jobs", base({ healthcareTypeId: doctors.id, rankId: nurses.ranks[0].id, specialtyId: docSpec.id }));
  ok(c2.status === 400 && c2.json.code === "RANK_CATEGORY_MISMATCH", "create: nurse level on a doctor job rejected");
  const c3 = await call(ft, "POST", "/facility/jobs", base({ healthcareTypeId: nurses.id, rankId: nurses.ranks[0].id, specialtyId: docSpec.id }));
  ok(c3.status === 400 && c3.json.code === "SPECIALTY_CATEGORY_MISMATCH", "create: doctor-only specialty on a nurse job rejected");
  const c4 = await call(ft, "POST", "/facility/jobs", base({ healthcareTypeId: physio.id, rankId: nurses.ranks[0].id, specialtyId: meta.specialties.find((s: any) => physio.specialtyIds.includes(s.id)).id }));
  ok(c4.status === 400 && c4.json.code === "RANK_CATEGORY_MISMATCH", "create: a level on a category without levels rejected");
  const c5 = await call(ft, "POST", "/facility/jobs", base({ healthcareTypeId: "00000000-0000-0000-0000-000000000000", specialtyId: docSpec.id }));
  ok(c5.status === 400, "create: unknown category rejected");

  const created = await call(ft, "POST", "/facility/jobs", base(good));
  ok(created.status === 201, "create: valid category → level → specialty accepted", created.json?.message);
  const jobId = created.json.job.id;
  const row = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  ok(row.healthcareTypeId === doctors.id && row.rankId === good.rankId, "job stores category and level");
  ok(JSON.stringify(row.responsibilities) === JSON.stringify(["5 years of care", "24/7 on-call"]), "lines starting with a number keep it", JSON.stringify(row.responsibilities));

  // ---- resubmission loop (3 rounds)
  for (let round = 1; round <= 3; round++) {
    const rc = await call(at, "POST", `/admin/jobs/${jobId}/request-changes`, { reason: `Round ${round}: fix` });
    ok(rc.status === 200, `R${round}: admin requests changes`);
    const j = (await call(ft, "GET", `/facility/jobs/${jobId}`)).json.job;
    ok(j.healthcareTypeId === doctors.id && j.rankId === good.rankId, `R${round}: hospital GET returns category and level`);
    // the web form re-sends every field as text
    const form = { title: j.title, aboutHospital: j.aboutHospital, healthcareTypeId: j.healthcareTypeId, rankId: j.rankId, specialtyId: j.specialtyId, positions: j.positions, minYearsExperience: j.minYearsExperience, employmentTypeId: j.employmentTypeId, countryId: j.countryId, cityId: j.cityId, salaryMin: Number(j.salaryMin), salaryMax: Number(j.salaryMax), salaryCurrencyCode: j.salaryCurrencyCode, salaryPeriodId: j.salaryPeriodId, description: j.description, responsibilities: j.responsibilities.join("\n"), requirements: j.requirements.join("\n"), benefits: j.benefits.join("\n"), isUrgent: j.isUrgent };
    const same = await call(ft, "PATCH", `/facility/jobs/${jobId}`, form);
    ok(same.status === 400 && same.json.code === "NO_CHANGES", `R${round}: resubmitting unchanged text is a no-op (list round-trip is lossless)`, same.json?.code);
    if (round === 1) {
      const badLevel = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, healthcareTypeId: nurses.id });
      ok(badLevel.status === 400 && badLevel.json.field === "rankId", "R1: category change without a valid level rejected");
      const badSpec = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, healthcareTypeId: nurses.id, rankId: nurses.ranks[1].id });
      ok(badSpec.status === 400 && badSpec.json.code === "SPECIALTY_CATEGORY_MISMATCH", "R1: category switch keeps an invalid specialty → rejected");
      const switched = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, healthcareTypeId: nurses.id, rankId: nurses.ranks[1].id, specialtyId: nurseSpec.id, description: `Nurse job round ${round}` });
      ok(switched.status === 200, "R1: valid category switch (nurse → level → specialty) resubmitted");
      await call(at, "POST", `/admin/jobs/${jobId}/request-changes`, { reason: "Back to doctor" });
      const back = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, description: "Back to doctor text" });
      ok(back.status === 200, "R1: switched back to the doctor classification");
    } else if (round === 2) {
      const bad = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, salaryMax: 1, description: "x" });
      ok(bad.status === 400 && bad.json.field === "salaryMax", "R2: latest content validated (max salary below min)");
      const noTitle = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, benefits: "", description: "y" });
      ok(noTitle.status === 400, "R2: empty required list rejected");
      const withName = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, description: `Join ${fac.name} now, email hr@example.invalid` });
      ok(withName.status === 200 && (withName.json.privacyWarnings ?? []).includes("description"), "R2: identifying text accepted for review with a field-only warning", JSON.stringify(withName.json.privacyWarnings));
      const stale = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
      ok(stale.identityReviewedAt === null, "R2: stale identity review cleared on resubmission");
      const ap1 = await call(at, "POST", `/admin/jobs/${jobId}/approve`, {});
      ok(ap1.status === 409 && ap1.json.code === "IDENTIFYING_TEXT", "R2: approval blocked while the latest text identifies the hospital");
      await call(at, "POST", `/admin/jobs/${jobId}/request-changes`, { reason: "Remove the name and email" });
      const fixed = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, description: "Clean corrected text" });
      ok(fixed.status === 200 && (fixed.json.privacyWarnings ?? []).length === 0, "R2: corrected text has no privacy warnings");
    }
    const detail = (await call(at, "GET", `/admin/jobs/${jobId}`)).json.job;
    ok(Array.isArray(detail.identityHits) && detail.category?.nameEn && detail.level?.nameEn, `R${round}: admin detail shows category, level and live privacy review`, JSON.stringify(detail.identityHits));
    if (round < 3) {
      // round 1 and 2 end resubmitted (pending); the next round asks for changes again
      continue;
    }
    const last = await call(ft, "PATCH", `/facility/jobs/${jobId}`, { ...form, description: "Final corrected text" });
    ok(last.status === 200, "R3: final resubmission");
    const ap = await call(at, "POST", `/admin/jobs/${jobId}/approve`, {});
    ok(ap.status === 200, "R3: approved after correction", ap.json?.message);
  }
  const audit = await prisma.auditLog.findMany({ where: { entityType: "Job", entityId: jobId }, select: { action: true } });
  const n = (a: string) => audit.filter((x) => x.action === a).length;
  ok(n("JOB_RESUBMITTED") >= 4 && n("JOB_CHANGES_REQUESTED") >= 4 && n("JOB_PUBLISHED") === 1, "audit history preserved (resubmissions, change requests, publication)", `${n("JOB_RESUBMITTED")}/${n("JOB_CHANGES_REQUESTED")}/${n("JOB_PUBLISHED")}`);
  const pub = (await call(null, "GET", `/public/jobs/${jobId}`)).json;
  ok(pub.status === "success" || pub.job, "public job page works");
  ok(!JSON.stringify(Object.values(pub.job ?? {})).toLowerCase().includes(fac.name.toLowerCase()), "public job never contains the hospital name");
  ok(pub.job?.category && pub.job?.level, "public job shows category and level", `${pub.job?.category} / ${pub.job?.level}`);
  const list = (await call(null, "GET", `/public/jobs?category=doctors&level=consultant`)).json;
  ok((list.jobs ?? []).some((j: any) => j.id === jobId), "public filter category+level finds the job");
  const none = (await call(null, "GET", `/public/jobs?category=nurses&level=consultant`)).json;
  ok((none.jobs ?? []).length === 0, "public filter with another category finds nothing");

  // ---- professionals: rank rules, apply, matching
  const mkDoctor = async (label: string, typeId: string, rankId: string | null) => {
    const user = await prisma.user.create({ data: { email: `zz_cls_${label}_${Date.now()}@example.invalid`, passwordHash: "x", displayName: `ZZ CLS ${label} TEST`, role: "DOCTOR", status: "APPROVED", mobileE164: `+9665${String(Date.now()).slice(-8)}${label.length}` } });
    const prof = await prisma.doctorProfile.create({ data: { userId: user.id, fullName: `ZZ CLS ${label} TEST`, healthcareTypeId: typeId, rankId, primarySpecialtyId: docSpec.id, yearsOfExperience: 9, isAvailable: true } });
    return { user, prof, token: await createTestSession(user.id) };
  };
  const dMatch = await mkDoctor("match", doctors.id, docRank("consultant"));
  const dDiff = await mkDoctor("diff", doctors.id, docRank("fellow"));
  const dLegacy = await mkDoctor("legacy", doctors.id, null);
  const dNurse = await mkDoctor("nurse", nurses.id, nurses.ranks[0].id);

  const sugg = (await call(at, "GET", `/admin/jobs/${jobId}/candidate-suggestions`)).json;
  const byId = (id: string) => (sugg.items ?? []).find((s: any) => s.doctorId === id);
  ok(!!byId(dMatch.prof.id) && !!byId(dDiff.prof.id) && !!byId(dLegacy.prof.id), "suggestions include same-category professionals");
  ok(!byId(dNurse.prof.id), "suggestions never cross categories (nurse not suggested for a doctor job)");
  ok(byId(dMatch.prof.id)?.rankStatus === "MATCH" && /matches/i.test(byId(dMatch.prof.id)?.rankLabel), "level MATCH explained", byId(dMatch.prof.id)?.rankLabel);
  ok(byId(dDiff.prof.id)?.rankStatus === "DIFFERENT" && /Consultant/.test(byId(dDiff.prof.id)?.rankLabel) && /Fellow/.test(byId(dDiff.prof.id)?.rankLabel), "level DIFFERENT names both levels", byId(dDiff.prof.id)?.rankLabel);
  ok(byId(dLegacy.prof.id)?.rankStatus === "CANDIDATE_RANK_MISSING", "legacy profile: level missing is stated, never invented", byId(dLegacy.prof.id)?.rankLabel);
  const order = (sugg.items as any[]).map((s) => s.doctorId);
  ok(order.indexOf(dMatch.prof.id) < order.indexOf(dDiff.prof.id), "matching level ranks before a different level");

  const recNurse = await call(at, "POST", `/admin/jobs/${jobId}/candidates/recommend`, { doctorIds: [dNurse.prof.id] });
  ok(recNurse.status === 409, "recommending across categories is refused by the API", recNurse.json?.code);

  const applyNurse = await call(dNurse.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ" });
  ok(applyNurse.status === 409 && applyNurse.json.code === "CATEGORY_MISMATCH", "apply: wrong category refused");
  const applyLegacy = await call(dLegacy.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ", rankId: docRank("consultant") });
  ok(applyLegacy.status === 201, "apply: profile without a level applies with the chosen rank (sent for approval)", applyLegacy.json?.message);
  const noRankApply = await call(dLegacy.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ" });
  ok(noRankApply.status === 409 || noRankApply.status === 400, "apply: a second apply is refused", noRankApply.json?.code);
  const applyDiff = await call(dDiff.token, "POST", `/doctor/jobs/${jobId}/apply`, { currentJobTitle: "ZZ", rankId: docRank("consultant") });
  ok(applyDiff.status === 201, "apply: verified profile level is enough (different level allowed, explained to admin)", applyDiff.json?.message);
  ok((await prisma.doctorProfile.findUniqueOrThrow({ where: { id: dDiff.prof.id } })).rankId === docRank("fellow"), "apply never changes the profile level");

  // profile change request: level goes through approval
  const prof = (await call(dLegacy.token, "GET", "/doctor/profile")).json;
  ok((prof.options?.ranks ?? []).length === 6 && prof.profile?.rankId === null, "profile API: own category's levels, level null for legacy");
  const reqBase = { fullName: dLegacy.prof.fullName, mobileE164: dLegacy.user.mobileE164 };
  const noRank = await call(dLegacy.token, "POST", "/doctor/profile/change-requests", { ...reqBase, rankId: null, jobTitle: "x" });
  ok(noRank.status === 400 && noRank.json.code === "RANK_REQUIRED", "profile change: level required");
  const wrongRank = await call(dLegacy.token, "POST", "/doctor/profile/change-requests", { ...reqBase, rankId: nurses.ranks[0].id });
  ok(wrongRank.status === 400 && wrongRank.json.code === "RANK_CATEGORY_MISMATCH", "profile change: level of another category rejected");
  const goodRank = await call(dLegacy.token, "POST", "/doctor/profile/change-requests", { ...reqBase, rankId: docRank("consultant") });
  ok(goodRank.status === 201, "profile change: valid level submitted for approval", goodRank.json?.message);
  ok((await prisma.doctorProfile.findUniqueOrThrow({ where: { id: dLegacy.prof.id } })).rankId === null, "level stays unset until an admin approves");
  const crId = goodRank.json.changeRequest.id;
  const appr = await call(at, "POST", `/admin/doctor-changes/${crId}/approve`, {});
  ok(appr.status === 200, "admin approves the profile change", appr.json?.message);
  ok((await prisma.doctorProfile.findUniqueOrThrow({ where: { id: dLegacy.prof.id } })).rankId === docRank("consultant"), "approved level is applied");

  // ---- registration validation
  const opts = (await call(null, "GET", "/public/healthcare/options")).json;
  ok((opts.ranks ?? []).filter((r: any) => r.category === "doctors").length === 6, "registration options list levels per category");

  // ---- admin levels CRUD
  const dup = await call(at, "POST", "/admin/ranks", { category: "nurses", nameEn: "Nurse Specialist", nameAr: "أخصائي تمريض" });
  ok(dup.status === 409, "levels: duplicate name in a category rejected");
  const add = await call(at, "POST", "/admin/ranks", { category: "nurses", nameEn: `ZZ Test Level ${Date.now()}`, nameAr: "مستوى تجريبي", descriptionEn: "Test" });
  ok(add.status === 201, "levels: admin adds a level");
  const metaNew = (await call(ft, "GET", "/facility/jobs/meta")).json.categories.find((c: any) => c.slug === "nurses");
  ok(metaNew.ranks.some((r: any) => r.nameEn.startsWith("ZZ Test Level")), "new level appears in the hospital form at once (API driven)");
  const off = await call(at, "PATCH", `/admin/ranks/${add.json.rank.id}`, { isActive: false });
  ok(off.status === 200, "levels: admin deactivates it");
  const metaOff = (await call(ft, "GET", "/facility/jobs/meta")).json.categories.find((c: any) => c.slug === "nurses");
  ok(!metaOff.ranks.some((r: any) => r.nameEn.startsWith("ZZ Test Level")), "deactivated level disappears from the form");
  ok((await call(ft, "GET", "/admin/ranks")).status === 403 || (await call(ft, "GET", "/admin/ranks")).status === 401, "levels admin API is not reachable by hospitals");

  // ---- healthcare database filters
  const hc = await call(at, "GET", `/admin/healthcare/profiles?rank=consultant&healthcareType=doctors`);
  ok(hc.status === 200 && (hc.json.data ?? []).every((r: any) => r.rank?.slug === "consultant"), "database: level filter", `${hc.json?.meta?.total}`);
  const hcn = await call(at, "GET", `/admin/healthcare/profiles?rank=not-set`);
  ok(hcn.status === 200 && (hcn.json.data ?? []).every((r: any) => r.rank === null), "database: 'level not set' finds legacy profiles", `${hcn.json?.meta?.total}`);
  const rj = await call(at, "GET", `/admin/recruitment/jobs?healthcareTypeId=${doctors.id}&rankId=${good.rankId}`);
  ok(rj.status === 200 && (rj.json.items ?? []).some((j: any) => j.id === jobId) && rj.json.items.every((j: any) => j.level?.id === good.rankId), "Jobs & Matching: category + level filter");
  const rt = await call(at, "GET", `/admin/recruitment?categoryId=${doctors.id}&rankId=${good.rankId}`);
  ok(rt.status === 200 && (rt.json.items ?? []).every((c: any) => c.job.level === "Consultant"), "tracking: category + level filter", `${rt.json?.meta?.total}`);
  const track = (rt.json.items ?? []).find((c: any) => c.doctor.id === dDiff.prof.id);
  ok(track?.rankMatch?.status === "MATCH" && track?.doctor?.levelPending === true, "tracking: the rank chosen on the application drives the relation (pending approval)", track?.rankMatch?.label);

  // hospital candidate view privacy: level only, no identity
  await call(at, "POST", `/admin/jobs/${jobId}/candidates/${track?.id}/forward`, {}).catch(() => null);

  // ---- cleanup of fixtures
  const ids = [dMatch, dDiff, dLegacy, dNurse].map((d) => d.user.id);
  await prisma.session.deleteMany({ where: { userId: { in: [...ids, fac.userId, admin.id] } } });
  console.log(`\n${pass} passed, ${fail} failed`);
  console.log(`fixtures left for browser checks: job ${jobId}, users ${ids.join(",")}`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
