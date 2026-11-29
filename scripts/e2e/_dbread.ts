// Test helper: print one row as JSON (ISOLATED DB only). Usage (from apps/api): tsx ../../scripts/e2e/_dbread.ts submission|profile <id>
import { prisma } from "../../apps/api/src/lib/prisma";
const [kind, id] = process.argv.slice(2);
(kind === "submission" ? prisma.applicationSubmission.findUnique({ where: { applicationId: id } }) : prisma.doctorProfile.findUnique({ where: { id } }))
  .then((r) => { console.log(JSON.stringify(r)); return prisma.$disconnect(); });
