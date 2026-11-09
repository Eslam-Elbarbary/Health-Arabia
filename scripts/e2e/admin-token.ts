// Prints a session token for the first approved non-test platform admin (for local screenshots/tests).
// Pass --revoke <token> to delete that session afterwards.
import { prisma } from "../../apps/api/src/lib/prisma";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";
import { hashSessionToken } from "../../apps/api/src/lib/security";
async function main() {
  const i = process.argv.indexOf("--revoke");
  if (i > 0) { await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(process.argv[i + 1]) } }); console.log("revoked"); return; }
  const admin = await prisma.user.findFirst({ where: { role: "PLATFORM_ADMIN", status: "APPROVED", NOT: { email: { contains: "zz_" } } }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("no admin");
  console.log("TOKEN " + (await createTestSession(admin.id)));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
