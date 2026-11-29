/**
 * Sets the email and password of the platform admin account (local development).
 *   cd apps/api && npx tsx scripts/set-admin-login.ts <email> <password>
 */
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/security";

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) throw new Error("usage: set-admin-login.ts <email> <password>");
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, orderBy: { createdAt: "asc" } });
  await prisma.user.update({
    where: { id: admin.id },
    data: { email: email.trim().toLowerCase(), passwordHash: await hashPassword(password), passwordChangedAt: new Date() },
  });
  console.log(`admin ${admin.email} -> ${email.trim().toLowerCase()} (password updated)`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
