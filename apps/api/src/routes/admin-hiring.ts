import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { requirePlatformAdmin } from "./admin-accounts";

// Hiring desk: everything the platform team must act on now, across all jobs, in the order of the hiring flow.
// Read-only; each item links to the page where the action is taken.
export const adminHiringRouter = Router();
adminHiringRouter.use(requirePlatformAdmin);

const TOP = 6;
const jobRef = (n: number) => `JO${String(n).padStart(10, "0")}`;
const ACTIVE_CANDIDATE = ["FORWARDED", "SELECTED", "HIRED"] as const;

adminHiringRouter.get("/desk", async (_req: Request, res: Response) => {
  try {
    const jobSelect = { id: true, title: true, referenceNumber: true, facility: { select: { name: true } } } as const;

    const [
      jobsToApproveCount, jobsToApprove,
      toReviewCount, toReview,
      moreAsked,
      emptyJobsCount, emptyJobs,
      decisionCount, decisions,
      completeCount, completes,
      consentCount,
    ] = await Promise.all([
      prisma.job.count({ where: { status: "PENDING_REVIEW" } }),
      prisma.job.findMany({ where: { status: "PENDING_REVIEW" }, orderBy: { submittedAt: "asc" }, take: TOP, select: { ...jobSelect, submittedAt: true } }),

      prisma.jobCandidate.count({ where: { status: "PLATFORM_REVIEW" } }),
      prisma.jobCandidate.findMany({
        where: { status: "PLATFORM_REVIEW" },
        orderBy: { createdAt: "asc" },
        take: TOP,
        select: { id: true, applicationId: true, createdAt: true, doctor: { select: { fullName: true } }, job: { select: jobSelect } },
      }),

      // A request counts until a candidate is sent to the hospital after it
      prisma.job.findMany({
        where: { status: "PUBLISHED", moreCandidatesRequestedAt: { not: null } },
        orderBy: { moreCandidatesRequestedAt: "asc" },
        select: { ...jobSelect, moreCandidatesRequestedAt: true, candidates: { where: { forwardedAt: { not: null } }, orderBy: { forwardedAt: "desc" }, take: 1, select: { forwardedAt: true } } },
      }),

      prisma.job.count({ where: { status: "PUBLISHED", candidates: { none: { status: { in: [...ACTIVE_CANDIDATE] } } } } }),
      prisma.job.findMany({
        where: { status: "PUBLISHED", candidates: { none: { status: { in: [...ACTIVE_CANDIDATE] } } } },
        orderBy: { publishedAt: "asc" },
        take: TOP,
        select: { ...jobSelect, publishedAt: true, _count: { select: { candidates: { where: { status: "PLATFORM_REVIEW" } } } } },
      }),

      prisma.hireRequest.count({ where: { items: { some: { identityRelease: { status: "PENDING", doctorConsentStatus: "GRANTED" } } } } }),
      prisma.hireRequest.findMany({
        where: { items: { some: { identityRelease: { status: "PENDING", doctorConsentStatus: "GRANTED" } } } },
        orderBy: { submittedAt: "asc" },
        take: TOP,
        select: { id: true, submittedAt: true, job: { select: jobSelect } },
      }),

      prisma.hireRequest.count({ where: { items: { some: { status: "AGREED", identityRelease: { status: "APPROVED", doctorConsentStatus: "GRANTED", conversation: { isNot: null } } } } } }),
      prisma.hireRequest.findMany({
        where: { items: { some: { status: "AGREED", identityRelease: { status: "APPROVED", doctorConsentStatus: "GRANTED", conversation: { isNot: null } } } } },
        orderBy: { submittedAt: "asc" },
        take: TOP,
        select: { id: true, submittedAt: true, job: { select: jobSelect } },
      }),

      prisma.hireRequest.count({ where: { items: { some: { identityRelease: { status: "PENDING", doctorConsentStatus: "PENDING" } } } } }),
    ]);

    const moreOpen = moreAsked.filter((j) => {
      const last = j.candidates[0]?.forwardedAt;
      return !last || (j.moreCandidatesRequestedAt && last < j.moreCandidatesRequestedAt);
    });

    const job = (j: { id: string; title: string; referenceNumber: number; facility: { name: string } }) => ({
      id: j.id,
      title: j.title,
      reference: jobRef(j.referenceNumber),
      hospital: j.facility.name,
    });

    res.json({
      status: "success",
      sections: {
        jobsToApprove: { count: jobsToApproveCount, items: jobsToApprove.map((j) => ({ ...job(j), since: j.submittedAt })) },
        applicationsToReview: {
          count: toReviewCount,
          items: toReview.map((c) => ({ id: c.applicationId, candidateId: c.id, doctor: c.doctor.fullName, job: job(c.job), since: c.createdAt })),
        },
        moreCandidates: { count: moreOpen.length, items: moreOpen.slice(0, TOP).map((j) => ({ ...job(j), since: j.moreCandidatesRequestedAt })) },
        jobsWithoutCandidates: {
          count: emptyJobsCount,
          items: emptyJobs.map((j) => ({ ...job(j), since: j.publishedAt, applicantsWaiting: j._count.candidates })),
        },
        releaseDecisions: { count: decisionCount, items: decisions.map((h) => ({ id: h.id, job: job(h.job), since: h.submittedAt })) },
        readyToComplete: { count: completeCount, items: completes.map((h) => ({ id: h.id, job: job(h.job), since: h.submittedAt })) },
      },
      waitingForDoctorConsent: consentCount,
    });
  } catch (error) {
    console.error("Hiring desk error:", error);
    res.status(500).json({ status: "error", message: "Failed to load the hiring desk." });
  }
});
