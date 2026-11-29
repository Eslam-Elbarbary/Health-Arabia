/**
 * READ-ONLY review of jobs whose public text could identify the hospital (name, officer name, email, link, phone).
 *   cd apps/api && npx tsx scripts/review-job-identity.ts
 * Prints job id, status, field and reason only (no text, no hospital name). Changes nothing; fix flagged jobs in the admin
 * dashboard (job edit) or with an approved data update.
 */
import { prisma } from "../src/lib/prisma";
import { findIdentifyingText } from "../src/lib/recruitment-privacy";

async function main() {
  const jobs = await prisma.job.findMany({
    include: { facility: { select: { name: true, officerName: true } } },
  });
  let flagged = 0;
  for (const job of jobs) {
    const hits = findIdentifyingText(
      { title: job.title, description: job.description, aboutHospital: job.aboutHospital, responsibilities: job.responsibilities, requirements: job.requirements, benefits: job.benefits },
      { name: job.facility.name, officerName: job.facility.officerName },
    );
    if (hits.length === 0) continue;
    flagged++;
    console.log(`${job.id}  status=${job.status}  ${hits.map((h) => `${h.field}:${h.reason}`).join(", ")}`);
  }
  console.log(`checked ${jobs.length} jobs, flagged ${flagged}`);
}
main().finally(() => prisma.$disconnect());
