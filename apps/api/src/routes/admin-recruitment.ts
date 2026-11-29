import { Router, type Request, type Response } from "express";
import type { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { recruitmentFields, type RecruitmentStage } from "../lib/recruitment";
import { suggestionWhere } from "../lib/candidate-suggestions";
import { candidateRankView, rankMatch } from "../lib/classification";
import { latestRequestProgress, type RequestProgress } from "../lib/candidate-requests";

/**
 * GET /api/admin/recruitment
 * Recruitment V2 workspace data: every candidate on every job as one recruitment case, with the derived
 * four-stage state, privacy permissions and the admin's next action.
 *
 * Query: stage=MATCHING|DISCUSSION|OFFER|COMPLETED, outcome=HIRED|CLOSED_WITHOUT_HIRE, jobId, facilityId,
 *        specialtyId, q (doctor name, candidate code, job title, hospital), needsAction=1, page, limit (<=50)
 * Admin only: includes the candidate source and the hospital.
 */
export const adminRecruitmentRouter = Router();
adminRecruitmentRouter.use(requirePlatformAdmin);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFFER_STATES = ["PENDING", "ACCEPTED", "DECLINED"] as const;

/** Database-side equivalent of resolveStage() (recruitment.ts) for filtering and counting. */
function stageWhere(stage: RecruitmentStage): Prisma.JobCandidateWhereInput {
  switch (stage) {
    case "MATCHING":
      return { status: { in: ["PLATFORM_REVIEW", "FORWARDED"] } };
    case "OFFER":
      return { status: "SELECTED", hireRequestItems: { some: { closedAt: null, offerStatus: { in: [...OFFER_STATES] } } } };
    case "DISCUSSION":
      return { status: "SELECTED", NOT: { hireRequestItems: { some: { closedAt: null, offerStatus: { in: [...OFFER_STATES] } } } } };
    case "COMPLETED":
      return { status: { in: ["HIRED", "NOT_SELECTED", "WITHDRAWN"] } };
  }
}

/** Cases where the admin must act now. */
export const NEEDS_ADMIN: Prisma.JobCandidateWhereInput = {
  OR: [
    { status: "PLATFORM_REVIEW", job: { status: "PUBLISHED" } },
    {
      status: "SELECTED",
      hireRequestItems: {
        some: {
          closedAt: null,
          // no actionable offer yet (none, or withdrawn) while an identity is still hidden
          OR: [{ offerStatus: null }, { offerStatus: "WITHDRAWN" }],
          identityRelease: { is: { OR: [{ doctorIdentityVisible: false }, { hospitalIdentityVisible: false }] } },
        },
      },
    },
    { status: "SELECTED", hireRequestItems: { some: { closedAt: null, offerStatus: { in: ["ACCEPTED", "DECLINED"] } } } },
  ],
};

/**
 * GET /api/admin/recruitment/filters
 * Options for the workspace filters: hospitals, jobs and specialties that have at least one candidate.
 */
adminRecruitmentRouter.get("/filters", async (_req: Request, res: Response) => {
  try {
    const [hospitals, jobs, specialties, categories] = await Promise.all([
      prisma.facility.findMany({ where: { candidates: { some: {} } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.job.findMany({
        where: { candidates: { some: {} } },
        select: { id: true, title: true, referenceNumber: true, facilityId: true, status: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.specialty.findMany({ where: { candidates: { some: {} } }, select: { id: true, nameEn: true, nameAr: true }, orderBy: { nameEn: "asc" } }),
      categoryFilterOptions(),
    ]);
    res.json({
      status: "success",
      categories,
      hospitals,
      jobs: jobs.map((j) => ({ id: j.id, title: j.title, ref: `JO${String(j.referenceNumber).padStart(10, "0")}`, hospitalId: j.facilityId, status: j.status })),
      specialties,
    });
  } catch (error) {
    console.error("Admin recruitment filters error:", error);
    res.status(500).json({ status: "error", message: "Failed to load filters." });
  }
});

/** Categories with their levels for the filters (inactive ones too: old records may still use them). */
async function categoryFilterOptions() {
  const types = await prisma.healthcareType.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, slug: true, nameEn: true, nameAr: true, ranks: { orderBy: { sortOrder: "asc" }, select: { id: true, nameEn: true, nameAr: true } } } });
  return types;
}

const JOB_STATUSES = ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "PUBLISHED", "REJECTED", "CLOSED"] as const;
type JobCounts = { applicants: number; awaitingReview: number; forwarded: number; active: number; hired: number; lastForwardedAt: Date | null };
const EMPTY_COUNTS: JobCounts = { applicants: 0, awaitingReview: 0, forwarded: 0, active: 0, hired: 0, lastForwardedAt: null };
const jobRef = (n: number) => `JO${String(n).padStart(10, "0")}`;

/** Per-job candidate counts from two grouped queries (no per-job loops). */
async function jobCounts(jobIds: string[]): Promise<Map<string, JobCounts>> {
  const out = new Map<string, JobCounts>();
  if (!jobIds.length) return out;
  const get = (id: string) => {
    let c = out.get(id);
    if (!c) out.set(id, (c = { ...EMPTY_COUNTS }));
    return c;
  };
  const [byStatus, fwd] = await Promise.all([
    prisma.jobCandidate.groupBy({ by: ["jobId", "status", "source"], where: { jobId: { in: jobIds } }, _count: { _all: true } }),
    prisma.jobCandidate.groupBy({ by: ["jobId"], where: { jobId: { in: jobIds }, forwardedAt: { not: null } }, _count: { _all: true }, _max: { forwardedAt: true } }),
  ]);
  for (const g of byStatus) {
    const c = get(g.jobId);
    const n = g._count._all;
    if (g.source === "APPLIED") c.applicants += n;
    if (g.status === "PLATFORM_REVIEW") c.awaitingReview += n;
    if (g.status === "FORWARDED" || g.status === "SELECTED") c.active += n;
    if (g.status === "HIRED") c.hired += n;
  }
  for (const g of fwd) {
    const c = get(g.jobId);
    c.forwarded = g._count._all;
    c.lastForwardedAt = g._max.forwardedAt;
  }
  return out;
}

/** A hospital request for more candidates is outstanding until a candidate is forwarded after it. */
const isOutstanding = (requestedAt: Date | null, lastForwardedAt: Date | null) =>
  !!requestedAt && (!lastForwardedAt || lastForwardedAt.getTime() < requestedAt.getTime());

/** With a quantity request, outstanding means fewer candidates sent than asked; otherwise the date-only rule. */
const requestFields = (p: RequestProgress | undefined, dateOnlyOutstanding: boolean) =>
  p
    ? { requestedQuantity: p.quantity, requestNote: p.note, delivered: p.delivered, outstanding: !p.fulfilled }
    : { requestedQuantity: null, requestNote: null, delivered: null, outstanding: dateOnlyOutstanding };

/**
 * GET /api/admin/recruitment/jobs
 * Job-centric overview: one row per job with real candidate counts, hospital requests for more candidates,
 * and overview totals. Rule-based only: "needs candidates" = published, not fully hired, and either an
 * outstanding hospital request or fewer active candidates than open vacancies.
 */
adminRecruitmentRouter.get("/jobs", async (req: Request, res: Response) => {
  try {
    const q = (k: string) => (typeof req.query[k] === "string" ? String(req.query[k]).trim() : "");
    const page = Math.max(1, parseInt(q("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(q("limit") || "20", 10) || 20));

    const where: Prisma.JobWhereInput[] = [{ status: { not: "DRAFT" } }];
    for (const key of ["facilityId", "countryId", "specialtyId", "healthcareTypeId", "rankId"] as const) {
      const v = q(key);
      if (v) {
        if (!UUID_RE.test(v)) {
          res.status(400).json({ status: "error", code: "INVALID_INPUT", field: key, message: `Invalid ${key}.` });
          return;
        }
        where.push({ [key]: v });
      }
    }
    const status = q("status").toUpperCase();
    if (status) {
      if (!(JOB_STATUSES as readonly string[]).includes(status)) {
        res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "status", message: "Unknown status." });
        return;
      }
      where.push({ status: status as (typeof JOB_STATUSES)[number] });
    }
    const text = q("q");
    if (text) {
      const num = text.replace(/^JO/i, "");
      where.push({
        OR: [
          { title: { contains: text, mode: "insensitive" } },
          { facility: { name: { contains: text, mode: "insensitive" } } },
          ...(/^\d{1,9}$/.test(num) ? [{ referenceNumber: parseInt(num, 10) }] : []),
        ],
      });
    }

    const jobs = await prisma.job.findMany({
      where: { AND: where },
      select: {
        id: true,
        title: true,
        referenceNumber: true,
        status: true,
        positions: true,
        publishedAt: true,
        createdAt: true,
        moreCandidatesRequestedAt: true,
        specialtyId: true,
        healthcareTypeId: true,
        rankId: true,
        healthcareType: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
        rank: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
        facility: { select: { id: true, name: true } },
        country: { select: { id: true, nameEn: true, nameAr: true } },
        city: { select: { nameEn: true, nameAr: true } },
        specialty: { select: { id: true, nameEn: true, nameAr: true } },
      },
    });
    const [counts, rowProgress] = await Promise.all([
      jobCounts(jobs.map((j) => j.id)),
      latestRequestProgress(jobs.filter((j) => j.moreCandidatesRequestedAt).map((j) => j.id)),
    ]);

    let rows = jobs.map((j) => {
      const c = counts.get(j.id) ?? EMPTY_COUNTS;
      const outstandingRequest = requestFields(rowProgress.get(j.id), isOutstanding(j.moreCandidatesRequestedAt, c.lastForwardedAt)).outstanding;
      const open = j.status === "PUBLISHED" && c.hired < j.positions;
      const needsCandidates = open && (outstandingRequest || c.active < j.positions - c.hired);
      const needsAttention = outstandingRequest || (j.status === "PUBLISHED" && c.awaitingReview > 0);
      return { j, c, outstandingRequest, needsCandidates, needsAttention };
    });
    if (q("needsCandidates") === "1") rows = rows.filter((r) => r.needsCandidates);
    if (q("newApplicants") === "1") rows = rows.filter((r) => r.c.awaitingReview > 0);
    if (q("outstanding") === "1") rows = rows.filter((r) => r.outstandingRequest);
    // Overview tiles: each one filters the table to the jobs behind its number
    if (q("attention") === "1") rows = rows.filter((r) => r.needsAttention);
    if (q("forwarded") === "1") rows = rows.filter((r) => r.c.forwarded > 0);
    if (q("activeCases") === "1") rows = rows.filter((r) => r.c.active > 0);
    if (q("hired") === "1") rows = rows.filter((r) => r.c.hired > 0);

    // Priority: outstanding hospital requests, then applicants waiting, then jobs short of candidates, then newest.
    const rank = (r: (typeof rows)[number]) => (r.outstandingRequest ? 4 : 0) + (r.c.awaitingReview > 0 ? 2 : 0) + (r.needsCandidates ? 1 : 0);
    rows.sort(
      (a, b) =>
        rank(b) - rank(a) ||
        b.c.awaitingReview - a.c.awaitingReview ||
        (b.j.publishedAt ?? b.j.createdAt).getTime() - (a.j.publishedAt ?? a.j.createdAt).getTime(),
    );

    const total = rows.length;
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    // Rule-based recommendation counts, only for the visible page (same rule as the suggestions list).
    const recs = await Promise.all(
      pageRows.map((r) =>
        r.j.status === "PUBLISHED" ? prisma.doctorProfile.count({ where: suggestionWhere({ id: r.j.id, specialtyId: r.j.specialtyId, healthcareTypeId: r.j.healthcareTypeId }) }) : Promise.resolve(0),
      ),
    );

    // Overview over every non-draft job (ignores the table filters).
    const [allJobs, requestJobs] = await Promise.all([
      prisma.job.findMany({ where: { status: { not: "DRAFT" } }, select: { id: true, status: true, moreCandidatesRequestedAt: true } }),
      prisma.job.findMany({
        where: { moreCandidatesRequestedAt: { not: null }, status: { not: "DRAFT" } },
        orderBy: { moreCandidatesRequestedAt: "desc" },
        take: 30,
        select: { id: true, title: true, referenceNumber: true, status: true, positions: true, moreCandidatesRequestedAt: true, facility: { select: { id: true, name: true } } },
      }),
    ]);
    const [allCounts, allProgress] = await Promise.all([
      jobCounts(allJobs.map((j) => j.id)),
      latestRequestProgress(allJobs.filter((j) => j.moreCandidatesRequestedAt).map((j) => j.id)),
    ]);
    const overview = { publishedJobs: 0, jobsRequestingCandidates: 0, applicationsAwaitingReview: 0, jobsNeedingAttention: 0, forwardedCandidates: 0, activeCases: 0, hires: 0 };
    for (const j of allJobs) {
      const c = allCounts.get(j.id) ?? EMPTY_COUNTS;
      const out = requestFields(allProgress.get(j.id), isOutstanding(j.moreCandidatesRequestedAt, c.lastForwardedAt)).outstanding;
      const published = j.status === "PUBLISHED";
      if (published) overview.publishedJobs++;
      if (out) overview.jobsRequestingCandidates++;
      if (published) overview.applicationsAwaitingReview += c.awaitingReview;
      if (out || (published && c.awaitingReview > 0)) overview.jobsNeedingAttention++;
      overview.forwardedCandidates += c.forwarded;
      overview.activeCases += c.active;
      overview.hires += c.hired;
    }
    // Candidates forwarded since each request: the only progress the stored data supports.
    const since = await Promise.all(
      requestJobs.map((j) => prisma.jobCandidate.count({ where: { jobId: j.id, forwardedAt: { gt: j.moreCandidatesRequestedAt as Date } } })),
    );
    // Quantity-based requests (prepared migration): empty while the table is missing.
    const progress = allProgress;

    res.json({
      status: "success",
      items: pageRows.map((r, i) => ({
        id: r.j.id,
        title: r.j.title,
        ref: jobRef(r.j.referenceNumber),
        status: r.j.status,
        hospital: r.j.facility,
        country: r.j.country,
        city: r.j.city,
        specialty: r.j.specialty,
        category: r.j.healthcareType,
        level: r.j.rank,
        vacancies: r.j.positions,
        publishedAt: r.j.publishedAt,
        applicants: r.c.applicants,
        awaitingReview: r.c.awaitingReview,
        recommendations: recs[i],
        forwarded: r.c.forwarded,
        active: r.c.active,
        hired: r.c.hired,
        moreCandidatesRequestedAt: r.j.moreCandidatesRequestedAt,
        outstandingRequest: r.outstandingRequest,
        needsCandidates: r.needsCandidates,
        needsAttention: r.needsAttention,
      })),
      requests: requestJobs.map((j, i) => ({
        jobId: j.id,
        jobTitle: j.title,
        ref: jobRef(j.referenceNumber),
        jobStatus: j.status,
        hospital: j.facility,
        requestedAt: j.moreCandidatesRequestedAt,
        vacancies: j.positions,
        forwardedSince: since[i],
        ...requestFields(progress.get(j.id), isOutstanding(j.moreCandidatesRequestedAt, (allCounts.get(j.id) ?? EMPTY_COUNTS).lastForwardedAt)),
      })),
      overview,
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error("Admin recruitment jobs error:", error);
    res.status(500).json({ status: "error", message: "Failed to load jobs." });
  }
});

/** GET /api/admin/recruitment/jobs/filters: hospitals, countries and specialties used by non-draft jobs. */
adminRecruitmentRouter.get("/jobs/filters", async (_req: Request, res: Response) => {
  try {
    const nonDraft = { some: { status: { not: "DRAFT" as const } } };
    const [hospitals, countries, specialties, categories] = await Promise.all([
      prisma.facility.findMany({ where: { jobs: nonDraft }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.country.findMany({ where: { jobs: nonDraft }, select: { id: true, nameEn: true, nameAr: true }, orderBy: { nameEn: "asc" } }),
      prisma.specialty.findMany({ where: { jobs: nonDraft }, select: { id: true, slug: true, nameEn: true, nameAr: true }, orderBy: { nameEn: "asc" } }),
      categoryFilterOptions(),
    ]);
    res.json({ status: "success", hospitals, countries, specialties, categories });
  } catch (error) {
    console.error("Admin recruitment job filters error:", error);
    res.status(500).json({ status: "error", message: "Failed to load filters." });
  }
});

/** GET /api/admin/recruitment/jobs/:id: job summary for the matching workspace. */
adminRecruitmentRouter.get("/jobs/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!UUID_RE.test(id)) {
      res.status(400).json({ status: "error", code: "INVALID_INPUT", message: "Invalid job id." });
      return;
    }
    const j = await prisma.job.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        referenceNumber: true,
        status: true,
        positions: true,
        publishedAt: true,
        minYearsExperience: true,
        moreCandidatesRequestedAt: true,
        facility: { select: { id: true, name: true } },
        country: { select: { id: true, isoCode: true, slug: true, nameEn: true, nameAr: true } },
        city: { select: { nameEn: true, nameAr: true } },
        specialty: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
        healthcareTypeId: true,
        rankId: true,
        healthcareType: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
        rank: { select: { id: true, slug: true, nameEn: true, nameAr: true, descriptionEn: true, descriptionAr: true } },
      },
    });
    if (!j) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    const c = (await jobCounts([j.id])).get(j.id) ?? EMPTY_COUNTS;
    const request = (await latestRequestProgress([j.id])).get(j.id);
    const recommendations =
      j.status === "PUBLISHED" ? await prisma.doctorProfile.count({ where: suggestionWhere({ id: j.id, specialtyId: j.specialty.id, healthcareTypeId: j.healthcareTypeId }) }) : 0;
    const { referenceNumber, positions, facility, ...rest } = j;
    res.json({
      status: "success",
      job: {
        ...rest,
        category: rest.healthcareType,
        level: rest.rank,
        hospital: facility,
        ref: jobRef(referenceNumber),
        vacancies: positions,
        applicants: c.applicants,
        awaitingReview: c.awaitingReview,
        forwarded: c.forwarded,
        active: c.active,
        hired: c.hired,
        recommendations,
        outstandingRequest: requestFields(request, isOutstanding(j.moreCandidatesRequestedAt, c.lastForwardedAt)).outstanding,
        candidateRequest: request ?? null,
      },
    });
  } catch (error) {
    console.error("Admin recruitment job error:", error);
    res.status(500).json({ status: "error", message: "Failed to load the job." });
  }
});

adminRecruitmentRouter.get("/", async (req: Request, res: Response) => {
  try {
    const q = (k: string) => (typeof req.query[k] === "string" ? String(req.query[k]).trim() : "");
    const page = Math.max(1, parseInt(q("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(q("limit") || "20", 10) || 20));

    const base: Prisma.JobCandidateWhereInput[] = [];
    for (const [key, field] of [["jobId", "jobId"], ["facilityId", "facilityId"], ["specialtyId", "anonymousSpecialtyId"]] as const) {
      const v = q(key);
      if (v) {
        if (!UUID_RE.test(v)) {
          res.status(400).json({ status: "error", code: "INVALID_INPUT", field: key, message: `Invalid ${key}.` });
          return;
        }
        base.push({ [field]: v });
      }
    }
    for (const [key, field] of [["categoryId", "healthcareTypeId"], ["rankId", "rankId"]] as const) {
      const v = q(key);
      if (v) {
        if (!UUID_RE.test(v)) {
          res.status(400).json({ status: "error", code: "INVALID_INPUT", field: key, message: `Invalid ${key}.` });
          return;
        }
        base.push({ job: { [field]: v } });
      }
    }
    const text = q("q");
    if (text) {
      base.push({
        OR: [
          { candidateCode: { contains: text, mode: "insensitive" } },
          { doctor: { fullName: { contains: text, mode: "insensitive" } } },
          { job: { title: { contains: text, mode: "insensitive" } } },
          { facility: { name: { contains: text, mode: "insensitive" } } },
        ],
      });
    }
    if (q("needsAction") === "1") base.push(NEEDS_ADMIN);
    if (q("forwarded") === "1") base.push({ forwardedAt: { not: null } });
    const source = q("source").toUpperCase();
    if (source) {
      if (source !== "APPLIED" && source !== "RECOMMENDED") {
        res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "source", message: "Unknown source." });
        return;
      }
      base.push({ source });
    }

    const stage = q("stage").toUpperCase();
    const outcome = q("outcome").toUpperCase();
    const filters: Prisma.JobCandidateWhereInput[] = [...base];
    if (stage) {
      if (!["MATCHING", "DISCUSSION", "OFFER", "COMPLETED"].includes(stage)) {
        res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "stage", message: "Unknown stage." });
        return;
      }
      filters.push(stageWhere(stage as RecruitmentStage));
    }
    if (outcome) {
      if (outcome === "HIRED") filters.push({ status: "HIRED" });
      else if (outcome === "CLOSED_WITHOUT_HIRE") filters.push({ status: { in: ["NOT_SELECTED", "WITHDRAWN"] } });
      else {
        res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "outcome", message: "Unknown outcome." });
        return;
      }
    }
    const where: Prisma.JobCandidateWhereInput = filters.length ? { AND: filters } : {};
    const baseWhere = (extra: Prisma.JobCandidateWhereInput): Prisma.JobCandidateWhereInput => ({ AND: [...base, extra] });

    const [rows, total, matching, discussion, offer, completed, needsAction] = await Promise.all([
      prisma.jobCandidate.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          candidateCode: true,
          source: true,
          status: true,
          applicationId: true,
          decisionNote: true,
          createdAt: true,
          updatedAt: true,
          forwardedAt: true,
          anonymousSpecialty: { select: { id: true, nameEn: true } },
          application: { select: { submission: { select: { rankId: true, rank: { select: { id: true, nameEn: true } } } } } },
          doctor: { select: { id: true, fullName: true, healthcareTypeId: true, rankId: true, rank: { select: { nameEn: true } } } },
          job: { select: { id: true, title: true, status: true, referenceNumber: true, healthcareTypeId: true, rankId: true, healthcareType: { select: { nameEn: true } }, rank: { select: { nameEn: true } } } },
          facility: { select: { id: true, name: true } },
          hireRequestItems: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              hireRequestId: true,
              status: true,
              closedAt: true,
              offerStatus: true,
              offeredAt: true,
              offerRespondedAt: true,
              updatedAt: true,
              identityRelease: {
                select: {
                  id: true,
                  status: true,
                  doctorIdentityVisible: true,
                  hospitalIdentityVisible: true,
                  communicationEnabled: true,
                  updatedAt: true,
                  conversation: { select: { id: true, status: true } },
                },
              },
            },
          },
        },
      }),
      prisma.jobCandidate.count({ where }),
      prisma.jobCandidate.count({ where: baseWhere(stageWhere("MATCHING")) }),
      prisma.jobCandidate.count({ where: baseWhere(stageWhere("DISCUSSION")) }),
      prisma.jobCandidate.count({ where: baseWhere(stageWhere("OFFER")) }),
      prisma.jobCandidate.count({ where: baseWhere(stageWhere("COMPLETED")) }),
      prisma.jobCandidate.count({ where: { AND: [...base, NEEDS_ADMIN] } }),
    ]);

    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "JobCandidate",
      entityIds: rows.map((r) => r.id),
      context: "GET /api/admin/recruitment",
    });

    res.json({
      status: "success",
      items: rows.map((c) => {
        const item = c.hireRequestItems[0] ?? null;
        const latest = [c.updatedAt, item?.updatedAt, item?.identityRelease?.updatedAt].filter(Boolean).map((d) => new Date(d as Date).getTime());
        return {
          id: c.id,
          candidateCode: c.candidateCode,
          source: c.source,
          status: c.status,
          applicationId: c.applicationId,
          decisionNote: c.decisionNote,
          doctor: { id: c.doctor.id, fullName: c.doctor.fullName, specialty: c.anonymousSpecialty.nameEn, level: candidateRankView(c.doctor, c.application?.submission).selected?.name ?? null, levelPending: candidateRankView(c.doctor, c.application?.submission).pending },
          job: { id: c.job.id, title: c.job.title, status: c.job.status, ref: `JO${String(c.job.referenceNumber).padStart(10, "0")}`, category: c.job.healthcareType?.nameEn ?? null, level: c.job.rank?.nameEn ?? null },
          rankMatch: (() => { const sub = c.application?.submission; return rankMatch(c.job, { healthcareTypeId: c.doctor.healthcareTypeId, rankId: sub?.rankId ?? c.doctor.rankId, rank: sub?.rank ?? c.doctor.rank }); })(),
          hospital: { id: c.facility.id, name: c.facility.name },
          hire: item
            ? {
                hireRequestId: item.hireRequestId,
                itemId: item.id,
                itemStatus: item.status,
                releaseId: item.identityRelease?.id ?? null,
                offer: { status: item.offerStatus, offeredAt: item.offeredAt, respondedAt: item.offerRespondedAt },
                conversation: item.identityRelease?.conversation ?? null,
              }
            : null,
          latestActivityAt: new Date(Math.max(...latest)).toISOString(),
          ...recruitmentFields({ status: c.status, jobStatus: c.job.status }, item, "ADMIN"),
        };
      }),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        stages: { MATCHING: matching, DISCUSSION: discussion, OFFER: offer, COMPLETED: completed },
        needsAction,
      },
    });
  } catch (error) {
    console.error("Admin recruitment list error:", error);
    res.status(500).json({ status: "error", message: "Failed to load recruitment cases." });
  }
});
