import { Router, type Request, type Response } from "express";
import type { CandidateStatus, Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { generateCandidateCode, lockPublishedJob, transitionCandidates, withCandidateCodeRetry } from "../lib/candidates";
import { candidateRankView, rankMatch } from "../lib/classification";
import { getCandidateSuggestions, matchAgainstJob, type SuggestionMatch } from "../lib/candidate-suggestions";
import { itemStage } from "../lib/hiring";
import { recruitmentFields } from "../lib/recruitment";

// Platform screening of job candidates (spec "Flow" 2-3):
//   /admin/jobs/:jobId/...   list, suggestions, recommend
//   /admin/candidates/...    forward (bulk), reject
// Admins see identities. Hospitals are told only that new candidates arrived, never the source.
export const adminJobCandidatesRouter = Router({ mergeParams: true });
export const adminCandidatesRouter = Router();
adminJobCandidatesRouter.use(requirePlatformAdmin);
adminCandidatesRouter.use(requirePlatformAdmin);

type Tx = Prisma.TransactionClient;

const CANDIDATE_STATUSES: CandidateStatus[] = ["PLATFORM_REVIEW", "FORWARDED", "SELECTED", "HIRED", "NOT_SELECTED", "WITHDRAWN"];
const MAX_BATCH = 100;

function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

function sendError(res: Response, error: unknown, fallback: string) {
  const e = error as { statusCode?: number; code?: string; message?: string };
  if (e?.statusCode) {
    res.status(e.statusCode).json({ status: "error", code: e.code, message: e.message });
    return;
  }
  if (e?.code === "P2002") {
    res.status(409).json({ status: "error", code: "ALREADY_CANDIDATE", message: "This professional is already a candidate on the job." });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ status: "error", message: fallback });
}

/** Reads a non-empty array of unique string ids from the body, or throws 400. */
function idList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((v) => typeof v === "string" && v.trim())) {
    throw httpError(400, "INVALID_INPUT", `${field} must be a non-empty array of ids.`);
  }
  const ids = [...new Set(value.map((v: string) => v.trim()))];
  if (ids.length > MAX_BATCH) throw httpError(400, "INVALID_INPUT", `At most ${MAX_BATCH} ids per request.`);
  return ids;
}

/** One CANDIDATES_FORWARDED notification per facility user, per request. No source, no identities. */
async function notifyFacilities(tx: Tx, rows: Array<{ facilityUserId: string; jobId: string; jobTitle: string }>) {
  const byUser = new Map<string, { jobIds: Set<string>; titles: Set<string>; count: number }>();
  for (const r of rows) {
    const entry = byUser.get(r.facilityUserId) ?? { jobIds: new Set(), titles: new Set(), count: 0 };
    entry.jobIds.add(r.jobId);
    entry.titles.add(r.jobTitle);
    entry.count += 1;
    byUser.set(r.facilityUserId, entry);
  }
  if (byUser.size === 0) return;
  await tx.notification.createMany({
    data: [...byUser.entries()].map(([userId, e]) => ({
      userId,
      type: "CANDIDATES_FORWARDED" as const,
      data: {
        title: "New candidates",
        body:
          e.count === 1
            ? `A new candidate is ready for review for ${[...e.titles].join(", ")}.`
            : `${e.count} new candidates are ready for review for ${[...e.titles].join(", ")}.`,
        jobIds: [...e.jobIds],
        jobId: e.jobIds.size === 1 ? [...e.jobIds][0] : null,
        count: e.count,
      },
    })),
  });
}

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:jobId/candidates?status=
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.get("/candidates", async (req: Request, res: Response) => {
  try {
    const jobId = String(req.params.jobId);
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, moreCandidatesRequestedAt: true } });
    if (!job) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    const where: Prisma.JobCandidateWhereInput = { jobId };
    const status = String(req.query.status ?? "");
    if (status) {
      if (!CANDIDATE_STATUSES.includes(status as CandidateStatus)) {
        res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "status", message: "Unknown candidate status." });
        return;
      }
      where.status = status as CandidateStatus;
    }

    const rows = await prisma.jobCandidate.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        anonymousSpecialty: { select: { nameEn: true } },
        doctor: { select: { id: true, fullName: true } },
        // Latest hire-request item: where a selected candidate stands in coordination
        hireRequestItems: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            status: true,
            closedAt: true,
            offerStatus: true,
            hireRequestId: true,
            identityRelease: {
              select: { id: true, status: true, doctorIdentityVisible: true, hospitalIdentityVisible: true, communicationEnabled: true, conversation: { select: { id: true } } },
            },
          },
        },
      },
    });

    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "JobCandidate",
      entityIds: rows.map((r) => r.id),
      context: "GET /api/admin/jobs/:jobId/candidates",
    });

    res.json({
      status: "success",
      moreCandidatesRequestedAt: job.moreCandidatesRequestedAt,
      items: rows.map((c) => ({
        id: c.id,
        applicationId: c.applicationId,
        candidateCode: c.candidateCode,
        source: c.source,
        status: c.status,
        doctor: {
          id: c.doctor.id,
          fullName: c.doctor.fullName,
          specialty: c.anonymousSpecialty.nameEn,
          yearsOfExperience: c.anonymousYearsOfExperience,
        },
        forwardedAt: c.forwardedAt,
        decisionNote: c.decisionNote,
        createdAt: c.createdAt,
        ...recruitmentFields({ status: c.status }, c.hireRequestItems[0] ?? null, "ADMIN"),
        hire: c.hireRequestItems[0]
          ? {
              hireRequestId: c.hireRequestItems[0].hireRequestId,
              itemId: c.hireRequestItems[0].id,
              itemStatus: c.hireRequestItems[0].status,
              stage: itemStage(c.hireRequestItems[0]),
              releaseId: c.hireRequestItems[0].identityRelease?.id ?? null,
              offer: c.hireRequestItems[0].offerStatus ?? null,
              release: c.hireRequestItems[0].identityRelease?.status ?? null,
              hasChat: !!c.hireRequestItems[0].identityRelease?.conversation,
            }
          : null,
      })),
    });
  } catch (error) {
    sendError(res, error, "Failed to load job candidates.");
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:jobId/candidate-suggestions?page=
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.get("/candidate-suggestions", async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const result = await getCandidateSuggestions(String(req.params.jobId), page);
    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "User",
      entityIds: result.items.map((s) => s.doctorId),
      context: "GET /api/admin/jobs/:jobId/candidate-suggestions",
    });
    res.json({ status: "success", ...result });
  } catch (error) {
    sendError(res, error, "Failed to load candidate suggestions.");
  }
});

