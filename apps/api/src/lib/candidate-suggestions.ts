import { prisma } from "./prisma";
import { rankMatch, type RankMatch } from "./classification";

export const SUGGESTIONS_PAGE_SIZE = 20;

export type SuggestionMatch = "primary" | "additional" | "experience" | "country";

export type Suggestion = {
  doctorId: string;
  fullName: string;
  specialty: string | null;
  yearsOfExperience: number | null;
  matchedOn: SuggestionMatch[];
  jobTitle?: string | null;
  isAvailable?: boolean;
  qualifications?: number;
  licenses?: number;
  documents?: number;
  /** Category is always the job's (hard rule). The level is compared and explained, never assumed. */
  category?: string | null;
  rank?: string | null;
  rankStatus?: RankMatch;
  rankLabel?: string;
};

export type SuggestionPage = { items: Suggestion[]; page: number; hasMore: boolean; total: number };

/** The same eligibility rule as getCandidateSuggestions, for counting (one query per job). */
export function suggestionWhere(job: { id: string; specialtyId: string; healthcareTypeId?: string | null }) {
  return {
    // Category is a hard rule: a professional of another category is never suggested (profiles without a category are not excluded)
    ...(job.healthcareTypeId ? { OR: [{ healthcareTypeId: job.healthcareTypeId }, { healthcareTypeId: null }] } : {}),
    isAvailable: true,
    user: { status: "APPROVED" as const, role: "DOCTOR" as const },
    candidacies: { none: { jobId: job.id } },
    AND: [{ OR: [{ primarySpecialtyId: job.specialtyId }, { additionalSpecialties: { some: { id: job.specialtyId } } }] }],
  };
}

export type MatchJob = { specialtyId: string; countryId: string; minYearsExperience: number | null; healthcareTypeId?: string | null; rankId?: string | null };
export type MatchProfile = {
  primarySpecialtyId: string | null;
  additionalSpecialtyIds: string[];
  yearsOfExperience: number | null;
  preferredCountryIds: string[];
  healthcareTypeId?: string | null;
  rankId?: string | null;
};
export type JobMatch = { matches: boolean; primary: boolean; expRank: number; country: boolean; matchedOn: SuggestionMatch[]; rankStatus: RankMatch; rankMatches: boolean };

/**
 * The suggestion engine's rule for one profile against one job (rule-based, no score).
 * A profile matches when the job specialty is its main or an additional specialty; "experience" and "country"
 * are extra reasons. Used by the suggestions list and by saved-list relevance so both always agree.
 */
export function matchAgainstJob(p: MatchProfile, job: MatchJob): JobMatch {
  const primary = p.primarySpecialtyId === job.specialtyId;
  const additional = !primary && p.additionalSpecialtyIds.includes(job.specialtyId);
  const min = job.minYearsExperience ?? 0;
  // 0 = meets the minimum, 1 = below it, 2 = unknown
  const expRank = p.yearsOfExperience == null ? 2 : p.yearsOfExperience >= min ? 0 : 1;
  const country = p.preferredCountryIds.includes(job.countryId);
  const rm = rankMatch({ healthcareTypeId: job.healthcareTypeId ?? null, rankId: job.rankId ?? null }, { healthcareTypeId: p.healthcareTypeId ?? null, rankId: p.rankId ?? null });
  // Specialty must match AND the category must not conflict (hard rule)
  const matches = (primary || additional) && rm.status !== "CATEGORY_MISMATCH";
  const matchedOn: SuggestionMatch[] = [];
  if (primary) matchedOn.push("primary");
  else if (additional) matchedOn.push("additional");
  if (expRank === 0) matchedOn.push("experience");
  if (country) matchedOn.push("country");
  return { matches, primary, expRank, country, matchedOn, rankStatus: rm.status, rankMatches: rm.status === "MATCH" };
}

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
    select: { id: true, specialtyId: true, countryId: true, minYearsExperience: true, healthcareTypeId: true, rankId: true, healthcareType: { select: { nameEn: true } }, rank: { select: { nameEn: true } } },
  });
  if (!job) throw notFound();

  const profiles = await prisma.doctorProfile.findMany({
    where: suggestionWhere(job),
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
      isAvailable: true,
      yearsOfExperience: true,
      _count: { select: { educations: true, licenses: true, documents: true } },
      primarySpecialtyId: true,
      healthcareTypeId: true,
      rankId: true,
      rank: { select: { nameEn: true } },
      healthcareType: { select: { nameEn: true } },
      updatedAt: true,
      primarySpecialty: { select: { nameEn: true } },
      preferredCountries: { where: { id: job.countryId }, select: { id: true } },
    },
  });

  const ranked = profiles.map((p) => {
    // Every profile here already matches the specialty (suggestionWhere), so "additional" covers the non-primary case.
    const m = matchAgainstJob(
      { primarySpecialtyId: p.primarySpecialtyId, additionalSpecialtyIds: p.primarySpecialtyId === job.specialtyId ? [] : [job.specialtyId], yearsOfExperience: p.yearsOfExperience, preferredCountryIds: p.preferredCountries.map((c) => c.id), healthcareTypeId: p.healthcareTypeId, rankId: p.rankId },
      job,
    );
    return { p, ...m };
  });

  ranked.sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      Number(b.rankMatches) - Number(a.rankMatches) ||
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
      ...(() => {
        const rm = rankMatch({ healthcareTypeId: job.healthcareTypeId, rankId: job.rankId, rank: job.rank }, { healthcareTypeId: p.healthcareTypeId, rankId: p.rankId, rank: p.rank });
        return { rankStatus: rm.status, rankLabel: rm.label };
      })(),
      category: p.healthcareType?.nameEn ?? null,
      rank: p.rank?.nameEn ?? null,
      doctorId: p.id,
      fullName: p.fullName,
      specialty: p.primarySpecialty?.nameEn ?? null,
      yearsOfExperience: p.yearsOfExperience,
      jobTitle: p.jobTitle,
      isAvailable: p.isAvailable,
      qualifications: p._count.educations,
      licenses: p._count.licenses,
      documents: p._count.documents,
      matchedOn,
    })),
    page: safePage,
    hasMore: ranked.length > start + SUGGESTIONS_PAGE_SIZE,
    total: ranked.length,
  };
}
