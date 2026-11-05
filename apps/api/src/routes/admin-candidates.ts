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
// POST /api/admin/jobs/:jobId/candidates/recommend   body: { doctorIds: string[] }
// All or nothing: the job must be PUBLISHED; every professional APPROVED, available, with known years of
// experience, and not yet a candidate. Rows are created directly in FORWARDED with source RECOMMENDED.
// The anonymous title falls back to the profile's specialty name (never the job title, which would hint at the source).
// ---------------------------------------------------------------------------
adminJobCandidatesRouter.post("/candidates/recommend", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const jobId = String(req.params.jobId);
    const doctorIds = idList(req.body?.doctorIds, "doctorIds");

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, title: true, status: true, facilityId: true, specialtyId: true, facility: { select: { userId: true } } },
    });
    if (!job) throw httpError(404, "NOT_FOUND", "Job not found.");
    if (job.status !== "PUBLISHED") throw httpError(409, "NOT_ELIGIBLE", "Professionals can be recommended only for published jobs.");

    const profiles = await prisma.doctorProfile.findMany({
      where: { id: { in: doctorIds } },
      select: {
        id: true,
        jobTitle: true,
        primarySpecialtyId: true,
        primarySpecialty: { select: { nameEn: true } },
        yearsOfExperience: true,
        isAvailable: true,
        user: { select: { status: true } },
      },
    });
    const eligible = profiles.filter((p) => p.isAvailable && p.user.status === "APPROVED" && p.yearsOfExperience !== null);
    if (eligible.length !== doctorIds.length) {
      throw httpError(409, "NOT_ELIGIBLE", "Only approved, available professionals with known years of experience can be recommended.");
    }
    const jobSpecialty = eligible.some((p) => !p.primarySpecialtyId)
      ? await prisma.specialty.findUnique({ where: { id: job.specialtyId }, select: { nameEn: true } })
      : null;

    const now = new Date();
    const created = await withCandidateCodeRetry(() => prisma.$transaction(async (tx) => {
      if (!(await lockPublishedJob(tx, jobId))) throw httpError(409, "NOT_ELIGIBLE", "Professionals can be recommended only for published jobs.");
      const existing = await tx.jobCandidate.count({ where: { jobId, doctorId: { in: doctorIds } } });
      if (existing > 0) throw httpError(409, "ALREADY_CANDIDATE", "One or more professionals are already candidates on this job.");

      const rows = [];
      for (const p of eligible) {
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
            recommendedById: adminUser.id,
            forwardedAt: now,
            forwardedById: adminUser.id,
          },
          select: { id: true, doctorId: true },
        });
        rows.push(c);
      }

      await tx.auditLog.createMany({
        data: rows.map((c) => ({
          actorId: adminUser.id,
          action: "CANDIDATE_RECOMMENDED",
          entityType: "JobCandidate",
          entityId: c.id,
          metadata: { jobId, facilityId: job.facilityId, doctorId: c.doctorId },
        })),
      });
      await notifyFacilities(tx, rows.map(() => ({ facilityUserId: job.facility.userId, jobId, jobTitle: job.title })));
      return rows.length;
    }));

    res.json({ status: "success", created });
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
