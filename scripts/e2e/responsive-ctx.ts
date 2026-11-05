// Prints JSON context for the responsive sweep: sessions for one approved non-test professional and hospital, plus
// real ids/slugs for detail pages. Creates only session rows (no jobs or accounts), so the public site is unchanged.
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";

async function main() {
  const notTest = { NOT: { email: { contains: "zz_" } } };
  const doctor = await prisma.user.findFirst({ where: { role: "DOCTOR", status: "APPROVED", ...notTest, doctorProfile: { isNot: null } }, orderBy: { createdAt: "asc" } });
  const facilityUser = await prisma.user.findFirst({ where: { role: "FACILITY", status: "APPROVED", ...notTest, facility: { isNot: null } }, orderBy: { createdAt: "asc" }, include: { facility: true } });
  const job = await prisma.job.findFirst({ where: { status: "PUBLISHED", NOT: { title: { startsWith: "ZZ" } } }, orderBy: { publishedAt: "desc" } });
  const ownJob = facilityUser?.facility ? await prisma.job.findFirst({ where: { facilityId: facilityUser.facility.id } }) : null;
  const country = await prisma.country.findFirst({ where: { isActive: true } as never, orderBy: { createdAt: "asc" } }).catch(() => prisma.country.findFirst());
  const hospital = await prisma.facility.findFirst({ where: { slug: { not: null } } });
  console.log(JSON.stringify({
    doctorToken: doctor ? await createTestSession(doctor.id) : null,
    facilityToken: facilityUser ? await createTestSession(facilityUser.id) : null,
    jobId: job?.id ?? null,
    ownJobId: ownJob?.id ?? null,
    countrySlug: country?.slug ?? null,
    hospitalSlug: hospital?.slug ?? null,
  }));
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
