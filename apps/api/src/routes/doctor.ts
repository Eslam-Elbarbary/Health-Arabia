import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { hasPendingRankRequest, applicationGate, categoryCompatible, loadClassification, validateClassification } from "../lib/classification";
import { getAuthenticatedUser } from "./auth";
import { legacyCountryIdForIso, worldCountryOptions } from "../lib/world-countries";
import { doctorFacingStatus, generateCandidateCode, syncCandidateFromItem, withCandidateCodeRetry } from "../lib/candidates";
import type { CandidateSource, CandidateStatus, Prisma } from "../generated/prisma/client";
import { recruitmentFields } from "../lib/recruitment";
import { hospitalForDoctor, permissionsOf, sanitizeNotificationsFor } from "../lib/recruitment-privacy";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const doctorRouter = Router();

const CONFIDENTIAL_FACILITY = "Confidential Client Institution";

// Neutral wording: must not reveal that the platform recommended the professional.
class CandidacyChanged extends Error {}

const alreadyCandidateBody = {
  status: "error",
  code: "ALREADY_CANDIDATE",
  message: "You can't apply to this job right now.",
};

/** Status the professional sees for a candidacy; null = hidden. */
function candidateDisplayStatus(c: {
  status: CandidateStatus;
  source: CandidateSource;
  hireRequestItems: { closedAt: Date | null; offerStatus: string | null }[];
}) {
  // An employment offer is waiting for the professional's own answer.
  const offerPending = c.hireRequestItems.some((item) => !item.closedAt && item.offerStatus === "PENDING");
  return doctorFacingStatus(c, offerPending, c.hireRequestItems.length > 0);
}

// Middleware: Require DOCTOR role
export async function requireDoctor(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ status: "error", message: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    if (user.role !== "DOCTOR") {
      res.status(403).json({ status: "error", message: "Access restricted to medical professionals.", code: "FORBIDDEN" });
      return;
    }
    (req as any).doctorUser = user;
    next();
  } catch (error) {
    console.error("Doctor authorization guard error:", error);
    res.status(500).json({ status: "error", message: "Internal authentication error." });
  }
}

doctorRouter.use(requireDoctor);

