import { Router } from "express";
import { prisma } from "../lib/prisma";
import { worldCountryOptions } from "../lib/world-countries";

// Reference lists for the healthcare registration form. Healthcare Type and medical Specialty are separate lists.
export const publicHealthcareRouter = Router();

publicHealthcareRouter.get("/options", async (req, res) => {
  const ar = String(req.query.locale ?? "en").toLowerCase() === "ar";
  const [types, specialties, worldCountries, ranks] = await Promise.all([
    prisma.healthcareType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    prisma.specialty.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], include: { healthcareTypes: { select: { slug: true } } } }),
    worldCountryOptions(),
    prisma.professionalRank.findMany({ where: { isActive: true, healthcareType: { isActive: true } }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], include: { healthcareType: { select: { slug: true } } } }),
  ]);
  res.json({
    // Arabic falls back to English until an approved Arabic name exists
    healthcareTypes: types.map((t) => ({ value: t.slug, label: (ar && t.nameAr) || t.nameEn })),
    // Each specialty lists the Healthcare Types it is offered to; the form shows only the chosen type's specialties
    specialties: specialties.map((s) => ({ value: s.slug, label: ar ? s.nameAr : s.nameEn, healthcareTypes: s.healthcareTypes.map((t) => t.slug) })),
    // Levels/ranks per category (admin managed); the form shows only the chosen category's levels, with the qualification text
    ranks: ranks.map((r) => ({ value: r.slug, label: (ar && r.nameAr) || r.nameEn, category: r.healthcareType.slug, description: (ar && r.descriptionAr) || r.descriptionEn || "" })),
    // Complete nationality / country-of-residence choices; job destinations are a separate list
    worldCountries: worldCountries.map((c) => ({ value: c.isoCode, label: c.name })),
    dataflowStatuses: [
      { value: "NOT_STARTED", label: "Not started" },
      { value: "IN_PROGRESS", label: "In progress" },
      { value: "COMPLETED", label: "Completed" },
    ],
  });
});
