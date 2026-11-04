import { prisma } from "./prisma";

export const SUGGESTIONS_PAGE_SIZE = 20;

export type SuggestionMatch = "primary" | "additional" | "experience" | "country";

export type Suggestion = {
  doctorId: string;
  fullName: string;
  specialty: string | null;
  yearsOfExperience: number | null;
  matchedOn: SuggestionMatch[];
};

export type SuggestionPage = { items: Suggestion[]; page: number; hasMore: boolean };

function notFound() {
  return Object.assign(new Error("Job not found."), { statusCode: 404, code: "NOT_FOUND" });
}

/**
 * Professionals worth recommending for a job (spec "Suggestions ranking"):
 * APPROVED account, available, not already a candidate on the job, and matching the job's specialty
 * (primary or additional). Ordered by specialty match (primary first), experience >= job minimum
 * (unknown last), preferred country, then most recently updated profile. 20 per page.
 */
export async function getCandidateSuggestions(jobId: string, page: number): Promise<SuggestionPage> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, specialtyId: true, countryId: true, minYearsExperience: true },
  });
  if (!job) throw notFound();

  const profiles = await prisma.doctorProfile.findMany({
    where: {
      isAvailable: true,
      user: { status: "APPROVED", role: "DOCTOR" },
      candidacies: { none: { jobId: job.id } },
      OR: [{ primarySpecialtyId: job.specialtyId }, { additionalSpecialties: { some: { id: job.specialtyId } } }],
    },
    select: {
      id: true,
      fullName: true,
      yearsOfExperience: true,
      primarySpecialtyId: true,
      updatedAt: true,
      primarySpecialty: { select: { nameEn: true } },
      preferredCountries: { where: { id: job.countryId }, select: { id: true } },
    },
  });

  const min = job.minYearsExperience ?? 0;
  const ranked = profiles.map((p) => {
    const primary = p.primarySpecialtyId === job.specialtyId;
    // 0 = meets the minimum, 1 = below it, 2 = unknown
    const expRank = p.yearsOfExperience == null ? 2 : p.yearsOfExperience >= min ? 0 : 1;
    const country = p.preferredCountries.length > 0;
    const matchedOn: SuggestionMatch[] = [primary ? "primary" : "additional"];
    if (expRank === 0) matchedOn.push("experience");
    if (country) matchedOn.push("country");
    return { p, primary, expRank, country, matchedOn };
  });

  ranked.sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      a.expRank - b.expRank ||
      Number(b.country) - Number(a.country) ||
      b.p.updatedAt.getTime() - a.p.updatedAt.getTime() ||
      a.p.id.localeCompare(b.p.id),
  );

  const safePage = Math.max(1, Math.floor(page) || 1);
  const start = (safePage - 1) * SUGGESTIONS_PAGE_SIZE;
  const slice = ranked.slice(start, start + SUGGESTIONS_PAGE_SIZE);
  return {
    items: slice.map(({ p, matchedOn }) => ({
      doctorId: p.id,
      fullName: p.fullName,
      specialty: p.primarySpecialty?.nameEn ?? null,
      yearsOfExperience: p.yearsOfExperience,
      matchedOn,
    })),
    page: safePage,
    hasMore: ranked.length > start + SUGGESTIONS_PAGE_SIZE,
  };
}