// ---------------------------------------------------------------------------
// GET /api/doctor/dashboard
// Returns stats, active applications, recommended jobs, saved opportunities, notifications
// ---------------------------------------------------------------------------
doctorRouter.get("/dashboard", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
      include: {
        photo: { select: { id: true, originalName: true, storageKey: true } },
        primarySpecialty: true,
        candidacies: {
          include: {
            job: {
              include: {
                city: { select: { nameEn: true, nameAr: true } },
                country: { select: { nameEn: true, nameAr: true } },
              },
            },
            application: { select: { submittedAt: true } },
            hireRequestItems: {
              include: {
                identityRelease: {
                  include: {
                    conversation: { select: { id: true, status: true } },
                  },
                },
              },
              orderBy: { createdAt: "desc" },
            },
          },
          orderBy: { createdAt: "desc" },
        },
        savedJobs: {
          include: {
            job: {
              include: {
                facility: { select: { name: true } },
                city: { select: { nameEn: true } },
                country: { select: { nameEn: true } },
                employmentType: { select: { nameEn: true } },
                salaryCurrency: { select: { code: true, symbol: true } },
                salaryPeriod: { select: { nameEn: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    // Candidacies the professional may see, with the derived status (RECOMMENDED ones stay hidden until selected).
    const visibleCandidacies = doctorProfile.candidacies.flatMap((c) => {
      const displayStatus = candidateDisplayStatus(c);
      return displayStatus ? [{ c, displayStatus }] : [];
    });

    // Recommendations never cross categories (jobs without a category are legacy and stay eligible)
    const categoryWhere = doctorProfile.healthcareTypeId ? { OR: [{ healthcareTypeId: doctorProfile.healthcareTypeId }, { healthcareTypeId: null }] } : {};

    // Recommended Opportunities: active published jobs matching doctor's specialty or general top jobs
    const recommendedJobs = await prisma.job.findMany({
      where: {
        status: "PUBLISHED", facility: { user: { status: "APPROVED" } },
        ...categoryWhere,
        ...(doctorProfile.primarySpecialtyId ? { specialtyId: doctorProfile.primarySpecialtyId } : {}),
      },
      include: {
        facility: { select: { name: true } },
        city: { select: { nameEn: true } },
        country: { select: { nameEn: true } },
        employmentType: { select: { nameEn: true } },
        salaryCurrency: { select: { code: true, symbol: true } },
        salaryPeriod: { select: { nameEn: true } },
      },
      take: 4,
      orderBy: [{ isUrgent: "desc" }, { publishedAt: "desc" }],
    });

    // Fallback if no specific specialty match: take general published jobs
    const finalRecommended =
      recommendedJobs.length > 0
        ? recommendedJobs
        : await prisma.job.findMany({
            where: { status: "PUBLISHED", facility: { user: { status: "APPROVED" } }, ...categoryWhere },
            include: {
              facility: { select: { name: true } },
              city: { select: { nameEn: true } },
              country: { select: { nameEn: true } },
              employmentType: { select: { nameEn: true } },
              salaryCurrency: { select: { code: true, symbol: true } },
              salaryPeriod: { select: { nameEn: true } },
            },
            take: 4,
            orderBy: [{ isUrgent: "desc" }, { publishedAt: "desc" }],
          });

    // Fetch user notifications from database or generate relevant activity
    const dbNotifications = await prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    // Stored text is replaced by neutral text unless the hospital's identity is visible to this doctor now.
    const notifications = await sanitizeNotificationsFor({ id: user.id, role: "DOCTOR" }, dbNotifications);

    const isApproved = user.status === "APPROVED";

    const effectiveNotifications = !isApproved
      ? [
          {
            id: "review-notice-1",
            title: "Your Profile Is Under Review",
            body: "Your credentials and medical licenses are currently being verified by the platform administration team. Job applications and GCC credential matching will be unlocked once your account is approved.",
            createdAt: new Date().toISOString(),
            readAt: null,
            type: "ACCOUNT_STATUS",
          },
          ...notifications,
        ]
      : notifications;

    res.json({
      status: "success",
      doctor: {
        id: doctorProfile.id,
        fullName: doctorProfile.fullName,
        jobTitle: doctorProfile.jobTitle,
        yearsOfExperience: doctorProfile.yearsOfExperience,
        photoUrl: doctorProfile.photo ? `/api/files/${doctorProfile.photo.id}/download` : null,
      },
      accountStatus: user.status,
      canAccessJobFeatures: isApproved,
      // Legacy profiles have no level; they must add one (admin-approved) before applying
      rankRequestPending: await hasPendingRankRequest(doctorProfile.id),
      profileNeedsRank: isApproved && !!doctorProfile.healthcareTypeId && !doctorProfile.rankId && (await prisma.professionalRank.count({ where: { healthcareTypeId: doctorProfile.healthcareTypeId, isActive: true } })) > 0,
      stats: {
        savedJobs: isApproved ? doctorProfile.savedJobs.length : 0,
        applications: isApproved ? visibleCandidacies.length : 0,
      },
      applications: isApproved
        ? visibleCandidacies.map(({ c, displayStatus }) => ({
            id: c.applicationId ?? c.id,
            candidateId: c.id,
            applicationId: c.applicationId,
            candidateCode: c.candidateCode,
            jobId: c.jobId,
            jobTitle: c.job.title,
            facilityName: CONFIDENTIAL_FACILITY,
            location: c.job.hideCity ? c.job.country.nameEn : `${c.job.city.nameEn}, ${c.job.country.nameEn}`,
            appliedAt: c.application?.submittedAt ?? c.createdAt,
            displayStatus,
            // Kept for the current web client; carries the derived status, never the raw pipeline status.
            status: displayStatus,
          }))
        : [],
      recommendedOpportunities: isApproved
        ? finalRecommended.map((j) => ({
            id: j.id,
            ref: `JO${String(j.referenceNumber).padStart(10, "0")}`,
            title: j.title,
            facilityName: "Confidential Client Institution",
            description: j.description,
            location: j.hideCity ? j.country.nameEn : `${j.city.nameEn}, ${j.country.nameEn}`,
            salary:
              j.salaryMin && j.salaryMax
                ? `${j.salaryCurrency?.code ?? "SAR"} ${Number(j.salaryMin).toLocaleString()}–${Number(j.salaryMax).toLocaleString()}/${j.salaryPeriod?.nameEn ?? "mo"}`
                : "Competitive package",
            employmentType: j.employmentType.nameEn,
            isUrgent: j.isUrgent,
          }))
        : [],
      savedOpportunities: isApproved
        ? doctorProfile.savedJobs.map((sj) => ({
            id: sj.job.id,
            ref: `JO${String(sj.job.referenceNumber).padStart(10, "0")}`,
            title: sj.job.title,
            facilityName: "Confidential Client Institution",
            description: sj.job.description,
            location: `${sj.job.city.nameEn}, ${sj.job.country.nameEn}`,
            salary:
              sj.job.salaryMin && sj.job.salaryMax
                ? `${sj.job.salaryCurrency?.code ?? "SAR"} ${Number(sj.job.salaryMin).toLocaleString()}–${Number(sj.job.salaryMax).toLocaleString()}/${sj.job.salaryPeriod?.nameEn ?? "mo"}`
                : "Competitive package",
            employmentType: sj.job.employmentType.nameEn,
            isUrgent: sj.job.isUrgent,
          }))
        : [],
      // Hiring updates: profile shared by Health Arabia and employment offers to answer.
      offers: isApproved ? await loadDoctorOffers(doctorProfile.id) : [],
      notifications: effectiveNotifications,
    });
  } catch (error) {
    console.error("Doctor dashboard error:", error);
    res.status(500).json({ status: "error", message: "Failed to load doctor dashboard data." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/doctor/jobs/:id/application-form
// Returns job details, doctor profile prefill, reference options, and existing application status
// ---------------------------------------------------------------------------
doctorRouter.get("/jobs/:id/application-form", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const jobId = String(req.params.id);

    const [doctorProfile, job, noticePeriods, referralSources, employmentTypes, currencies, cities, countries] =
      await Promise.all([
        prisma.doctorProfile.findUnique({
          where: { userId: user.id },
          include: {
            user: { select: { email: true, mobileE164: true } },
            nationality: true,
            residenceCountry: true,
            primarySpecialty: true,
            healthcareType: { select: { id: true, nameEn: true, nameAr: true } },
            rank: { select: { id: true, nameEn: true, nameAr: true } },
            cv: { select: { id: true, originalName: true, sizeBytes: true } },
          },
        }),
        prisma.job.findFirst({
          where: { id: jobId, status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
          include: {
            specialty: true,
            healthcareType: { select: { nameEn: true } },
            rank: { select: { nameEn: true } },
            city: true,
            country: true,
            employmentType: true,
            salaryCurrency: true,
            salaryPeriod: true,
          },
        }),
        prisma.noticePeriodOption.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
        prisma.referralSourceOption.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
        prisma.employmentTypeOption.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
        prisma.currency.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
        prisma.city.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
        prisma.country.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
      ]);

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }
    if (!job) {
      res.status(404).json({ status: "error", message: "Job opportunity not found or not published." });
      return;
    }

    const candidacy = await prisma.jobCandidate.findUnique({
      where: { jobId_doctorId: { jobId: job.id, doctorId: doctorProfile.id } },
      include: {
        application: { select: { id: true, submittedAt: true } },
        hireRequestItems: { select: { closedAt: true, offerStatus: true } },
      },
    });
    // A hidden RECOMMENDED candidacy (null status) is treated as "not applied" so it is not revealed.
    const candidacyStatus = candidacy ? candidateDisplayStatus(candidacy) : null;
    const existingApplication =
      candidacy && candidacyStatus
        ? {
            id: candidacy.application?.id ?? candidacy.id,
            candidateCode: candidacy.candidateCode,
            status: candidacyStatus,
            submittedAt: candidacy.application?.submittedAt ?? candidacy.createdAt,
          }
        : null;

    const nameParts = (doctorProfile.fullName || "").trim().split(/\s+/);
    const firstName = nameParts[0] || "";
    const lastName = nameParts.slice(1).join(" ") || "";

    res.json({
      status: "success",
      accountStatus: user.status,
      isApproved: user.status === "APPROVED",
      alreadyApplied: Boolean(existingApplication),
      existingApplication,
      job: {
        id: job.id,
        ref: `JO${String(job.referenceNumber).padStart(10, "0")}`,
        title: job.title,
        specialty: job.specialty.nameEn,
        category: job.healthcareType?.nameEn ?? null,
        level: job.rank?.nameEn ?? null,
        location: `${job.city.nameEn}, ${job.country.nameEn}`,
        employmentType: job.employmentType.nameEn,
        salary:
          job.salaryMin && job.salaryMax
            ? `${job.salaryCurrency?.code ?? "SAR"} ${Number(job.salaryMin).toLocaleString()}–${Number(job.salaryMax).toLocaleString()}/${job.salaryPeriod?.nameEn ?? "mo"}`
            : "Competitive package",
        isUrgent: job.isUrgent,
      },
      // Classification gate shown up front (same rule the apply endpoint enforces)
      eligibility: await applicationGate(job, doctorProfile),
      rankRequestPending: await hasPendingRankRequest(doctorProfile.id),
      prefill: {
        firstName,
        lastName,
        email: doctorProfile.user.email,
        phone: doctorProfile.user.mobileE164,
        dateOfBirth: doctorProfile.dateOfBirth,
        gender: doctorProfile.gender,
        nationalityId: doctorProfile.nationalityId,
        currentLocation: doctorProfile.residenceCountry?.nameEn || "",
        currentJobTitle: doctorProfile.currentPosition || doctorProfile.jobTitle || "",
        specialtyId: doctorProfile.primarySpecialtyId,
        // Category is the professional's own (read-only); the level is prefilled from the approved profile
        category: doctorProfile.healthcareType ? { id: doctorProfile.healthcareType.id, name: doctorProfile.healthcareType.nameEn } : null,
        rankId: doctorProfile.rankId,
        rank: doctorProfile.rank ? { id: doctorProfile.rank.id, name: doctorProfile.rank.nameEn } : null,
        yearsOfExperience: doctorProfile.yearsOfExperience || 0,
        cv: doctorProfile.cv
          ? {
              id: doctorProfile.cv.id,
              originalName: doctorProfile.cv.originalName,
              sizeBytes: doctorProfile.cv.sizeBytes,
              url: `/api/files/${doctorProfile.cv.id}/download`,
            }
          : null,
      },
      options: {
        // Admin-managed levels of the professional's own category (API driven)
        ranks: doctorProfile.healthcareTypeId ? (await loadClassification()).find((c) => c.id === doctorProfile.healthcareTypeId)?.ranks.map((r) => ({ id: r.id, name: r.nameEn, nameAr: r.nameAr, description: r.descriptionEn })) ?? [] : [],
        noticePeriods: noticePeriods.map((n) => ({ id: n.id, code: n.code, name: n.nameEn })),
        referralSources: referralSources.map((r) => ({ id: r.id, code: r.code, name: r.nameEn })),
        employmentTypes: employmentTypes.map((e) => ({ id: e.id, code: e.code, name: e.nameEn })),
        currencies: currencies.map((c) => ({ code: c.code, name: c.nameEn, symbol: c.symbol })),
        cities: cities.map((c) => ({ id: c.id, countryId: c.countryId, name: c.nameEn })),
        countries: countries.map((c) => ({ id: c.id, code: c.isoCode, name: c.nameEn, isGcc: c.isGcc })),
      },
    });
  } catch (error) {
    console.error("Doctor application form load error:", error);
    res.status(500).json({ status: "error", message: "Failed to load application form." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/doctor/jobs/:id/apply
// Strictly requires DOCTOR role and APPROVED account status.
// Creates Application and ApplicationSubmission securely.
// ---------------------------------------------------------------------------
doctorRouter.post("/jobs/:id/apply", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Doctor account must be approved by the platform before applying to jobs.",
      });
      return;
    }

    const jobId = String(req.params.id);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
      include: { primarySpecialty: true, user: true, rank: { select: { nameEn: true } } },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const job = await prisma.job.findFirst({
      where: { id: jobId, status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
    });

    if (!job) {
      res.status(404).json({ status: "error", message: "Job opportunity not found or not currently active." });
      return;
    }

    // Professional classification. The category must match the job; the level always comes from the VERIFIED profile
    // (the request body is never read for it), so an application cannot be used to bypass profile approval.
    const gate = await applicationGate(job, doctorProfile);
    if (gate) {
      res.status(409).json({ status: "error", code: gate.code, message: gate.message });
      return;
    }

    // Check existing application to prevent duplicate applications
    const existing = await prisma.application.findUnique({
      where: {
        jobId_doctorId: {
          jobId: job.id,
          doctorId: doctorProfile.id,
        },
      },
    });

    if (existing) {
      res.status(409).json({
        status: "error",
        code: "ALREADY_APPLIED",
        message: "You have already submitted an application for this opportunity.",
        candidateCode: existing.candidateCode,
      });
      return;
    }

    // The platform may already have put this professional forward for the job. A hidden recommendation
    // (no application yet) is followed by this application: the candidacy keeps its status and code, gets
    // linked to the new Application and becomes APPLIED, so the hospital sees no change.
    // Privacy rule: if an Admin had rejected that recommendation (NOT_SELECTED, never in a hire request),
    // the application starts fresh in PLATFORM_REVIEW with a new code and snapshot, so neither the
    // professional nor the hospital can tell an earlier nomination existed. The old values stay in the audit log.
    // Any other existing candidacy is a 409.
    const existingCandidate = await prisma.jobCandidate.findUnique({
      where: { jobId_doctorId: { jobId: job.id, doctorId: doctorProfile.id } },
      select: {
        id: true, source: true, applicationId: true, candidateCode: true, status: true,
        decidedAt: true, decidedById: true, decisionNote: true, recommendedById: true, forwardedAt: true,
        _count: { select: { hireRequestItems: true } },
      },
    });
    const followed = existingCandidate && existingCandidate.source === "RECOMMENDED" && !existingCandidate.applicationId ? existingCandidate : null;
    const reopensRejected = !!followed && followed.status === "NOT_SELECTED" && followed._count.hireRequestItems === 0;
    if (existingCandidate && !followed) {
      res.status(409).json(alreadyCandidateBody);
      return;
    }

    const body = req.body || {};
    const firstName = body.firstName ? String(body.firstName).trim() : doctorProfile.fullName.split(" ")[0] || "Doctor";
    const lastName = body.lastName !== undefined ? String(body.lastName).trim() : doctorProfile.fullName.split(" ").slice(1).join(" ") || null;
    const email = body.email ? String(body.email).trim() : doctorProfile.user.email;
    const phoneCountryCode = body.phoneCountryCode ? String(body.phoneCountryCode).trim() : null;
    const phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : doctorProfile.user.mobileE164;
    const dateOfBirth = body.dateOfBirth ? new Date(body.dateOfBirth) : doctorProfile.dateOfBirth;
    const gender = body.gender || doctorProfile.gender;
    const nationalityId = body.nationalityId || doctorProfile.nationalityId;
    const currentLocation = body.currentLocation ? String(body.currentLocation).trim() : null;
    const currentJobTitle = body.currentJobTitle ? String(body.currentJobTitle).trim() : doctorProfile.jobTitle || "Medical Specialist";
    const specialtyId = body.specialtyId || doctorProfile.primarySpecialtyId || job.specialtyId;
    const mainQualification = body.mainQualification ? String(body.mainQualification).trim() : null;
    const qualificationDate = body.qualificationDate ? new Date(body.qualificationDate) : null;
    const yearsOfExperience = body.yearsOfExperience !== undefined ? Number(body.yearsOfExperience) : doctorProfile.yearsOfExperience || 0;
    const preferredCityId = body.preferredCityId || null;
    const acceptableLocations = Array.isArray(body.acceptableLocations) ? body.acceptableLocations.map(String) : [];
    const preferredEmploymentTypeId = body.preferredEmploymentTypeId || job.employmentTypeId;
    const noticePeriodId = body.noticePeriodId || null;
    const expectedSalary = body.expectedSalary ? Number(body.expectedSalary) : null;
    const expectedSalaryCurrencyCode = body.expectedSalaryCurrencyCode || job.salaryCurrencyCode || "SAR";
    const openToPrivateSector = body.openToPrivateSector !== undefined ? Boolean(body.openToPrivateSector) : true;
    const referralSourceId = body.referralSourceId || null;
    const additionalNotes = body.additionalNotes ? String(body.additionalNotes).trim() : null;
    const cvId = body.cvId || doctorProfile.cvId || null;
    const documentIds = Array.isArray(body.documentIds) ? body.documentIds.map(String) : [];

    // Professional level chosen on the form (default: the approved profile level). Required when the category has levels,
    // must belong to the professional's category. A level different from the approved one is NOT applied to the profile:
    // it goes through the existing profile approval (a rank-only change request) and stays a claim until approved.
    let selectedRankId: string | null = typeof body.rankId === "string" && body.rankId ? body.rankId : doctorProfile.rankId;
    if (doctorProfile.healthcareTypeId) {
      const rankError = await validateClassification(
        { healthcareTypeId: doctorProfile.healthcareTypeId, rankId: selectedRankId },
        { healthcareTypeId: doctorProfile.healthcareTypeId, rankId: doctorProfile.rankId },
      );
      if (rankError) {
        res.status(400).json({ status: "error", code: rankError.code, field: "rankId", message: rankError.message });
        return;
      }
    } else {
      selectedRankId = null;
    }
    const rankChanged = !!selectedRankId && selectedRankId !== doctorProfile.rankId;
    const selectedRankName = rankChanged ? (await prisma.professionalRank.findUnique({ where: { id: selectedRankId! }, select: { nameEn: true } }))?.nameEn ?? "—" : null;

    let application;
    try {
      application = await withCandidateCodeRetry(() => prisma.$transaction(async (tx) => {
        // Same code format for every source (see generateCandidateCode); a followed recommendation keeps its code.
        const candidateCode = followed && !reopensRejected ? followed.candidateCode : generateCandidateCode();
        const app = await tx.application.create({
          data: {
            jobId: job.id,
            doctorId: doctorProfile.id,
            candidateCode,
            status: "SUBMITTED",
            anonymousJobTitle: currentJobTitle,
            anonymousSpecialtyId: specialtyId,
            anonymousYearsOfExperience: yearsOfExperience,
          },
        });

        if (followed && reopensRejected) {
          // Same row (no duplicate candidacy), reset to the normal review flow. Only a still-rejected,
          // never-selected recommendation is reopened; anything that changed meanwhile is a 409.
          const reopened = await tx.jobCandidate.updateMany({
            where: { id: followed.id, source: "RECOMMENDED", applicationId: null, status: "NOT_SELECTED", hireRequestItems: { none: {} } },
            data: {
              applicationId: app.id,
              source: "APPLIED",
              status: "PLATFORM_REVIEW",
              candidateCode: app.candidateCode,
              anonymousJobTitle: app.anonymousJobTitle,
              anonymousSpecialtyId: app.anonymousSpecialtyId,
              anonymousYearsOfExperience: app.anonymousYearsOfExperience,
              forwardedAt: null,
              forwardedById: null,
              decidedAt: null,
              decidedById: null,
              decisionNote: null,
              closedAt: null,
            },
          });
          if (reopened.count === 0) throw new CandidacyChanged();
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION",
              entityType: "JobCandidate",
              entityId: followed.id,
              metadata: {
                jobId: job.id,
                applicationId: app.id,
                previous: {
                  status: followed.status,
                  candidateCode: followed.candidateCode,
                  recommendedById: followed.recommendedById,
                  forwardedAt: followed.forwardedAt?.toISOString() ?? null,
                  decidedAt: followed.decidedAt?.toISOString() ?? null,
                  decidedById: followed.decidedById,
                  decisionNote: followed.decisionNote,
                },
                note: "An Admin had rejected this recommendation; the professional's own application starts a fresh platform review.",
              },
            },
          });
        } else if (followed) {
          const linked = await tx.jobCandidate.updateMany({
            where: { id: followed.id, source: "RECOMMENDED", applicationId: null },
            data: { applicationId: app.id, source: "APPLIED" },
          });
          if (linked.count === 0) throw new CandidacyChanged();
          await tx.auditLog.create({
            data: {
              actorId: user.id,
              action: "RECOMMENDATION_FOLLOWED_BY_APPLICATION",
              entityType: "JobCandidate",
              entityId: followed.id,
              metadata: { jobId: job.id, applicationId: app.id, candidateStatus: followed.status, note: "The recommended professional applied to the job themselves." },
            },
          });
        } else {
          await tx.jobCandidate.create({
            data: {
              jobId: job.id,
              facilityId: job.facilityId,
              doctorId: doctorProfile.id,
              source: "APPLIED",
              status: "PLATFORM_REVIEW",
              applicationId: app.id,
              candidateCode: app.candidateCode,
              anonymousJobTitle: app.anonymousJobTitle,
              anonymousSpecialtyId: app.anonymousSpecialtyId,
              anonymousYearsOfExperience: app.anonymousYearsOfExperience,
            },
          });
        }

        await tx.applicationSubmission.create({
          data: {
            applicationId: app.id,
            firstName,
            lastName,
            email,
            phoneCountryCode,
            phoneNumber,
            dateOfBirth,
            gender,
            nationalityId,
            currentLocation,
            currentJobTitle,
            specialtyId,
            mainQualification,
            qualificationDate,
            yearsOfExperience,
            preferredCityId,
            acceptableLocations,
            preferredEmploymentTypeId,
            noticePeriodId,
            expectedSalary,
            expectedSalaryCurrencyCode,
            openToPrivateSector,
            referralSourceId,
            additionalNotes,
            cvId,
            rankId: selectedRankId,
            termsAcceptedAt: new Date(),
          },
        });

        if (rankChanged) {
          // Reuse the existing approval path: add to the pending profile change request, or open a rank-only one
          const pending = await tx.doctorProfileChangeRequest.findFirst({ where: { doctorId: doctorProfile.id, status: "PENDING" }, orderBy: { createdAt: "desc" } });
          if (pending) {
            await tx.doctorProfileChangeRequest.update({ where: { id: pending.id }, data: { proposedValues: { ...(pending.proposedValues as object), rankId: selectedRankId, rankName: selectedRankName } } });
          } else {
            await tx.doctorProfileChangeRequest.create({
              data: {
                doctorId: doctorProfile.id,
                status: "PENDING",
                currentValues: { rankId: doctorProfile.rankId, rankName: doctorProfile.rank?.nameEn ?? "—" },
                proposedValues: { rankId: selectedRankId, rankName: selectedRankName, requestedFrom: "APPLICATION" },
              },
            });
          }
        }

        if (documentIds.length > 0) {
          await Promise.all(
            documentIds.map((fileId: string) =>
              tx.applicationDocument.create({
                data: {
                  applicationId: app.id,
                  fileId,
                },
              })
            )
          );
        }

        await tx.notification.create({
          data: {
            userId: user.id,
            type: "APPLICATION_UPDATE",
            data: {
              title: `Application Submitted: ${job.title}`,
              body: `Your application has been anonymously submitted with candidate code ${candidateCode}.`,
              applicationId: app.id,
              jobId: job.id,
            },
          },
        });

        const admins = await tx.user.findMany({
          where: { role: "PLATFORM_ADMIN", status: "APPROVED" },
          select: { id: true },
        });
        if (admins.length > 0) {
          await tx.notification.createMany({
            data: admins.map((admin) => ({
              userId: admin.id,
              type: "APPLICATION_UPDATE" as const,
              data: {
                title: `New application: ${job.title}`,
                body: reopensRejected
                  ? `Candidate ${app.candidateCode} applied and is waiting for platform review (an earlier recommendation for this job was rejected; see the audit log).`
                  : followed
                  ? `Candidate ${app.candidateCode}, already recommended for this job, applied to it as well.`
                  : `Candidate ${app.candidateCode} applied and is waiting for platform review.`,
                applicationId: app.id,
                jobId: job.id,
              },
            })),
          });
        }

        return app;
      }));
    } catch (err) {
      if (err instanceof CandidacyChanged) {
        res.status(409).json(alreadyCandidateBody);
        return;
      }
      if ((err as { code?: string })?.code !== "P2002") throw err;
      // Lost a race with a concurrent apply or recommendation for the same job.
      const raced = await prisma.application.findUnique({
        where: { jobId_doctorId: { jobId: job.id, doctorId: doctorProfile.id } },
        select: { candidateCode: true },
      });
      if (raced) {
        res.status(409).json({
          status: "error",
          code: "ALREADY_APPLIED",
          message: "You have already submitted an application for this opportunity.",
          candidateCode: raced.candidateCode,
        });
        return;
      }
      const racedCandidate = await prisma.jobCandidate.findUnique({
        where: { jobId_doctorId: { jobId: job.id, doctorId: doctorProfile.id } },
        select: { id: true },
      });
      if (!racedCandidate) throw err;
      res.status(409).json(alreadyCandidateBody);
      return;
    }

    res.status(201).json({
      status: "success",
      message: "Application submitted successfully. Candidate profile sent anonymously to facility.",
      applicationId: application.id,
      candidateCode: application.candidateCode,
      submittedAt: application.submittedAt,
      // A level different from the approved profile level waits for the platform (existing profile approval)
      rankChangePending: rankChanged,
    });
  } catch (error) {
    console.error("Doctor job application error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit job application." });
  }
});

// ---------------------------------------------------------------------------
// Employment offers. Identity disclosure is decided by Health Arabia (no consent step for the professional).
// A hospital may then make an employment offer; only the professional answers it, here, from their account.
//   GET  /api/doctor/offers
//   POST /api/doctor/offers/:itemId/accept    body: { note?: string }
//   POST /api/doctor/offers/:itemId/decline   body: { note?: string }
// ---------------------------------------------------------------------------
const OFFER_ITEM_INCLUDE = {
  identityRelease: {
    select: {
      status: true,
      doctorIdentityVisible: true,
      hospitalIdentityVisible: true,
      communicationEnabled: true,
      conversation: { select: { id: true, status: true } },
    },
  },
  jobCandidate: {
    select: {
      id: true,
      status: true,
      candidateCode: true,
      doctorId: true,
      job: {
        select: {
          id: true,
          title: true,
          status: true,
          referenceNumber: true,
          hideCity: true,
          city: { select: { nameEn: true } },
          country: { select: { nameEn: true } },
          facility: { select: { name: true, userId: true, type: true, logoId: true } },
        },
      },
    },
  },
} as const;

type OfferItem = Prisma.HireRequestItemGetPayload<{ include: typeof OFFER_ITEM_INCLUDE }>;

/**
 * What the professional sees about one case. The hospital's identity only with the hospital-identity
 * permission (Recruitment V2); never recruitment-officer contacts; never the candidate source.
 */
function offerView(item: OfferItem) {
  const job = item.jobCandidate.job;
  const perms = permissionsOf(item.identityRelease);
  const hospital = hospitalForDoctor(job.facility, perms.hospitalIdentityVisible);
  const chatVisible = perms.doctorIdentityVisible && perms.hospitalIdentityVisible;
  return {
    hireRequestItemId: item.id,
    candidateCode: item.jobCandidate.candidateCode,
    jobId: job.id,
    jobRef: `JO${String(job.referenceNumber).padStart(10, "0")}`,
    jobTitle: job.title,
    facilityName: hospital.name,
    hospital,
    location: job.hideCity && !perms.hospitalIdentityVisible ? job.country.nameEn : `${job.city.nameEn}, ${job.country.nameEn}`,
    profileShared: perms.doctorIdentityVisible,
    offerStatus: item.offerStatus,
    offeredAt: item.offeredAt,
    // Offer text may identify the hospital: only while its identity is visible right now.
    offerNote: perms.hospitalIdentityVisible ? item.offerNote : null,
    respondedAt: item.offerRespondedAt,
    responseNote: item.offerResponseNote,
    canRespond: item.offerStatus === "PENDING" && item.closedAt === null,
    outcome: item.status === "HIRED" ? "HIRED" : item.closedAt ? "CLOSED" : "OPEN",
    conversationId: chatVisible ? item.identityRelease?.conversation?.id ?? null : null,
    conversationStatus: chatVisible ? item.identityRelease?.conversation?.status ?? null : null,
    recruitment: recruitmentFields({ status: item.jobCandidate.status, jobStatus: job.status }, item, "DOCTOR"),
  };
}

/** Items the professional should see: their profile was shared, or an offer exists. */
async function loadDoctorOffers(doctorProfileId: string) {
  const items = await prisma.hireRequestItem.findMany({
    where: {
      jobCandidate: { doctorId: doctorProfileId },
      OR: [
        { offerStatus: { not: null } },
        { identityRelease: { is: { hospitalIdentityVisible: true } } },
        { identityRelease: { is: { doctorIdentityVisible: true } } },
      ],
    },
    include: OFFER_ITEM_INCLUDE,
    orderBy: { updatedAt: "desc" },
  });
  return items.map(offerView);
}

doctorRouter.get("/offers", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const profile = await prisma.doctorProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (!profile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }
    res.json({ status: "success", offers: await loadDoctorOffers(profile.id) });
  } catch (error) {
    console.error("Doctor offers error:", error);
    res.status(500).json({ status: "error", message: "Failed to load offers." });
  }
});

async function answerOffer(req: Request, res: Response, answer: "ACCEPTED" | "DECLINED") {
  try {
    const user = (req as any).doctorUser;
    if (user.status !== "APPROVED") {
      res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your account must be approved first." });
      return;
    }
    const itemId = String(req.params.itemId);
    const profile = await prisma.doctorProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
    const item = UUID_RE.test(itemId) && profile
      ? await prisma.hireRequestItem.findFirst({
          where: { id: itemId, jobCandidate: { doctorId: profile.id } },
          include: OFFER_ITEM_INCLUDE,
        })
      : null;
    if (!item) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Offer not found." });
      return;
    }
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) : "";
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.hireRequestItem.updateMany({
        where: { id: item.id, offerStatus: "PENDING", closedAt: null },
        data: { offerStatus: answer, offerRespondedAt: now, offerResponseNote: note || null },
      });
      if (claimed.count === 0) return false;
      const job = item.jobCandidate.job;
      const word = answer === "ACCEPTED" ? "accepted" : "declined";
      const admins = await tx.user.findMany({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, select: { id: true } });
      await tx.notification.createMany({
        data: [
          {
            userId: job.facility.userId,
            type: "EMPLOYMENT_OFFER" as const,
            data: {
              title: `Offer ${word}: ${job.title}`,
              body: `Candidate ${item.jobCandidate.candidateCode} ${word} your employment offer.`,
              hireRequestItemId: item.id,
              candidateId: item.jobCandidate.id,
              safe: true,
            },
          },
          ...admins.map((a) => ({
            userId: a.id,
            type: "HIRE_REQUEST_UPDATE" as const,
            data: {
              title: `Offer ${word}: ${job.title}`,
              body: answer === "ACCEPTED"
                ? `Candidate ${item.jobCandidate.candidateCode} accepted the offer from ${job.facility.name}. Record the hire.`
                : `Candidate ${item.jobCandidate.candidateCode} declined the offer from ${job.facility.name}. Record the outcome.`,
              hireRequestItemId: item.id,
            },
          })),
        ],
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: answer === "ACCEPTED" ? "EMPLOYMENT_OFFER_ACCEPTED" : "EMPLOYMENT_OFFER_DECLINED",
          entityType: "HireRequestItem",
          entityId: item.id,
          metadata: { candidateId: item.jobCandidate.id, note: note || null },
        },
      });
      return true;
    });
    if (!updated) {
      res.status(409).json({ status: "error", code: "OFFER_NOT_PENDING", message: "This offer is no longer waiting for your answer." });
      return;
    }
    const fresh = await prisma.hireRequestItem.findUniqueOrThrow({ where: { id: item.id }, include: OFFER_ITEM_INCLUDE });
    res.json({
      status: "success",
      message: answer === "ACCEPTED" ? "You accepted the offer. Health Arabia will complete your placement." : "You declined the offer.",
      offer: offerView(fresh),
    });
  } catch (error) {
    console.error("Doctor answer offer error:", error);
    res.status(500).json({ status: "error", message: "Failed to save your answer." });
  }
}

