import { Router, type Request, type Response } from "express";
import { findIdentifyingText } from "../lib/recruitment-privacy";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";
import { closeJobAndSweep } from "../lib/candidates";

export const adminJobsRouter = Router();

// Job review lifecycle (existing JobStatus values). Decisions are only valid from these states:
//   approve (publish)  : PENDING_REVIEW
//   request changes    : PENDING_REVIEW      -> CHANGES_REQUESTED (facility edits and resubmits -> PENDING_REVIEW)
//   reject             : PENDING_REVIEW | CHANGES_REQUESTED
// PUBLISHED, REJECTED and CLOSED jobs are final for the review workflow.
const JOB_DECISIONS: Record<"approve" | "requestChanges" | "reject", string[]> = {
  approve: ["PENDING_REVIEW"],
  requestChanges: ["PENDING_REVIEW"],
  reject: ["PENDING_REVIEW", "CHANGES_REQUESTED"],
};
const STATUS_WORDS: Record<string, string> = {
  DRAFT: "a draft", PENDING_REVIEW: "pending review", CHANGES_REQUESTED: "waiting for the facility to resubmit",
  PUBLISHED: "already published", REJECTED: "rejected", CLOSED: "closed",
};
class JobTransitionConflict extends Error {}
function invalidTransition(res: Response, status: string, action: string) {
  res.status(409).json({
    status: "error",
    code: "INVALID_TRANSITION",
    message: `This job is ${STATUS_WORDS[status] ?? status.toLowerCase()}, so it cannot be ${action}.`,
  });
}

adminJobsRouter.use(requirePlatformAdmin);

/**
 * Job timeline from the audit log: job events plus candidate events for this job.
 * Candidate events written in one batch (same action, same instant) are folded into one entry with a count.
 */
async function jobHistory(jobId: string) {
  const actor = { select: { displayName: true, email: true } } as const;
  const [jobEvents, candidateEvents] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entityType: "Job", entityId: jobId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { action: true, createdAt: true, metadata: true, actor },
    }),
    prisma.auditLog.findMany({
      where: { entityType: "JobCandidate", metadata: { path: ["jobId"], equals: jobId } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { action: true, createdAt: true, actor },
    }),
  ]);
  type Entry = { action: string; at: Date; actorName: string | null; count: number; note: string | null };
  const actorName = (a: { displayName: string | null; email: string | null } | null) => a?.displayName ?? a?.email ?? null;
  const folded = new Map<string, Entry>();
  for (const e of candidateEvents) {
    const key = `${e.action}|${e.createdAt.toISOString()}`;
    const entry = folded.get(key);
    if (entry) entry.count += 1;
    else folded.set(key, { action: e.action, at: e.createdAt, actorName: actorName(e.actor), count: 1, note: null });
  }
  const items: Entry[] = [
    ...jobEvents.map((e) => {
      const m = (e.metadata ?? {}) as Record<string, unknown>;
      return { action: e.action, at: e.createdAt, actorName: actorName(e.actor), count: 1, note: typeof m.reason === "string" ? m.reason : null };
    }),
    ...folded.values(),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 150);
}

