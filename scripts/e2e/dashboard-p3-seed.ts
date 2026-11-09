/**
 * Helper for dashboard-p3.cjs. Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p3-seed.ts setup
 *     -> creates "ZZ DP3 ..." fixtures: a hospital with one live job, four professionals (two approved and
 *        available, one approved but not available, one waiting for review) and one list holding the first
 *        professional (for the old /healthcare-lists/:id redirect). Prints DP3SEED {json}.
 *   cd apps/api && npx tsx ../../scripts/e2e/dashboard-p3-seed.ts cleanup   (env DP3_CLEANUP=<json {jobIds, tag}>)
 *     -> closes the fixture job, deletes "ZZ DP3" lists and saved searches, deactivates the fixture accounts
 *        (with deactivatedAt). Audit rows are never deleted.
 */
import { prisma } from "../../apps/api/src/lib/prisma";

async function setup() {
  const ts = Date.now();
  const tag = String(ts).slice(-6);
  const specialty = await prisma.specialty.findFirstOrThrow({ where: { isActive: true } });
  const country = await prisma.country.findFirstOrThrow();
  const city = await prisma.city.findFirstOrThrow({ where: { countryId: country.id } });
  const employmentType = await prisma.employmentTypeOption.findFirstOrThrow();
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED", NOT: { email: { contains: "zz_" } } }, orderBy: { createdAt: "asc" } });

  const hospitalName = `ZZ DP3 Hospital ${tag}`;
  const facilityUser = await prisma.user.create({
    data: { email: `zz_dp3_fac_${ts}@test.com`, passwordHash: "x", displayName: hospitalName, role: "FACILITY", status: "APPROVED" },
  });
  const facility = await prisma.facility.create({
    data: { userId: facilityUser.id, name: hospitalName, cityId: city.id, countryId: country.id, officerName: "ZZ DP3 Officer" },
  });
  const job = await prisma.job.create({
    data: {
      facilityId: facility.id, specialtyId: specialty.id, cityId: city.id, countryId: country.id, employmentTypeId: employmentType.id,
      title: `ZZ DP3 Job ${tag}`, description: "ZZ DP3 live job", status: "PUBLISHED", submittedAt: new Date(), publishedAt: new Date(),
    },
  });

  async function doctor(label: string, n: number, opts: { available?: boolean; status?: "APPROVED" | "PENDING_REVIEW"; years?: number } = {}) {
    const name = `ZZ DP3 Doctor ${label} ${tag}`;
    const user = await prisma.user.create({
      data: {
        email: `zz_dp3_doc_${label.toLowerCase()}_${ts}@test.com`, passwordHash: "x", displayName: name, role: "DOCTOR",
        status: opts.status ?? "APPROVED", mobileE164: `+9665${String(ts + n).slice(-8)}`,
        submittedForReviewAt: new Date(),
      },
    });
    const profile = await prisma.doctorProfile.create({
      data: {
        userId: user.id, fullName: name, primarySpecialtyId: specialty.id, yearsOfExperience: opts.years ?? 8,
        jobTitle: "ZZ DP3 Consultant", isAvailable: opts.available ?? true,
      },
    });
    return { name, userId: user.id, doctorId: profile.id };
  }
  const ok1 = await doctor("Alpha", 1);
  const ok2 = await doctor("Bravo", 2);
  const away = await doctor("Away", 3, { available: false, years: 3 });
  const pending = await doctor("Pending", 4, { status: "PENDING_REVIEW" });

  const list = await prisma.healthcareList.create({ data: { name: `ZZ DP3 Seed List ${tag}`, createdById: admin.id } });
  await prisma.healthcareListMember.create({ data: { listId: list.id, doctorId: ok1.doctorId, addedById: admin.id } });

  console.log(`DP3SEED ${JSON.stringify({ tag, hospitalName, jobId: job.id, jobTitle: job.title, ok1, ok2, away, pending, seedListId: list.id, seedListName: list.name })}`);
}

async function cleanup(arg: { jobIds?: string[]; tag?: string }) {
  const closed = arg.jobIds?.length
    ? (await prisma.job.updateMany({ where: { id: { in: arg.jobIds }, status: { not: "CLOSED" } }, data: { status: "CLOSED", closedAt: new Date() } })).count
    : 0;
  const lists = (await prisma.healthcareList.deleteMany({ where: { name: { startsWith: "ZZ DP3" } } })).count;
  const searches = (await prisma.healthcareSavedSearch.deleteMany({ where: { name: { startsWith: "ZZ DP3" } } })).count;
  const users = await prisma.user.updateMany({
    where: { email: { startsWith: "zz_dp3_" }, status: { not: "DEACTIVATED" } },
    data: { status: "DEACTIVATED", deactivatedAt: new Date() },
  });
  console.log(`DP3CLEAN ${JSON.stringify({ jobsClosedHere: closed, listsDeleted: lists, savedSearchesDeleted: searches, accountsDeactivated: users.count })}`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "setup") await setup();
  else if (cmd === "cleanup") await cleanup(JSON.parse(process.env.DP3_CLEANUP || "{}"));
  else throw new Error("usage: setup | cleanup");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