doctorRouter.post("/offers/:itemId/accept", (req, res) => answerOffer(req, res, "ACCEPTED"));

// ---------------------------------------------------------------------------
// GET /api/doctor/opportunities
// "My Opportunities": every job the professional may see (applications, and database matches once the
// hospital selected them), with the four-stage state, offer and the hospital only when disclosed.
// Never reveals the source, internal notes or who decided.
// ---------------------------------------------------------------------------
doctorRouter.get("/opportunities", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const profile = await prisma.doctorProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
    if (!profile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }
    if (user.status !== "APPROVED") {
      res.json({ status: "success", opportunities: [] });
      return;
    }
    const candidacies = await prisma.jobCandidate.findMany({
      where: { doctorId: profile.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        source: true,
        candidateCode: true,
        createdAt: true,
        closedAt: true,
        application: { select: { submittedAt: true } },
        job: {
          select: {
            id: true,
            title: true,
            status: true,
            referenceNumber: true,
            hideCity: true,
            city: { select: { nameEn: true } },
            country: { select: { nameEn: true } },
            specialty: { select: { nameEn: true } },
            healthcareType: { select: { nameEn: true } },
            rank: { select: { nameEn: true } },
            employmentType: { select: { nameEn: true } },
            facility: { select: { name: true, userId: true, type: true, logoId: true } },
          },
        },
        hireRequestItems: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            closedAt: true,
            offerStatus: true,
            offeredAt: true,
            offerNote: true,
            offerRespondedAt: true,
            offerResponseNote: true,
            identityRelease: {
              select: {
                status: true,
                doctorIdentityVisible: true,
                hospitalIdentityVisible: true,
                communicationEnabled: true,
                conversation: { select: { id: true, status: true } },
              },
            },
          },
        },
      },
    });
    const opportunities = candidacies.flatMap((c) => {
      // Same visibility rule as the dashboard: a database match stays hidden until the hospital selects it.
      const visible = candidateDisplayStatus({ status: c.status, source: c.source, hireRequestItems: c.hireRequestItems });
      if (!visible) return [];
      const item = c.hireRequestItems[0] ?? null;
      const perms = permissionsOf(item?.identityRelease);
      const hospital = hospitalForDoctor(c.job.facility, !!item && perms.hospitalIdentityVisible);
      const chatVisible = perms.doctorIdentityVisible && perms.hospitalIdentityVisible;
      const rec = recruitmentFields({ status: c.status, jobStatus: c.job.status }, item, "DOCTOR");
      return [{
        candidateId: c.id,
        candidateCode: c.candidateCode,
        hireRequestItemId: item?.id ?? null,
        job: {
          id: c.job.id,
          ref: `JO${String(c.job.referenceNumber).padStart(10, "0")}`,
          title: c.job.title,
          specialty: c.job.specialty?.nameEn ?? null,
          category: c.job.healthcareType?.nameEn ?? null,
          level: c.job.rank?.nameEn ?? null,
          employmentType: c.job.employmentType?.nameEn ?? null,
          location: c.job.hideCity && !hospital.identityVisible ? c.job.country.nameEn : `${c.job.city.nameEn}, ${c.job.country.nameEn}`,
        },
        hospital,
        since: c.application?.submittedAt ?? c.createdAt,
        // Simple doctor-facing status (never who decided or how the candidacy started).
        displayStatus: visible,
        completedAt: rec.stage === "COMPLETED" ? c.closedAt : null,
        offer: item && item.offerStatus
          ? {
              status: item.offerStatus,
              offeredAt: item.offeredAt,
              // Offer text may identify the hospital: only while its identity is visible to the doctor right now.
              note: perms.hospitalIdentityVisible ? item.offerNote : null,
              respondedAt: item.offerRespondedAt,
              responseNote: item.offerResponseNote,
              canRespond: item.offerStatus === "PENDING" && item.closedAt === null,
            }
          : null,
        conversationId: chatVisible ? item?.identityRelease?.conversation?.id ?? null : null,
        ...rec,
      }];
    });
    res.json({ status: "success", opportunities });
  } catch (error) {
    console.error("Doctor opportunities error:", error);
    res.status(500).json({ status: "error", message: "Failed to load your opportunities." });
  }
});
doctorRouter.post("/offers/:itemId/decline", (req, res) => answerOffer(req, res, "DECLINED"));