// ---------------------------------------------------------------------------
// GET /api/admin/jobs
// List submitted job requisitions with status filters, search, and counts
// ---------------------------------------------------------------------------
adminJobsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const statusQuery = (req.query.status as string) || "ALL";
    const search = ((req.query.search as string) || "").trim();
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(req.query.limit as string, 10) || 15));
    const skip = (page - 1) * limit;

    const where: any = {};

    if (statusQuery !== "ALL") {
      where.status = statusQuery;
    }

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const key of ["categoryId", "rankId"] as const) {
      const v = req.query[key];
      if (typeof v === "string" && v) {
        if (!UUID.test(v)) { res.status(400).json({ status: "error", code: "INVALID_INPUT", field: key, message: `Invalid ${key}.` }); return; }
        where[key === "categoryId" ? "healthcareTypeId" : "rankId"] = v;
      }
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { facility: { name: { contains: search, mode: "insensitive" } } },
        { facility: { officerName: { contains: search, mode: "insensitive" } } },
        { facility: { hospitalEmail: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [jobs, total, pendingCount, publishedCount, rejectedCount, allCount, changesCount, closedCount, draftCount] = await Promise.all([
      prisma.job.findMany({
        where,
        orderBy: [{ status: "asc" }, { submittedAt: "desc" }, { createdAt: "desc" }],
        skip,
        take: limit,
        include: {
          specialty: { select: { id: true, nameEn: true, nameAr: true, slug: true } },
          healthcareType: { select: { id: true, nameEn: true, nameAr: true } },
          rank: { select: { id: true, nameEn: true, nameAr: true } },
          country: { select: { id: true, nameEn: true, nameAr: true, isoCode: true } },
          city: { select: { id: true, nameEn: true, nameAr: true } },
          employmentType: { select: { id: true, code: true, nameEn: true, nameAr: true } },
          salaryCurrency: { select: { code: true, symbol: true } },
          salaryPeriod: { select: { code: true, nameEn: true } },
          reviewedBy: { select: { id: true, displayName: true, email: true } },
          facility: {
            select: {
              id: true,
              name: true,
              type: true,
              hospitalEmail: true,
              officerName: true,
              officerPhoneCountryCode: true,
              officerPhone: true,
              logo: { select: { id: true } },
              user: { select: { id: true, email: true, status: true } },
            },
          },
          _count: { select: { applications: true } },
        },
      }),
      prisma.job.count({ where }),
      prisma.job.count({ where: { status: "PENDING_REVIEW" } }),
      prisma.job.count({ where: { status: "PUBLISHED" } }),
      prisma.job.count({ where: { status: "REJECTED" } }),
      prisma.job.count(),
      prisma.job.count({ where: { status: "CHANGES_REQUESTED" } }),
      prisma.job.count({ where: { status: "CLOSED" } }),
      prisma.job.count({ where: { status: "DRAFT" } }),
    ]);

    // Candidate counts per job on this page: waiting for platform review / with the hospital (forwarded or selected).
    const candidateGroups = jobs.length
      ? await prisma.jobCandidate.groupBy({ by: ["jobId", "status"], where: { jobId: { in: jobs.map((j) => j.id) } }, _count: { _all: true } })
      : [];
    const candidateCounts = new Map<string, { toReview: number; withHospital: number; total: number }>();
    for (const g of candidateGroups) {
      const c = candidateCounts.get(g.jobId) ?? { toReview: 0, withHospital: 0, total: 0 };
      if (g.status === "PLATFORM_REVIEW") c.toReview += g._count._all;
      if (g.status === "FORWARDED" || g.status === "SELECTED") c.withHospital += g._count._all;
      c.total += g._count._all;
      candidateCounts.set(g.jobId, c);
    }

    res.json({
      status: "success",
      jobs: jobs.map((j) => ({
        id: j.id,
        referenceNumber: `JO${String(j.referenceNumber).padStart(10, "0")}`,
        rawReferenceNumber: j.referenceNumber,
        title: j.title,
        status: j.status,
        specialty: j.specialty.nameEn,
        category: j.healthcareType ? { id: j.healthcareType.id, nameEn: j.healthcareType.nameEn, nameAr: j.healthcareType.nameAr } : null,
        level: j.rank ? { id: j.rank.id, nameEn: j.rank.nameEn, nameAr: j.rank.nameAr } : null,
        location: `${j.city.nameEn}, ${j.country.nameEn}`,
        employmentType: j.employmentType.nameEn,
        positions: j.positions,
        minYearsExperience: j.minYearsExperience,
        salary:
          j.salaryMin && j.salaryMax
            ? `${j.salaryCurrency?.code ?? "SAR"} ${Number(j.salaryMin).toLocaleString()}–${Number(j.salaryMax).toLocaleString()}/${j.salaryPeriod?.nameEn ?? "mo"}`
            : null,
        isUrgent: j.isUrgent,
        submittedAt: j.submittedAt,
        reviewedAt: j.reviewedAt,
        publishedAt: j.publishedAt,
        reviewNote: j.reviewNote,
        reviewerName: j.reviewedBy?.displayName ?? j.reviewedBy?.email ?? null,
        applicationsCount: j._count.applications,
        candidateCounts: candidateCounts.get(j.id) ?? { toReview: 0, withHospital: 0, total: 0 },
        moreCandidatesRequestedAt: j.moreCandidatesRequestedAt,
        closedAt: j.closedAt,
        facility: {
          id: j.facility.id,
          name: j.facility.name,
          type: j.facility.type,
          accountStatus: j.facility.user.status,
          loginEmail: j.facility.user.email,
          hospitalEmail: j.facility.hospitalEmail,
          officerName: j.facility.officerName,
          officerPhone: `${j.facility.officerPhoneCountryCode ?? ""} ${j.facility.officerPhone ?? ""}`.trim(),
          logoUrl: j.facility.logo ? `/api/files/${j.facility.logo.id}/download` : null,
        },
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      meta: {
        counts: {
          all: allCount,
          pendingReview: pendingCount,
          published: publishedCount,
          rejected: rejectedCount,
          changesRequested: changesCount,
          closed: closedCount,
          draft: draftCount,
        },
      },
    });
  } catch (error) {
    console.error("Admin list jobs error:", error);
    res.status(500).json({ status: "error", message: "Failed to retrieve job submissions queue." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/jobs/:id
// Get full job details with associated facility and recruitment officer details
// ---------------------------------------------------------------------------
adminJobsRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);

    const job = await prisma.job.findUnique({
      where: { id },
      include: {
        specialty: true,
        healthcareType: { select: { id: true, nameEn: true, nameAr: true } },
        rank: { select: { id: true, nameEn: true, nameAr: true, descriptionEn: true } },
        country: true,
        city: true,
        employmentType: true,
        salaryCurrency: true,
        salaryPeriod: true,
        reviewedBy: { select: { id: true, displayName: true, email: true } },
        facility: {
          include: {
            country: true,
            city: true,
            logo: true,
            user: { select: { id: true, email: true, mobileE164: true, status: true, createdAt: true } },
          },
        },
        _count: { select: { applications: true, hireRequests: true, candidates: true } },
      },
    });

    if (!job) {
      res.status(404).json({ status: "error", message: "Job submission not found." });
      return;
    }
    const history = await jobHistory(job.id);

    res.json({
      status: "success",
      job: {
        id: job.id,
        referenceNumber: `JO${String(job.referenceNumber).padStart(10, "0")}`,
        rawReferenceNumber: job.referenceNumber,
        title: job.title,
        status: job.status,
        aboutHospital: job.aboutHospital,
        description: job.description,
        responsibilities: job.responsibilities,
        requirements: job.requirements,
        benefits: job.benefits,
        positions: job.positions,
        minYearsExperience: job.minYearsExperience,
        salaryMin: job.salaryMin?.toString() ?? null,
        salaryMax: job.salaryMax?.toString() ?? null,
        salaryCurrencyCode: job.salaryCurrencyCode,
        salaryPeriodName: job.salaryPeriod?.nameEn ?? "Month",
        isUrgent: job.isUrgent,
        category: job.healthcareType,
        level: job.rank,
        // Admin only: privacy review of the LATEST saved text (computed now, never stored text). The old review is cleared on every resubmission.
        identityHits: findIdentifyingText(
          { title: job.title, description: job.description, aboutHospital: job.aboutHospital, responsibilities: job.responsibilities as any, requirements: job.requirements as any, benefits: job.benefits as any },
          { name: job.facility.name, officerName: job.facility.officerName },
        ),
        identityReview: job.identityReviewedAt ? { at: job.identityReviewedAt, note: job.identityReviewNote } : null,
        specialty: {
          id: job.specialty.id,
          nameEn: job.specialty.nameEn,
          nameAr: job.specialty.nameAr,
        },
        location: {
          countryId: job.countryId,
          countryName: job.country.nameEn,
          cityId: job.cityId,
          cityName: job.city.nameEn,
        },
        employmentType: {
          id: job.employmentType.id,
          code: job.employmentType.code,
          nameEn: job.employmentType.nameEn,
        },
        submittedAt: job.submittedAt,
        reviewedAt: job.reviewedAt,
        publishedAt: job.publishedAt,
        closedAt: job.closedAt,
        moreCandidatesRequestedAt: job.moreCandidatesRequestedAt,
        history,
        reviewNote: job.reviewNote,
        reviewer: job.reviewedBy
          ? {
              id: job.reviewedBy.id,
              name: job.reviewedBy.displayName || job.reviewedBy.email,
              email: job.reviewedBy.email,
            }
          : null,
        stats: {
          applicationsCount: job._count.applications,
          hireRequestsCount: job._count.hireRequests,
          candidatesCount: job._count.candidates,
        },
        // Facility & Recruitment Officer Information (visible to platform admins)
        facility: {
          id: job.facility.id,
          userId: job.facility.user.id,
          name: job.facility.name,
          type: job.facility.type,
          description: job.facility.description,
          address: job.facility.address,
          locationUrl: job.facility.locationUrl,
          employeeCount: job.facility.employeeCount,
          countryName: job.facility.country?.nameEn ?? null,
          cityName: job.facility.city?.nameEn ?? null,
          logoUrl: job.facility.logo ? `/api/files/${job.facility.logo.id}/download` : null,
          accountStatus: job.facility.user.status,
          userCreatedAt: job.facility.user.createdAt,
          recruitmentOfficer: {
            name: job.facility.officerName,
            loginEmail: job.facility.user.email,
            hospitalEmail: job.facility.hospitalEmail,
            phoneCountryCode: job.facility.officerPhoneCountryCode,
            phone: job.facility.officerPhone,
            fullPhone: `${job.facility.officerPhoneCountryCode ?? ""} ${job.facility.officerPhone ?? ""}`.trim(),
          },
        },
      },
    });
  } catch (error) {
    console.error("Admin get job detail error:", error);
    res.status(500).json({ status: "error", message: "Failed to retrieve job details." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:id/approve
// Atomically approve and publish the job requisition
// ---------------------------------------------------------------------------
adminJobsRouter.post("/:id/approve", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const id = String(req.params.id);

    const existingJob = await prisma.job.findUnique({
      where: { id },
      include: {
        facility: {
          include: { user: { select: { id: true, email: true, status: true } } },
        },
      },
    });

    if (!existingJob) {
      res.status(404).json({ status: "error", message: "Job submission not found." });
      return;
    }

    // A job can only go live for a facility whose account the platform has approved
    if (existingJob.facility.user.status !== "APPROVED") {
      res.status(409).json({
        status: "error",
        code: "FACILITY_NOT_APPROVED",
        message: "This facility account is not approved yet. Approve the facility account before publishing its jobs.",
      });
      return;
    }

    if (existingJob.status === "PUBLISHED") {
      res.status(400).json({ status: "error", message: "Job is already published." });
      return;
    }
    if (!JOB_DECISIONS.approve.includes(existingJob.status)) {
      invalidTransition(res, existingJob.status, "approved");
      return;
    }

    // Public job privacy (Recruitment V2, Decision 4): text that names the hospital or carries contact details
    // blocks publication unless an admin records an explicit identity review (body.identityReview).
    const identityHits = findIdentifyingText(
      {
        title: existingJob.title,
        description: existingJob.description,
        aboutHospital: existingJob.aboutHospital,
        responsibilities: existingJob.responsibilities,
        requirements: existingJob.requirements,
        benefits: existingJob.benefits,
      },
      { name: existingJob.facility.name, officerName: existingJob.facility.officerName },
    );
    const review = req.body?.identityReview;
    const reviewNote = typeof review?.note === "string" ? review.note.trim().slice(0, 1000) : "";
    const reviewed = review?.acknowledged === true && reviewNote.length >= 3;
    if (identityHits.length > 0 && !reviewed) {
      res.status(409).json({
        status: "error",
        code: "IDENTIFYING_TEXT",
        message: "This job contains text that could identify the hospital or give contact details. Correct it, or record an identity review with a note.",
        hits: identityHits,
      });
      return;
    }
    const hideCity = typeof req.body?.hideCity === "boolean" ? req.body.hideCity : undefined;

    const now = new Date();

    const updatedJob = await prisma.$transaction(async (tx) => {
      const claimed = await tx.job.updateMany({
        where: { id, status: { in: JOB_DECISIONS.approve as any } },
        data: {
          status: "PUBLISHED",
          publishedAt: now,
          reviewedAt: now,
          reviewedById: adminUser.id,
          reviewNote: null,
          ...(hideCity !== undefined ? { hideCity } : {}),
          ...(identityHits.length > 0 ? { identityReviewedAt: now, identityReviewedById: adminUser.id, identityReviewNote: reviewNote } : {}),
        },
      });
      if (claimed.count === 0) throw new JobTransitionConflict("This job was already decided by another administrator.");
      if (identityHits.length > 0) {
        await tx.auditLog.create({
          data: { actorId: adminUser.id, action: "JOB_IDENTITY_REVIEWED", entityType: "Job", entityId: id, metadata: { hits: identityHits as any, note: reviewNote } },
        });
      }
      const job = await tx.job.findUniqueOrThrow({ where: { id } });

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId: adminUser.id,
          action: "JOB_PUBLISHED",
          entityType: "Job",
          entityId: job.id,
          metadata: {
            jobTitle: job.title,
            referenceNumber: job.referenceNumber,
            facilityId: job.facilityId,
            facilityName: existingJob.facility.name,
            decidedBy: adminUser.email,
          },
        },
      });

      // Notification to facility user
      await tx.notification.create({
        data: {
          userId: existingJob.facility.userId,
          type: "JOB_REVIEW",
          data: {
            title: "Job Requisition Approved & Published",
            body: `Your job posting for '${job.title}' (REF: JO${String(job.referenceNumber).padStart(10, "0")}) has been approved and published to the directory.`,
            jobId: job.id,
            status: "PUBLISHED",
          },
        },
      });

      return job;
    });

    res.json({
      status: "success",
      message: `Job requisition '${updatedJob.title}' has been successfully approved and published.`,
      job: {
        id: updatedJob.id,
        status: updatedJob.status,
        publishedAt: updatedJob.publishedAt,
        reviewedAt: updatedJob.reviewedAt,
      },
    });
  } catch (error) {
    if (error instanceof JobTransitionConflict) {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: error.message });
      return;
    }
    console.error("Admin approve job error:", error);
    res.status(500).json({ status: "error", message: "Failed to approve job requisition." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:id/reject
// Atomically reject the job requisition with mandatory rejection feedback
// ---------------------------------------------------------------------------
adminJobsRouter.post("/:id/reject", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const id = String(req.params.id);
    const { reason } = req.body ?? {};

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      res.status(400).json({
        status: "error",
        message: "A clear rejection reason must be provided to advise the healthcare facility.",
      });
      return;
    }

    const rejectionReason = reason.trim();

    const existingJob = await prisma.job.findUnique({
      where: { id },
      include: {
        facility: {
          include: { user: { select: { id: true, email: true } } },
        },
      },
    });

    if (!existingJob) {
      res.status(404).json({ status: "error", message: "Job submission not found." });
      return;
    }
    if (!JOB_DECISIONS.reject.includes(existingJob.status)) {
      invalidTransition(res, existingJob.status, "rejected");
      return;
    }

    const now = new Date();

    const updatedJob = await prisma.$transaction(async (tx) => {
      const claimed = await tx.job.updateMany({
        where: { id, status: { in: JOB_DECISIONS.reject as any } },
        data: {
          status: "REJECTED",
          reviewedAt: now,
          reviewedById: adminUser.id,
          reviewNote: rejectionReason,
        },
      });
      if (claimed.count === 0) throw new JobTransitionConflict("This job was already decided by another administrator.");
      const job = await tx.job.findUniqueOrThrow({ where: { id } });

      // Audit Log
      await tx.auditLog.create({
        data: {
          actorId: adminUser.id,
          action: "JOB_REJECTED",
          entityType: "Job",
          entityId: job.id,
          metadata: {
            jobTitle: job.title,
            referenceNumber: job.referenceNumber,
            facilityId: job.facilityId,
            facilityName: existingJob.facility.name,
            reason: rejectionReason,
            decidedBy: adminUser.email,
          },
        },
      });

      // Notification to facility user
      await tx.notification.create({
        data: {
          userId: existingJob.facility.userId,
          type: "JOB_REVIEW",
          data: {
            title: "Job Requisition Review Feedback",
            body: `Your job posting for '${job.title}' was reviewed with feedback: "${rejectionReason}". Please review and submit revised details.`,
            jobId: job.id,
            status: "REJECTED",
            rejectionReason,
          },
        },
      });

      return job;
    });

    res.json({
      status: "success",
      message: `Job requisition '${updatedJob.title}' was rejected. Feedback recorded and facility notified.`,
      job: {
        id: updatedJob.id,
        status: updatedJob.status,
        reviewNote: updatedJob.reviewNote,
        reviewedAt: updatedJob.reviewedAt,
      },
    });
  } catch (error) {
    if (error instanceof JobTransitionConflict) {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: error.message });
      return;
    }
    console.error("Admin reject job error:", error);
    res.status(500).json({ status: "error", message: "Failed to reject job requisition." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:id/request-changes   body: { reason }
// Sends a pending job back to the facility with a required explanation. The job stays unpublished
// (CHANGES_REQUESTED) and invisible to doctors until the facility resubmits and an admin approves it.
// ---------------------------------------------------------------------------
adminJobsRouter.post("/:id/request-changes", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const id = String(req.params.id);
    const raw = req.body?.reason;
    const reason = typeof raw === "string" ? raw.trim() : "";
    if (!reason) {
      res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "reason", message: "Please explain which changes the facility should make." });
      return;
    }
    if (reason.length > 2000) {
      res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "reason", message: "The explanation is too long (max 2000 characters)." });
      return;
    }

    const existingJob = await prisma.job.findUnique({
      where: { id },
      include: { facility: { select: { name: true, userId: true } } },
    });
    if (!existingJob) {
      res.status(404).json({ status: "error", message: "Job submission not found." });
      return;
    }
    if (!JOB_DECISIONS.requestChanges.includes(existingJob.status)) {
      invalidTransition(res, existingJob.status, "sent back for changes");
      return;
    }

    const now = new Date();
    const job = await prisma.$transaction(async (tx) => {
      const claimed = await tx.job.updateMany({
        where: { id, status: { in: JOB_DECISIONS.requestChanges as any } },
        data: { status: "CHANGES_REQUESTED", reviewedAt: now, reviewedById: adminUser.id, reviewNote: reason },
      });
      if (claimed.count === 0) throw new JobTransitionConflict("This job was already decided by another administrator.");
      const updated = await tx.job.findUniqueOrThrow({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId: adminUser.id,
          action: "JOB_CHANGES_REQUESTED",
          entityType: "Job",
          entityId: id,
          metadata: { jobTitle: updated.title, referenceNumber: updated.referenceNumber, facilityId: updated.facilityId, reason, decidedBy: adminUser.email },
        },
      });
      await tx.notification.create({
        data: {
          userId: existingJob.facility.userId,
          type: "JOB_REVIEW",
          data: {
            title: "Changes requested for your job",
            body: `The platform asked for changes to '${updated.title}': "${reason}". Edit the job and resubmit it for review.`,
            jobId: id,
            status: "CHANGES_REQUESTED",
            reason,
          },
        },
      });
      return updated;
    });

    res.json({
      status: "success",
      message: `Changes requested for '${job.title}'. The job stays private until the facility resubmits it and you approve it.`,
      job: { id: job.id, status: job.status, reviewNote: job.reviewNote, reviewedAt: job.reviewedAt },
    });
  } catch (error) {
    if (error instanceof JobTransitionConflict) {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: error.message });
      return;
    }
    console.error("Admin request job changes error:", error);
    res.status(500).json({ status: "error", message: "Failed to request changes." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/jobs/:id/close
// Closes a PUBLISHED job; waiting candidates become NOT_SELECTED and applicants are notified.
// ---------------------------------------------------------------------------
adminJobsRouter.post("/:id/close", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const id = String(req.params.id);
    const job = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      ? await prisma.job.findUnique({ where: { id }, select: { id: true, status: true } })
      : null;
    if (!job) {
      res.status(404).json({ status: "error", message: "Job not found." });
      return;
    }
    const result = await prisma.$transaction((tx) => closeJobAndSweep(tx, job.id, { id: adminUser.id, role: "PLATFORM_ADMIN" }));
    if (!result) {
      invalidTransition(res, job.status, "closed");
      return;
    }
    res.json({ status: "success", message: "Job closed.", job: { id: job.id, status: "CLOSED" } });
  } catch (error) {
    console.error("Admin close job error:", error);
    res.status(500).json({ status: "error", message: "Failed to close job." });
  }
});