// ---------------------------------------------------------------------------
// Recommending (shared by /candidates/recommend and /candidates/recommend-list).
// Rules: the job must be PUBLISHED; every professional APPROVED, available, with known years of
// experience, and not yet a candidate. Rows are created directly in FORWARDED with source RECOMMENDED.
// The anonymous title falls back to the profile's specialty name (never the job title, which would hint at the source).
// ---------------------------------------------------------------------------
export type RecommendEligibility = "ELIGIBLE" | "ALREADY_CANDIDATE" | "NOT_APPROVED" | "NOT_AVAILABLE" | "NO_EXPERIENCE" | "CATEGORY_MISMATCH";

const recommendProfileSelect = {
  id: true,
  userId: true,
  fullName: true,
  jobTitle: true,
  primarySpecialtyId: true,
  primarySpecialty: { select: { nameEn: true } },
  healthcareTypeId: true,
  healthcareType: { select: { nameEn: true } },
  rankId: true,
  rank: { select: { nameEn: true } },
  yearsOfExperience: true,
  isAvailable: true,
  user: { select: { status: true } },
} as const;
type RecommendProfile = Prisma.DoctorProfileGetPayload<{ select: typeof recommendProfileSelect }>;
type RecommendJob = { id: string; title: string; status: string; facilityId: string; specialtyId: string; healthcareTypeId: string | null; facility: { userId: string } };

/** Loads the job a recommendation targets: 404 when missing, 409 NOT_ELIGIBLE unless published. */
async function loadRecommendJob(jobId: string): Promise<RecommendJob> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, title: true, status: true, facilityId: true, specialtyId: true, healthcareTypeId: true, facility: { select: { userId: true } } },
  });
  if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
  if (job.status !== "PUBLISHED") throw httpError(409, "NOT_ELIGIBLE", "Professionals can be recommended only for published jobs.");
  return job;
}

function recommendEligibility(
  p: Pick<RecommendProfile, "id" | "isAvailable" | "yearsOfExperience"> & { user: { status: string }; healthcareTypeId?: string | null },
  existing: Set<string>,
  jobCategoryId: string | null = null,
): RecommendEligibility {
  if (existing.has(p.id)) return "ALREADY_CANDIDATE";
  // Category is a hard rule: never recommend across categories
  if (jobCategoryId && p.healthcareTypeId && p.healthcareTypeId !== jobCategoryId) return "CATEGORY_MISMATCH";
  if (p.user.status !== "APPROVED") return "NOT_APPROVED";
  if (!p.isAvailable) return "NOT_AVAILABLE";
  if (p.yearsOfExperience === null) return "NO_EXPERIENCE";
  return "ELIGIBLE";
}

async function existingCandidateIds(jobId: string, doctorIds: string[]): Promise<Set<string>> {
  const rows = await prisma.jobCandidate.findMany({ where: { jobId, doctorId: { in: doctorIds } }, select: { doctorId: true } });
  return new Set(rows.map((r) => r.doctorId));
}

