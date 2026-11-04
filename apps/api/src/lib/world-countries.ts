import { prisma } from "./prisma";

// Nationality and country of residence use the complete WorldCountry list. Job destinations stay in Country.

/** Finds a WorldCountry by ISO code or English name; returns null for an empty value. */
export async function findWorldCountry(input: unknown) {
  if (typeof input !== "string" || !input.trim()) return null;
  const value = input.trim();
  return prisma.worldCountry.findFirst({
    where: { isActive: true, OR: [{ isoCode: value.toUpperCase() }, { nameEn: { equals: value, mode: "insensitive" } }] },
  });
}

/** Legacy Country id for an ISO code when that country is also a job destination; used to keep older readers working. */
export async function legacyCountryIdForIso(iso: string | null | undefined): Promise<string | null> {
  if (!iso) return null;
  const country = await prisma.country.findUnique({ where: { isoCode: iso }, select: { id: true } });
  return country?.id ?? null;
}

export async function worldCountryOptions() {
  const rows = await prisma.worldCountry.findMany({ where: { isActive: true }, orderBy: { nameEn: "asc" } });
  return rows.map((c) => ({ isoCode: c.isoCode, name: c.nameEn }));
}