// The old consent step is gone: identity disclosure is Health Arabia's decision.
const consentRemoved = (_req: Request, res: Response) => {
  res.status(410).json({
    status: "error",
    code: "CONSENT_STEP_REMOVED",
    message: "Health Arabia decides when your profile is shared with a hospital. You answer employment offers from your dashboard.",
  });
};
doctorRouter.get("/consent-requests", consentRemoved);
doctorRouter.post("/consent/:id/grant", consentRemoved);
doctorRouter.post("/consent/:id/decline", consentRemoved);
doctorRouter.post("/consent/:id/revoke", consentRemoved);

// ---------------------------------------------------------------------------
// POST /api/doctor/jobs/:id/save
// Strictly requires DOCTOR role and APPROVED account status.
// ---------------------------------------------------------------------------
doctorRouter.post("/jobs/:id/save", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Doctor account must be approved by the platform before saving jobs.",
      });
      return;
    }

    const jobId = String(req.params.id);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const job = await prisma.job.findFirst({
      where: { id: jobId, status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
    });

    if (!job) {
      res.status(404).json({ status: "error", message: "Job opportunity not found." });
      return;
    }

    await prisma.savedJob.upsert({
      where: {
        doctorId_jobId: {
          doctorId: doctorProfile.id,
          jobId: job.id,
        },
      },
      update: {},
      create: {
        doctorId: doctorProfile.id,
        jobId: job.id,
      },
    });

    res.json({
      status: "success",
      message: "Job saved successfully.",
    });
  } catch (error) {
    console.error("Doctor save job error:", error);
    res.status(500).json({ status: "error", message: "Failed to save job opportunity." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/doctor/profile
// ---------------------------------------------------------------------------
// GET /api/doctor/profile
// Returns full live doctor profile, prefill options, and activeChangeRequest
// ---------------------------------------------------------------------------
doctorRouter.get("/profile", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    const [profile, latestChangeRequest, countries, specialties] = await Promise.all([
      prisma.doctorProfile.findUnique({
        where: { userId: user.id },
        include: {
          user: { select: { email: true, mobileE164: true, status: true } },
          photo: true,
          cv: true,
          nationality: true,
          residenceCountry: true,
          nationalityCountry: true,
          residenceWorldCountry: true,
          primarySpecialty: true,
          healthcareType: { select: { slug: true, nameEn: true } },
          rank: { select: { id: true, nameEn: true, nameAr: true } },
          documents: {
            orderBy: [{ type: "asc" }, { createdAt: "asc" }],
            include: { file: { select: { id: true, originalName: true, sizeBytes: true } } },
          },
          additionalSpecialties: true,
          preferredCountries: true,
          educations: { orderBy: { sortOrder: "asc" } },
          licenses: { orderBy: { createdAt: "desc" } },
          experiences: { orderBy: { startDate: "desc" } },
          languages: true,
        },
      }),
      prisma.doctorProfileChangeRequest.findFirst({
        where: { doctor: { userId: user.id } },
        orderBy: { createdAt: "desc" },
        include: {
          reviewedBy: { select: { displayName: true, email: true } },
        },
      }),
      prisma.country.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
      prisma.specialty.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, include: { healthcareTypes: { select: { slug: true } } } }),
    ]);

    if (!profile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    res.json({
      status: "success",
      profile: {
        id: profile.id,
        fullName: profile.fullName,
        jobTitle: profile.jobTitle ?? "",
        yearsOfExperience: profile.yearsOfExperience ?? 0,
        currentPosition: profile.currentPosition ?? "",
        about: profile.about ?? "",
        isAvailable: profile.isAvailable,
        dateOfBirth: profile.dateOfBirth ? profile.dateOfBirth.toISOString().split("T")[0] : null,
        gender: profile.gender,
        nationalityId: profile.nationalityId,
        nationalityIso: profile.nationalityIso,
        nationalityName: profile.nationalityCountry?.nameEn ?? profile.nationality?.nameEn ?? null,
        residenceCountryId: profile.residenceCountryId,
        residenceIso: profile.residenceIso,
        residenceCountryName: profile.residenceWorldCountry?.nameEn ?? profile.residenceCountry?.nameEn ?? null,
        mobileE164: profile.user?.mobileE164 ?? "",
        email: profile.user?.email ?? "",
        location: profile.residenceWorldCountry?.nameEn ?? profile.residenceCountry?.nameEn ?? null,
        photoAssetId: profile.photoId,
        photoUrl: profile.photo ? `/api/files/${profile.photo.id}/download` : null,
        cv: profile.cv
          ? {
              id: profile.cv.id,
              originalName: profile.cv.originalName,
              sizeBytes: profile.cv.sizeBytes,
              downloadUrl: `/api/files/${profile.cv.id}/download`,
            }
          : null,
        // Healthcare Type is separate from the medical specialty. Documents are private: only this owner and Admins can open them.
        healthcareType: profile.healthcareType ? { slug: profile.healthcareType.slug, name: profile.healthcareType.nameEn } : null,
        dataflowStatus: profile.dataflowStatus,
        documents: profile.documents.map((doc) => ({
          id: doc.id,
          type: doc.type,
          title: doc.title,
          issuer: doc.issuer,
          issueDate: doc.issueDate ? doc.issueDate.toISOString().split("T")[0] : null,
          expiryDate: doc.expiryDate ? doc.expiryDate.toISOString().split("T")[0] : null,
          fileName: doc.file.originalName,
          sizeBytes: doc.file.sizeBytes,
          downloadUrl: `/api/files/${doc.file.id}/download`,
        })),
        primarySpecialtyId: profile.primarySpecialtyId,
        primarySpecialtyName: profile.primarySpecialty?.nameEn ?? "",
        // Verified level/rank of the live profile (null for legacy profiles until an approved change sets it)
        rankId: profile.rankId,
        rank: profile.rank ? { id: profile.rank.id, name: profile.rank.nameEn, nameAr: profile.rank.nameAr } : null,
        categoryId: profile.healthcareTypeId,
        specialties: [
          ...(profile.primarySpecialty ? [profile.primarySpecialty.nameEn] : []),
          ...profile.additionalSpecialties.map((s: { nameEn: string }) => s.nameEn),
        ],
        additionalSpecialtyIds: profile.additionalSpecialties.map((s) => s.id),
        additionalSpecialtyNames: profile.additionalSpecialties.map((s) => s.nameEn),
        preferredCountryIds: profile.preferredCountries.map((c) => c.id),
        preferredCountryNames: profile.preferredCountries.map((c) => c.nameEn),
        experiences: profile.experiences.map((exp) => ({
          id: exp.id,
          organization: exp.organization,
          position: exp.position,
          positionTitle: exp.position,
          hospitalName: exp.organization,
          startDate: exp.startDate ? exp.startDate.toISOString().split("T")[0] : "",
          endDate: exp.endDate ? exp.endDate.toISOString().split("T")[0] : null,
          duration: `${new Date(exp.startDate).getFullYear()} - ${
            exp.endDate ? new Date(exp.endDate).getFullYear() : "Present"
          }`,
          description: exp.responsibilities ?? "",
          responsibilities: exp.responsibilities ?? "",
        })),
        educations: profile.educations.map((edu) => ({
          id: edu.id,
          degree: edu.degree,
          institution: edu.institution,
          graduationYear: edu.graduationYear,
          year: edu.graduationYear ? String(edu.graduationYear) : null,
          isPrimary: edu.isPrimary,
        })),
        licenses: profile.licenses.map((lic) => ({
          id: lic.id,
          licenseType: lic.licenseType,
          registrationNumber: lic.registrationNumber,
          issuingAuthority: lic.issuingAuthority,
          expiryDate: lic.expiryDate ? lic.expiryDate.toISOString().split("T")[0] : null,
        })),
        languages: profile.languages.map((lang) => ({
          id: lang.id,
          language: lang.language,
          proficiency: lang.proficiency,
        })),
      },
      options: {
        // Complete nationality / residence choices (not job destinations)
        worldCountries: await worldCountryOptions(),
        countries: countries.map((c) => ({
          id: c.id,
          name: c.nameEn,
          nameAr: c.nameAr,
          isGcc: c.isGcc,
        })),
        specialties: specialties.map((s) => ({
          id: s.id,
          name: s.nameEn,
          nameAr: s.nameAr,
          slug: s.slug,
          // Healthcare Types the specialty is offered to (the edit form shows the professional's own type only)
          healthcareTypes: s.healthcareTypes.map((t) => t.slug),
        })),
        // Active levels of the professional's own category (API-driven); the form offers only these
        ranks: profile.healthcareTypeId ? (await loadClassification()).find((c) => c.id === profile.healthcareTypeId)?.ranks.map((r) => ({ id: r.id, name: r.nameEn, nameAr: r.nameAr, description: r.descriptionEn, descriptionAr: r.descriptionAr })) ?? [] : [],
      },
      activeChangeRequest: latestChangeRequest
        ? {
            id: latestChangeRequest.id,
            status: latestChangeRequest.status,
            currentValues: latestChangeRequest.currentValues,
            proposedValues: latestChangeRequest.proposedValues,
            rejectionReason: latestChangeRequest.rejectionReason,
            createdAt: latestChangeRequest.createdAt,
            reviewedAt: latestChangeRequest.reviewedAt,
            reviewer: latestChangeRequest.reviewedBy
              ? {
                  name: latestChangeRequest.reviewedBy.displayName || latestChangeRequest.reviewedBy.email,
                  email: latestChangeRequest.reviewedBy.email,
                }
              : null,
          }
        : null,
    });
  } catch (error) {
    console.error("Doctor profile error:", error);
    res.status(500).json({ status: "error", message: "Failed to load doctor profile." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/doctor/profile/change-request
// Returns latest change request status for the doctor
// ---------------------------------------------------------------------------
const getLatestDoctorChangeRequest = async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    const latest = await prisma.doctorProfileChangeRequest.findFirst({
      where: { doctor: { userId: user.id } },
      orderBy: { createdAt: "desc" },
      include: {
        reviewedBy: { select: { displayName: true, email: true } },
      },
    });

    res.json({
      status: "success",
      hasPendingRequest: latest?.status === "PENDING",
      latestRequest: latest
        ? {
            id: latest.id,
            status: latest.status,
            currentValues: latest.currentValues,
            proposedValues: latest.proposedValues,
            rejectionReason: latest.rejectionReason,
            createdAt: latest.createdAt,
            reviewedAt: latest.reviewedAt,
            reviewer: latest.reviewedBy
              ? {
                  name: latest.reviewedBy.displayName || latest.reviewedBy.email,
                  email: latest.reviewedBy.email,
                }
              : null,
          }
        : null,
    });
  } catch (error) {
    console.error("Doctor change request get error:", error);
    res.status(500).json({ status: "error", message: "Failed to retrieve change request." });
  }
};

doctorRouter.get("/profile/change-requests", getLatestDoctorChangeRequest);
doctorRouter.get("/profile/change-request", getLatestDoctorChangeRequest);

// ---------------------------------------------------------------------------
// POST /api/doctor/profile/change-requests
// Submits a complete 6-step doctor profile edit request for admin review
// Does NOT modify live DoctorProfile directly!
// ---------------------------------------------------------------------------
const submitDoctorChangeRequest = async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
      include: {
        user: true,
        photo: true,
        cv: true,
        nationality: true,
        residenceCountry: true,
        nationalityCountry: true,
        residenceWorldCountry: true,
        primarySpecialty: true,
        rank: { select: { nameEn: true } },
        additionalSpecialties: true,
        preferredCountries: true,
        educations: { orderBy: { sortOrder: "asc" } },
        licenses: { orderBy: { createdAt: "desc" } },
        experiences: { orderBy: { startDate: "desc" } },
        languages: true,
      },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile record not found." });
      return;
    }

    const {
      fullName,
      dateOfBirth,
      gender,
      nationalityId,
      residenceCountryId,
      nationalityIso,
      residenceIso,
      mobileE164,
      email,
      photoAssetId,
      jobTitle,
      primarySpecialtyId,
      rankId,
      additionalSpecialtyIds,
      about,
      yearsOfExperience,
      currentPosition,
      isAvailable,
      preferredCountryIds,
      educations,
      licenses,
      experiences,
      languages,
      cvAssetId,
    } = req.body ?? {};

    // 1. Validate required fields
    if (!fullName || typeof fullName !== "string" || !fullName.trim()) {
      res.status(400).json({ status: "error", message: "Full Name is required." });
      return;
    }

    if (!mobileE164 || typeof mobileE164 !== "string" || !mobileE164.trim()) {
      res.status(400).json({ status: "error", message: "Mobile Phone Number is required." });
      return;
    }

    // Lookup reference display names for current values
    const currentValues: Record<string, any> = {
      fullName: doctorProfile.fullName,
      dateOfBirth: doctorProfile.dateOfBirth ? doctorProfile.dateOfBirth.toISOString().split("T")[0] : null,
      gender: doctorProfile.gender,
      nationalityId: doctorProfile.nationalityId,
      nationalityIso: doctorProfile.nationalityIso,
      nationalityName: doctorProfile.nationalityCountry?.nameEn ?? doctorProfile.nationality?.nameEn ?? "—",
      residenceCountryId: doctorProfile.residenceCountryId,
      residenceIso: doctorProfile.residenceIso,
      residenceCountryName: doctorProfile.residenceWorldCountry?.nameEn ?? doctorProfile.residenceCountry?.nameEn ?? "—",
      mobileE164: doctorProfile.user.mobileE164,
      email: doctorProfile.user.email,
      photoAssetId: doctorProfile.photoId,
      photoUrl: doctorProfile.photo ? `/api/files/${doctorProfile.photo.id}/download` : null,
      jobTitle: doctorProfile.jobTitle,
      primarySpecialtyId: doctorProfile.primarySpecialtyId,
      primarySpecialtyName: doctorProfile.primarySpecialty?.nameEn ?? "—",
      rankId: doctorProfile.rankId,
      rankName: doctorProfile.rank?.nameEn ?? "—",
      about: doctorProfile.about,
      yearsOfExperience: doctorProfile.yearsOfExperience ?? 0,
      currentPosition: doctorProfile.currentPosition,
      isAvailable: doctorProfile.isAvailable,
      cvAssetId: doctorProfile.cvId,
      cvFileName: doctorProfile.cv?.originalName ?? null,
      cvUrl: doctorProfile.cv ? `/api/files/${doctorProfile.cv.id}/download` : null,
      preferredCountryIds: doctorProfile.preferredCountries.map((c) => c.id),
      preferredCountryNames: doctorProfile.preferredCountries.map((c) => c.nameEn),
      additionalSpecialtyIds: doctorProfile.additionalSpecialties.map((s) => s.id),
      additionalSpecialtyNames: doctorProfile.additionalSpecialties.map((s) => s.nameEn),
      educations: doctorProfile.educations.map((e) => ({
        degree: e.degree,
        institution: e.institution,
        graduationYear: e.graduationYear,
        isPrimary: e.isPrimary,
      })),
      licenses: doctorProfile.licenses.map((l) => ({
        licenseType: l.licenseType,
        registrationNumber: l.registrationNumber,
        issuingAuthority: l.issuingAuthority,
        expiryDate: l.expiryDate ? l.expiryDate.toISOString().split("T")[0] : null,
      })),
      experiences: doctorProfile.experiences.map((exp) => ({
        organization: exp.organization,
        position: exp.position,
        startDate: exp.startDate ? exp.startDate.toISOString().split("T")[0] : "",
        endDate: exp.endDate ? exp.endDate.toISOString().split("T")[0] : null,
        responsibilities: exp.responsibilities,
      })),
      languages: doctorProfile.languages.map((l) => ({
        language: l.language,
        proficiency: l.proficiency,
      })),
    };

    // A field omitted from the request keeps its current approved value, so a partial
    // submission can never blank out live data when the request is approved.
    const badRequest = (message: string, code = "INVALID_CHANGE_REQUEST") => {
      res.status(400).json({ status: "error", message, code });
    };
    const toDateOnly = (value: unknown): string | null | "invalid" => {
      if (value === null || value === undefined || value === "") return null;
      const d = new Date(String(value));
      return isNaN(d.getTime()) ? "invalid" : d.toISOString().split("T")[0];
    };
    const idList = (value: unknown, current: string[]): string[] | null =>
      value === undefined ? current : Array.isArray(value) ? [...new Set(value.map(String))] : null;

    const proposedDob = dateOfBirth === undefined ? currentValues.dateOfBirth : toDateOnly(dateOfBirth);
    if (proposedDob === "invalid") return badRequest("Date of birth is not a valid date.");

    const proposedGender = gender === undefined ? currentValues.gender : gender || null;
    if (proposedGender !== null && proposedGender !== "MALE" && proposedGender !== "FEMALE") {
      return badRequest("Gender must be MALE or FEMALE.");
    }

    const proposedPreferredCountryIds = idList(preferredCountryIds, currentValues.preferredCountryIds);
    const proposedAdditionalSpecialtyIds = idList(additionalSpecialtyIds, currentValues.additionalSpecialtyIds);
    if (!proposedPreferredCountryIds || !proposedAdditionalSpecialtyIds) {
      return badRequest("Preferred countries and additional specialties must be lists.");
    }

    // Nationality and residence use the complete country list (ISO code). Older clients that still send a destination
    // country id are mapped to its ISO code.
    const isoFromLegacyId = async (legacyId: unknown) =>
      typeof legacyId === "string" && legacyId ? (await prisma.country.findUnique({ where: { id: legacyId }, select: { isoCode: true } }))?.isoCode ?? "?" : null;
    const proposedNationalityIso: string | null =
      nationalityIso !== undefined
        ? nationalityIso || null
        : nationalityId !== undefined
        ? await isoFromLegacyId(nationalityId)
        : currentValues.nationalityIso ?? null;
    const proposedResidenceIso: string | null =
      residenceIso !== undefined
        ? residenceIso || null
        : residenceCountryId !== undefined
        ? await isoFromLegacyId(residenceCountryId)
        : currentValues.residenceIso ?? null;
    const proposedNationalityId = await legacyCountryIdForIso(proposedNationalityIso);
    const proposedResidenceId = await legacyCountryIdForIso(proposedResidenceIso);
    const proposedSpecialtyId =
      primarySpecialtyId === undefined ? currentValues.primarySpecialtyId : primarySpecialtyId || null;
    // Level/rank of the professional's OWN category. Required once the category has active levels; changes go through admin approval like every other profile change.
    const proposedRankId: string | null = rankId === undefined ? currentValues.rankId ?? null : typeof rankId === "string" && rankId ? rankId : null;
    let proposedRankName = currentValues.rankName ?? "—";
    if (doctorProfile.healthcareTypeId) {
      const rankError = await validateClassification({ healthcareTypeId: doctorProfile.healthcareTypeId, rankId: proposedRankId }, { healthcareTypeId: doctorProfile.healthcareTypeId, rankId: doctorProfile.rankId });
      if (rankError) return badRequest(rankError.message, rankError.code);
      proposedRankName = proposedRankId ? (await prisma.professionalRank.findUnique({ where: { id: proposedRankId }, select: { nameEn: true } }))?.nameEn ?? "—" : "—";
    }
    const proposedPhotoId = photoAssetId === undefined ? doctorProfile.photoId : photoAssetId || null;
    const proposedCvId = cvAssetId === undefined ? doctorProfile.cvId : cvAssetId || null;
    const proposedMobile = String(mobileE164).trim().replace(/\s+/g, "");
    const proposedEmail =
      email === undefined
        ? currentValues.email
        : email && typeof email === "string" && email.trim()
        ? email.trim().toLowerCase()
        : null;

    // Lookup reference display names for proposed values (and confirm they exist)
    const [propNat, propRes, propSpec, propCountries, propSpecs, propPhoto, propCv, mobileOwner, emailOwner] =
      await Promise.all([
        proposedNationalityIso ? prisma.worldCountry.findUnique({ where: { isoCode: proposedNationalityIso } }) : null,
        proposedResidenceIso ? prisma.worldCountry.findUnique({ where: { isoCode: proposedResidenceIso } }) : null,
        proposedSpecialtyId ? prisma.specialty.findUnique({ where: { id: proposedSpecialtyId }, include: { healthcareTypes: { select: { id: true } } } }) : null,
        proposedPreferredCountryIds.length > 0
          ? prisma.country.findMany({ where: { id: { in: proposedPreferredCountryIds } } })
          : [],
        proposedAdditionalSpecialtyIds.length > 0
          ? prisma.specialty.findMany({ where: { id: { in: proposedAdditionalSpecialtyIds } }, include: { healthcareTypes: { select: { id: true } } } })
          : [],
        proposedPhotoId ? prisma.fileAsset.findUnique({ where: { id: proposedPhotoId } }) : null,
        proposedCvId ? prisma.fileAsset.findUnique({ where: { id: proposedCvId } }) : null,
        prisma.user.findFirst({ where: { mobileE164: proposedMobile, id: { not: user.id } }, select: { id: true } }),
        proposedEmail
          ? prisma.user.findFirst({ where: { email: proposedEmail, id: { not: user.id } }, select: { id: true } })
          : null,
      ]);

    if ((proposedNationalityIso && !propNat) || (proposedResidenceIso && !propRes)) {
      return badRequest("Selected nationality or country of residence was not found.");
    }
    if (proposedSpecialtyId && !propSpec) return badRequest("Selected primary specialty was not found.");
    if (propCountries.length !== proposedPreferredCountryIds.length) {
      return badRequest("One or more preferred countries were not found.");
    }
    if (propSpecs.length !== proposedAdditionalSpecialtyIds.length) {
      return badRequest("One or more additional specialties were not found.");
    }
    // A newly chosen specialty must be offered to the professional's Healthcare Type (unchanged values are not re-checked)
    if (doctorProfile.healthcareTypeId) {
      const typeId = doctorProfile.healthcareTypeId;
      const primaryChanged = proposedSpecialtyId && proposedSpecialtyId !== currentValues.primarySpecialtyId;
      const newAdditional = propSpecs.filter((s) => !(currentValues.additionalSpecialtyIds ?? []).includes(s.id));
      if ((primaryChanged && propSpec && !propSpec.healthcareTypes.some((t) => t.id === typeId)) || newAdditional.some((s) => !s.healthcareTypes.some((t) => t.id === typeId))) {
        return badRequest("One or more specialties are not offered to your Healthcare Type.", "INVALID_SPECIALTY");
      }
    }

    // Files must be the doctor's own uploads of the right kind (or the currently approved file)
    const ownsFile = (
      asset: { id: string; ownerId: string | null; kind: string } | null,
      kind: string,
      currentId: string | null
    ) => !!asset && asset.kind === kind && (asset.ownerId === user.id || asset.id === currentId);
    if (proposedPhotoId && !ownsFile(propPhoto, "PROFILE_PHOTO", doctorProfile.photoId)) {
      return badRequest("Profile photo upload was not found for this account.", "INVALID_FILE");
    }
    if (proposedCvId && !ownsFile(propCv, "CV", doctorProfile.cvId)) {
      return badRequest("CV upload was not found for this account.", "INVALID_FILE");
    }

    if (mobileOwner) {
      res.status(409).json({ status: "error", code: "MOBILE_IN_USE", message: "This mobile number is already registered to another account." });
      return;
    }
    if (emailOwner) {
      res.status(409).json({ status: "error", code: "EMAIL_IN_USE", message: "This email address is already registered to another account." });
      return;
    }

    const textOr = (value: unknown, current: string | null) =>
      value === undefined ? current : typeof value === "string" ? value.trim() : current;

    const proposedEducations = Array.isArray(educations)
      ? educations.map((e: any, idx: number) => ({
          degree: String(e.degree || "").trim(),
          institution: String(e.institution || "").trim(),
          graduationYear: e.graduationYear ? parseInt(String(e.graduationYear), 10) || null : null,
          isPrimary: Boolean(e.isPrimary || idx === 0),
        }))
      : currentValues.educations;
    const proposedLicenses = Array.isArray(licenses)
      ? licenses.map((l: any) => ({
          licenseType: String(l.licenseType || "").trim(),
          registrationNumber: String(l.registrationNumber || "").trim(),
          issuingAuthority: String(l.issuingAuthority || "").trim(),
          expiryDate: toDateOnly(l.expiryDate),
        }))
      : currentValues.licenses;
    const proposedExperiences = Array.isArray(experiences)
      ? experiences.map((exp: any) => ({
          organization: String(exp.organization || "").trim(),
          position: String(exp.position || "").trim(),
          startDate: toDateOnly(exp.startDate) ?? "",
          endDate: toDateOnly(exp.endDate),
          responsibilities: exp.responsibilities ? String(exp.responsibilities).trim() : null,
        }))
      : currentValues.experiences;
    const proposedLanguages = Array.isArray(languages)
      ? languages.map((lang: any) => ({
          language: String(lang.language || "").trim(),
          proficiency: lang.proficiency || "PROFESSIONAL",
        }))
      : currentValues.languages;

    if (
      proposedLicenses.some((l: any) => l.expiryDate === "invalid") ||
      proposedExperiences.some((e: any) => e.startDate === "invalid" || e.endDate === "invalid")
    ) {
      return badRequest("One or more license or experience dates are not valid.");
    }
    if (proposedExperiences.some((e: any) => (e.organization || e.position) && !e.startDate)) {
      return badRequest("Each experience entry needs a start date.");
    }
    if (proposedLanguages.some((l: any) => !["NATIVE", "FLUENT", "PROFESSIONAL", "BASIC"].includes(l.proficiency))) {
      return badRequest("Language proficiency must be NATIVE, FLUENT, PROFESSIONAL, or BASIC.");
    }

    const proposedYears =
      yearsOfExperience === undefined
        ? currentValues.yearsOfExperience
        : Math.max(0, parseInt(String(yearsOfExperience), 10) || 0);

    const proposedValues: Record<string, any> = {
      fullName: String(fullName).trim(),
      dateOfBirth: proposedDob,
      gender: proposedGender,
      nationalityId: proposedNationalityId,
      nationalityIso: proposedNationalityIso,
      nationalityName: propNat?.nameEn ?? "—",
      residenceCountryId: proposedResidenceId,
      residenceIso: proposedResidenceIso,
      residenceCountryName: propRes?.nameEn ?? "—",
      mobileE164: proposedMobile,
      email: proposedEmail,
      photoAssetId: proposedPhotoId,
      photoUrl: proposedPhotoId ? `/api/files/${proposedPhotoId}/download` : null,
      jobTitle: textOr(jobTitle, currentValues.jobTitle),
      primarySpecialtyId: proposedSpecialtyId,
      primarySpecialtyName: propSpec?.nameEn ?? "—",
      rankId: proposedRankId,
      rankName: proposedRankName,
      about: textOr(about, currentValues.about),
      yearsOfExperience: proposedYears,
      currentPosition: textOr(currentPosition, currentValues.currentPosition),
      isAvailable: isAvailable === undefined ? currentValues.isAvailable : Boolean(isAvailable),
      cvAssetId: proposedCvId,
      cvFileName: propCv?.originalName ?? null,
      cvUrl: proposedCvId ? `/api/files/${proposedCvId}/download` : null,
      preferredCountryIds: proposedPreferredCountryIds,
      preferredCountryNames: propCountries.map((c) => c.nameEn),
      additionalSpecialtyIds: proposedAdditionalSpecialtyIds,
      additionalSpecialtyNames: propSpecs.map((s) => s.nameEn),
      educations: proposedEducations,
      licenses: proposedLicenses,
      experiences: proposedExperiences,
      languages: proposedLanguages,
    };

    // Supersede any previous PENDING request and create the new one atomically
    const changeRequest = await prisma.$transaction(async (tx) => {
      await tx.doctorProfileChangeRequest.updateMany({
        where: { doctorId: doctorProfile.id, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      return tx.doctorProfileChangeRequest.create({
        data: {
          doctorId: doctorProfile.id,
          status: "PENDING",
          currentValues,
          proposedValues,
        },
      });
    });

    res.status(201).json({
      status: "success",
      message:
        "Your profile change request has been submitted for platform review. Your approved live profile remains active until changes are approved.",
      changeRequest: {
        id: changeRequest.id,
        status: changeRequest.status,
        currentValues: changeRequest.currentValues,
        proposedValues: changeRequest.proposedValues,
        createdAt: changeRequest.createdAt,
      },
    });
  } catch (error) {
    console.error("Doctor profile change request submission error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit profile change request." });
  }
};

doctorRouter.post("/profile/change-requests", submitDoctorChangeRequest);
doctorRouter.post("/profile/change-request", submitDoctorChangeRequest);

// ---------------------------------------------------------------------------
// PATCH /api/doctor/profile
// Protected route rejecting direct live edits and directing to change request workflow
// ---------------------------------------------------------------------------
doctorRouter.patch("/profile", async (req: Request, res: Response) => {
  res.status(400).json({
    status: "error",
    code: "APPROVAL_REQUIRED",
    message:
      "Doctor profile updates require platform administrator review. Please submit proposed changes via POST /api/doctor/profile/change-requests.",
  });
});

