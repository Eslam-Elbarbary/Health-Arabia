import { prisma } from "./prisma";

// Professional classification: Category (HealthcareType) -> Level/Rank (ProfessionalRank) -> Specialty.
// Everything here is data driven: a category without active levels simply has no level step, and a specialty is
// offered to a job/profile only if it is assigned to the chosen category.

export type RankOption = { id: string; slug: string; nameEn: string; nameAr: string; descriptionEn: string | null; descriptionAr: string | null; sortOrder: number };
export type CategoryOption = { id: string; slug: string; nameEn: string; nameAr: string | null; ranks: RankOption[]; specialtyIds: string[] };

/** Active categories with their active levels and the ids of the active specialties offered to each. */
export async function loadClassification(): Promise<CategoryOption[]> {
  const types = await prisma.healthcareType.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
    select: {
      id: true, slug: true, nameEn: true, nameAr: true,
      ranks: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], select: { id: true, slug: true, nameEn: true, nameAr: true, descriptionEn: true, descriptionAr: true, sortOrder: true } },
      specialties: { where: { isActive: true }, select: { id: true } },
    },
  });
  return types.map((t) => ({ id: t.id, slug: t.slug, nameEn: t.nameEn, nameAr: t.nameAr, ranks: t.ranks, specialtyIds: t.specialties.map((s) => s.id) }));
}

export type ClassificationError = { field: "healthcareTypeId" | "rankId" | "specialtyId"; code: string; message: string };

/**
 * Validates a category / level / specialty combination against the managed data.
 *  - category must exist and be active
 *  - if the category has active levels, a level of THAT category is required; if it has none, no level is accepted
 *  - the specialty must be active and offered to the category
 * `keep` lets an edit keep an inactive-but-already-saved value (a job saved before the admin deactivated a level).
 */
