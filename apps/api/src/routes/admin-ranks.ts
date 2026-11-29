import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminContentChange } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import type { Prisma } from "../generated/prisma/client";

// Admin management of professional levels/ranks per category (Healthcare Type). Levels are never deleted (jobs and
// professional profiles refer to them): they are edited, reordered or deactivated. A deactivated level is no longer
// offered in new jobs, registrations or profile edits; records that already use it keep it.
export const adminRanksRouter = Router();
adminRanksRouter.use(requirePlatformAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const adminId = (req: Request) => ((req as any).adminUser as { id: string }).id;
const fail = (res: Response, status: number, code: string, message: string, extra: Record<string, unknown> = {}) => res.status(status).json({ status: "error", code, message, ...extra });
const slugify = (name: string) => name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const cleanName = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const n = v.trim().replace(/\s+/g, " ");
  return n.length >= 2 && n.length <= 120 ? n : null;
};
const cleanDescription = (v: unknown): string | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length <= 500 ? t || null : undefined;
};

const include = { healthcareType: { select: { id: true, slug: true, nameEn: true } } };
type RankRow = Prisma.ProfessionalRankGetPayload<{ include: typeof include }>;
const row = (r: RankRow, usage?: { jobs: number; professionals: number }) => ({
  id: r.id,
  slug: r.slug,
  category: { id: r.healthcareType.id, slug: r.healthcareType.slug, name: r.healthcareType.nameEn },
  nameEn: r.nameEn,
  nameAr: r.nameAr,
  descriptionEn: r.descriptionEn,
  descriptionAr: r.descriptionAr,
  isActive: r.isActive,
  sortOrder: r.sortOrder,
  usage: usage ?? { jobs: 0, professionals: 0 },
});

async function usageFor(ids: string[]) {
  const [jobs, profiles] = await Promise.all([
    prisma.job.groupBy({ by: ["rankId"], where: { rankId: { in: ids } }, _count: { _all: true } }),
    prisma.doctorProfile.groupBy({ by: ["rankId"], where: { rankId: { in: ids } }, _count: { _all: true } }),
  ]);
  const m = new Map<string, { jobs: number; professionals: number }>();
  const slot = (id: string) => (m.has(id) ? m.get(id)! : (m.set(id, { jobs: 0, professionals: 0 }), m.get(id)!));
  for (const j of jobs) slot(j.rankId!).jobs = j._count._all;
  for (const p of profiles) slot(p.rankId!).professionals = p._count._all;
  return m;
}

// GET /api/admin/ranks?category=<slug|all>&status=<active|inactive|all>&q=
adminRanksRouter.get("/", async (req, res) => {
  try {
    const category = typeof req.query.category === "string" ? req.query.category : "all";
    const status = typeof req.query.status === "string" ? req.query.status : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const and: Prisma.ProfessionalRankWhereInput[] = [];
    if (category !== "all") and.push({ healthcareType: { slug: category } });
    if (status === "active") and.push({ isActive: true });
    if (status === "inactive") and.push({ isActive: false });
    if (q) and.push({ OR: [{ nameEn: { contains: q, mode: "insensitive" } }, { nameAr: { contains: q } }] });
    const [rows, categories] = await Promise.all([
      prisma.professionalRank.findMany({ where: { AND: and }, include, orderBy: [{ healthcareType: { sortOrder: "asc" } }, { sortOrder: "asc" }, { nameEn: "asc" }] }),
      prisma.healthcareType.findMany({ orderBy: { sortOrder: "asc" }, select: { slug: true, nameEn: true, _count: { select: { ranks: true } } } }),
    ]);
    const usage = await usageFor(rows.map((r) => r.id));
    res.json({ status: "success", categories: categories.map((c) => ({ slug: c.slug, name: c.nameEn, count: c._count.ranks })), data: rows.map((r) => row(r, usage.get(r.id))) });
  } catch (error) {
    console.error("List ranks failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to load levels.");
  }
});

