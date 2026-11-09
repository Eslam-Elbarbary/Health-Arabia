import { Router } from "express";
import { prisma } from "../lib/prisma";
import { publicImageUrl } from "../lib/public-images";

type LocaleCode = "EN" | "AR";

function pickLocale<T>(value: unknown, locale: LocaleCode): T | null {
  if (!value || typeof value !== "object") return null;
  const byLocale = value as Record<string, T | undefined>;
  return byLocale[locale] ?? byLocale.EN ?? null;
}

export const publicHomeRouter = Router();

publicHomeRouter.get("/", async (req, res) => {
  const locale: LocaleCode = req.query.locale === "ar" ? "AR" : "EN";
  const ar = locale === "AR";

  const [blocks, settings, testimonials, jobs, specialties, countries, employmentTypes, heroSlides, readyPros] =
    await Promise.all([
      prisma.contentBlock.findMany({
        where: { page: "HOME", isPublished: true, locale: { in: [locale, "EN"] } },
        orderBy: { sortOrder: "asc" },
        select: { key: true, locale: true, title: true, body: true, data: true },
      }),
      prisma.siteSetting.findMany({ where: { key: { in: ["header", "footer"] } } }),
      prisma.testimonial.findMany({
        where: { isPublished: true, locale },
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          authorName: true,
          authorTitle: true,
          authorLocation: true,
          quote: true,
          photo: { select: { storageKey: true } },
        },
      }),
      prisma.job.findMany({
        where: { status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
        orderBy: { publishedAt: "desc" },
        take: 9,
        select: {
          id: true,
          referenceNumber: true,
          title: true,
          description: true,
          isUrgent: true,
          salaryMin: true,
          salaryMax: true,
          salaryCurrencyCode: true,
          // facility is deliberately not selected: public job listings stay anonymous
          city: { select: { nameEn: true, nameAr: true } },
          country: { select: { nameEn: true, nameAr: true } },
          employmentType: { select: { nameEn: true, nameAr: true } },
          salaryPeriod: { select: { nameEn: true, nameAr: true } },
        },
      }),
      prisma.specialty.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
        select: { slug: true, nameEn: true, nameAr: true },
      }),
      prisma.country.findMany({
        where: { isActive: true, isGcc: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
        select: { slug: true, nameEn: true, nameAr: true },
      }),
      prisma.employmentTypeOption.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { code: true, nameEn: true, nameAr: true },
      }),
      // Admin-managed hero slides (published only, never without a desktop image). Empty list: the site shows the single hero.
      prisma.homeHeroSlide.findMany({
        where: { isPublished: true, desktopImageId: { not: null } },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          title: true,
          body: true,
          trustLine: true,
          primaryLabel: true,
          primaryHref: true,
          secondaryLabel: true,
          secondaryHref: true,
          desktopImage: { select: { id: true, storageKey: true } },
          mobileImage: { select: { id: true, storageKey: true } },
        },
      }),
      // "Ready to work": approved professionals who marked themselves available. Anonymous only: no name, photo or
      // contact details ever leave this query.
      prisma.doctorProfile.findMany({
        where: { isAvailable: true, user: { status: "APPROVED", role: "DOCTOR" }, primarySpecialtyId: { not: null } },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: {
          id: true,
          jobTitle: true,
          yearsOfExperience: true,
          primarySpecialty: { select: { nameEn: true, nameAr: true } },
          healthcareType: { select: { nameEn: true, nameAr: true } },
          residenceWorldCountry: { select: { nameEn: true } },
          nationalityCountry: { select: { nameEn: true } },
          preferredCountries: { select: { nameEn: true, nameAr: true }, take: 3 },
        },
      }),
    ]);

  const sections: Record<string, { title: string | null; body: string | null; data: unknown }> = {};
  for (const block of blocks) {
    if (block.locale === locale || !sections[block.key]) {
      sections[block.key] = { title: block.title, body: block.body, data: block.data };
    }
  }

  const setting = (key: string) => settings.find((s) => s.key === key)?.value;
  const name = (item: { nameEn: string; nameAr: string } | null) =>
    item ? (ar ? item.nameAr : item.nameEn) : null;

  res.set("Cache-Control", "public, max-age=60");
  res.json({
    locale,
    header: pickLocale(setting("header"), locale),
    footer: pickLocale(setting("footer"), locale),
    sections,
    heroSlides: heroSlides.map((s) => ({
      id: s.id,
      title: s.title,
      body: s.body,
      trustLine: s.trustLine,
      primary: s.primaryLabel && s.primaryHref ? { label: s.primaryLabel, href: s.primaryHref } : null,
      secondary: s.secondaryLabel && s.secondaryHref ? { label: s.secondaryLabel, href: s.secondaryHref } : null,
      desktopImageUrl: publicImageUrl(s.desktopImage),
      mobileImageUrl: publicImageUrl(s.mobileImage),
    })),
    testimonials: testimonials.map((t) => ({
      id: t.id,
      authorName: t.authorName,
      authorTitle: t.authorTitle,
      authorLocation: t.authorLocation,
      quote: t.quote,
      photoUrl: t.photo?.storageKey ?? null,
    })),
    readyToWork: readyPros.map((p) => ({
      code: "HA-" + p.id.replace(/-/g, "").slice(-6).toUpperCase(),
      title: p.jobTitle,
      specialty: name(p.primarySpecialty),
      healthcareType: p.healthcareType ? (ar && p.healthcareType.nameAr) || p.healthcareType.nameEn : null,
      yearsOfExperience: p.yearsOfExperience,
      residence: p.residenceWorldCountry?.nameEn ?? null,
      nationality: p.nationalityCountry?.nameEn ?? null,
      preferredCountries: p.preferredCountries.map((c) => name(c)).filter(Boolean),
    })),
    latestJobs: jobs.map((job) => ({
      id: job.id,
      referenceNumber: job.referenceNumber,
      title: job.title,
      facilityName: "Confidential Client Institution",
      description: job.description,
      isUrgent: job.isUrgent,
      employmentType: name(job.employmentType),
      city: name(job.city),
      country: name(job.country),
      salary:
        job.salaryMin || job.salaryMax
          ? {
              min: job.salaryMin?.toString() ?? null,
              max: job.salaryMax?.toString() ?? null,
              currency: job.salaryCurrencyCode,
              period: name(job.salaryPeriod),
            }
          : null,
    })),
    searchOptions: {
      specialties: specialties.map((s) => ({ value: s.slug, label: ar ? s.nameAr : s.nameEn })),
      countries: countries.map((c) => ({ value: c.slug, label: ar ? c.nameAr : c.nameEn })),
      employmentTypes: employmentTypes.map((e) => ({ value: e.code, label: ar ? e.nameAr : e.nameEn })),
    },
  });
});
