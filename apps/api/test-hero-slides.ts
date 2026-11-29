/**
 * Home hero slides: admin CRUD, link validation, publish rules, image checks, access, public payload.
 * Runs against the running API (http://localhost:4000). Run: npx tsx test-hero-slides.ts
 * Test slides are titled "ZZ HERO ..." and removed at the end (with their uploaded test files);
 * other slides (for example the hidden draft) keep their order.
 */
import fs from "fs";
import path from "path";
import { prisma } from "./src/lib/prisma";
import { env } from "./src/config/env";
import { hashSessionToken } from "./src/lib/security";
import { API_BASE, api, assert, createTestSession, logStep } from "./test-candidate-pipeline";

const BASE = "/admin/content/hero-slides";
// 1x1 PNG
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const png = (kind: "desktop" | "mobile") => ({ kind, filename: `zz-hero-${kind}.png`, mimeType: "image/png", base64Data: PNG });

const createdSlides: string[] = [];
const uploadedFiles = new Set<string>();

async function publicSlides(): Promise<any[]> {
  const res = await fetch(`${API_BASE}/public/home`);
  const body: any = await res.json();
  assert(res.status === 200 && Array.isArray(body.heroSlides), "GET /public/home returns a heroSlides array");
  return body.heroSlides;
}

async function main() {
  const otherSlides = await prisma.homeHeroSlide.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" } });
  const nonAdmin = await prisma.user.findFirstOrThrow({ where: { role: { not: "PLATFORM_ADMIN" }, status: "APPROVED" } });
  const adminToken = await createTestSession(admin.id);
  const userToken = await createTestSession(nonAdmin.id);

  try {
    logStep("Access");
    assert((await api("", "GET", BASE)).status === 401, "no session -> 401");
    assert((await api(userToken, "GET", BASE)).status === 403, "non-admin GET -> 403");
    assert((await api(userToken, "POST", BASE, { title: "ZZ HERO nope" })).status === 403, "non-admin POST -> 403");
    const list0 = await api(adminToken, "GET", BASE);
    assert(list0.status === 200 && Array.isArray(list0.json.data), "admin GET -> 200 with data array");

    logStep("Create + validation");
    assert((await api(adminToken, "POST", BASE, {})).json?.code === "INVALID_TEXT", "missing title -> INVALID_TEXT");
    assert((await api(adminToken, "POST", BASE, { title: "x".repeat(121) })).status === 400, "title over 120 -> 400");
    assert((await api(adminToken, "POST", BASE, { title: "ZZ HERO", body: "x".repeat(401) })).status === 400, "body over 400 -> 400");
    assert((await api(adminToken, "POST", BASE, { title: "ZZ HERO", trustLine: "x".repeat(121) })).status === 400, "trust line over 120 -> 400");
    assert((await api(adminToken, "POST", BASE, { title: "ZZ HERO", primaryLabel: "x".repeat(41), primaryHref: "/join" })).status === 400, "label over 40 -> 400");
    for (const bad of ["javascript:alert(1)", "http://example.com", "//evil.com", "jobs", "data:text/html,x", "/jobs page", "https://"]) {
      const r = await api(adminToken, "POST", BASE, { title: "ZZ HERO", primaryLabel: "Go", primaryHref: bad });
      assert(r.status === 400 && r.json?.code === "INVALID_LINK", `link "${bad}" rejected (400 INVALID_LINK)`);
    }
    assert((await api(adminToken, "POST", BASE, { title: "ZZ HERO", primaryLabel: "Go" })).json?.code === "INVALID_LINK", "label without link -> INVALID_LINK");
    assert((await api(adminToken, "POST", BASE, { title: "ZZ HERO", isPublished: true })).status === 409, "create as published without image -> 409");

    const a = await api(adminToken, "POST", BASE, {
      title: "ZZ HERO A",
      body: "Body A",
      trustLine: "Trust A",
      primaryLabel: "Apply",
      primaryHref: "/join",
      secondaryLabel: "Jobs",
      secondaryHref: "https://healtharabia.example/jobs",
    });
    assert(a.status === 201 && a.json.slide.isPublished === false && a.json.slide.desktopImage === null, "valid slide created hidden (201)");
    const A = a.json.slide.id as string;
    createdSlides.push(A);
    const b = await api(adminToken, "POST", BASE, { title: "ZZ HERO B" });
    const B = b.json.slide.id as string;
    createdSlides.push(B);
    const c = await api(adminToken, "POST", BASE, { title: "ZZ HERO C (hidden)" });
    const C = c.json.slide.id as string;
    createdSlides.push(C);
    assert(b.json.slide.sortOrder > a.json.slide.sortOrder, "new slides go to the end");
    const audit = await prisma.auditLog.count({ where: { entityType: "HomeHeroSlide", entityId: A, action: "HOME_HERO_SLIDE_CREATED" } });
    assert(audit === 1, "create writes an AuditLog entry");

    logStep("Update");
    const p1 = await api(adminToken, "PATCH", `${BASE}/${A}`, { title: "ZZ HERO A2", body: null });
    assert(p1.status === 200 && p1.json.changed === true && p1.json.slide.title === "ZZ HERO A2" && p1.json.slide.body === null, "PATCH changes title and clears body");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { title: "ZZ HERO A2" })).json.changed === false, "PATCH with same value -> changed:false");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { primaryHref: "ftp://x" })).json?.code === "INVALID_LINK", "PATCH bad link -> INVALID_LINK");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { primaryHref: null })).json?.code === "INVALID_LINK", "PATCH removing link but keeping label -> INVALID_LINK");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { title: "" })).status === 400, "PATCH empty title -> 400");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { isPublished: "yes" })).status === 400, "PATCH isPublished non-boolean -> 400");
    assert((await api(adminToken, "PATCH", `${BASE}/00000000-0000-0000-0000-000000000000`, { title: "x" })).status === 404, "PATCH unknown id -> 404");
    assert((await api(adminToken, "PATCH", `${BASE}/not-a-uuid`, { title: "x" })).status === 404, "PATCH bad id -> 404");

    logStep("Publish requires desktop image");
    const noImg = await api(adminToken, "PATCH", `${BASE}/${A}`, { isPublished: true });
    assert(noImg.status === 409 && noImg.json.code === "IMAGE_REQUIRED", "publish without desktop image -> 409 IMAGE_REQUIRED");

    logStep("Image upload checks");
    assert((await api(adminToken, "POST", `${BASE}/${A}/image`, { ...png("desktop"), kind: "banner" })).status === 400, "bad image kind -> 400");
    const gif = await api(adminToken, "POST", `${BASE}/${A}/image`, { kind: "desktop", filename: "x.gif", mimeType: "image/gif", base64Data: "R0lGODlhAQABAAAAACw=" });
    assert(gif.status === 400 && gif.json.code === "INVALID_IMAGE", "GIF -> 400 INVALID_IMAGE");
    const fake = await api(adminToken, "POST", `${BASE}/${A}/image`, { kind: "desktop", filename: "x.png", mimeType: "image/png", base64Data: Buffer.from("<svg onload=alert(1)>").toString("base64") });
    assert(fake.status === 400 && fake.json.code === "INVALID_IMAGE", "bytes not matching PNG -> 400 INVALID_IMAGE");
    const svg = await api(adminToken, "POST", `${BASE}/${A}/image`, { kind: "desktop", filename: "x.svg", mimeType: "image/svg+xml", base64Data: Buffer.from("<svg/>").toString("base64") });
    assert(svg.status === 400, "SVG -> 400");
    assert((await api(adminToken, "POST", `${BASE}/${A}/image`, { kind: "desktop", filename: "x.png", mimeType: "image/png", base64Data: "" })).status === 400, "empty file -> 400");
    const big = Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(5 * 1024 * 1024)]);
    assert((await api(adminToken, "POST", `${BASE}/${A}/image`, { kind: "desktop", filename: "big.png", mimeType: "image/png", base64Data: big.toString("base64") })).status === 400, "over 5MB -> 400");
    assert((await api(userToken, "POST", `${BASE}/${A}/image`, png("desktop"))).status === 403, "non-admin upload -> 403");

    for (const id of [A, B]) {
      const up = await api(adminToken, "POST", `${BASE}/${id}/image`, png("desktop"));
      assert(up.status === 201 && /^\/api\/files\/[0-9a-f-]+\/download$/.test(up.json.slide.desktopImage?.url ?? ""), "desktop PNG upload -> 201 with public file url");
      uploadedFiles.add(up.json.slide.desktopImage.id);
    }
    const mob = await api(adminToken, "POST", `${BASE}/${A}/image`, png("mobile"));
    assert(mob.status === 201 && mob.json.slide.mobileImage?.url, "mobile PNG upload -> 201");
    uploadedFiles.add(mob.json.slide.mobileImage.id);
    const served = await fetch(`${new URL(API_BASE).origin}${mob.json.slide.mobileImage.url}`);
    assert(served.status === 200, "uploaded image is served publicly");

    logStep("Publish + public payload");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { isPublished: true })).json.slide?.isPublished === true, "publish A with desktop image");
    assert((await api(adminToken, "PATCH", `${BASE}/${B}`, { isPublished: true })).json.slide?.isPublished === true, "publish B with desktop image");
    const removePublished = await api(adminToken, "POST", `${BASE}/${A}/image/remove`, { kind: "desktop" });
    assert(removePublished.status === 409 && removePublished.json.code === "IMAGE_REQUIRED", "removing desktop image of a published slide -> 409");

    let pub = (await publicSlides()).filter((s) => createdSlides.includes(s.id));
    assert(pub.length === 2 && pub[0].id === A && pub[1].id === B, "public lists only published slides, in order (A, B)");
    assert(!pub.some((s) => s.id === C), "hidden slide C not public");
    const sa = pub[0];
    assert(
      JSON.stringify(Object.keys(sa).sort()) === JSON.stringify(["body", "desktopImageUrl", "id", "mobileImageUrl", "primary", "secondary", "title", "trustLine"]),
      "public item has exactly the documented keys"
    );
    assert(sa.primary?.label === "Apply" && sa.primary?.href === "/join" && sa.secondary?.href === "https://healtharabia.example/jobs", "public buttons as {label, href}");
    assert(pub[1].primary === null && pub[1].mobileImageUrl === null && typeof pub[1].desktopImageUrl === "string", "slide without buttons/mobile -> nulls");

    logStep("Reorder");
    const allIds = (await api(adminToken, "GET", BASE)).json.data.map((s: any) => s.id) as string[];
    assert((await api(adminToken, "POST", `${BASE}/reorder`, { ids: [B, A] })).json?.code === "INVALID_ORDER", "reorder with missing ids -> INVALID_ORDER");
    assert((await api(adminToken, "POST", `${BASE}/reorder`, { ids: [...allIds, allIds[0]] })).status === 400, "reorder with duplicates -> 400");
    assert((await api(userToken, "POST", `${BASE}/reorder`, { ids: allIds })).status === 403, "non-admin reorder -> 403");
    const newOrder = [B, ...allIds.filter((i) => i !== B)];
    const ro = await api(adminToken, "POST", `${BASE}/reorder`, { ids: newOrder });
    assert(ro.status === 200 && ro.json.data.map((s: any) => s.id).join() === newOrder.join(), "reorder saved and returned in new order");
    pub = (await publicSlides()).filter((s) => createdSlides.includes(s.id));
    assert(pub[0].id === B && pub[1].id === A, "public follows the new order (B, A)");

    logStep("Hide, remove image, delete");
    assert((await api(adminToken, "PATCH", `${BASE}/${A}`, { isPublished: false })).json.slide?.isPublished === false, "hide A");
    assert(!(await publicSlides()).some((s) => s.id === A), "hidden A gone from public");
    const rm = await api(adminToken, "POST", `${BASE}/${A}/image/remove`, { kind: "desktop" });
    assert(rm.status === 200 && rm.json.changed === true && rm.json.slide.desktopImage === null, "remove desktop image of hidden slide");
    assert((await api(adminToken, "POST", `${BASE}/${A}/image/remove`, { kind: "desktop" })).json.changed === false, "remove again -> changed:false");
    const keptFile = await prisma.fileAsset.findUnique({ where: { id: [...uploadedFiles][0] } });
    assert(!!keptFile, "removed image file is kept");
    const del = await api(adminToken, "DELETE", `${BASE}/${C}`);
    assert(del.status === 200 && !(await prisma.homeHeroSlide.findUnique({ where: { id: C } })), "DELETE removes the slide row");
    assert((await api(adminToken, "DELETE", `${BASE}/${C}`)).status === 404, "DELETE again -> 404");
    assert((await api(userToken, "DELETE", `${BASE}/${A}`)).status === 403, "non-admin DELETE -> 403");
    const actions = await prisma.auditLog.findMany({ where: { entityType: "HomeHeroSlide", actorId: admin.id, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } }, select: { action: true } });
    const kinds = new Set(actions.map((x) => x.action));
    for (const act of ["HOME_HERO_SLIDE_CREATED", "HOME_HERO_SLIDE_UPDATED", "HOME_HERO_SLIDE_DELETED", "HOME_HERO_SLIDES_REORDERED", "HOME_HERO_SLIDE_IMAGE_UPDATED", "HOME_HERO_SLIDE_IMAGE_REMOVED"]) {
      assert(kinds.has(act), `AuditLog has ${act}`);
    }
    console.log("\nALL HERO SLIDE CHECKS PASSED");
  } finally {
    // Cleanup: test slides, their test files, test sessions; restore the order of other slides.
    await prisma.homeHeroSlide.deleteMany({ where: { id: { in: createdSlides } } });
    for (const s of otherSlides) await prisma.homeHeroSlide.update({ where: { id: s.id }, data: { sortOrder: s.sortOrder } }).catch(() => undefined);
    const files = await prisma.fileAsset.findMany({ where: { id: { in: [...uploadedFiles] } }, select: { id: true, storageKey: true } });
    for (const f of files) {
      const disk = path.join(env.privateStoragePath, f.storageKey.replace(/^private\//, ""));
      if (fs.existsSync(disk)) fs.unlinkSync(disk);
    }
    await prisma.fileAsset.deleteMany({ where: { id: { in: files.map((f) => f.id) } } });
    await prisma.session.deleteMany({ where: { tokenHash: { in: [adminToken, userToken].map(hashSessionToken) } } });
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