// POST /api/admin/ranks  { category: slug, nameEn, nameAr, descriptionEn?, descriptionAr?, isActive?, sortOrder? }
adminRanksRouter.post("/", async (req, res) => {
  try {
    const b = req.body ?? {};
    const nameEn = cleanName(b.nameEn);
    const nameAr = cleanName(b.nameAr);
    if (!nameEn) return fail(res, 400, "INVALID_NAME", "Enter the English name (2 to 120 characters).");
    if (!nameAr) return fail(res, 400, "INVALID_NAME", "Enter the Arabic name (2 to 120 characters).");
    const type = typeof b.category === "string" ? await prisma.healthcareType.findUnique({ where: { slug: b.category }, select: { id: true } }) : null;
    if (!type) return fail(res, 400, "INVALID_CATEGORY", "Choose a professional category.");
    const descriptionEn = cleanDescription(b.descriptionEn);
    const descriptionAr = cleanDescription(b.descriptionAr);
    if (descriptionEn === undefined && b.descriptionEn !== undefined) return fail(res, 400, "INVALID_INPUT", "The English description is too long (max 500 characters).");
    if (descriptionAr === undefined && b.descriptionAr !== undefined) return fail(res, 400, "INVALID_INPUT", "The Arabic description is too long (max 500 characters).");
    const slug = slugify(nameEn);
    if (!slug) return fail(res, 400, "INVALID_NAME", "The English name must contain letters or numbers.");
    const dup = await prisma.professionalRank.findFirst({ where: { healthcareTypeId: type.id, OR: [{ slug }, { nameEn: { equals: nameEn, mode: "insensitive" } }] }, select: { id: true } });
    if (dup) return fail(res, 409, "NAME_EXISTS", "This category already has a level with this name.");
    let sortOrder = Number.isInteger(b.sortOrder) ? (b.sortOrder as number) : undefined;
    if (sortOrder === undefined) sortOrder = ((await prisma.professionalRank.findFirst({ where: { healthcareTypeId: type.id }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } }))?.sortOrder ?? 0) + 1;
    const created = await prisma.$transaction(async (tx) => {
      const r = await tx.professionalRank.create({
        data: { healthcareTypeId: type.id, slug, nameEn, nameAr, descriptionEn: descriptionEn ?? null, descriptionAr: descriptionAr ?? null, sortOrder, isActive: b.isActive === false ? false : true },
        include,
      });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "RANK_CREATED", entityType: "ProfessionalRank", entityId: r.id, changedFields: ["nameEn", "nameAr", "category", "isActive", "sortOrder"], extra: { category: r.healthcareType.slug } });
      return r;
    });
    res.status(201).json({ status: "success", rank: row(created) });
  } catch (error) {
    console.error("Create rank failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to create the level.");
  }
});

// PATCH /api/admin/ranks/:id  { nameEn?, nameAr?, descriptionEn?, descriptionAr?, isActive?, sortOrder? }
// The category of a level never changes (profiles and jobs of that category refer to it); the slug is kept on rename.
adminRanksRouter.patch("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Level not found.");
    const existing = await prisma.professionalRank.findUnique({ where: { id }, include });
    if (!existing) return fail(res, 404, "NOT_FOUND", "Level not found.");
    const b = req.body ?? {};
    const data: Prisma.ProfessionalRankUpdateInput = {};
    const changed: string[] = [];
    if (b.nameEn !== undefined) {
      const nameEn = cleanName(b.nameEn);
      if (!nameEn) return fail(res, 400, "INVALID_NAME", "Enter the English name (2 to 120 characters).");
      if (nameEn !== existing.nameEn) {
        if (await prisma.professionalRank.findFirst({ where: { id: { not: id }, healthcareTypeId: existing.healthcareTypeId, nameEn: { equals: nameEn, mode: "insensitive" } } })) return fail(res, 409, "NAME_EXISTS", "This category already has a level with this name.");
        data.nameEn = nameEn;
        changed.push("nameEn");
      }
    }
    if (b.nameAr !== undefined) {
      const nameAr = cleanName(b.nameAr);
      if (!nameAr) return fail(res, 400, "INVALID_NAME", "Enter the Arabic name (2 to 120 characters).");
      if (nameAr !== existing.nameAr) { data.nameAr = nameAr; changed.push("nameAr"); }
    }
    for (const f of ["descriptionEn", "descriptionAr"] as const) {
      if (b[f] === undefined) continue;
      const v = cleanDescription(b[f]);
      if (v === undefined) return fail(res, 400, "INVALID_INPUT", "The description is too long (max 500 characters).");
      if (v !== existing[f]) { data[f] = v; changed.push(f); }
    }
    if (b.isActive !== undefined) {
      if (typeof b.isActive !== "boolean") return fail(res, 400, "INVALID_INPUT", "Active must be true or false.");
      if (b.isActive !== existing.isActive) { data.isActive = b.isActive; changed.push("isActive"); }
    }
    if (b.sortOrder !== undefined) {
      if (!Number.isInteger(b.sortOrder)) return fail(res, 400, "INVALID_INPUT", "Order must be a whole number.");
      if (b.sortOrder !== existing.sortOrder) { data.sortOrder = b.sortOrder; changed.push("sortOrder"); }
    }
    if (!changed.length) return res.json({ status: "success", changed: false, rank: row(existing) });
    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.professionalRank.update({ where: { id }, data, include });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "RANK_UPDATED", entityType: "ProfessionalRank", entityId: id, changedFields: changed, extra: { category: r.healthcareType.slug, ...(changed.includes("isActive") ? { isActive: data.isActive } : {}) } });
      return r;
    });
    res.json({ status: "success", changed: true, rank: row(updated) });
  } catch (error) {
    console.error("Update rank failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to update the level.");
  }
});
