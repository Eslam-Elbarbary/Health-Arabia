import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { getAuthenticatedUser } from "./auth";
import { legacyCountryIdForIso, worldCountryOptions } from "../lib/world-countries";
import { doctorFacingStatus, generateCandidateCode, syncCandidateFromItem, withCandidateCodeRetry } from "../lib/candidates";
import type { CandidateSource, CandidateStatus, Prisma } from "../generated/prisma/client";

/** Grant/Decline allowed: item open, release and consent both PENDING (mirrors CONSENT_PENDING_WHERE). */
function consentIsOpen(item: { closedAt: Date | null; identityRelease: { status: string; doctorConsentStatus: string } | null }) {
  const r = item.identityRelease;
  return item.closedAt === null && !!r && r.status === "PENDING" && r.doctorConsentStatus === "PENDING";
}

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
  hireRequestItems: { closedAt: Date | null; identityRelease: { doctorConsentStatus: string } | null }[];
}) {
  const consentPending = c.hireRequestItems.some(
    (item) => !item.closedAt && item.identityRelease?.doctorConsentStatus === "PENDING",
  );
  return doctorFacingStatus(c, consentPending, c.hireRequestItems.length > 0);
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

    // Recommended Opportunities: active published jobs matching doctor's specialty or general top jobs
    const recommendedJobs = await prisma.job.findMany({
      where: {
        status: "PUBLISHED", facility: { user: { status: "APPROVED" } },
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
            where: { status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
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

    const notifications =
      dbNotifications.length > 0
        ? dbNotifications.map((n) => {
            const data = (n.data as any) || {};
            return {
              id: n.id,
              title: data.title || n.type.replace(/_/g, " "),
              body: data.body || "Notification update regarding your account.",
              createdAt: n.createdAt,
              readAt: n.readAt,
              type: n.type,
            };
          })
        : [] // no fabricated notifications: show the real (possibly empty) list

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
            location: `${c.job.city.nameEn}, ${c.job.country.nameEn}`,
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
            location: `${j.city.nameEn}, ${j.country.nameEn}`,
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
      consentRequests: isApproved
        ? doctorProfile.candidacies.flatMap((c) =>
            c.hireRequestItems.map((item) => ({
              id: item.identityRelease?.id || item.id,
              hireRequestItemId: item.id,
              candidateId: c.id,
              applicationId: c.applicationId,
              candidateCode: c.candidateCode,
              jobId: c.job.id,
              jobRef: `JO${String(c.job.referenceNumber).padStart(10, "0")}`,
              jobTitle: c.job.title,
              job: {
                title: c.job.title,
                facilityName: CONFIDENTIAL_FACILITY,
                country: c.job.country.nameEn,
                city: c.job.city.nameEn,
              },
              location: `${c.job.city.nameEn}, ${c.job.country.nameEn}`,
              doctorConsentStatus: item.identityRelease?.doctorConsentStatus || "PENDING",
              doctorConsentAt: item.identityRelease?.doctorConsentAt || null,
              doctorConsentRevokedAt: item.identityRelease?.doctorConsentRevokedAt || null,
              identityReleaseStatus: item.identityRelease?.status || "PENDING",
              decidedAt: item.identityRelease?.decidedAt || null,
              requestedAt: item.createdAt,
              conversationId: item.identityRelease?.conversation?.id || null,
              conversationStatus: item.identityRelease?.conversation?.status || null,
              isOpen: consentIsOpen(item),
              itemClosed: item.closedAt !== null,
            }))
          )
        : [],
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
            cv: { select: { id: true, originalName: true, sizeBytes: true } },
          },
        }),
        prisma.job.findFirst({
          where: { id: jobId, status: "PUBLISHED", facility: { user: { status: "APPROVED" } } },
          include: {
            specialty: true,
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
        hireRequestItems: { select: { closedAt: true, identityRelease: { select: { doctorConsentStatus: true } } } },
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
        location: `${job.city.nameEn}, ${job.country.nameEn}`,
        employmentType: job.employmentType.nameEn,
        salary:
          job.salaryMin && job.salaryMax
            ? `${job.salaryCurrency?.code ?? "SAR"} ${Number(job.salaryMin).toLocaleString()}–${Number(job.salaryMax).toLocaleString()}/${job.salaryPeriod?.nameEn ?? "mo"}`
            : "Competitive package",
        isUrgent: job.isUrgent,
      },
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
      include: { primarySpecialty: true, user: true },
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
            termsAcceptedAt: new Date(),
          },
        });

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
    });
  } catch (error) {
    console.error("Doctor job application error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit job application." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/doctor/consent-requests
// Returns list of hiring inquiries / consent requests for this doctor
// ---------------------------------------------------------------------------
doctorRouter.get("/consent-requests", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const items = await prisma.hireRequestItem.findMany({
      where: {
        jobCandidate: { doctorId: doctorProfile.id },
      },
      include: {
        hireRequest: {
          include: {
            job: {
              include: {
                city: true,
                country: true,
              },
            },
          },
        },
        jobCandidate: { select: { id: true, applicationId: true, candidateCode: true } },
        identityRelease: {
          include: {
            conversation: {
              select: { id: true, status: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const consentRequests = items.map((item) => {
      const release = item.identityRelease;
      const job = item.hireRequest.job;
      return {
        id: release?.id || item.id,
        hireRequestItemId: item.id,
        candidateId: item.jobCandidate.id,
        applicationId: item.jobCandidate.applicationId,
        candidateCode: item.jobCandidate.candidateCode,
        jobId: job.id,
        jobRef: `JO${String(job.referenceNumber).padStart(10, "0")}`,
        jobTitle: job.title,
        // Recommended professionals first see the job here.
        job: {
          title: job.title,
          facilityName: CONFIDENTIAL_FACILITY,
          country: job.country.nameEn,
          city: job.city.nameEn,
        },
        location: `${job.city.nameEn}, ${job.country.nameEn}`,
        doctorConsentStatus: release?.doctorConsentStatus || "PENDING",
        doctorConsentAt: release?.doctorConsentAt || null,
        doctorConsentRevokedAt: release?.doctorConsentRevokedAt || null,
        identityReleaseStatus: release?.status || "PENDING",
        decidedAt: release?.decidedAt || null,
        requestedAt: item.createdAt,
        facilityNote: item.hireRequest.facilityNote,
        conversationId: release?.conversation?.id || null,
        conversationStatus: release?.conversation?.status || null,
        // Grant/Decline are allowed only while this is true (same guard as the POST routes).
        isOpen: consentIsOpen(item),
        itemClosed: item.closedAt !== null,
      };
    });

    res.json({
      status: "success",
      consentRequests,
    });
  } catch (error) {
    console.error("Get doctor consent requests error:", error);
    res.status(500).json({ status: "error", message: "Failed to retrieve consent requests." });
  }
});

// Grant/decline are one-shot: the release and consent must both still be PENDING and the item open.
// Checked with a conditional update inside the transaction so double submits and races write nothing.
class ConsentNotPending extends Error {}
const CONSENT_NOT_PENDING_MESSAGE = "This request is no longer waiting for your answer.";
const CONSENT_PENDING_WHERE = {
  status: "PENDING",
  doctorConsentStatus: "PENDING",
  hireRequestItem: { is: { closedAt: null } },
} satisfies Prisma.IdentityReleaseWhereInput;

// ---------------------------------------------------------------------------
// POST /api/doctor/consent/:id/grant
// Doctor grants consent for platform to release identity to facility
// ---------------------------------------------------------------------------
doctorRouter.post("/consent/:id/grant", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const releaseId = String(req.params.id);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const release = await prisma.identityRelease.findUnique({
      where: { id: releaseId },
      include: {
        hireRequestItem: {
          include: {
            jobCandidate: { select: { doctorId: true, applicationId: true } },
            hireRequest: { include: { job: true, facility: true } },
          },
        },
      },
    });

    if (!release || release.hireRequestItem.jobCandidate.doctorId !== doctorProfile.id) {
      res.status(404).json({ status: "error", message: "Consent request not found or does not belong to you." });
      return;
    }

    if (release.doctorConsentStatus === "REVOKED") {
      res.status(400).json({
        status: "error",
        code: "CONSENT_REVOKED",
        message: "A revoked consent request cannot be granted.",
      });
      return;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.identityRelease.updateMany({
        where: { id: release.id, ...CONSENT_PENDING_WHERE },
        data: {
          doctorConsentStatus: "GRANTED",
          doctorConsentAt: now,
        },
      });
      if (claimed.count === 0) throw new ConsentNotPending();

      await tx.hireRequestItem.update({
        where: { id: release.hireRequestItemId },
        data: {
          status: "IN_COORDINATION",
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "DOCTOR_CONSENT_GRANTED",
          entityType: "IdentityRelease",
          entityId: release.id,
          metadata: {
            hireRequestItemId: release.hireRequestItemId,
            jobCandidateId: release.hireRequestItem.jobCandidateId,
            applicationId: release.hireRequestItem.jobCandidate.applicationId,
          },
        },
      });

      await tx.notification.create({
        data: {
          userId: user.id,
          type: "IDENTITY_CONSENT_REQUEST",
          data: {
            title: "Consent Granted",
            body: `You granted consent for the position '${release.hireRequestItem.hireRequest.job.title}'. Platform administration will review the release.`,
            releaseId: release.id,
          },
        },
      });
    });

    res.json({
      status: "success",
      message: "Consent granted successfully. Platform administrators have been notified to review the release.",
    });
  } catch (error) {
    if (error instanceof ConsentNotPending) {
      res.status(409).json({ status: "error", code: "CONSENT_NOT_PENDING", message: CONSENT_NOT_PENDING_MESSAGE });
      return;
    }
    console.error("Grant consent error:", error);
    res.status(500).json({ status: "error", message: "Failed to grant consent." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/doctor/consent/:id/decline
// Doctor declines consent for identity release
// ---------------------------------------------------------------------------
doctorRouter.post("/consent/:id/decline", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const releaseId = String(req.params.id);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const release = await prisma.identityRelease.findUnique({
      where: { id: releaseId },
      include: {
        hireRequestItem: {
          include: {
            jobCandidate: { select: { doctorId: true, applicationId: true } },
            hireRequest: { include: { job: true } },
          },
        },
      },
    });

    if (!release || release.hireRequestItem.jobCandidate.doctorId !== doctorProfile.id) {
      res.status(404).json({ status: "error", message: "Consent request not found." });
      return;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.identityRelease.updateMany({
        where: { id: release.id, ...CONSENT_PENDING_WHERE },
        data: {
          doctorConsentStatus: "DECLINED",
          doctorConsentAt: now,
          status: "REJECTED",
          decidedAt: now,
          decisionNote: "Doctor declined identity release consent.",
        },
      });
      if (claimed.count === 0) throw new ConsentNotPending();

      await tx.hireRequestItem.update({
        where: { id: release.hireRequestItemId },
        data: {
          status: "REJECTED",
          closedAt: now,
        },
      });

      await syncCandidateFromItem(tx, release.hireRequestItemId);

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "DOCTOR_CONSENT_DECLINED",
          entityType: "IdentityRelease",
          entityId: release.id,
          metadata: {
            hireRequestItemId: release.hireRequestItemId,
            jobCandidateId: release.hireRequestItem.jobCandidateId,
            applicationId: release.hireRequestItem.jobCandidate.applicationId,
          },
        },
      });
    });

    res.json({
      status: "success",
      message: "Consent declined. The hire request has been closed.",
    });
  } catch (error) {
    if (error instanceof ConsentNotPending) {
      res.status(409).json({ status: "error", code: "CONSENT_NOT_PENDING", message: CONSENT_NOT_PENDING_MESSAGE });
      return;
    }
    console.error("Decline consent error:", error);
    res.status(500).json({ status: "error", message: "Failed to decline consent." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/doctor/consent/:id/revoke
// Doctor revokes previously granted consent; makes conversation read-only
// ---------------------------------------------------------------------------
doctorRouter.post("/consent/:id/revoke", async (req: Request, res: Response) => {
  try {
    const user = (req as any).doctorUser;
    const releaseId = String(req.params.id);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId: user.id },
    });

    if (!doctorProfile) {
      res.status(404).json({ status: "error", message: "Doctor profile not found." });
      return;
    }

    const release = await prisma.identityRelease.findUnique({
      where: { id: releaseId },
      include: {
        hireRequestItem: {
          include: {
            jobCandidate: { select: { doctorId: true, applicationId: true } },
            hireRequest: { include: { job: true } },
          },
        },
      },
    });

    if (!release || release.hireRequestItem.jobCandidate.doctorId !== doctorProfile.id) {
      res.status(404).json({ status: "error", message: "Consent record not found." });
      return;
    }

    if (release.doctorConsentStatus === "REVOKED") {
      res.status(400).json({
        status: "error",
        code: "ALREADY_REVOKED",
        message: "Consent has already been revoked.",
      });
      return;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Trigger conversation_read_only_on_revocation will automatically set Conversation to READ_ONLY
      await tx.identityRelease.update({
        where: { id: release.id },
        data: {
          doctorConsentStatus: "REVOKED",
          doctorConsentRevokedAt: now,
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "DOCTOR_CONSENT_REVOKED",
        },
      });

      // Close hire request item if not already closed
      if (!release.hireRequestItem.closedAt) {
        await tx.hireRequestItem.update({
          where: { id: release.hireRequestItemId },
          data: {
            status: "WITHDRAWN",
            closedAt: now,
          },
        });
        await syncCandidateFromItem(tx, release.hireRequestItemId);
      }

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "DOCTOR_CONSENT_REVOKED",
          entityType: "IdentityRelease",
          entityId: release.id,
          metadata: {
            hireRequestItemId: release.hireRequestItemId,
            jobCandidateId: release.hireRequestItem.jobCandidateId,
            applicationId: release.hireRequestItem.jobCandidate.applicationId,
          },
        },
      });
    });

    res.json({
      status: "success",
      message: "Consent revoked successfully. Active conversation is now read-only and facility access to your identity has been terminated.",
    });
  } catch (error) {
    console.error("Revoke consent error:", error);
    res.status(500).json({ status: "error", message: "Failed to revoke consent." });
  }
});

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

