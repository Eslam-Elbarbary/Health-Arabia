import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminContentChange } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import type { Prisma } from "../generated/prisma/client";

// Admin management of specialties by Healthcare Type. Specialties are never deleted (jobs and profiles refer to them):
// they are edited, reassigned or deactivated. Registration and profile forms offer a specialty only to the Healthcare
// Types it is assigned to; job forms and job search keep using the whole active list.
export const adminSpecialtiesRouter = Router();
adminSpecialtiesRouter.use(requirePlatformAdmin);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const adminId = (req: Request) => ((req as any).adminUser as { id: string }).id;
const fail = (res: Response, status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  res.status(status).json({ status: "error", code, message, ...extra });

const slugify = (name: string) => name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const cleanName = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 2 && name.length <= 120 ? name : null;
};

async function typeIdsFromSlugs(value: unknown): Promise<{ ids: string[]; slugs: string[] } | null> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8 || value.some((v) => typeof v !== "string")) return null;
  const slugs = Array.from(new Set(value as string[]));
  const types = await prisma.healthcareType.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  return types.length === slugs.length ? { ids: types.map((t) => t.id), slugs: types.map((t) => t.slug) } : null;
}

async function usageFor(specialtyIds: string[]) {
  const [primary, additional, jobs] = await Promise.all([
    prisma.doctorProfile.groupBy({ by: ["primarySpecialtyId", "healthcareTypeId"], where: { primarySpecialtyId: { in: specialtyIds } }, _count: { _all: true } }),
    prisma.doctorProfile.findMany({ where: { additionalSpecialties: { some: { id: { in: specialtyIds } } } }, select: { healthcareTypeId: true, additionalSpecialties: { where: { id: { in: specialtyIds } }, select: { id: true } } } }),
    prisma.job.groupBy({ by: ["specialtyId"], where: { specialtyId: { in: specialtyIds } }, _count: { _all: true } }),
  ]);
  const usage = new Map<string, { professionals: number; jobs: number; byType: Record<string, number> }>();
  const slot = (id: string) => {
    if (!usage.has(id)) usage.set(id, { professionals: 0, jobs: 0, byType: {} });
    return usage.get(id)!;
  };
  const types = new Map((await prisma.healthcareType.findMany({ select: { id: true, slug: true } })).map((t) => [t.id, t.slug]));
  for (const g of primary) {
    const u = slot(g.primarySpecialtyId!);
    u.professionals += g._count._all;
    const slug = g.healthcareTypeId ? types.get(g.healthcareTypeId) ?? "none" : "none";
    u.byType[slug] = (u.byType[slug] ?? 0) + g._count._all;
  }
  for (const p of additional) {
    for (const s of p.additionalSpecialties) {
      const u = slot(s.id);
      u.professionals += 1;
      const slug = p.healthcareTypeId ? types.get(p.healthcareTypeId) ?? "none" : "none";
      u.byType[slug] = (u.byType[slug] ?? 0) + 1;
    }
  }
  for (const j of jobs) slot(j.specialtyId!).jobs += j._count._all;
  return usage;
}

const row = (s: { id: string; slug: string; nameEn: string; nameAr: string; isActive: boolean; sortOrder: number; healthcareTypes: { slug: string; nameEn: string }[] }, u?: { professionals: number; jobs: number; byType: Record<string, number> }) => ({
  id: s.id,
  slug: s.slug,
  nameEn: s.nameEn,
  nameAr: s.nameAr,
  isActive: s.isActive,
  sortOrder: s.sortOrder,
  healthcareTypes: s.healthcareTypes.map((t) => ({ slug: t.slug, name: t.nameEn })),
  usage: u ?? { professionals: 0, jobs: 0, byType: {} },
});
const include = { healthcareTypes: { select: { slug: true, nameEn: true }, orderBy: { sortOrder: "asc" as const } } };

