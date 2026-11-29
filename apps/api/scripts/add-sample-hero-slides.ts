// Adds two sample home hero slides (through the Admin API, exactly as the dashboard does) and publishes them together
// with the existing draft slide, so the slider can be previewed. Safe to re-run: skips slides whose title already exists.
// Usage (from apps/api): npx tsx scripts/add-sample-hero-slides.ts
import fs from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import { createTestSession } from "../test-candidate-pipeline";
import { hashSessionToken } from "../src/lib/security";

const API = "http://localhost:4000/api/admin/content/hero-slides";
const IMAGES = path.resolve(__dirname, "../../web/public/images/home");

const SAMPLES = [
  {
    title: "Grow Your Medical Career Across the GCC",
    body: "Specialist and consultant roles in Saudi Arabia, the UAE, Qatar, Kuwait, Oman and Bahrain, matched to your experience by our recruitment consultants.",
    trustLine: "Free for healthcare professionals",
    primaryLabel: "Explore Jobs",
    primaryHref: "/jobs",
    secondaryLabel: "Apply For Free",
    secondaryHref: "/join",
    desktop: "hero-bg.png",
  },
  {
    title: "Hiring for Your Hospital or Clinic?",
    body: "Tell us the roles you need. We screen qualified doctors, nurses and allied health professionals and send you the candidates who fit.",
    trustLine: "Screened candidates, shared only when we decide it fits",
    primaryLabel: "Request Medical Staff",
    primaryHref: "/request-medical-staff",
    secondaryLabel: "Register Your Facility",
    secondaryHref: "/register/facility",
    desktop: "solution-hospitals.png",
  },
];

async function main() {
  const admin = await prisma.user.findFirst({ where: { role: "PLATFORM_ADMIN", status: "APPROVED", NOT: { email: { contains: "zz_" } } }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("No approved platform admin found");
  const token = await createTestSession(admin.id);
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", Cookie: `ha_session=${token}` }, body: body ? JSON.stringify(body) : undefined });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(json)}`);
    return json;
  };

  const existing = (await call("GET", API)).data as { id: string; title: string; isPublished: boolean; desktopImage: unknown }[];
  for (const s of SAMPLES) {
    if (existing.some((e) => e.title === s.title)) {
      console.log(`exists: ${s.title}`);
      continue;
    }
    const { desktop, ...text } = s;
    const created = (await call("POST", API, text)).slide as { id: string };
    const buf = fs.readFileSync(path.join(IMAGES, desktop));
    await call("POST", `${API}/${created.id}/image`, { kind: "desktop", filename: desktop, mimeType: "image/png", base64Data: `data:image/png;base64,${buf.toString("base64")}` });
    console.log(`created: ${s.title}`);
  }

  const all = (await call("GET", API)).data as { id: string; title: string; isPublished: boolean; desktopImage: unknown }[];
  for (const s of all) {
    if (!s.isPublished && s.desktopImage) {
      await call("PATCH", `${API}/${s.id}`, { isPublished: true });
      console.log(`published: ${s.title}`);
    }
  }
  // Remove only the session this script created
  await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  const pub = await fetch("http://localhost:4000/api/public/home").then((r) => r.json());
  console.log("public heroSlides:", (pub.heroSlides ?? pub.data?.heroSlides ?? []).map((s: { title: string }) => s.title));
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); }).finally(() => prisma.$disconnect());
