import fs from "fs";
import path from "path";
import type { PrismaClient } from "../src/generated/prisma/client";
import { countryContent } from "./country-content";

// Create-only seeds for country content and the country photo gallery. Nothing an Admin has edited is ever overwritten.

/** Guide sections, key facts and cities for the five countries that had none. Returns what was created. */
export async function seedCountryContent(prisma: PrismaClient) {
  const created = { sections: 0, cities: 0, facts: 0 };
  for (const c of countryContent) {
    const country = await prisma.country.findUnique({ where: { slug: c.slug }, include: { _count: { select: { guideSections: { where: { locale: "EN" } } } } } });
    if (!country) continue;
    if (country._count.guideSections === 0) {
      await prisma.countryGuideSection.createMany({
        data: c.sections.map((s, i) => ({ countryId: country.id, locale: "EN" as const, title: s.title, body: s.body, sortOrder: i, isPublished: true })),
      });
      created.sections += c.sections.length;
    }
    for (const [i, city] of c.cities.entries()) {
      const exists = await prisma.city.findUnique({ where: { countryId_nameEn: { countryId: country.id, nameEn: city.nameEn } } });
      if (!exists) {
        const count = await prisma.city.count({ where: { countryId: country.id } });
        await prisma.city.create({ data: { countryId: country.id, nameEn: city.nameEn, nameAr: city.nameAr, isActive: true, sortOrder: count + i } });
        created.cities += 1;
      }
    }
    const facts: Record<string, string> = {};
    // Each fact is filled only when it is empty in both languages, so a value an Admin typed is never mixed with ours
    if (!country.populationEn && !country.populationAr) {
      facts.populationEn = c.populationEn;
      facts.populationAr = c.populationAr;
    }
    if (!country.currencyEn && !country.currencyAr) {
      facts.currencyEn = c.currencyEn;
      facts.currencyAr = c.currencyAr;
    }
    if (Object.keys(facts).length) {
      await prisma.country.update({ where: { id: country.id }, data: facts });
      created.facts += Object.keys(facts).length;
    }
  }
  return created;
}

type GalleryItem = {
  country: string;
  file: string;
  bytes: number;
  width: number;
  height: number;
  captionEn: string;
  captionAr: string;
  sortOrder: number;
  credit: string;
  licence: string;
  licenceUrl: string | null;
  sourceUrl: string;
};

/**
 * Country gallery: openly licensed photos shipped with the website (apps/web/public/images/countries/gallery), with their
 * attribution. A photo is added only if its file record does not exist yet, so a photo an Admin removed is not brought back.
 */
export async function seedCountryGallery(prisma: PrismaClient) {
  const file = path.join(__dirname, "country-gallery.data.json");
  if (!fs.existsSync(file)) return { added: 0 };
  const items: GalleryItem[] = JSON.parse(fs.readFileSync(file, "utf8"));
  let added = 0;
  for (const item of items) {
    const country = await prisma.country.findUnique({ where: { slug: item.country }, select: { id: true } });
    if (!country) continue;
    if (await prisma.fileAsset.findUnique({ where: { storageKey: item.file } })) continue;
    const asset = await prisma.fileAsset.create({
      data: {
        ownerId: null,
        kind: "CONTENT_IMAGE",
        visibility: "PUBLIC",
        storageKey: item.file, // a /images/... key is served by the website itself (see publicImageUrl)
        originalName: path.basename(item.file),
        mimeType: "image/jpeg",
        sizeBytes: item.bytes,
      },
    });
    await prisma.countryGalleryImage.create({
      data: {
        countryId: country.id,
        imageId: asset.id,
        captionEn: item.captionEn,
        captionAr: item.captionAr,
        credit: item.credit,
        licence: item.licence,
        sourceUrl: item.sourceUrl,
        width: item.width,
        height: item.height,
        sortOrder: item.sortOrder,
        isPublished: true,
      },
    });
    added += 1;
  }
  return { added };
}