// ---------------------------------------------------------------------------
// GET /api/admin/specialties?type=<slug|unassigned|all>&status=<active|inactive|all>&q=
// ---------------------------------------------------------------------------
adminSpecialtiesRouter.get("/", async (req, res) => {
  try {
    const type = typeof req.query.type === "string" ? req.query.type : "all";
    const status = typeof req.query.status === "string" ? req.query.status : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const and: Prisma.SpecialtyWhereInput[] = [];
    if (type === "unassigned") and.push({ healthcareTypes: { none: {} } });
    else if (type !== "all") and.push({ healthcareTypes: { some: { slug: type } } });
    if (status === "active") and.push({ isActive: true });
    if (status === "inactive") and.push({ isActive: false });
    if (q) and.push({ OR: [{ nameEn: { contains: q, mode: "insensitive" } }, { nameAr: { contains: q } }] });

    const [rows, types, all] = await Promise.all([
      prisma.specialty.findMany({ where: { AND: and }, include, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
      prisma.healthcareType.findMany({ orderBy: { sortOrder: "asc" }, select: { slug: true, nameEn: true, _count: { select: { specialties: true } } } }),
      prisma.specialty.count(),
    ]);
    const unassigned = await prisma.specialty.count({ where: { healthcareTypes: { none: {} } } });
    const usage = await usageFor(rows.map((r) => r.id));
    res.json({
      status: "success",
      types: types.map((t) => ({ slug: t.slug, name: t.nameEn, count: t._count.specialties })),
      totals: { all, unassigned },
      data: rows.map((r) => row(r, usage.get(r.id))),
    });
  } catch (error) {
    console.error("List specialties failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to load specialties.");
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/specialties  { nameEn, nameAr, healthcareTypes: [slug], isActive?, sortOrder? }
// ---------------------------------------------------------------------------
adminSpecialtiesRouter.post("/", async (req, res) => {
  try {
    const b = req.body ?? {};
    const nameEn = cleanName(b.nameEn);
    const nameAr = cleanName(b.nameAr);
    if (!nameEn) return fail(res, 400, "INVALID_NAME", "Enter the English name (2 to 120 characters).");
    if (!nameAr) return fail(res, 400, "INVALID_NAME", "Enter the Arabic name (2 to 120 characters).");
    const types = await typeIdsFromSlugs(b.healthcareTypes);
    if (!types) return fail(res, 400, "INVALID_TYPES", "Choose at least one Healthcare Type for this specialty.");
    const slug = slugify(nameEn);
    if (!slug) return fail(res, 400, "INVALID_NAME", "The English name must contain letters or numbers.");
    const existing = await prisma.specialty.findFirst({ where: { OR: [{ slug }, { nameEn: { equals: nameEn, mode: "insensitive" } }] }, select: { id: true } });
    if (existing) {
      return fail(res, 409, "NAME_EXISTS", "A specialty with this name already exists. Edit it to offer it to more Healthcare Types.", { existingId: existing.id });
    }
    let sortOrder = Number.isInteger(b.sortOrder) ? b.sortOrder : undefined;
    if (sortOrder === undefined) {
      const last = await prisma.specialty.findFirst({ where: { healthcareTypes: { some: { id: types.ids[0] } } }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      sortOrder = (last?.sortOrder ?? 0) + 1;
    }
    const created = await prisma.$transaction(async (tx) => {
      const s = await tx.specialty.create({
        data: { slug, nameEn, nameAr, sortOrder, isActive: b.isActive === false ? false : true, healthcareTypes: { connect: types.ids.map((id) => ({ id })) } },
        include,
      });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "SPECIALTY_CREATED", entityType: "Specialty", entityId: s.id, changedFields: ["nameEn", "nameAr", "healthcareTypes", "isActive", "sortOrder"], extra: { healthcareTypes: types.slugs } });
      return s;
    });
    res.status(201).json({ status: "success", specialty: row(created) });
  } catch (error) {
    console.error("Create specialty failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to create the specialty.");
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/admin/specialties/:id  { nameEn?, nameAr?, healthcareTypes?, isActive?, sortOrder?, confirmDetach? }
// Removing a Healthcare Type that professionals of that type still use needs confirmDetach: they keep the specialty
// they chose, but it is no longer offered to new registrations of that type.
// ---------------------------------------------------------------------------
adminSpecialtiesRouter.patch("/:id", async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!UUID.test(id)) return fail(res, 404, "NOT_FOUND", "Specialty not found.");
    const existing = await prisma.specialty.findUnique({ where: { id }, include });
    if (!existing) return fail(res, 404, "NOT_FOUND", "Specialty not found.");
    const b = req.body ?? {};
    const data: Prisma.SpecialtyUpdateInput = {};
    const changed: string[] = [];
    if (b.nameEn !== undefined) {
      const nameEn = cleanName(b.nameEn);
      if (!nameEn) return fail(res, 400, "INVALID_NAME", "Enter the English name (2 to 120 characters).");
      if (nameEn !== existing.nameEn) {
        if (await prisma.specialty.findFirst({ where: { id: { not: id }, nameEn: { equals: nameEn, mode: "insensitive" } } })) return fail(res, 409, "NAME_EXISTS", "Another specialty already has this name.");
        data.nameEn = nameEn; // the slug is kept: jobs, links and saved filters refer to it
        changed.push("nameEn");
      }
    }
    if (b.nameAr !== undefined) {
      const nameAr = cleanName(b.nameAr);
      if (!nameAr) return fail(res, 400, "INVALID_NAME", "Enter the Arabic name (2 to 120 characters).");
      if (nameAr !== existing.nameAr) { data.nameAr = nameAr; changed.push("nameAr"); }
    }
    if (b.isActive !== undefined) {
      if (typeof b.isActive !== "boolean") return fail(res, 400, "INVALID_INPUT", "Active must be true or false.");
      if (b.isActive !== existing.isActive) { data.isActive = b.isActive; changed.push("isActive"); }
    }
    if (b.sortOrder !== undefined) {
      if (!Number.isInteger(b.sortOrder)) return fail(res, 400, "INVALID_INPUT", "Order must be a whole number.");
      if (b.sortOrder !== existing.sortOrder) { data.sortOrder = b.sortOrder; changed.push("sortOrder"); }
    }
    let extra: Record<string, unknown> | undefined;
    if (b.healthcareTypes !== undefined) {
      const types = await typeIdsFromSlugs(b.healthcareTypes);
      if (!types) return fail(res, 400, "INVALID_TYPES", "Choose at least one Healthcare Type for this specialty.");
      const before = existing.healthcareTypes.map((t) => t.slug);
      const removed = before.filter((s) => !types.slugs.includes(s));
      const added = types.slugs.filter((s) => !before.includes(s));
      if (removed.length || added.length) {
        const inUse = removed.length ? (await usageFor([id])).get(id)?.byType ?? {} : {};
        const affected = removed.reduce((n, slug) => n + (inUse[slug] ?? 0), 0);
        if (affected > 0 && b.confirmDetach !== true) {
          return fail(res, 409, "IN_USE", `${affected} professional${affected === 1 ? "" : "s"} of the removed Healthcare Type use this specialty. They keep it, but it will no longer be offered to that type.`, { affected, removedTypes: removed });
        }
        data.healthcareTypes = { set: types.ids.map((tid) => ({ id: tid })) };
        changed.push("healthcareTypes");
        extra = { addedTypes: added, removedTypes: removed, affectedProfessionals: affected };
      }
    }
    if (!changed.length) return res.json({ status: "success", changed: false, specialty: row(existing) });
    const updated = await prisma.$transaction(async (tx) => {
      const s = await tx.specialty.update({ where: { id }, data, include });
      await recordAdminContentChange(tx, { actorId: adminId(req), action: "SPECIALTY_UPDATED", entityType: "Specialty", entityId: id, changedFields: changed, extra: { ...(extra ?? {}), ...(changed.includes("isActive") ? { isActive: data.isActive } : {}) } });
      return s;
    });
    res.json({ status: "success", changed: true, specialty: row(updated) });
  } catch (error) {
    console.error("Update specialty failed:", error);
    fail(res, 500, "SERVER_ERROR", "Failed to update the specialty.");
  }
});