/**
 * Creates RECOMMENDED candidates for already-eligible profiles in one transaction (lock, audit, one notification).
 * `onExisting`: "fail" -> 409 ALREADY_CANDIDATE if any is already a candidate (all or nothing);
 *               "skip" -> those are left out and returned in `alreadyCandidate`.
 */
async function recommendProfessionals(
  adminId: string,
  job: RecommendJob,
  eligible: RecommendProfile[],
  onExisting: "fail" | "skip",
  auditContext: Record<string, string> = {},
): Promise<{ created: number; alreadyCandidate: string[] }> {
  if (eligible.length === 0) return { created: 0, alreadyCandidate: [] };
  const jobId = job.id;
  const doctorIds = eligible.map((p) => p.id);
  const jobSpecialty = eligible.some((p) => !p.primarySpecialtyId)
    ? await prisma.specialty.findUnique({ where: { id: job.specialtyId }, select: { nameEn: true } })
    : null;

  const now = new Date();
  return withCandidateCodeRetry(() => prisma.$transaction(async (tx) => {
    if (!(await lockPublishedJob(tx, jobId))) throw httpError(409, "NOT_ELIGIBLE", "Professionals can be recommended only for published jobs.");
    const existing = new Set(
      (await tx.jobCandidate.findMany({ where: { jobId, doctorId: { in: doctorIds } }, select: { doctorId: true } })).map((c) => c.doctorId),
    );
    if (existing.size > 0 && onExisting === "fail") {
      throw httpError(409, "ALREADY_CANDIDATE", "One or more professionals are already candidates on this job.");
    }

    const rows = [];
    for (const p of eligible) {
      if (existing.has(p.id)) continue;
      const c = await tx.jobCandidate.create({
        data: {
          jobId,
          facilityId: job.facilityId,
          doctorId: p.id,
          source: "RECOMMENDED",
          status: "FORWARDED",
          candidateCode: generateCandidateCode(),
          anonymousJobTitle: p.jobTitle?.trim() || p.primarySpecialty?.nameEn || jobSpecialty?.nameEn || "Healthcare professional",
          anonymousSpecialtyId: p.primarySpecialtyId ?? job.specialtyId,
          anonymousYearsOfExperience: p.yearsOfExperience ?? 0,
          recommendedById: adminId,
          forwardedAt: now,
          forwardedById: adminId,
        },
        select: { id: true, doctorId: true },
      });
      rows.push(c);
    }

    if (rows.length > 0) {
      await tx.auditLog.createMany({
        data: rows.map((c) => ({
          actorId: adminId,
          action: "CANDIDATE_RECOMMENDED",
          entityType: "JobCandidate",
          entityId: c.id,
          metadata: { jobId, facilityId: job.facilityId, doctorId: c.doctorId, ...auditContext },
        })),
      });
      await notifyFacilities(tx, rows.map(() => ({ facilityUserId: job.facility.userId, jobId, jobTitle: job.title })));
    }
    return { created: rows.length, alreadyCandidate: [...existing] };
  }));
}

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:jobId/candidates/recommend   body: { doctorIds: string[] }
// All or nothing (see the rules above).
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.post("/candidates/recommend", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const doctorIds = idList(req.body?.doctorIds, "doctorIds");
    const job = await loadRecommendJob(String(req.params.jobId));

    const profiles = await prisma.doctorProfile.findMany({ where: { id: { in: doctorIds } }, select: recommendProfileSelect });
    const eligible = profiles.filter((p) => recommendEligibility(p, new Set(), job.healthcareTypeId) === "ELIGIBLE");
    if (eligible.length !== doctorIds.length) {
      throw httpError(409, "NOT_ELIGIBLE", "Only approved, available professionals with known years of experience can be recommended.");
    }
    const { created } = await recommendProfessionals(adminUser.id, job, eligible, "fail");
    res.json({ status: "success", created });
  } catch (error) {
    sendError(res, error, "Failed to recommend professionals.");
  }
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_MAX = 200;

type RecommendSkip = { doctorId: string; name: string | null; reason: RecommendEligibility | "NOT_IN_LIST" | "NOT_FOUND" };

/**
 * Skip mode shared by recommend-list and recommend-to-job: ineligible profiles are pushed onto `skipped`
 * with their reason; the eligible ones go through recommendProfessionals(..., "skip").
 */
async function recommendSkipping(
  adminId: string,
  job: RecommendJob,
  profiles: RecommendProfile[],
  skipped: RecommendSkip[],
  auditContext: Record<string, string> = {},
): Promise<{ created: number }> {
  const existing = await existingCandidateIds(job.id, profiles.map((p) => p.id));
  const eligible: RecommendProfile[] = [];
  for (const p of profiles) {
    const reason = recommendEligibility(p, existing, job.healthcareTypeId);
    if (reason === "ELIGIBLE") eligible.push(p);
    else skipped.push({ doctorId: p.id, name: p.fullName, reason });
  }
  if (eligible.length > LIST_MAX) throw httpError(400, "INVALID_INPUT", `At most ${LIST_MAX} professionals per request. Select fewer.`);
  const { created, alreadyCandidate } = await recommendProfessionals(adminId, job, eligible, "skip", auditContext);
  for (const id of alreadyCandidate) {
    const p = eligible.find((e) => e.id === id);
    skipped.push({ doctorId: id, name: p?.fullName ?? null, reason: "ALREADY_CANDIDATE" });
  }
  return { created };
}

