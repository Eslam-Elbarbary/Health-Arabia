/**
 * Helper for hero-banners-admin.cjs. Run from apps/api so its .env is used:
 *   cd apps/api && npx tsx ../../scripts/e2e/hero-banners-admin-seed.ts setup
 *     -> prints HBSEED {"adminToken", "order": [{id, sortOrder}]}
 *   cd apps/api && npx tsx ../../scripts/e2e/hero-banners-admin-seed.ts cleanup  (with env HB_CLEANUP=<json {adminToken, order, fileIds}>)
 *     -> removes test slides (title starts "ZZ HB"), the given test files, the session; restores other slides' order.
 */
import fs from "fs";
import path from "path";
import { prisma } from "../../apps/api/src/lib/prisma";
import { env } from "../../apps/api/src/config/env";
import { hashSessionToken } from "../../apps/api/src/lib/security";
import { createTestSession } from "../../apps/api/test-candidate-pipeline";

async function setup() {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const adminToken = await createTestSession(admin.id);
  const order = await prisma.homeHeroSlide.findMany({ where: { NOT: { title: { startsWith: "ZZ HB" } } }, select: { id: true, sortOrder: true } });
  console.log(`HBSEED ${JSON.stringify({ adminToken, order })}`);
}

async function cleanup(arg: { adminToken?: string; order?: Array<{ id: string; sortOrder: number }>; fileIds?: string[] }) {
  const leftovers = await prisma.homeHeroSlide.findMany({ where: { title: { startsWith: "ZZ HB" } }, select: { id: true, desktopImageId: true, mobileImageId: true } });
  const fileIds = new Set(arg.fileIds ?? []);
  for (const s of leftovers) for (const f of [s.desktopImageId, s.mobileImageId]) if (f) fileIds.add(f);
  await prisma.homeHeroSlide.deleteMany({ where: { id: { in: leftovers.map((s) => s.id) } } });
  for (const s of arg.order ?? []) await prisma.homeHeroSlide.update({ where: { id: s.id }, data: { sortOrder: s.sortOrder } }).catch(() => undefined);
  // Only files no other slide uses
  const inUse = await prisma.homeHeroSlide.count({ where: { OR: [{ desktopImageId: { in: [...fileIds] } }, { mobileImageId: { in: [...fileIds] } }] } });
  if (inUse) throw new Error("a test file is still used by a slide; not deleting files");
  const files = await prisma.fileAsset.findMany({ where: { id: { in: [...fileIds] } }, select: { id: true, storageKey: true } });
  for (const f of files) {
    const disk = path.join(env.privateStoragePath, f.storageKey.replace(/^private\//, ""));
    if (fs.existsSync(disk)) fs.unlinkSync(disk);
  }
  await prisma.fileAsset.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
  if (arg.adminToken) await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(arg.adminToken) } });
  console.log(`HBCLEAN ${JSON.stringify({ slides: leftovers.length, files: files.length })}`);
}

const [mode] = process.argv.slice(2);
const json = process.env.HB_CLEANUP;
(mode === "cleanup" ? cleanup(JSON.parse(json || "{}")) : setup())
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
