import { Router, type Request, type Response } from "express";
import { candidateRankView, rankMatch } from "../lib/classification";
import type { CandidateStatus, Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { completePlacementForItem, PLACEMENT_NOT_READY_MESSAGE, placementSuccessMessage } from "../lib/placement";

export const adminApplicationsRouter = Router();

// Platform admins mediate hiring, so they see which doctor applied to which job and facility.
// Facilities never use this router; their view stays anonymous (see facility.ts).
adminApplicationsRouter.use(requirePlatformAdmin);

const CANDIDATE_STATUSES: CandidateStatus[] = [
  "PLATFORM_REVIEW",
  "FORWARDED",
  "SELECTED",
  "HIRED",
  "NOT_SELECTED",
  "WITHDRAWN",
];

// ---------------------------------------------------------------------------
// GET /api/admin/applications
// The cross-job screening queue: candidates waiting for the platform (PLATFORM_REVIEW by default),
// with job, facility (incl. recruitment contact captured at registration), and the latest hire-request state.
// `id` stays the application id (detail and complete-placement routes); `candidateId` drives forward/reject.
// Query: status (a CandidateStatus or ALL; default PLATFORM_REVIEW), search, jobId, facilityId, page, limit
// ---------------------------------------------------------------------------
adminApplicationsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const { status, search, jobId, facilityId } = req.query;
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "20"), 10) || 20));

    const base: Prisma.JobCandidateWhereInput = { source: "APPLIED" };
    if (jobId) base.jobId = String(jobId);
    if (facilityId) base.facilityId = String(facilityId);
    if (search && String(search).trim()) {
      const q = String(search).trim();
      base.OR = [
        { candidateCode: { contains: q, mode: "insensitive" } },
        { doctor: { fullName: { contains: q, mode: "insensitive" } } },
        { doctor: { user: { email: { contains: q, mode: "insensitive" } } } },
        { doctor: { user: { mobileE164: { contains: q } } } },
        { job: { title: { contains: q, mode: "insensitive" } } },
        { facility: { name: { contains: q, mode: "insensitive" } } },
      ];
    }
    const where: Prisma.JobCandidateWhereInput = { ...base };
    const statusParam = String(status ?? "");
    if (CANDIDATE_STATUSES.includes(statusParam as CandidateStatus)) where.status = statusParam as CandidateStatus;
    else if (statusParam !== "ALL") where.status = "PLATFORM_REVIEW";

    const [candidates, total, grouped, totalAll] = await Promise.all([
      prisma.jobCandidate.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          anonymousSpecialty: { select: { nameEn: true } },
          application: { select: { id: true, submittedAt: true } },
          doctor: {
            select: {
              id: true,
              fullName: true,
              user: { select: { id: true, email: true, mobileE164: true, status: true } },
            },
          },
          job: { select: { id: true, referenceNumber: true, title: true, status: true } },
          facility: {
            select: {
              id: true,
              name: true,
              hospitalEmail: true,
              officerName: true,
              officerPhoneCountryCode: true,
              officerPhone: true,
              user: { select: { id: true, email: true, status: true } },
            },
          },
          hireRequestItems: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
              offerStatus: true,
              hireRequest: { select: { id: true, status: true, submittedAt: true } },
              identityRelease: { select: { id: true, status: true } },
            },
          },
        },
      }),
      prisma.jobCandidate.count({ where }),
      prisma.jobCandidate.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
      prisma.jobCandidate.count({ where: base }),
    ]);

    const counts: Record<string, number> = { ALL: totalAll };
    for (const s of CANDIDATE_STATUSES) counts[s] = 0;
    for (const g of grouped) counts[g.status] = g._count._all;

    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "JobCandidate",
      entityIds: candidates.map((c) => c.id),
      context: "GET /api/admin/applications",
    });

    res.json({
      status: "success",
      items: candidates.map((c) => {
        const item = c.hireRequestItems[0];
        const facility = c.facility;
        return {
          id: c.applicationId,
          candidateId: c.id,
          candidateCode: c.candidateCode,
          status: c.status,
          submittedAt: c.application?.submittedAt ?? c.createdAt,
          // What the facility sees once forwarded (anonymous profile)
          anonymous: {
            jobTitle: c.anonymousJobTitle,
            specialty: c.anonymousSpecialty.nameEn,
            yearsOfExperience: c.anonymousYearsOfExperience,
          },
          doctor: {
            id: c.doctor.id,
            accountId: c.doctor.user.id,
            fullName: c.doctor.fullName,
            email: c.doctor.user.email,
            mobileE164: c.doctor.user.mobileE164,
            accountStatus: c.doctor.user.status,
          },
          job: {
            id: c.job.id,
            ref: `JO${String(c.job.referenceNumber).padStart(10, "0")}`,
            title: c.job.title,
            status: c.job.status,
          },
          facility: {
            id: facility.id,
            accountId: facility.user.id,
            name: facility.name,
            accountStatus: facility.user.status,
            hospitalEmail: facility.hospitalEmail,
            // Recruitment officer as captured at registration; the officer email is the facility login email
            recruitmentContact: {
              name: facility.officerName,
              email: facility.user.email,
              phone: [facility.officerPhoneCountryCode, facility.officerPhone].filter(Boolean).join(" ") || null,
            },
          },
          hireRequest: item
            ? {
                itemId: item.id,
                itemStatus: item.status,
                requestId: item.hireRequest.id,
                requestStatus: item.hireRequest.status,
                requestedAt: item.hireRequest.submittedAt,
                identityReleaseStatus: item.identityRelease?.status ?? null,
                offerStatus: item.offerStatus ?? null,
              }
            : null,
        };
      }),
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), counts },
    });
  } catch (error) {
    console.error("Admin applications list error:", error);
    res.status(500).json({ status: "error", message: "Failed to load applications." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/applications/:id
// One application with its full hiring trail, status history (audit log), and the next valid admin action.
// ---------------------------------------------------------------------------
adminApplicationsRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(req.params.id))) {
      res.status(404).json({ status: "error", message: "Application not found.", code: "NOT_FOUND" });
      return;
    }
    const application = await prisma.application.findUnique({
      where: { id: String(req.params.id) },
      include: {
        anonymousSpecialty: { select: { nameEn: true } },
        doctor: { select: { id: true, fullName: true, rankId: true, rank: { select: { id: true, nameEn: true } }, healthcareType: { select: { nameEn: true } }, user: { select: { id: true, email: true, mobileE164: true, status: true } } } },
        job: {
          select: {
            id: true,
            referenceNumber: true,
            title: true,
            status: true,
            healthcareType: { select: { nameEn: true } },
            rank: { select: { id: true, nameEn: true } },
            facility: {
              select: {
                id: true,
                name: true,
                hospitalEmail: true,
                officerName: true,
                officerPhoneCountryCode: true,
                officerPhone: true,
                user: { select: { id: true, email: true, status: true } },
              },
            },
          },
        },
        // Additive (dashboard redesign): what the doctor submitted with this application, and private documents.
        submission: {
          include: {
            nationality: { select: { nameEn: true } },
            specialty: { select: { nameEn: true } },
            preferredCity: { select: { nameEn: true } },
            preferredEmploymentType: { select: { nameEn: true } },
            noticePeriod: { select: { nameEn: true } },
            referralSource: { select: { nameEn: true } },
            cv: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
            rank: { select: { id: true, nameEn: true } },
          },
        },
        documents: { include: { file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } } } },
        candidate: {
          select: {
            id: true,
            status: true,
            decisionNote: true,
            createdAt: true,
            forwardedAt: true,
            decidedAt: true,
            hireRequestItems: {
              orderBy: { createdAt: "desc" },
              include: {
                hireRequest: { select: { id: true, status: true, submittedAt: true, closedAt: true, facilityNote: true } },
                identityRelease: {
                  include: {
                    decidedBy: { select: { displayName: true, email: true } },
                    conversation: { select: { id: true, status: true, createdAt: true, _count: { select: { messages: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!application) {
      res.status(404).json({ status: "error", message: "Application not found.", code: "NOT_FOUND" });
      return;
    }
    const candidate = application.candidate;
    const items = candidate?.hireRequestItems ?? [];

    const relatedIds = [
      application.id,
      candidate?.id ?? "",
      ...items.flatMap((it) => [it.id, it.hireRequestId, it.identityRelease?.id ?? ""]),
    ].filter(Boolean);
    const history = await prisma.auditLog.findMany({
      where: { entityId: { in: relatedIds }, action: { not: "ADMIN_VIEWED_DOCTOR_IDENTITY" } },
      orderBy: { createdAt: "asc" },
      include: { actor: { select: { displayName: true, email: true, role: true } } },
    });

    const latest = items[0];
    const release = latest?.identityRelease;
    const canCompletePlacement =
      !!latest &&
      latest.status === "AGREED" &&
      release?.status === "APPROVED" &&
      latest.offerStatus === "ACCEPTED" &&
      !latest.closedAt;
    let nextAction = "No action available.";
    if (canCompletePlacement) nextAction = "The candidate accepted the hospital's offer. Record the hire.";
    else if (candidate?.status === "PLATFORM_REVIEW") nextAction = "Forward this applicant to the facility or reject it.";
    else if (candidate?.status === "FORWARDED") nextAction = "Waiting for the facility to request to hire this candidate.";
    else if (latest?.status === "HIRED") nextAction = "Placement completed.";
    else if (latest && !latest.closedAt && !release?.doctorIdentityVisible && !latest.offerStatus)
      nextAction = "The hospital is interested in this candidate. Decide what to share with each side.";
    else if (latest?.offerStatus === "PENDING" && !latest.closedAt)
      nextAction = "Waiting for the candidate to accept or decline the hospital's offer.";
    else if (latest?.offerStatus === "DECLINED" && !latest.closedAt)
      nextAction = "The candidate declined the offer. Record the outcome.";
    else if (latest && !latest.closedAt && release?.doctorIdentityVisible && !release?.hospitalIdentityVisible)
      nextAction = "Share the hospital's identity with the candidate so the hospital can make an offer.";
    else if (latest && !latest.closedAt && release?.doctorIdentityVisible)
      nextAction = "Both identities shared. Waiting for the hospital to make an offer.";

    // Previous / next application in the To-review queue (same order as the list: newest first).
    // Works from the current candidate's position even after it has left the queue (e.g. just forwarded).
    const reviewWhere: Prisma.JobCandidateWhereInput = { source: "APPLIED", status: "PLATFORM_REVIEW", applicationId: { not: null } };
    const pivot = candidate?.createdAt ?? application.submittedAt;
    const pivotId = candidate?.id ?? "00000000-0000-0000-0000-000000000000";
    const [olderInQueue, newerInQueue, reviewTotal] = await Promise.all([
      prisma.jobCandidate.findFirst({
        where: { ...reviewWhere, OR: [{ createdAt: { lt: pivot } }, { createdAt: pivot, id: { lt: pivotId } }] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { applicationId: true },
      }),
      prisma.jobCandidate.findFirst({
        where: { ...reviewWhere, OR: [{ createdAt: { gt: pivot } }, { createdAt: pivot, id: { gt: pivotId } }] },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { applicationId: true },
      }),
      prisma.jobCandidate.count({ where: reviewWhere }),
    ]);
    // At the end of the queue, wrap to the newest waiting application so "Open next" keeps working.
    let nextId = olderInQueue?.applicationId ?? null;
    if (!nextId) {
      const first = await prisma.jobCandidate.findFirst({
        where: { ...reviewWhere, applicationId: { not: application.id } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { applicationId: true },
      });
      nextId = first?.applicationId ?? null;
    }
    if (nextId === application.id) nextId = null;

    const sub = application.submission;
    const facility = application.job.facility;
    await recordAdminIdentityRead({
      actorId: adminUser.id,
      entityType: "Application",
      entityIds: [application.id],
      context: "GET /api/admin/applications/:id",
    });

    res.json({
      status: "success",
      application: {
        id: application.id,
        candidateId: candidate?.id ?? null,
        candidateCode: application.candidateCode,
        status: candidate?.status ?? application.status,
        decisionNote: candidate?.decisionNote ?? null,
        submittedAt: application.submittedAt,
        anonymous: {
          jobTitle: application.anonymousJobTitle,
          specialty: application.anonymousSpecialty.nameEn,
          yearsOfExperience: application.anonymousYearsOfExperience,
        },
        doctor: {
          id: application.doctor.id,
          accountId: application.doctor.user.id,
          fullName: application.doctor.fullName,
          email: application.doctor.user.email,
          mobileE164: application.doctor.user.mobileE164,
          accountStatus: application.doctor.user.status,
        },
        job: {
          id: application.job.id,
          ref: `JO${String(application.job.referenceNumber).padStart(10, "0")}`,
          title: application.job.title,
          status: application.job.status,
        },
        facility: {
          id: facility.id,
          accountId: facility.user.id,
          name: facility.name,
          accountStatus: facility.user.status,
          hospitalEmail: facility.hospitalEmail,
          recruitmentContact: {
            name: facility.officerName,
            email: facility.user.email,
            phone: [facility.officerPhoneCountryCode, facility.officerPhone].filter(Boolean).join(" ") || null,
          },
        },
        hireRequests: items.map((it) => ({
          itemId: it.id,
          itemStatus: it.status,
          itemClosedAt: it.closedAt,
          offerStatus: it.offerStatus,
          requestId: it.hireRequest.id,
          requestStatus: it.hireRequest.status,
          requestedAt: it.hireRequest.submittedAt,
          requestClosedAt: it.hireRequest.closedAt,
          facilityNote: it.hireRequest.facilityNote,
          identityRelease: it.identityRelease
            ? {
                id: it.identityRelease.id,
                status: it.identityRelease.status,
                decidedAt: it.identityRelease.decidedAt,
                decidedBy: it.identityRelease.decidedBy?.displayName ?? it.identityRelease.decidedBy?.email ?? null,
                decisionNote: it.identityRelease.decisionNote,
                revokedAt: it.identityRelease.revokedAt,
                conversation: it.identityRelease.conversation
                  ? {
                      id: it.identityRelease.conversation.id,
                      status: it.identityRelease.conversation.status,
                      createdAt: it.identityRelease.conversation.createdAt,
                      messageCount: it.identityRelease.conversation._count.messages,
                    }
                  : null,
              }
            : null,
        })),
        canCompletePlacement,
        nextAction,
        forwardedAt: candidate?.forwardedAt ?? null,
        decidedAt: candidate?.decidedAt ?? null,
        withdrawnAt: application.withdrawnAt,
        // Category, the level the job asks for, and the level the professional chose on the form (pending = not yet approved on the profile)
        classification: {
          category: application.job.healthcareType?.nameEn ?? application.doctor.healthcareType?.nameEn ?? null,
          jobLevel: application.job.rank?.nameEn ?? null,
          ...(() => { const v = candidateRankView(application.doctor, sub); return { professionalLevel: v.selected?.name ?? null, approvedLevel: v.approved?.name ?? null, levelPending: v.pending }; })(),
          levelMatch: rankMatch({ healthcareTypeId: null, rankId: application.job.rank?.id ?? null, rank: application.job.rank }, { healthcareTypeId: null, rankId: sub?.rankId ?? application.doctor.rankId, rank: sub?.rank ?? application.doctor.rank }),
        },
        submission: sub
          ? {
              firstName: sub.firstName,
              lastName: sub.lastName,
              email: sub.email,
              phone: [sub.phoneCountryCode, sub.phoneNumber].filter(Boolean).join(" ") || null,
              dateOfBirth: sub.dateOfBirth,
              gender: sub.gender,
              nationality: sub.nationality?.nameEn ?? null,
              currentLocation: sub.currentLocation,
              currentJobTitle: sub.currentJobTitle,
              specialty: sub.specialty?.nameEn ?? null,
              mainQualification: sub.mainQualification,
              qualificationDate: sub.qualificationDate,
              yearsOfExperience: sub.yearsOfExperience,
              preferredCity: sub.preferredCity?.nameEn ?? null,
              acceptableLocations: sub.acceptableLocations,
              preferredEmploymentType: sub.preferredEmploymentType?.nameEn ?? null,
              noticePeriod: sub.noticePeriod?.nameEn ?? null,
              expectedSalary: sub.expectedSalary != null ? sub.expectedSalary.toString() : null,
              expectedSalaryCurrency: sub.expectedSalaryCurrencyCode,
              openToPrivateSector: sub.openToPrivateSector,
              referralSource: sub.referralSource?.nameEn ?? null,
              additionalNotes: sub.additionalNotes,
              cv: sub.cv ? { ...sub.cv, downloadUrl: `/api/files/${sub.cv.id}/download` } : null,
            }
          : null,
        documents: application.documents.map((d) => ({ ...d.file, downloadUrl: `/api/files/${d.file.id}/download` })),
        // To-review queue neighbours: prevId = newer waiting application, nextId = older one (wraps to the newest).
        reviewQueue: { prevId: newerInQueue?.applicationId ?? null, nextId, total: reviewTotal },
        history: history.map((h) => {
          const meta = (h.metadata as Record<string, unknown> | null) ?? {};
          const note = meta.note ?? meta.decisionNote ?? meta.reason ?? null;
          return {
            id: h.id,
            action: h.action,
            entityType: h.entityType,
            actor: h.actor?.displayName ?? h.actor?.email ?? "System",
            actorRole: h.actor?.role ?? null,
            note: typeof note === "string" ? note : null,
            createdAt: h.createdAt,
          };
        }),
      },
    });
  } catch (error) {
    console.error("Admin application detail error:", error);
    res.status(500).json({ status: "error", message: "Failed to load application." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/applications/:id/complete-placement   body: { note?: string }
// Kept for older clients: resolves the application's latest hire request item and delegates to
// completePlacementForItem (same logic as POST /admin/hire-requests/items/:itemId/complete-placement).
// ---------------------------------------------------------------------------
adminApplicationsRouter.post("/:id/complete-placement", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const rawNote = req.body?.note;
    const note = typeof rawNote === "string" && rawNote.trim() ? rawNote.trim().slice(0, 1000) : null;

    const application = await prisma.application.findUnique({
      where: { id: String(req.params.id) },
      select: { candidate: { select: { hireRequestItems: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } } } } },
    });
    if (!application) {
      res.status(404).json({ status: "error", message: "Application not found.", code: "NOT_FOUND" });
      return;
    }
    const itemId = application.candidate?.hireRequestItems[0]?.id;
    if (!itemId) {
      res.status(409).json({ status: "error", code: "PLACEMENT_NOT_READY", message: PLACEMENT_NOT_READY_MESSAGE });
      return;
    }
    const result = await completePlacementForItem(itemId, adminUser.id, note);
    if (!result.ok) {
      res.status(result.httpStatus).json({ status: "error", code: result.code, message: result.message });
      return;
    }
    res.json({ status: "success", message: placementSuccessMessage(result.hireRequestCompleted), hireRequestCompleted: result.hireRequestCompleted });
  } catch (error) {
    console.error("Admin complete placement error:", error);
    res.status(500).json({ status: "error", message: "Failed to complete placement." });
  }
});