const listMemberSelect = {
  ...recommendProfileSelect,
  cvId: true,
  additionalSpecialties: { select: { id: true } },
  preferredCountries: { select: { id: true } },
  residenceWorldCountry: { select: { nameEn: true } },
  _count: { select: { educations: true, licenses: true, documents: true } },
} as const;

async function loadListMembers(listId: unknown) {
  if (typeof listId !== "string" || !UUID_RE.test(listId)) throw httpError(400, "INVALID_INPUT", "listId must be a list id.");
  const list = await prisma.healthcareList.findUnique({ where: { id: listId }, select: { id: true, name: true, description: true } });
  if (!list) throw httpError(404, "NOT_FOUND", "List not found.");
  const members = await prisma.healthcareListMember.findMany({
    where: { listId },
    select: { doctor: { select: listMemberSelect } },
  });
  const profiles = members.map((m) => m.doctor).sort((a, b) => a.fullName.localeCompare(b.fullName));
  return { list, profiles };
}

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:jobId/candidates/list-preview?listId=
// Members of a Healthcare list with their eligibility for this job.
// ---------------------------------------------------------------------------
// Optional filters (all backward compatible: without them the response is the full list sorted by name):
//   q (name / job title), show=matching|all, eligibleOnly=1, page + limit (paged, ranked for the job).
adminJobCandidatesRouter.get("/candidates/list-preview", async (req: Request, res: Response) => {
  try {
    const jobId = String(req.params.jobId);
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, status: true, specialtyId: true, countryId: true, minYearsExperience: true, healthcareTypeId: true, rankId: true, rank: { select: { nameEn: true } } } });
    if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
    const { list, profiles } = await loadListMembers(req.query.listId);
    const existing = await existingCandidateIds(jobId, profiles.map((p) => p.id));
    const all = profiles.map((p) => {
      const m = matchAgainstJob(
        {
          primarySpecialtyId: p.primarySpecialtyId,
          additionalSpecialtyIds: p.additionalSpecialties.map((x) => x.id),
          yearsOfExperience: p.yearsOfExperience,
          preferredCountryIds: p.preferredCountries.map((x) => x.id),
          healthcareTypeId: p.healthcareTypeId,
          rankId: p.rankId,
        },
        job,
      );
      return {
        doctorId: p.id,
        userId: p.userId,
        name: p.fullName,
        specialty: p.primarySpecialty?.nameEn ?? null,
        jobTitle: p.jobTitle,
        yearsOfExperience: p.yearsOfExperience,
        eligibility: recommendEligibility(p, existing, job.healthcareTypeId),
        category: p.healthcareType?.nameEn ?? null,
        level: p.rank?.nameEn ?? null,
        rankStatus: m.rankStatus,
        rankLabel: rankMatch({ healthcareTypeId: job.healthcareTypeId, rankId: job.rankId, rank: job.rank }, { healthcareTypeId: p.healthcareTypeId, rankId: p.rankId, rank: p.rank }).label,
        matches: m.matches,
        matchedOn: m.matchedOn,
        rank: m,
        residence: p.residenceWorldCountry?.nameEn ?? null,
        hasCv: !!p.cvId,
        qualifications: p._count.educations,
        licenses: p._count.licenses,
        documents: p._count.documents,
      };
    });

    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 100) : "";
    const matchingOnly = req.query.show === "matching";
    const eligibleOnly = req.query.eligibleOnly === "1";
    const paged = req.query.page !== undefined;
    let rows = all.filter(
      (i) =>
        (!q || i.name.toLowerCase().includes(q) || (i.jobTitle ?? "").toLowerCase().includes(q)) &&
        (!matchingOnly || i.matches) &&
        (!eligibleOnly || i.eligibility === "ELIGIBLE"),
    );
    if (paged) {
      // Eligible matching members first (same order as the suggestions), then other eligible, then the rest.
      const tier = (i: (typeof rows)[number]) => (i.eligibility === "ELIGIBLE" ? (i.matches ? 0 : 1) : i.matches ? 2 : 3);
      rows = [...rows].sort(
        (a, b) =>
          tier(a) - tier(b) ||
          Number(b.rank.primary) - Number(a.rank.primary) ||
          a.rank.expRank - b.rank.expRank ||
          Number(b.rank.country) - Number(a.rank.country) ||
          a.name.localeCompare(b.name),
      );
    }
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? "20"), 10) || 20));
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const visible = paged ? rows.slice((page - 1) * limit, page * limit) : rows;

    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "User",
      entityIds: visible.map((p) => p.userId),
      context: "GET /api/admin/jobs/:jobId/candidates/list-preview",
    });
    res.json({
      status: "success",
      list: { id: list.id, name: list.name, description: list.description, memberCount: all.length },
      jobOpen: job.status === "PUBLISHED",
      eligibleCount: all.filter((i) => i.eligibility === "ELIGIBLE").length,
      matchingCount: all.filter((i) => i.matches).length,
      eligibleMatchingCount: all.filter((i) => i.matches && i.eligibility === "ELIGIBLE").length,
      alreadyCount: all.filter((i) => i.eligibility === "ALREADY_CANDIDATE").length,
      items: visible.map(({ userId, rank, ...i }) => i),
      meta: { page: paged ? page : 1, limit: paged ? limit : rows.length, total: rows.length, totalPages: paged ? Math.max(1, Math.ceil(rows.length / limit)) : 1 },
    });
  } catch (error) {
    sendError(res, error, "Failed to load the list.");
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:jobId/candidates/lists
// Every saved Healthcare list (lists are shared between admins) with its relevance for this job:
// members, members matching the job (suggestion rule), eligible matching members not yet on the job,
// members already on the job, and the matching reasons. Two queries in total (lists+members, existing candidates).
// Ranked by eligible matching members, then matching members, then eligible members, then latest update.
// Saved searches (dynamic filters) are not lists and are not included here.
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.get("/candidates/lists", async (req: Request, res: Response) => {
  try {
    const jobId = String(req.params.jobId);
    if (!UUID_RE.test(jobId)) throw httpError(404, "NOT_FOUND", "Job not found.");
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, status: true, specialtyId: true, countryId: true, minYearsExperience: true, healthcareTypeId: true, rankId: true, rank: { select: { nameEn: true } } } });
    if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
    const lists = await prisma.healthcareList.findMany({
      select: {
        id: true,
        name: true,
        description: true,
        updatedAt: true,
        members: {
          select: {
            addedAt: true,
            doctor: {
              select: {
                id: true,
                primarySpecialtyId: true,
                healthcareTypeId: true,
                rankId: true,
                yearsOfExperience: true,
                isAvailable: true,
                user: { select: { status: true } },
                additionalSpecialties: { where: { id: job.specialtyId }, select: { id: true } },
                preferredCountries: { where: { id: job.countryId }, select: { id: true } },
              },
            },
          },
        },
      },
    });
    const doctorIds = [...new Set(lists.flatMap((l) => l.members.map((m) => m.doctor.id)))];
    const existing = doctorIds.length ? await existingCandidateIds(job.id, doctorIds) : new Set<string>();

    const items = lists.map((l) => {
      const reasons: Record<SuggestionMatch, number> = { primary: 0, additional: 0, experience: 0, country: 0 };
      let matching = 0, eligible = 0, eligibleMatching = 0, already = 0;
      let last = l.updatedAt.getTime();
      for (const { addedAt, doctor: d } of l.members) {
        last = Math.max(last, addedAt.getTime());
        const m = matchAgainstJob(
          { primarySpecialtyId: d.primarySpecialtyId, additionalSpecialtyIds: d.additionalSpecialties.map((x) => x.id), yearsOfExperience: d.yearsOfExperience, preferredCountryIds: d.preferredCountries.map((x) => x.id), healthcareTypeId: d.healthcareTypeId, rankId: d.rankId },
          job,
        );
        const e = recommendEligibility(d, existing, job.healthcareTypeId);
        if (m.matches) matching++;
        if (e === "ALREADY_CANDIDATE") already++;
        if (e === "ELIGIBLE") eligible++;
        if (e === "ELIGIBLE" && m.matches) {
          eligibleMatching++;
          for (const r of m.matchedOn) reasons[r]++;
        }
      }
      return {
        id: l.id,
        name: l.name,
        description: l.description,
        memberCount: l.members.length,
        matchingCount: matching,
        eligibleMatchingCount: eligibleMatching,
        eligibleCount: eligible,
        alreadyCount: already,
        reasons,
        lastUpdatedAt: new Date(last).toISOString(),
      };
    });
    items.sort(
      (a, b) =>
        b.eligibleMatchingCount - a.eligibleMatchingCount ||
        b.matchingCount - a.matchingCount ||
        b.eligibleCount - a.eligibleCount ||
        b.lastUpdatedAt.localeCompare(a.lastUpdatedAt),
    );
    res.json({ status: "success", jobOpen: job.status === "PUBLISHED", items });
  } catch (error) {
    sendError(res, error, "Failed to load the saved lists.");
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:jobId/candidates/recommend-list   body: { listId, doctorIds? }
// Recommends every eligible member of the list (or of the given subset); ineligible ones are skipped, not fatal.
// -> { created, skipped: [{ doctorId, name, reason }] }  reason: RecommendEligibility | "NOT_IN_LIST"
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.post("/candidates/recommend-list", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const subset = req.body?.doctorIds === undefined ? null : idList(req.body.doctorIds, "doctorIds");
    const job = await loadRecommendJob(String(req.params.jobId));
    const { profiles: members } = await loadListMembers(req.body?.listId);

    const skipped: RecommendSkip[] = [];
    let profiles = members;
    if (subset) {
      const memberIds = new Set(members.map((m) => m.id));
      for (const id of subset) if (!memberIds.has(id)) skipped.push({ doctorId: id, name: null, reason: "NOT_IN_LIST" });
      const wanted = new Set(subset);
      profiles = members.filter((m) => wanted.has(m.id));
    }

    // The list id is kept in the admin audit log only; the candidate row and everything hospitals see stay source-neutral.
    const { created } = await recommendSkipping(adminUser.id, job, profiles, skipped, { via: "HEALTHCARE_LIST", listId: String(req.body.listId) });
    res.json({ status: "success", created, skipped });
  } catch (error) {
    sendError(res, error, "Failed to recommend professionals.");
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/candidates/:id
// Everything the admin needs about one candidate on one job: contact, documents, source, hire stage
// (disclosure + offer, tracked separately) and a timeline. Admin only; the source never leaves this API.
// ---------------------------------------------------------------------------
adminCandidatesRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Candidate not found." });
      return;
    }
    const c = await prisma.jobCandidate.findUnique({
      where: { id },
      include: {
        anonymousSpecialty: { select: { nameEn: true } },
        job: { select: { id: true, title: true, status: true, healthcareTypeId: true, rankId: true, healthcareType: { select: { nameEn: true } }, rank: { select: { id: true, nameEn: true } }, facility: { select: { name: true } } } },
        application: { select: { id: true, submittedAt: true, documents: { include: { file: true } }, submission: { include: { cv: true, rank: { select: { id: true, nameEn: true } } } } } },
        doctor: {
          include: {
            rank: { select: { id: true, nameEn: true } },
            user: { select: { email: true, mobileE164: true, status: true } },
            primarySpecialty: { select: { nameEn: true } },
            nationalityCountry: { select: { nameEn: true } },
            residenceWorldCountry: { select: { nameEn: true } },
            cv: true,
            documents: { include: { file: true }, orderBy: { createdAt: "asc" } },
            licenses: { select: { licenseType: true, issuingAuthority: true, registrationNumber: true, expiryDate: true } },
          },
        },
        hireRequestItems: {
          orderBy: { createdAt: "desc" },
          include: { identityRelease: { include: { conversation: { select: { id: true, status: true } } } } },
        },
      },
    });
    if (!c) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Candidate not found." });
      return;
    }
    const item = c.hireRequestItems[0] ?? null;
    const relatedIds = [c.id, ...c.hireRequestItems.map((i) => i.id), ...c.hireRequestItems.flatMap((i) => (i.identityRelease ? [i.identityRelease.id] : []))];
    if (c.applicationId) relatedIds.push(c.applicationId);
    const history = await prisma.auditLog.findMany({
      where: { entityId: { in: relatedIds }, action: { notIn: ["ADMIN_VIEWED_DOCTOR_IDENTITY", "VIEW_REVEALED_IDENTITY", "DOWNLOAD_REVEALED_CV"] } },
      orderBy: { createdAt: "asc" },
      include: { actor: { select: { displayName: true, email: true, role: true } } },
    });
    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "JobCandidate",
      entityIds: [c.id],
      context: "GET /api/admin/candidates/:id",
    });
    // category: CV / CERTIFICATE / DATAFLOW (shared with the hospital after doctor disclosure) or APPLICATION (admin only)
    const fileRow = (f: { id: string; originalName: string; sizeBytes: number | bigint | null }, label: string, category: string) => ({
      id: f.id,
      label,
      category,
      sharedWithHospitalAfterDisclosure: category !== "APPLICATION",
      name: f.originalName,
      sizeBytes: f.sizeBytes == null ? null : Number(f.sizeBytes),
      url: `/api/files/${f.id}/download`,
    });
    const appCv = c.application?.submission?.cv ?? null;
    const documents = [
      ...(c.doctor.cv ? [fileRow(c.doctor.cv, "CV", "CV")] : []),
      ...(appCv && appCv.id !== c.doctor.cv?.id ? [fileRow(appCv, "CV submitted with the application", "APPLICATION")] : []),
      ...c.doctor.documents.map((d) => fileRow(d.file, d.title, d.type)),
      ...(c.application?.documents ?? []).filter((d) => !c.doctor.documents.some((x) => x.fileId === d.fileId)).map((d) => fileRow(d.file, "Application document", "APPLICATION")),
    ];
    // Hospital interest is the creation of a hire-request item: show it in the timeline too.
    const interestEvents = c.hireRequestItems.map((i) => ({ action: "HOSPITAL_INTERESTED", at: i.createdAt, actor: c.job.facility.name, actorRole: "FACILITY", note: null as string | null, changes: [] as string[] }));
    res.json({
      status: "success",
      candidate: {
        id: c.id,
        candidateCode: c.candidateCode,
        source: c.source,
        status: c.status,
        applicationId: c.applicationId,
        appliedAt: c.application?.submittedAt ?? null,
        createdAt: c.createdAt,
        forwardedAt: c.forwardedAt,
        decisionNote: c.decisionNote,
        job: { id: c.job.id, title: c.job.title, status: c.job.status, hospital: c.job.facility.name, category: c.job.healthcareType?.nameEn ?? null, level: c.job.rank?.nameEn ?? null },
        // Level chosen on the application form; pending = differs from the approved profile level (waits for profile approval)
        classification: (() => {
          const sub = c.application?.submission ?? null;
          const v = candidateRankView(c.doctor, sub);
          return { professionalLevel: v.selected?.name ?? null, approvedLevel: v.approved?.name ?? null, levelPending: v.pending, levelMatch: rankMatch({ healthcareTypeId: c.job.healthcareTypeId, rankId: c.job.rankId, rank: c.job.rank }, { healthcareTypeId: c.doctor.healthcareTypeId, rankId: sub?.rankId ?? c.doctor.rankId, rank: sub?.rank ?? c.doctor.rank }) };
        })(),
        doctor: {
          id: c.doctor.id,
          fullName: c.doctor.fullName,
          jobTitle: c.doctor.jobTitle,
          specialty: c.doctor.primarySpecialty?.nameEn ?? c.anonymousSpecialty.nameEn,
          yearsOfExperience: c.doctor.yearsOfExperience,
          email: c.doctor.user.email,
          phone: c.doctor.user.mobileE164,
          accountStatus: c.doctor.user.status,
          nationality: c.doctor.nationalityCountry?.nameEn ?? null,
          residence: c.doctor.residenceWorldCountry?.nameEn ?? null,
        },
        documents,
        licenses: c.doctor.licenses,
        hire: item
          ? {
              hireRequestId: item.hireRequestId,
              itemId: item.id,
              itemStatus: item.status,
              stage: itemStage(item),
              closedAt: item.closedAt,
              disclosure: item.identityRelease
                ? {
                    id: item.identityRelease.id,
                    status: item.identityRelease.status,
                    doctorIdentityVisible: item.identityRelease.doctorIdentityVisible,
                    hospitalIdentityVisible: item.identityRelease.hospitalIdentityVisible,
                    communicationEnabled: item.identityRelease.communicationEnabled,
                    decidedAt: item.identityRelease.decidedAt,
                    decisionNote: item.identityRelease.decisionNote,
                    conversationId: item.identityRelease.conversation?.id ?? null,
                    conversationStatus: item.identityRelease.conversation?.status ?? null,
                  }
                : null,
              offer: {
                status: item.offerStatus,
                offeredAt: item.offeredAt,
                note: item.offerNote,
                respondedAt: item.offerRespondedAt,
                responseNote: item.offerResponseNote,
              },
            }
          : null,
        ...recruitmentFields({ status: c.status, jobStatus: c.job.status }, item, "ADMIN"),
        timeline: [
          ...history.map((h) => {
            const m = (h.metadata ?? {}) as Record<string, any>;
            const v = [m.note, m.decisionNote, m.reason, m.reasonNote].find((x) => typeof x === "string" && x.trim());
            // Permission changes: which switch moved, e.g. "doctorIdentityVisible:on".
            const changes: string[] = [];
            if (h.action === "RECRUITMENT_PERMISSIONS_CHANGED" && m.before && m.after) {
              for (const k of ["doctorIdentityVisible", "hospitalIdentityVisible", "communicationEnabled"]) {
                if (m.before[k] !== m.after[k]) changes.push(`${k}:${m.after[k] ? "on" : "off"}`);
              }
              if (m.offerWithdrawn) changes.push("offerWithdrawn");
            }
            return { action: h.action, at: h.createdAt, actor: h.actor ? (h.actor.displayName ?? h.actor.email) : "System", actorRole: h.actor?.role ?? null, note: (v as string | undefined) ?? null, changes };
          }),
          ...interestEvents,
        ].sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime()),
      },
    });
  } catch (error) {
    sendError(res, error, "Failed to load the candidate.");
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/candidates/recommend-to-job   body: { jobId, doctorIds }
// Talent pool: recommend selected professionals to one published job. Same rules, audit and notification
// as recommend-list (skip mode); unknown ids are skipped as NOT_FOUND.
// -> { created, skipped: [{ doctorId, name, reason }] }
// ---------------------------------------------------------------------------
adminCandidatesRouter.post("/recommend-to-job", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const jobId = req.body?.jobId;
    if (typeof jobId !== "string" || !UUID_RE.test(jobId)) throw httpError(400, "INVALID_INPUT", "jobId must be a job id.");
    const doctorIds = idList(req.body?.doctorIds, "doctorIds");
    const job = await loadRecommendJob(jobId);
    const profiles = await prisma.doctorProfile.findMany({ where: { id: { in: doctorIds } }, select: recommendProfileSelect });
    const found = new Set(profiles.map((p) => p.id));
    const skipped: RecommendSkip[] = doctorIds.filter((id) => !found.has(id)).map((id) => ({ doctorId: id, name: null, reason: "NOT_FOUND" as const }));
    const { created } = await recommendSkipping(adminUser.id, job, profiles, skipped);
    res.json({ status: "success", created, skipped });
  } catch (error) {
    sendError(res, error, "Failed to recommend professionals.");
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/candidates/forward   body: { candidateIds: string[] }
// PLATFORM_REVIEW -> FORWARDED for every id, or nothing (409 INVALID_TRANSITION).
// ---------------------------------------------------------------------------
adminCandidatesRouter.post("/forward", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const candidateIds = idList(req.body?.candidateIds, "candidateIds");
    const now = new Date();

    const forwarded = await prisma.$transaction(async (tx) => {
      // Forwarding to a job that was closed meanwhile is not allowed (the close sweep owns those rows).
      const jobIds = [...new Set((await tx.jobCandidate.findMany({ where: { id: { in: candidateIds } }, select: { jobId: true } })).map((c) => c.jobId))].sort();
      for (const jobId of jobIds) {
        if (!(await lockPublishedJob(tx, jobId))) throw httpError(409, "INVALID_TRANSITION", "Candidates can be forwarded only for published jobs.");
      }
      const count = await transitionCandidates(tx, candidateIds, ["PLATFORM_REVIEW"], "FORWARDED", {
        forwardedAt: now,
        forwardedById: adminUser.id,
      });
      const rows = await tx.jobCandidate.findMany({
        where: { id: { in: candidateIds } },
        select: { id: true, jobId: true, facilityId: true, job: { select: { title: true } }, facility: { select: { userId: true } } },
      });
      await tx.auditLog.createMany({
        data: rows.map((c) => ({
          actorId: adminUser.id,
          action: "CANDIDATE_FORWARDED",
          entityType: "JobCandidate",
          entityId: c.id,
          metadata: { jobId: c.jobId, facilityId: c.facilityId },
        })),
      });
      await notifyFacilities(tx, rows.map((c) => ({ facilityUserId: c.facility.userId, jobId: c.jobId, jobTitle: c.job.title })));
      return count;
    });

    res.json({ status: "success", forwarded });
  } catch (error) {
    sendError(res, error, "Failed to forward candidates.");
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/candidates/:id/reject   body: { note?: string }
// PLATFORM_REVIEW | FORWARDED -> NOT_SELECTED. The note is internal (admins only).
// Only APPLIED professionals are told; a RECOMMENDED one never knew about the job.
// ---------------------------------------------------------------------------
adminCandidatesRouter.post("/:id/reject", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const id = String(req.params.id);
    const rawNote = req.body?.note;
    const note = typeof rawNote === "string" && rawNote.trim() ? rawNote.trim().slice(0, 2000) : null;

    const candidate = await prisma.jobCandidate.findUnique({
      where: { id },
      select: {
        id: true,
        jobId: true,
        facilityId: true,
        source: true,
        status: true,
        applicationId: true,
        job: { select: { title: true } },
        doctor: { select: { userId: true } },
      },
    });
    if (!candidate) throw httpError(404, "NOT_FOUND", "Candidate not found.");

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await transitionCandidates(tx, [id], ["PLATFORM_REVIEW", "FORWARDED"], "NOT_SELECTED", {
        decidedAt: now,
        decidedById: adminUser.id,
        decisionNote: note,
      });
      await tx.auditLog.create({
        data: {
          actorId: adminUser.id,
          action: "CANDIDATE_REJECTED",
          entityType: "JobCandidate",
          entityId: id,
          metadata: { jobId: candidate.jobId, facilityId: candidate.facilityId, previousStatus: candidate.status, note },
        },
      });
      if (candidate.source === "APPLIED") {
        await tx.notification.create({
          data: {
            userId: candidate.doctor.userId,
            type: "APPLICATION_UPDATE",
            data: {
              title: "Application update",
              body: `Your application for ${candidate.job.title} was not selected.`,
              jobId: candidate.jobId,
              applicationId: candidate.applicationId,
              status: "NOT_SELECTED",
            },
          },
        });
      }
    });

    res.json({ status: "success", message: "Candidate rejected." });
  } catch (error) {
    sendError(res, error, "Failed to reject candidate.");
  }
});
