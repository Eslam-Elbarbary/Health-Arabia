import { Router, type Request, type Response } from "express";
import type { CandidateStatus, Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { generateCandidateCode, lockPublishedJob, transitionCandidates, withCandidateCodeRetry } from "../lib/candidates";
import { getCandidateSuggestions } from "../lib/candidate-suggestions";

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
            status: true,
            hireRequestId: true,
            identityRelease: { select: { status: true, doctorConsentStatus: true, conversation: { select: { id: true } } } },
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
        hire: c.hireRequestItems[0]
          ? {
              hireRequestId: c.hireRequestItems[0].hireRequestId,
              itemStatus: c.hireRequestItems[0].status,
              consent: c.hireRequestItems[0].identityRelease?.doctorConsentStatus ?? null,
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
export type RecommendEligibility = "ELIGIBLE" | "ALREADY_CANDIDATE" | "NOT_APPROVED" | "NOT_AVAILABLE" | "NO_EXPERIENCE";

const recommendProfileSelect = {
  id: true,
  userId: true,
  fullName: true,
  jobTitle: true,
  primarySpecialtyId: true,
  primarySpecialty: { select: { nameEn: true } },
  yearsOfExperience: true,
  isAvailable: true,
  user: { select: { status: true } },
} as const;
type RecommendProfile = Prisma.DoctorProfileGetPayload<{ select: typeof recommendProfileSelect }>;
type RecommendJob = { id: string; title: string; status: string; facilityId: string; specialtyId: string; facility: { userId: string } };

/** Loads the job a recommendation targets: 404 when missing, 409 NOT_ELIGIBLE unless published. */
async function loadRecommendJob(jobId: string): Promise<RecommendJob> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, title: true, status: true, facilityId: true, specialtyId: true, facility: { select: { userId: true } } },
  });
  if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
  if (job.status !== "PUBLISHED") throw httpError(409, "NOT_ELIGIBLE", "Professionals can be recommended only for published jobs.");
  return job;
}

function recommendEligibility(p: RecommendProfile, existing: Set<string>): RecommendEligibility {
  if (existing.has(p.id)) return "ALREADY_CANDIDATE";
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
          metadata: { jobId, facilityId: job.facilityId, doctorId: c.doctorId },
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
    const eligible = profiles.filter((p) => recommendEligibility(p, new Set()) === "ELIGIBLE");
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
async function recommendSkipping(adminId: string, job: RecommendJob, profiles: RecommendProfile[], skipped: RecommendSkip[]): Promise<{ created: number }> {
  const existing = await existingCandidateIds(job.id, profiles.map((p) => p.id));
  const eligible: RecommendProfile[] = [];
  for (const p of profiles) {
    const reason = recommendEligibility(p, existing);
    if (reason === "ELIGIBLE") eligible.push(p);
    else skipped.push({ doctorId: p.id, name: p.fullName, reason });
  }
  if (eligible.length > LIST_MAX) throw httpError(400, "INVALID_INPUT", `At most ${LIST_MAX} professionals per request. Select fewer.`);
  const { created, alreadyCandidate } = await recommendProfessionals(adminId, job, eligible, "skip");
  for (const id of alreadyCandidate) {
    const p = eligible.find((e) => e.id === id);
    skipped.push({ doctorId: id, name: p?.fullName ?? null, reason: "ALREADY_CANDIDATE" });
  }
  return { created };
}

async function loadListMembers(listId: unknown) {
  if (typeof listId !== "string" || !UUID_RE.test(listId)) throw httpError(400, "INVALID_INPUT", "listId must be a list id.");
  const list = await prisma.healthcareList.findUnique({ where: { id: listId }, select: { id: true, name: true } });
  if (!list) throw httpError(404, "NOT_FOUND", "List not found.");
  const members = await prisma.healthcareListMember.findMany({
    where: { listId },
    select: { doctor: { select: recommendProfileSelect } },
  });
  const profiles = members.map((m) => m.doctor).sort((a, b) => a.fullName.localeCompare(b.fullName));
  return { list, profiles };
}

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:jobId/candidates/list-preview?listId=
// Members of a Healthcare list with their eligibility for this job.
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.get("/candidates/list-preview", async (req: Request, res: Response) => {
  try {
    const jobId = String(req.params.jobId);
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, status: true } });
    if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
    const { list, profiles } = await loadListMembers(req.query.listId);
    const existing = await existingCandidateIds(jobId, profiles.map((p) => p.id));
    const items = profiles.map((p) => ({
      doctorId: p.id,
      name: p.fullName,
      specialty: p.primarySpecialty?.nameEn ?? null,
      jobTitle: p.jobTitle,
      yearsOfExperience: p.yearsOfExperience,
      eligibility: recommendEligibility(p, existing),
    }));
    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "User",
      entityIds: profiles.map((p) => p.userId),
      context: "GET /api/admin/jobs/:jobId/candidates/list-preview",
    });
    res.json({
      status: "success",
      list: { id: list.id, name: list.name, memberCount: items.length },
      jobOpen: job.status === "PUBLISHED",
      eligibleCount: items.filter((i) => i.eligibility === "ELIGIBLE").length,
      items,
    });
  } catch (error) {
    sendError(res, error, "Failed to load the list.");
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

    const { created } = await recommendSkipping(adminUser.id, job, profiles, skipped);
    res.json({ status: "success", created, skipped });
  } catch (error) {
    sendError(res, error, "Failed to recommend professionals.");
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