export async function validateClassification(
  input: { healthcareTypeId?: unknown; rankId?: unknown; specialtyId?: unknown },
  keep: { healthcareTypeId?: string | null; rankId?: string | null; specialtyId?: string | null } = {},
): Promise<ClassificationError | null> {
  const typeId = typeof input.healthcareTypeId === "string" ? input.healthcareTypeId : "";
  if (!typeId) return { field: "healthcareTypeId", code: "CATEGORY_REQUIRED", message: "Choose a professional category." };
  const type = await prisma.healthcareType.findUnique({
    where: { id: typeId },
    select: { id: true, isActive: true, ranks: { select: { id: true, isActive: true } } },
  });
  if (!type || (!type.isActive && keep.healthcareTypeId !== typeId)) return { field: "healthcareTypeId", code: "INVALID_CATEGORY", message: "That professional category is not available." };

  const activeRanks = type.ranks.filter((r) => r.isActive || r.id === keep.rankId);
  const rankId = typeof input.rankId === "string" && input.rankId ? input.rankId : "";
  if (activeRanks.length > 0) {
    if (!rankId) return { field: "rankId", code: "RANK_REQUIRED", message: "Choose a level for this category." };
    if (!activeRanks.some((r) => r.id === rankId)) return { field: "rankId", code: "RANK_CATEGORY_MISMATCH", message: "That level does not belong to the chosen category." };
  } else if (rankId) {
    return { field: "rankId", code: "RANK_CATEGORY_MISMATCH", message: "That level does not belong to the chosen category." };
  }

  if (input.specialtyId !== undefined) {
    const specialtyId = typeof input.specialtyId === "string" ? input.specialtyId : "";
    if (!specialtyId) return { field: "specialtyId", code: "SPECIALTY_REQUIRED", message: "Choose a specialty." };
    const specialty = await prisma.specialty.findUnique({ where: { id: specialtyId }, select: { isActive: true, healthcareTypes: { select: { id: true } } } });
    if (!specialty || (!specialty.isActive && keep.specialtyId !== specialtyId)) return { field: "specialtyId", code: "INVALID_SPECIALTY", message: "Invalid specialty selected." };
    if (!specialty.healthcareTypes.some((t) => t.id === typeId)) return { field: "specialtyId", code: "SPECIALTY_CATEGORY_MISMATCH", message: "That specialty is not offered for the chosen category." };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Matching: the category is a HARD rule, the level is an exact-match signal.
// ---------------------------------------------------------------------------
export type RankMatch = "MATCH" | "DIFFERENT" | "CATEGORY_MISMATCH" | "CANDIDATE_RANK_MISSING" | "JOB_RANK_NOT_SET";

type Named = { nameEn: string; nameAr?: string | null } | null | undefined;
export type ClassifiedJob = { healthcareTypeId: string | null; rankId: string | null; rank?: Named; healthcareType?: Named };
export type ClassifiedProfile = { healthcareTypeId: string | null; rankId: string | null; rank?: Named; healthcareType?: Named };

/** Category mismatch means the professional must not be matched to the job. Unknown (legacy) category is not blocked. */
export function categoryCompatible(job: { healthcareTypeId: string | null }, profile: { healthcareTypeId: string | null }): boolean {
  return !job.healthcareTypeId || !profile.healthcareTypeId || job.healthcareTypeId === profile.healthcareTypeId;
}

/**
 * Accurate wording of how a professional's level relates to the job's required level.
 *  MATCH           same category and same level
 *  DIFFERENT       same category, different level (not excluded: the admin decides, the text says exactly what differs)
 *  CATEGORY_MISMATCH  different category (never matched)
 *  CANDIDATE_RANK_MISSING  legacy profile without a level: nothing is assumed
 *  JOB_RANK_NOT_SET  legacy job without a required level
 */
export function rankMatch(job: ClassifiedJob, profile: ClassifiedProfile): { status: RankMatch; label: string } {
  if (!categoryCompatible(job, profile)) return { status: "CATEGORY_MISMATCH", label: "Different professional category" };
  if (!job.rankId) return { status: "JOB_RANK_NOT_SET", label: "Job has no required level" };
  if (!profile.rankId) return { status: "CANDIDATE_RANK_MISSING", label: "Level not set on the professional's profile" };
  if (job.rankId === profile.rankId) return { status: "MATCH", label: `Level matches (${job.rank?.nameEn ?? "same level"})` };
  return { status: "DIFFERENT", label: `Level differs: job needs ${job.rank?.nameEn ?? "another level"}, professional is ${profile.rank?.nameEn ?? "another level"}` };
}

/**
 * Why a professional cannot apply to a job yet because of classification (null = fine). One rule for the
 * application form (guidance up front) and the apply endpoint (enforcement).
 */
export async function applicationGate(
  job: { healthcareTypeId: string | null },
  profile: { healthcareTypeId: string | null; rankId: string | null },
): Promise<{ code: "CATEGORY_MISMATCH"; message: string } | null> {
  // The level is chosen on the application form (prefilled from the approved profile); only the category blocks here.
  if (!categoryCompatible(job, profile)) {
    return { code: "CATEGORY_MISMATCH", message: "This job is for a different professional category than your profile." };
  }
  return null;
}

/** True when the professional already submitted a profile change that sets a level and it still waits for the platform. */
export async function hasPendingRankRequest(doctorId: string): Promise<boolean> {
  const pending = await prisma.doctorProfileChangeRequest.findFirst({ where: { doctorId, status: "PENDING" }, orderBy: { createdAt: "desc" }, select: { proposedValues: true } });
  const v = (pending?.proposedValues ?? {}) as Record<string, unknown>;
  return !!v.rankId;
}

type NamedRank = { nameEn: string } | null | undefined;
/**
 * The level shown for a candidate: the one chosen on the application form (falls back to the approved profile level).
 * `pending` = the chosen level differs from the approved one: it is only a claim until the profile change is approved.
 */
export function candidateRankView(
  doctor: { rankId: string | null; rank?: NamedRank },
  submission?: { rankId: string | null; rank?: NamedRank } | null,
): { selected: { id: string; name: string } | null; approved: { id: string; name: string } | null; pending: boolean } {
  const approved = doctor.rankId && doctor.rank ? { id: doctor.rankId, name: doctor.rank.nameEn } : null;
  const chosen = submission?.rankId && submission.rank ? { id: submission.rankId, name: submission.rank.nameEn } : null;
  const selected = chosen ?? approved;
  return { selected, approved, pending: !!chosen && chosen.id !== approved?.id };
}
