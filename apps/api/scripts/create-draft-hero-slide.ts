/**
 * One-off: creates ONE hidden draft home hero slide from the current HOME "hero" content block and the bundled
 * team photos, only when the HomeHeroSlide table is empty. The Admin reviews and publishes it from the dashboard.
 * Run: npx tsx scripts/create-draft-hero-slide.ts
 */
import fs from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import { savePrivateFile } from "../src/lib/storage";
import { recordAdminContentChange } from "../src/lib/admin-audit";

const IMAGES_DIR = path.resolve(__dirname, "../../web/public/images/home");

function clip(text: string | null | undefined, max: number): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).trimEnd()}…`;
}

async function upload(fileName: string, ownerId: string | null) {
  const buffer = fs.readFileSync(path.join(IMAGES_DIR, fileName));
  return savePrivateFile({ buffer, originalName: fileName, mimeType: "image/png", kind: "CONTENT_IMAGE", ownerId });
}

async function main() {
  const count = await prisma.homeHeroSlide.count();
  if (count > 0) {
    console.log(`HomeHeroSlide already has ${count} slide(s). Nothing created.`);
    return;
  }
  const hero = await prisma.contentBlock.findFirst({ where: { page: "HOME", key: "hero", locale: "EN" }, select: { title: true, body: true } });
  if (!hero?.title) throw new Error("HOME hero content block (EN) not found.");
  const admin = await prisma.user.findFirst({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, orderBy: { createdAt: "asc" }, select: { id: true } });

  const desktop = await upload("healthcare-team-desktop.png", admin?.id ?? null);
  const mobile = await upload("healthcare-team-mobile.png", admin?.id ?? null);

  const slide = await prisma.$transaction(async (tx) => {
    const row = await tx.homeHeroSlide.create({
      data: {
        title: clip(hero.title, 120)!,
        body: clip(hero.body, 400),
        trustLine: "Trusted healthcare careers across the Middle East",
        primaryLabel: "Apply For Free",
        primaryHref: "/join",
        secondaryLabel: "Explore Jobs",
        secondaryHref: "/jobs",
        desktopImageId: desktop.id,
        mobileImageId: mobile.id,
        sortOrder: 1,
        isPublished: false,
      },
    });
    if (admin) {
      await recordAdminContentChange(tx, { actorId: admin.id, action: "HOME_HERO_SLIDE_CREATED", entityType: "HomeHeroSlide", entityId: row.id, changedFields: ["draft"], extra: { source: "scripts/create-draft-hero-slide.ts" } });
    }
    return row;
  });
  console.log(`Created hidden draft slide ${slide.id} (desktop image ${desktop.id}, mobile image ${mobile.id}).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
