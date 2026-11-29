/**
 * Test helper: print a session token for a user, by email. Run from apps/api (uses its .env / DATABASE_URL):
 *   cd apps/api && npx tsx ../../scripts/e2e/session-token.ts <email>        -> "TOKEN <token>"
 *   cd apps/api && npx tsx ../../scripts/e2e/session-token.ts --revoke <t>   -> "revoked <n>"
 * Point DATABASE_URL at a test database to keep real data untouched.
 */
import { prisma } from "../../apps/api/src/lib/prisma";
import { hashSessionToken } from "../../apps/api/src/lib/security";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";

async function main() {
  const [a, b] = process.argv.slice(2);
  if (a === "--revoke") {
    const r = await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(String(b)) } });
    console.log(`revoked ${r.count}`);
    return;
  }
  const user = await prisma.user.findFirstOrThrow({ where: { email: String(a) } });
  console.log(`TOKEN ${await createTestSession(user.id)}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
