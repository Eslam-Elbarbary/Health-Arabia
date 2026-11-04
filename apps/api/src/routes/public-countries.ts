import { Router } from "express";
import { prisma } from "../lib/prisma";
import { publicImageUrl } from "../lib/public-images";

type LocaleCode = "EN" | "AR";

function pickLocale<T>(value: unknown, locale: LocaleCode): T | null {
  if (!value || typeof value !== "object") return null;
  const byLocale = value as Record<string, T | undefined>;
  return byLocale[locale] ?? byLocale.EN ?? null;
}

export const publicCountriesRouter = Router();

publicCountriesRouter.get("/", async (req, res) => {
  const locale: LocaleCode = req.query.locale === "ar" ? "AR" : "EN";

  const [countries, settings, blocks] = await Promise.all([
    prisma.country.findMany({
      // The Countries page lists what Admins chose to show; job filters keep their own rules
      where: { showInDirectory: true },
      // Equal positions fall back to the English name so the order is always the same
      orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
      select: {
        id: true,
        slug: true,
        isoCode: true,
        nameEn: true,
        nameAr: true,
        summaryEn: true,
        summaryAr: true,
        isGuidePublished: true,
        heroImage: { select: { id: true, storageKey: true } },
        _count: { select: { galleryImages: { where: { isPublished: true } } } },
        galleryImages: { where: { isPublished: true }, orderBy: { sortOrder: "asc" }, take: 3, select: { image: { select: { id: true, storageKey: true } } } },
      },
    }),
    prisma.siteSetting.findMany({ where: { key: { in: ["header", "footer"] } } }),
    prisma.contentBlock.findMany({
      where: { page: "COUNTRIES", key: "hero", isPublished: true, locale: { in: [locale, "EN"] } },
      select: { title: true, body: true, data: true },
    }),
  ]);

  const setting = (key: string) => settings.find((s) => s.key === key)?.value;
  const heroBlock = blocks[0] ?? null;

  res.set("Cache-Control", "public, max-age=60");
  res.json({
    locale,
    header: pickLocale(setting("header"), locale),
    footer: pickLocale(setting("footer"), locale),
    hero: heroBlock ? { title: heroBlock.title, body: heroBlock.body, data: heroBlock.data } : null,
    countries: countries.map((c) => ({
      id: c.id,
      slug: c.slug,
      isoCode: c.isoCode,
      name: locale === "AR" ? c.nameAr : c.nameEn,
      summary: locale === "AR" ? (c.summaryAr ?? c.summaryEn) : c.summaryEn,
      heroImageUrl: publicImageUrl(c.heroImage),
      isGuidePublished: c.isGuidePublished,
      // Photo gallery summary for the card: how many photos, and the first few for a preview
      galleryCount: c._count.galleryImages,
      galleryPreview: c.galleryImages.map((g) => publicImageUrl(g.image)).filter(Boolean),
    })),
  });
});

publicCountriesRouter.get("/:slug", async (req, res) => {
  const locale: LocaleCode = req.query.locale === "ar" ? "AR" : "EN";
  const { slug } = req.params;

  const [country, settings] = await Promise.all([
    // Countries not listed on the Countries page are not reachable by their address. A listed country
    // without a published guide shows its overview and a "guide in preparation" message.
    prisma.country.findFirst({
      where: { slug, showInDirectory: true },
      select: {
        id: true,
        slug: true,
        isoCode: true,
        nameEn: true,
        nameAr: true,
        summaryEn: true,
        summaryAr: true,
        isGuidePublished: true,
        populationEn: true,
        populationAr: true,
        currencyEn: true,
        currencyAr: true,
        heroImage: { select: { id: true, storageKey: true } },
        cities: {
          where: { isActive: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true, nameEn: true, nameAr: true },
        },
        guideSections: {
          where: { locale, isPublished: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true, title: true, body: true, sortOrder: true },
        },
        galleryImages: {
          where: { isPublished: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: { id: true, captionEn: true, captionAr: true, credit: true, licence: true, sourceUrl: true, width: true, height: true, image: { select: { id: true, storageKey: true } } },
        },
      },
    }),
    prisma.siteSetting.findMany({ where: { key: { in: ["header", "footer"] } } }),
  ]);

  if (!country) {
    res.status(404).json({ status: "error", message: "Country not found" });
    return;
  }

  const setting = (key: string) => settings.find((s) => s.key === key)?.value;

  res.set("Cache-Control", "public, max-age=60");
  res.json({
    locale,
    header: pickLocale(setting("header"), locale),
    footer: pickLocale(setting("footer"), locale),
    country: {
      id: country.id,
      slug: country.slug,
      isoCode: country.isoCode,
      name: locale === "AR" ? country.nameAr : country.nameEn,
      summary: locale === "AR" ? (country.summaryAr ?? country.summaryEn) : country.summaryEn,
      heroImageUrl: publicImageUrl(country.heroImage),
      isGuidePublished: country.isGuidePublished,
      // Optional facts: only real values entered by an Admin; Arabic falls back to English
      population: (locale === "AR" ? (country.populationAr ?? country.populationEn) : country.populationEn) ?? null,
      currency: (locale === "AR" ? (country.currencyAr ?? country.currencyEn) : country.currencyEn) ?? null,
      cities: country.cities.map((city) => ({
        id: city.id,
        name: locale === "AR" ? city.nameAr : city.nameEn,
      })),
      guideSections: country.isGuidePublished ? country.guideSections : [],
      // Published gallery photos in the Admin's order, with attribution where a photo is licensed
      gallery: country.galleryImages.map((g) => {
        const caption = locale === "AR" ? (g.captionAr ?? g.captionEn) : g.captionEn;
        return {
          id: g.id,
          url: publicImageUrl(g.image),
          caption,
          alt: caption ?? (locale === "AR" ? country.nameAr : country.nameEn),
          credit: g.credit,
          licence: g.licence,
          sourceUrl: g.sourceUrl,
          width: g.width,
          height: g.height,
        };
      }),
    },
  });
});
