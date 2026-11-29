import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { loadClassification, validateClassification } from "../lib/classification";
import { parseTextList, validateJobContent } from "../lib/job-content";
import { findIdentifyingText } from "../lib/recruitment-privacy";
import { checkCanPostJob } from "../lib/plans";
import { FACILITY_ARCHIVED, FACILITY_VISIBLE, facilityCandidateView, transitionCandidates, closeJobAndSweep, lockPublishedJob } from "../lib/candidates";
import { getAuthenticatedUser } from "./auth";
import type { CandidateStatus } from "../generated/prisma/client";
import { candidateRequestsAvailable, latestRequestProgress, parseRequestBody } from "../lib/candidate-requests";
import { recruitmentFields } from "../lib/recruitment";
import { canMakeOffer, findContactInfo, HOSPITAL_SHAREABLE_DOCUMENT_TYPES, permissionsOf, revealedDoctorForHospital, sanitizeNotificationsFor } from "../lib/recruitment-privacy";

export const facilityRouter = Router();

class JobNotOpen extends Error {}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Middleware: Require FACILITY role
export async function requireFacility(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ status: "error", message: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    if (user.role !== "FACILITY") {
      res.status(403).json({ status: "error", message: "Access restricted to healthcare facilities.", code: "FORBIDDEN" });
      return;
    }
    (req as any).facilityUser = user;
    next();
  } catch (error) {
    console.error("Facility authorization guard error:", error);
    res.status(500).json({ status: "error", message: "Internal authentication error." });
  }
}

facilityRouter.use(requireFacility);

// ---------------------------------------------------------------------------
// GET /api/facility/dashboard
// Returns facility stats, 30-day overview analytics, last added jobs, and
// privacy-compliant available applicants grouped by job.
// ---------------------------------------------------------------------------
facilityRouter.get("/dashboard", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
      include: {
        logo: true,
        country: true,
        city: true,
        jobs: {
          include: {
            specialty: true,
            city: true,
            country: true,
            employmentType: true,
            salaryCurrency: true,
            salaryPeriod: true,
            // CRITICAL PRIVACY: hospitals see FORWARDED / SELECTED / HIRED candidates, plus closed cases they
            // received (forwardedAt set) as a read-only archive. Never candidates closed before forwarding.
            candidates: {
              where: { OR: [{ status: { in: FACILITY_VISIBLE } }, { status: { in: FACILITY_ARCHIVED }, forwardedAt: { not: null } }] },
              include: {
                anonymousSpecialty: { select: { nameEn: true } },
                doctor: { select: { rankId: true, rank: { select: { nameEn: true } } } },
                hireRequestItems: {
                  orderBy: { createdAt: "asc" },
                  include: {
                    identityRelease: {
                      include: {
                        conversation: { select: { id: true, status: true } },
                      },
                    },
                  },
                },
              },
              orderBy: [{ forwardedAt: "desc" }, { createdAt: "desc" }],
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    const allJobs = facility.jobs;
    const activeJobs = allJobs.filter((j) => j.status === "PUBLISHED");
    // When the hospital received the candidate (forwardedAt; createdAt for rows forwarded before it existed).
    const receivedAt = (c: { forwardedAt: Date | null; createdAt: Date }) => c.forwardedAt ?? c.createdAt;
    const isVisible = (c: { status: CandidateStatus }) => FACILITY_VISIBLE.includes(c.status);
    // Stats, charts and counts keep using live (non-archived) candidates only.
    const allCandidates = allJobs.flatMap((j) => j.candidates.filter(isVisible).map((c) => ({ c, job: j })));

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentCandidates = allCandidates.filter(({ c }) => receivedAt(c) >= thirtyDaysAgo);

    // Group candidates under their job for selection and batch hire requests.
    // CRITICAL PRIVACY: candidate fields come from facilityCandidateView only.
    const jobsWithApplicants = allJobs
      .filter((j) => j.candidates.length > 0)
      .map((j) => ({
        jobId: j.id,
        jobRef: `JO${String(j.referenceNumber).padStart(10, "0")}`,
        jobTitle: j.title,
        jobStatus: j.status,
        moreCandidatesRequestedAt: j.moreCandidatesRequestedAt,
        totalApplicants: j.candidates.filter(isVisible).length,
        applicants: j.candidates.map((c) => {
          const latestItem = c.hireRequestItems[c.hireRequestItems.length - 1];
          const release = latestItem?.identityRelease;
          const rec = recruitmentFields({ status: c.status, jobStatus: j.status }, latestItem ?? null, "HOSPITAL");
          // Doctor identity is visible only while the admin grants it for this case (Recruitment V2).
          const isReleased = rec.permissions.doctorIdentityVisible;
          // Chat history is readable only while both identities are visible; sending also needs communication.
          const chatVisible = rec.permissions.doctorIdentityVisible && rec.permissions.hospitalIdentityVisible;

          const completed = rec.stage === "COMPLETED";
          return {
            ...facilityCandidateView(c, j.rankId),
            // Closed cases show one neutral status: never who closed it or why (admin, hospital, doctor, job).
            ...(isVisible(c) ? {} : { status: "CLOSED" as const }),
            receivedAt: receivedAt(c),
            completedAt: completed ? c.closedAt ?? null : null,
            hireRequestItemId: latestItem?.id || null,
            hireRequestStatus: completed ? null : latestItem?.status || null,
            offerStatus: latestItem?.offerStatus ?? null,
            offeredAt: latestItem?.offeredAt ?? null,
            offerRespondedAt: latestItem?.offerRespondedAt ?? null,
            identityReleaseStatus: release?.status || null,
            isIdentityReleased: isReleased,
            conversationId: chatVisible ? release?.conversation?.id || null : null,
            conversationStatus: chatVisible ? release?.conversation?.status || null : null,
            ...rec,
          };
        }),
      }));

    // Flat available candidates list matching Figma cards (440:2294) with privacy protection.
    // Every visible candidate (anonymous fields only); the dashboard select-all relies on the complete list.
    const availableApplicants = allCandidates.map(({ c, job }) => ({
      ...facilityCandidateView(c, job.rankId),
      jobId: job.id,
      jobTitle: job.title,
      experienceText: `${c.anonymousSpecialty.nameEn} • ${c.anonymousYearsOfExperience} yrs`,
      receivedAt: receivedAt(c),
    }));

    // Monthly candidate analytics for the chart: last 6 calendar months (UTC), oldest first.
    //   admitted  = candidates the hospital received that month (forwardedAt)
    //   completed = of those, candidates hired (the only final outcome a hospital can see)
    const CHART_MONTHS = 6;
    const now = new Date();
    const analytics = Array.from({ length: CHART_MONTHS }, (_, i) => {
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (CHART_MONTHS - 1 - i), 1));
      return {
        month: monthStart.toISOString().slice(0, 7), // YYYY-MM
        label: monthStart.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
        year: monthStart.getUTCFullYear(),
        admitted: 0,
        completed: 0,
      };
    });
    const bucketByMonth = new Map(analytics.map((bucket) => [bucket.month, bucket]));
    for (const { c } of allCandidates) {
      const bucket = bucketByMonth.get(receivedAt(c).toISOString().slice(0, 7));
      if (!bucket) continue;
      bucket.admitted++;
      if (c.status === "HIRED") bucket.completed++;
    }

    // Facility notifications: stored text is replaced by neutral text unless the doctor's identity is
    // visible to this hospital right now (Recruitment V2 privacy).
    const dbNotifications = await prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    const notifications = await sanitizeNotificationsFor({ id: user.id, role: "FACILITY" }, dbNotifications);

    const isApproved = user.status === "APPROVED";

    res.json({
      status: "success",
      facility: {
        id: facility.id,
        name: facility.name,
        officerName: facility.officerName,
        logoUrl: facility.logo ? `/api/files/${facility.logo.id}/download` : null,
      },
      accountStatus: user.status,
      canManageApplicants: isApproved,
      stats: {
        activeJobs: activeJobs.length,
        totalApplicants: isApproved ? allCandidates.length : 0,
        recentApplicants: isApproved ? recentCandidates.length : 0,
      },
      analytics: isApproved ? analytics : [],
      lastAddedJobs: allJobs.slice(0, 10).map((j) => ({
        id: j.id,
        ref: `JO${String(j.referenceNumber).padStart(10, "0")}`,
        rawRef: j.referenceNumber,
        title: j.title,
        status: j.status,
        reviewNote: j.reviewNote,
        submittedAt: j.submittedAt,
        publishedAt: j.publishedAt,
        facilityName: facility.name,
        description: j.description,
        location: `${j.city.nameEn}, ${j.country.nameEn}`,
        salary:
          j.salaryMin && j.salaryMax
            ? `${j.salaryCurrency?.code ?? "SAR"} ${Number(j.salaryMin).toLocaleString()}–${Number(j.salaryMax).toLocaleString()}/${j.salaryPeriod?.nameEn ?? "mo"}`
            : "Competitive package",
        employmentType: j.employmentType.nameEn,
        isUrgent: j.isUrgent,
        applicantsCount: isApproved ? j.candidates.filter(isVisible).length : 0,
        // Request-more cooldown also applies to jobs with no candidates yet.
        moreCandidatesRequestedAt: j.moreCandidatesRequestedAt,
      })),
      availableApplicants: isApproved ? availableApplicants : [],
      jobsWithApplicants: isApproved ? jobsWithApplicants : [],
      notifications,
    });
  } catch (error) {
    console.error("Facility dashboard error:", error);
    res.status(500).json({ status: "error", message: "Failed to load facility dashboard." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/facility/profile
// Returns the approved live facility profile, active change request, and reference data
// ---------------------------------------------------------------------------
facilityRouter.get("/profile", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    const [facility, countries, cities] = await Promise.all([
      prisma.facility.findUnique({
        where: { userId: user.id },
        include: {
          logo: true,
          country: true,
          city: true,
        },
      }),
      prisma.country.findMany({
        where: { isActive: true },
        orderBy: [{ isGcc: "desc" }, { sortOrder: "asc" }, { nameEn: "asc" }],
        select: { id: true, nameEn: true, nameAr: true, isGcc: true, isoCode: true },
      }),
      prisma.city.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
        select: { id: true, countryId: true, nameEn: true, nameAr: true },
      }),
    ]);

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility profile not found." });
      return;
    }

    // Fetch latest change request
    const latestChangeRequest = await prisma.facilityProfileChangeRequest.findFirst({
      where: { facilityId: facility.id },
      orderBy: { createdAt: "desc" },
      include: {
        reviewedBy: { select: { displayName: true, email: true } },
      },
    });

    res.json({
      status: "success",
      accountStatus: user.status,
      profile: {
        id: facility.id,
        name: facility.name,
        type: facility.type ?? "MILITARY",
        description: facility.description ?? "",
        countryId: facility.countryId,
        cityId: facility.cityId,
        locationCity: facility.city?.nameEn ?? "",
        locationCountry: facility.country?.nameEn ?? "",
        locationSummary:
          facility.country?.summaryEn ??
          "The United Arab Emirates and Saudi Arabia lead modern healthcare transformation across the Arabian Peninsula, offering state-of-the-art facilities, advanced surgical complexes, and international clinical standards.",
        address: facility.address ?? "",
        locationUrl: facility.locationUrl,
        employeeCount: facility.employeeCount ?? null,
        hospitalEmail: user.email ?? facility.hospitalEmail ?? "",
        officerName: facility.officerName,
        officerEmail: facility.officerEmail ?? "",
        officerPhoneCountryCode: facility.officerPhoneCountryCode ?? "",
        officerPhone: facility.officerPhone ?? "",
        fullOfficerPhone: `${facility.officerPhoneCountryCode ?? ""} ${facility.officerPhone ?? ""}`.trim(),
        logoId: facility.logoId,
        logoUrl: facility.logo ? `/api/files/${facility.logo.id}/download` : null,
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
            reviewerName: latestChangeRequest.reviewedBy?.displayName ?? latestChangeRequest.reviewedBy?.email ?? null,
          }
        : null,
      referenceData: {
        countries,
        cities,
        facilityTypes: ["GOVERNMENT", "MILITARY", "UNIVERSITY", "PRIVATE", "CLINIC", "OTHER"],
      },
    });
  } catch (error) {
    console.error("Facility profile error:", error);
    res.status(500).json({ status: "error", message: "Failed to load facility profile." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/profile/change-request
// Submits a change request for platform admin review.
// STRICT RULE: Does NOT mutate the live Facility table upon submission!
// STRICT RULE: Protects User.email (officer login credential).
// ---------------------------------------------------------------------------
facilityRouter.post("/profile/change-request", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    // Profile edits open only after the account is approved (one review at a time)
    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Your account is still under review. You can request profile changes once it is approved.",
      });
      return;
    }

    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
      include: { logo: true, country: true, city: true },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    const {
      name,
      logoId,
      type,
      description,
      countryId,
      cityId,
      address,
      locationUrl,
      employeeCount,
      hospitalEmail,
      officerName,
      officerEmail,
      officerPhoneCountryCode,
      officerPhone,
    } = req.body ?? {};

    // The hospital email is the login of the account: a new one must be valid and not used by another account.
    // The recruitment officer email is a contact field only (format check, no uniqueness).
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    let cleanHospitalEmail: string | undefined;
    if (hospitalEmail !== undefined) {
      cleanHospitalEmail = String(hospitalEmail).trim().toLowerCase();
      if (!EMAIL_RE.test(cleanHospitalEmail)) {
        res.status(400).json({ status: "error", message: "Please enter a valid hospital email (it is your login)." });
        return;
      }
      if (cleanHospitalEmail !== String(user.email ?? "").toLowerCase()) {
        const taken = await prisma.user.findFirst({ where: { email: { equals: cleanHospitalEmail, mode: "insensitive" }, NOT: { id: user.id } } });
        if (taken) {
          res.status(409).json({ status: "error", message: "This email is already used by another account." });
          return;
        }
      }
    }
    let cleanOfficerEmail: string | undefined;
    if (officerEmail !== undefined) {
      cleanOfficerEmail = String(officerEmail).trim().toLowerCase();
      if (!EMAIL_RE.test(cleanOfficerEmail)) {
        res.status(400).json({ status: "error", message: "Please enter a valid recruitment officer email." });
        return;
      }
    }
    // The two emails must stay different (compare the values the profile would have after this change)
    const resultingLogin = (cleanHospitalEmail ?? String(user.email ?? "")).toLowerCase();
    const resultingOfficer = (cleanOfficerEmail ?? String(facility.officerEmail ?? "")).toLowerCase();
    if (resultingOfficer && resultingOfficer === resultingLogin) {
      res.status(400).json({ status: "error", message: "The recruitment officer email must be different from the hospital email.", code: "SAME_EMAIL" });
      return;
    }

    if (name !== undefined && (!name || typeof name !== "string" || !name.trim())) {
      res.status(400).json({ status: "error", message: "Facility name cannot be empty." });
      return;
    }

    // Verify proposed logo if provided
    let proposedLogoAsset: any = null;
    if (logoId) {
      proposedLogoAsset = await prisma.fileAsset.findUnique({ where: { id: String(logoId) } });
      if (!proposedLogoAsset) {
        res.status(400).json({ status: "error", message: "Invalid logo file identifier." });
        return;
      }
    }

    // Resolve proposed country and city names
    let proposedCountry: any = null;
    if (countryId) {
      proposedCountry = await prisma.country.findUnique({ where: { id: String(countryId) } });
    }
    let proposedCity: any = null;
    if (cityId) {
      proposedCity = await prisma.city.findUnique({ where: { id: String(cityId) } });
    }

    const currentValues = {
      name: facility.name,
      type: facility.type ?? "MILITARY",
      description: facility.description ?? "",
      countryId: facility.countryId,
      countryName: facility.country?.nameEn ?? "",
      cityId: facility.cityId,
      cityName: facility.city?.nameEn ?? "",
      address: facility.address ?? "",
      locationUrl: facility.locationUrl ?? "",
      employeeCount: facility.employeeCount ?? 0,
      hospitalEmail: user.email ?? facility.hospitalEmail ?? "",
      officerName: facility.officerName,
      officerEmail: facility.officerEmail ?? "",
      officerPhoneCountryCode: facility.officerPhoneCountryCode ?? "",
      officerPhone: facility.officerPhone ?? "",
      logoId: facility.logoId,
      logoUrl: facility.logo ? `/api/files/${facility.logo.id}/download` : null,
    };

    const proposedValues = {
      name: name !== undefined ? String(name).trim() : facility.name,
      type: type !== undefined ? type : (facility.type ?? "MILITARY"),
      description: description !== undefined ? String(description).trim() : (facility.description ?? ""),
      countryId: countryId !== undefined ? countryId : facility.countryId,
      countryName: proposedCountry?.nameEn ?? facility.country?.nameEn ?? "",
      cityId: cityId !== undefined ? cityId : facility.cityId,
      cityName: proposedCity?.nameEn ?? facility.city?.nameEn ?? "",
      address: address !== undefined ? String(address).trim() : (facility.address ?? ""),
      locationUrl: locationUrl !== undefined ? String(locationUrl).trim() : (facility.locationUrl ?? ""),
      employeeCount: employeeCount !== undefined ? Number(employeeCount) : (facility.employeeCount ?? 0),
      hospitalEmail: cleanHospitalEmail ?? user.email ?? facility.hospitalEmail ?? "",
      officerName: officerName !== undefined ? String(officerName).trim() : facility.officerName,
      officerEmail: cleanOfficerEmail ?? facility.officerEmail ?? "",
      officerPhoneCountryCode:
        officerPhoneCountryCode !== undefined
          ? String(officerPhoneCountryCode).trim()
          : (facility.officerPhoneCountryCode ?? ""),
      officerPhone: officerPhone !== undefined ? String(officerPhone).trim() : (facility.officerPhone ?? ""),
      logoId: logoId !== undefined ? (logoId || null) : facility.logoId,
      logoUrl: proposedLogoAsset
        ? `/api/files/${proposedLogoAsset.id}/download`
        : logoId === null
        ? null
        : (facility.logo ? `/api/files/${facility.logo.id}/download` : null),
    };

    // Mark previous PENDING change requests as CANCELLED
    await prisma.facilityProfileChangeRequest.updateMany({
      where: { facilityId: facility.id, status: "PENDING" },
      data: { status: "CANCELLED" },
    });

    // Create new pending change request
    const changeRequest = await prisma.facilityProfileChangeRequest.create({
      data: {
        facilityId: facility.id,
        status: "PENDING",
        currentValues,
        proposedValues,
      },
    });

    res.status(201).json({
      status: "success",
      message:
        "Your facility profile change request has been submitted for platform administrator review. Your approved live profile remains visible until approved.",
      changeRequest: {
        id: changeRequest.id,
        status: changeRequest.status,
        currentValues: changeRequest.currentValues,
        proposedValues: changeRequest.proposedValues,
        createdAt: changeRequest.createdAt,
      },
    });
  } catch (error) {
    console.error("Facility change request error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit facility profile change request." });
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/facility/profile
// Protected route redirecting to change-request to prevent unapproved live mutations
// ---------------------------------------------------------------------------
facilityRouter.patch("/profile", async (req: Request, res: Response) => {
  res.status(400).json({
    status: "error",
    code: "APPROVAL_REQUIRED",
    message:
      "Facility profile updates require platform administrator review. Please submit proposed changes via POST /api/facility/profile/change-request.",
  });
});

// ---------------------------------------------------------------------------
// POST /api/facility/hire-requests/items/:itemId/offer           body: { note?: string }
// POST /api/facility/hire-requests/items/:itemId/offer/withdraw
// The hospital makes (or withdraws) an employment offer to a candidate whose identity the platform disclosed.
// Only the candidate answers it, from their own account. It is tracked apart from admin review and disclosure.
// ---------------------------------------------------------------------------
async function loadFacilityItem(req: Request, res: Response) {
  const user = (req as any).facilityUser;
  if (user.status !== "APPROVED") {
    res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your account must be approved first." });
    return null;
  }
  const itemId = String(req.params.itemId);
  if (!UUID_RE.test(itemId)) {
    res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Candidate not found." });
    return null;
  }
  // Ownership: the item must belong to a hire request of this hospital.
  const item = await prisma.hireRequestItem.findFirst({
    where: { id: itemId, hireRequest: { facility: { userId: user.id } } },
    include: {
      identityRelease: { select: { id: true, status: true, doctorIdentityVisible: true, hospitalIdentityVisible: true, communicationEnabled: true } },
      jobCandidate: { select: { id: true, candidateCode: true, doctor: { select: { userId: true } } } },
      hireRequest: { select: { job: { select: { id: true, title: true } } } },
    },
  });
  if (!item) {
    res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Candidate not found." });
    return null;
  }
  return { user, item };
}

const offerNotAllowed = (res: Response) =>
  res.status(409).json({
    status: "error",
    code: "OFFER_NOT_ALLOWED",
    message: "You can make an offer once Health Arabia has shared the candidate's profile with you and your details with the candidate.",
  });

facilityRouter.post("/hire-requests/items/:itemId/offer", async (req: Request, res: Response) => {
  try {
    const loaded = await loadFacilityItem(req, res);
    if (!loaded) return;
    const { user, item } = loaded;
    if (item.offerStatus === "PENDING" || item.offerStatus === "ACCEPTED" || item.offerStatus === "DECLINED") {
      res.status(409).json({ status: "error", code: "OFFER_EXISTS", message: "An offer was already made to this candidate." });
      return;
    }
    if (!canMakeOffer(item) || !item.identityRelease) {
      offerNotAllowed(res);
      return;
    }
    const releaseId = item.identityRelease.id;
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2000) : "";
    const contact = findContactInfo(note);
    if (contact.length > 0) {
      res.status(400).json({
        status: "error",
        code: "OFFER_NOTE_CONTACT_INFO",
        message: "Remove phone numbers, email addresses and links from the offer details. Health Arabia coordinates contact between both sides.",
        found: contact,
      });
      return;
    }
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Same lock as permission changes: a concurrent revoke either runs first (offer refused) or after
      // (it withdraws this offer).
      await tx.$queryRaw`SELECT "id" FROM "IdentityRelease" WHERE "id" = ${releaseId}::uuid FOR UPDATE`;
      const fresh = await tx.hireRequestItem.findUniqueOrThrow({
        where: { id: item.id },
        select: { status: true, closedAt: true, offerStatus: true, identityRelease: { select: { status: true, doctorIdentityVisible: true, hospitalIdentityVisible: true, communicationEnabled: true } } },
      });
      if (!canMakeOffer(fresh)) throw Object.assign(new Error("not allowed"), { code: "OFFER_NOT_ALLOWED" });
      const updated = await tx.hireRequestItem.updateMany({
        where: { id: item.id, status: "AGREED", closedAt: null, OR: [{ offerStatus: null }, { offerStatus: "WITHDRAWN" }] },
        data: { offerStatus: "PENDING", offeredAt: now, offerNote: note || null, offerRespondedAt: null, offerResponseNote: null },
      });
      if (updated.count === 0) throw Object.assign(new Error("conflict"), { code: "OFFER_EXISTS" });
      // Both identities are disclosed here, but notification text still never carries names or contacts.
      await tx.notification.create({
        data: {
          userId: item.jobCandidate.doctor.userId,
          type: "EMPLOYMENT_OFFER",
          data: {
            title: `Employment offer: ${item.hireRequest.job.title}`,
            body: "You received an employment offer. Accept or decline it from your dashboard.",
            hireRequestItemId: item.id,
            jobId: item.hireRequest.job.id,
            safe: true,
          },
        },
      });
      const admins = await tx.user.findMany({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, select: { id: true } });
      if (admins.length) {
        await tx.notification.createMany({
          data: admins.map((a) => ({
            userId: a.id,
            type: "HIRE_REQUEST_UPDATE" as const,
            data: {
              title: `Offer sent: ${item.hireRequest.job.title}`,
              body: `The hospital made an offer to candidate ${item.jobCandidate.candidateCode}. Waiting for the candidate's answer.`,
              hireRequestItemId: item.id,
            },
          })),
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "EMPLOYMENT_OFFER_MADE",
          entityType: "HireRequestItem",
          entityId: item.id,
          metadata: { candidateId: item.jobCandidate.id, note: note || null },
        },
      });
    });
    res.status(201).json({ status: "success", message: "Offer sent. The candidate will answer from their account.", offerStatus: "PENDING", offeredAt: now });
  } catch (error: any) {
    if (error?.code === "OFFER_EXISTS") {
      res.status(409).json({ status: "error", code: "OFFER_EXISTS", message: "An offer was already made to this candidate." });
      return;
    }
    if (error?.code === "OFFER_NOT_ALLOWED") {
      offerNotAllowed(res);
      return;
    }
    console.error("Facility make offer error:", error);
    res.status(500).json({ status: "error", message: "Failed to send the offer." });
  }
});

facilityRouter.post("/hire-requests/items/:itemId/offer/withdraw", async (req: Request, res: Response) => {
  try {
    const loaded = await loadFacilityItem(req, res);
    if (!loaded) return;
    const { user, item } = loaded;
    const withdrawn = await prisma.$transaction(async (tx) => {
      const updated = await tx.hireRequestItem.updateMany({
        where: { id: item.id, offerStatus: "PENDING", closedAt: null },
        data: { offerStatus: "WITHDRAWN" },
      });
      if (updated.count === 0) return false;
      const admins = await tx.user.findMany({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, select: { id: true } });
      await tx.notification.createMany({
        data: [
          {
            userId: item.jobCandidate.doctor.userId,
            type: "EMPLOYMENT_OFFER" as const,
            data: { title: "Offer withdrawn", body: `The employment offer for ${item.hireRequest.job.title} was withdrawn.`, hireRequestItemId: item.id, safe: true },
          },
          ...admins.map((a) => ({
            userId: a.id,
            type: "HIRE_REQUEST_UPDATE" as const,
            data: { title: "Offer withdrawn", body: `The hospital withdrew its offer to candidate ${item.jobCandidate.candidateCode}.`, hireRequestItemId: item.id },
          })),
        ],
      });
      await tx.auditLog.create({
        data: { actorId: user.id, action: "EMPLOYMENT_OFFER_WITHDRAWN", entityType: "HireRequestItem", entityId: item.id, metadata: { candidateId: item.jobCandidate.id } },
      });
      return true;
    });
    if (!withdrawn) {
      res.status(409).json({ status: "error", code: "NO_PENDING_OFFER", message: "There is no offer waiting for an answer." });
      return;
    }
    res.json({ status: "success", message: "Offer withdrawn.", offerStatus: "WITHDRAWN" });
  } catch (error) {
    console.error("Facility withdraw offer error:", error);
    res.status(500).json({ status: "error", message: "Failed to withdraw the offer." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/candidates/:candidateId/not-interested   body: { reason?: string }
// Final for this job-candidate pair (Decision 3). Only a FORWARDED candidate on this hospital's live job
// (no open hire request, so no offer and no outcome). The reason is internal: the doctor only ever sees
// a neutral "not selected" status. The candidate stays eligible for other jobs.
// ---------------------------------------------------------------------------
facilityRouter.post("/candidates/:candidateId/not-interested", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    if (user.status !== "APPROVED") {
      res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your account must be approved first." });
      return;
    }
    const candidateId = String(req.params.candidateId);
    const reason = typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim().slice(0, 1000) : null;
    const facility = await prisma.facility.findUnique({ where: { userId: user.id }, select: { id: true } });
    const candidate = facility && UUID_RE.test(candidateId)
      ? await prisma.jobCandidate.findFirst({
          where: { id: candidateId, facilityId: facility.id, status: { in: FACILITY_VISIBLE } },
          select: { id: true, candidateCode: true, status: true, jobId: true, job: { select: { title: true, status: true } } },
        })
      : null;
    if (!candidate) {
      res.status(404).json({ status: "error", code: "CANDIDATE_NOT_FOUND", message: "Candidate not found." });
      return;
    }
    const now = new Date();
    const done = await prisma.$transaction(async (tx) => {
      if (!(await lockPublishedJob(tx, candidate.jobId))) return "JOB_NOT_OPEN" as const;
      const claimed = await tx.jobCandidate.updateMany({
        where: { id: candidate.id, status: "FORWARDED", hireRequestItems: { none: { closedAt: null } } },
        data: { status: "NOT_SELECTED", closedAt: now, decidedAt: now, decidedById: user.id, decisionNote: reason ? `Hospital not interested: ${reason}` : "Hospital not interested" },
      });
      if (claimed.count === 0) return "NOT_FORWARDED" as const;
      const admins = await tx.user.findMany({ where: { role: "PLATFORM_ADMIN", status: "APPROVED" }, select: { id: true } });
      if (admins.length) {
        await tx.notification.createMany({
          data: admins.map((a) => ({
            userId: a.id,
            type: "HIRE_REQUEST_UPDATE" as const,
            data: { title: `Not interested: ${candidate.job.title}`, body: `The hospital is not interested in candidate ${candidate.candidateCode}.`, candidateId: candidate.id },
          })),
        });
      }
      await tx.auditLog.create({
        data: { actorId: user.id, action: "FACILITY_NOT_INTERESTED", entityType: "JobCandidate", entityId: candidate.id, metadata: { reason, jobId: candidate.jobId } },
      });
      return "OK" as const;
    });
    if (done === "JOB_NOT_OPEN") {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: "This job is no longer open." });
      return;
    }
    if (done === "NOT_FORWARDED") {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: "Only candidates waiting for your decision can be marked not interested." });
      return;
    }
    res.json({ status: "success", message: "Marked as not interested." });
  } catch (error) {
    console.error("Facility not interested error:", error);
    res.status(500).json({ status: "error", message: "Failed to save your decision." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/hire-requests
// Creates a coordinated hire request for one or multiple applicants under a job
// Enforces individual tracking per applicant, validates job ownership and
// single-job relationship, and preserves doctor anonymity.
// ---------------------------------------------------------------------------
facilityRouter.post("/hire-requests", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    // STRICT RULE: Facility must be APPROVED by platform
    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Healthcare facility account must be approved by the platform before managing applicants or submitting hire requests.",
      });
      return;
    }

    const { jobId, candidateIds } = req.body ?? {};
    const note = req.body?.note ?? req.body?.facilityNote;

    if (!jobId || !Array.isArray(candidateIds) || candidateIds.length === 0) {
      res.status(400).json({
        status: "error",
        code: "VALIDATION_ERROR",
        message: "A valid jobId and a non-empty array of candidateIds are required.",
      });
      return;
    }

    if (!UUID_RE.test(String(jobId))) {
      res.status(404).json({
        status: "error",
        code: "NOT_FOUND",
        message: "Job requisition not found or does not belong to your healthcare facility.",
      });
      return;
    }
    if (candidateIds.some((id: unknown) => !UUID_RE.test(String(id)))) {
      res.status(404).json({
        status: "error",
        code: "CANDIDATE_NOT_FOUND",
        message: "One or more selected candidates were not found on this job or can no longer be requested.",
      });
      return;
    }

    // Verify facility ownership of job
    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    const job = await prisma.job.findFirst({
      where: { id: String(jobId), facilityId: facility.id },
    });

    if (!job) {
      res.status(404).json({
        status: "error",
        code: "NOT_FOUND",
        message: "Job requisition not found or does not belong to your healthcare facility.",
      });
      return;
    }

    const jobNotOpen = () =>
      res.status(409).json({
        status: "error",
        code: "INVALID_TRANSITION",
        message: "Hire requests can be sent only while the job is published.",
      });
    if (job.status !== "PUBLISHED") {
      jobNotOpen();
      return;
    }

    const uniqueCandidateIds = Array.from(new Set(candidateIds.map((id: unknown) => String(id))));
    const candidateNotFound = () =>
      res.status(404).json({
        status: "error",
        code: "CANDIDATE_NOT_FOUND",
        message: "One or more selected candidates were not found on this job or can no longer be requested.",
      });

    // STRICT RULE: every id must be a FORWARDED candidate on this job of this facility. Otherwise nothing is written.
    const candidates = await prisma.jobCandidate.findMany({
      where: { id: { in: uniqueCandidateIds }, jobId: job.id, facilityId: facility.id, status: "FORWARDED" },
      select: { id: true, candidateCode: true, applicationId: true, doctor: { select: { userId: true } } },
    });

    if (candidates.length !== uniqueCandidateIds.length) {
      candidateNotFound();
      return;
    }

    // One transaction: candidates FORWARDED -> SELECTED (conditional, so a parallel request loses),
    // HireRequest + items, IdentityReleases, consent requests to doctors, and a notice to platform admins.
    let result: { hireRequest: { id: string }; itemsCount: number };
    try {
      result = await prisma.$transaction(async (tx) => {
        if (!(await lockPublishedJob(tx, job.id))) throw new JobNotOpen();
        await transitionCandidates(tx, uniqueCandidateIds, ["FORWARDED"], "SELECTED");

        const hireRequest = await tx.hireRequest.create({
          data: {
            jobId: job.id,
            facilityId: facility.id,
            status: "SUBMITTED",
            facilityNote: note ? String(note).trim() : null,
          },
        });

        for (const candidate of candidates) {
          const item = await tx.hireRequestItem.create({
            data: {
              hireRequestId: hireRequest.id,
              jobId: job.id,
              jobCandidateId: candidate.id,
              status: "REQUESTED",
            },
          });

          // Identity disclosure is decided by the platform admin alone; the doctor is not asked for consent.
          await tx.identityRelease.create({
            data: {
              hireRequestItemId: item.id,
              status: "PENDING",
              facilityAgreedAt: new Date(),
            },
          });
        }

        const admins = await tx.user.findMany({
          where: { role: "PLATFORM_ADMIN", status: "APPROVED" },
          select: { id: true },
        });
        if (admins.length > 0) {
          await tx.notification.createMany({
            data: admins.map((admin) => ({
              userId: admin.id,
              type: "HIRE_REQUEST_UPDATE" as const,
              data: {
                title: `New hire request: ${job.title}`,
                body: `${facility.name} selected ${candidates.length} candidate(s): ${candidates.map((c) => c.candidateCode).join(", ")}.`,
                jobId: job.id,
                hireRequestId: hireRequest.id,
              },
            })),
          });
        }

        return { hireRequest, itemsCount: candidates.length };
      });
    } catch (err) {
      if (err instanceof JobNotOpen) {
        jobNotOpen();
        return;
      }
      // Lost a race: a candidate left FORWARDED between the check and the update. Nothing was written.
      if ((err as { code?: string })?.code === "INVALID_TRANSITION") {
        candidateNotFound();
        return;
      }
      throw err;
    }

    res.status(201).json({
      status: "success",
      message: `Hire request submitted successfully for ${result.itemsCount} candidate(s) under job requisition ${job.title}. Our platform coordination team will review the request.`,
      hireRequestId: result.hireRequest.id,
      itemsCount: result.itemsCount,
    });
  } catch (error) {
    console.error("Facility hire request submission error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit hire request." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/facility/candidates/:candidateId/revealed-profile
// Revealing candidate profile to authorized facility after doctor consent & admin approval
// Strictly re-checks authorization on every request and writes an audit log entry.
// ---------------------------------------------------------------------------
facilityRouter.get("/candidates/:candidateId/revealed-profile", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    const candidateId = String(req.params.candidateId);

    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Healthcare facility account must be approved by the platform.",
      });
      return;
    }

    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    // Candidate must be on a job of this facility and visible to hospitals (FORWARDED / SELECTED / HIRED)
    const candidate = UUID_RE.test(candidateId)
      ? await prisma.jobCandidate.findFirst({
          where: { id: candidateId, facilityId: facility.id, status: { in: FACILITY_VISIBLE } },
          include: {
            doctor: {
              include: {
                nationality: true,
                residenceCountry: true,
                nationalityCountry: true,
                residenceWorldCountry: true,
                primarySpecialty: true,
                additionalSpecialties: true,
                educations: { orderBy: { sortOrder: "asc" } },
                licenses: true,
                experiences: { orderBy: { startDate: "desc" } },
                languages: true,
                // Only the profile CV and professional documents (never an application copy: source-neutral).
                cv: { select: { id: true, originalName: true, sizeBytes: true } },
                documents: {
                  where: { type: { in: [...HOSPITAL_SHAREABLE_DOCUMENT_TYPES] } },
                  orderBy: { createdAt: "asc" },
                  select: { type: true, title: true, file: { select: { id: true, originalName: true, sizeBytes: true } } },
                },
              },
            },
            hireRequestItems: {
              where: { status: { notIn: ["REJECTED", "WITHDRAWN", "CANCELLED"] } },
              orderBy: { createdAt: "desc" },
              include: {
                identityRelease: {
                  include: {
                    conversation: { select: { id: true, status: true } },
                  },
                },
              },
            },
          },
        })
      : null;

    if (!candidate) {
      res.status(404).json({
        status: "error",
        code: "CANDIDATE_NOT_FOUND",
        message: "Candidate not found or does not belong to your facility.",
      });
      return;
    }

    // The doctor's identity must be visible for this case right now (reversible admin permission).
    const approvedItem = candidate.hireRequestItems.find((item) => permissionsOf(item.identityRelease).doctorIdentityVisible);

    if (!approvedItem || !approvedItem.identityRelease) {
      res.status(403).json({
        status: "error",
        code: "IDENTITY_NOT_RELEASED",
        message: "The candidate's identity stays confidential until Health Arabia shares it with you.",
      });
      return;
    }

    const doctor = candidate.doctor;

    // Log the authorized access to revealed identity
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "VIEW_REVEALED_IDENTITY",
        entityType: "DoctorProfile",
        entityId: doctor.id,
        metadata: {
          candidateId: candidate.id,
          applicationId: candidate.applicationId,
          facilityId: facility.id,
          hireRequestItemId: approvedItem.id,
          identityReleaseId: approvedItem.identityRelease.id,
        },
      },
    });

    res.json({
      status: "success",
      // Allowlisted identity view (recruitment-privacy.ts): no contact details, no documents, no source.
      revealedProfile: {
        candidateCode: candidate.candidateCode,
        ...revealedDoctorForHospital({
          fullName: doctor.fullName,
          jobTitle: doctor.jobTitle || candidate.anonymousJobTitle,
          yearsOfExperience: doctor.yearsOfExperience || candidate.anonymousYearsOfExperience,
          nationality: doctor.nationalityCountry?.nameEn || doctor.nationality?.nameEn || null,
          residenceCountry: doctor.residenceWorldCountry?.nameEn || doctor.residenceCountry?.nameEn || null,
          specialties: [
            ...(doctor.primarySpecialty ? [doctor.primarySpecialty.nameEn] : []),
            ...doctor.additionalSpecialties.map((s) => s.nameEn),
          ],
          educations: doctor.educations.map((edu) => ({ degree: edu.degree, institution: edu.institution, graduationYear: edu.graduationYear })),
          licenses: doctor.licenses.map((lic) => ({ licenseType: lic.licenseType, issuingAuthority: lic.issuingAuthority, expiryDate: lic.expiryDate })),
          experiences: doctor.experiences.map((exp) => ({ position: exp.position, organization: exp.organization, startDate: exp.startDate, endDate: exp.endDate })),
          // CV and professional documents only on an OPEN case (file access re-checks this on every download).
          cv: approvedItem.closedAt === null ? doctor.cv : null,
          documents: approvedItem.closedAt === null ? doctor.documents : [],
        }),
        documentsAvailable: approvedItem.closedAt === null,
        // Chat only while both identities are visible (history) — sending also needs communication enabled.
        conversationId: permissionsOf(approvedItem.identityRelease).hospitalIdentityVisible ? approvedItem.identityRelease.conversation?.id || null : null,
        conversationStatus: permissionsOf(approvedItem.identityRelease).hospitalIdentityVisible ? approvedItem.identityRelease.conversation?.status || null : null,
      },
    });
  } catch (error) {
    console.error("Facility revealed candidate profile error:", error);
    res.status(500).json({ status: "error", message: "Failed to load candidate revealed profile." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/facility/jobs/meta
// Reference data for facility job submission (Request Medical Staff)
// ---------------------------------------------------------------------------
facilityRouter.get("/jobs/meta", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    const [facility, countries, cities, specialties, employmentTypes, salaryCurrencies, salaryPeriods, categories] =
      await Promise.all([
        prisma.facility.findUnique({
          where: { userId: user.id },
          include: { country: true, city: true },
        }),
        prisma.country.findMany({
          where: { isActive: true },
          orderBy: [{ isGcc: "desc" }, { sortOrder: "asc" }, { nameEn: "asc" }],
          select: { id: true, nameEn: true, nameAr: true, isGcc: true, isoCode: true },
        }),
        prisma.city.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
          select: { id: true, countryId: true, nameEn: true, nameAr: true },
        }),
        prisma.specialty.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
          select: { id: true, nameEn: true, nameAr: true, slug: true },
        }),
        prisma.employmentTypeOption.findMany({
          where: { isActive: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true, code: true, nameEn: true, nameAr: true },
        }),
        prisma.currency.findMany({
          where: { isActive: true },
          orderBy: { code: "asc" },
          select: { code: true, symbol: true, nameEn: true },
        }),
        prisma.salaryPeriodOption.findMany({
          where: { isActive: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true, code: true, nameEn: true, nameAr: true },
        }),
        loadClassification(),
      ]);

    res.json({
      status: "success",
      // Category -> Level -> Specialty: each category lists its own levels and the specialty ids offered to it
      categories,
      facilityDefaults: facility
        ? {
            facilityId: facility.id,
            facilityName: facility.name,
            countryId: facility.countryId,
            countryName: facility.country?.nameEn ?? "",
            cityId: facility.cityId,
            cityName: facility.city?.nameEn ?? "",
            officerName: facility.officerName,
            hospitalEmail: facility.hospitalEmail,
            officerPhone: `${facility.officerPhoneCountryCode ?? ""} ${facility.officerPhone ?? ""}`.trim(),
          }
        : null,
      countries,
      cities,
      specialties,
      employmentTypes,
      salaryCurrencies,
      salaryPeriods,
      experienceOptions: [
        { value: 1, label: "1+ Years" },
        { value: 2, label: "2+ Years" },
        { value: 3, label: "3+ Years" },
        { value: 5, label: "5+ Years" },
        { value: 8, label: "8+ Years / Consultant" },
      ],
    });
  } catch (error) {
    console.error("Facility jobs meta error:", error);
    res.status(500).json({ status: "error", message: "Failed to load job reference data." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/jobs
// Submit a job requisition for platform review.
// STRICT RULE: Reuses existing Job model with status PENDING_REVIEW.
// STRICT RULE: Uses stored facility & recruitment officer information.
// ---------------------------------------------------------------------------
facilityRouter.post("/jobs", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    // Protected feature: only platform-approved facilities can submit jobs
    if (user.status !== "APPROVED") {
      res.status(403).json({
        status: "error",
        code: "ACCOUNT_NOT_APPROVED",
        message: "Your facility account is still awaiting platform approval. You can submit job requests once it is approved.",
      });
      return;
    }

    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
      include: { country: true, city: true },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    // Plan: a hospital posts jobs under an active plan, within the plan's open-job limit
    const planCheck = await checkCanPostJob(facility.id);
    if (!planCheck.ok) {
      res.status(403).json({ status: "error", code: planCheck.code, message: planCheck.message });
      return;
    }

    const {
      title,
      aboutHospital,
      healthcareTypeId,
      rankId,
      specialtyId,
      countryId,
      cityId,
      employmentTypeId,
      positions,
      minYearsExperience,
      salaryMin,
      salaryMax,
      salaryCurrencyCode,
      salaryPeriodId,
      description,
      responsibilities,
      requirements,
      benefits,
      isUrgent,
    } = req.body ?? {};

    // Validation
    if (!title || typeof title !== "string" || !title.trim()) {
      res.status(400).json({ status: "error", message: "Job / Role title is required." });
      return;
    }

    // Category -> Level -> Specialty (API-driven, checked together)
    const classificationError = await validateClassification({ healthcareTypeId, rankId, specialtyId });
    if (classificationError) {
      res.status(400).json({ status: "error", code: classificationError.code, field: classificationError.field, message: classificationError.message });
      return;
    }

    // Country and City: fallback to facility's registered country/city if not specified
    const targetCountryId = countryId || facility.countryId;
    const targetCityId = cityId || facility.cityId;

    if (!targetCountryId || !targetCityId) {
      res.status(400).json({
        status: "error",
        message: "Country and City location must be specified or registered on facility profile.",
      });
      return;
    }

    // Employment type
    let targetEmploymentTypeId = employmentTypeId;
    if (!targetEmploymentTypeId) {
      const defaultEt = await prisma.employmentTypeOption.findFirst({ where: { isActive: true } });
      targetEmploymentTypeId = defaultEt?.id;
    }
    if (!targetEmploymentTypeId) {
      res.status(400).json({ status: "error", message: "Employment type selection is required." });
      return;
    }

    if (!description || typeof description !== "string" || !description.trim()) {
      res.status(400).json({ status: "error", message: "Job description is required." });
      return;
    }

    // Every field of the job form is required (only "urgent" is optional).
    const blankText = (v: unknown) =>
      Array.isArray(v) ? !v.some((x) => typeof x === "string" && x.trim()) : typeof v !== "string" || !v.trim();
    const minN = Number(salaryMin);
    const maxN = Number(salaryMax);
    const jobMissing: Array<[boolean, string]> = [
      [blankText(aboutHospital), "About the hospital is required."],
      [!countryId || !cityId, "Country and city are required."],
      [!employmentTypeId, "Contract type is required."],
      [!(Number(positions) >= 1), "Number of positions is required."],
      [minYearsExperience === undefined || minYearsExperience === null || minYearsExperience === "" || Number.isNaN(Number(minYearsExperience)), "Minimum experience is required."],
      [!(minN > 0) || !(maxN > 0), "Minimum and maximum salary are required."],
      [maxN < minN, "Maximum salary must be more than or equal to minimum salary."],
      [blankText(salaryCurrencyCode), "Currency is required."],
      [blankText(responsibilities), "Key responsibilities are required."],
      [blankText(requirements), "Requirements are required."],
      [blankText(benefits), "Benefits are required."],
    ];
    const firstJobMissing = jobMissing.find(([bad]) => bad);
    if (firstJobMissing) {
      res.status(400).json({ status: "error", code: "MISSING_FIELDS", message: firstJobMissing[1] });
      return;
    }

    const parseList = parseTextList;

    const parsedResponsibilities = parseList(responsibilities);
    const parsedRequirements = parseList(requirements);
    const parsedBenefits = parseList(benefits);

    const numPositions = Math.max(1, parseInt(String(positions), 10) || 1);
    const expYears = minYearsExperience !== undefined && minYearsExperience !== null && minYearsExperience !== ""
      ? Math.max(0, parseInt(String(minYearsExperience), 10) || 0)
      : null;

    const parsedSalaryMin = salaryMin !== undefined && salaryMin !== null && salaryMin !== ""
      ? Number(salaryMin) || null
      : null;
    const parsedSalaryMax = salaryMax !== undefined && salaryMax !== null && salaryMax !== ""
      ? Number(salaryMax) || null
      : null;

    // Currency & Period defaults
    let currencyCode = salaryCurrencyCode ? String(salaryCurrencyCode).trim().toUpperCase() : null;
    if (!currencyCode && (parsedSalaryMin || parsedSalaryMax)) {
      currencyCode = "SAR";
    }

    let targetPeriodId = salaryPeriodId ? String(salaryPeriodId).trim() : null;
    if (!targetPeriodId && (parsedSalaryMin || parsedSalaryMax)) {
      const defaultPeriod = await prisma.salaryPeriodOption.findFirst({ where: { code: "MONTH" } });
      targetPeriodId = defaultPeriod?.id ?? null;
    }

    const now = new Date();

    // Create job with PENDING_REVIEW status
    const newJob = await prisma.job.create({
      data: {
        facilityId: facility.id,
        title: title.trim(),
        aboutHospital: aboutHospital ? String(aboutHospital).trim() : null,
        specialtyId,
        healthcareTypeId,
        rankId: typeof rankId === "string" && rankId ? rankId : null,
        countryId: targetCountryId,
        cityId: targetCityId,
        employmentTypeId: targetEmploymentTypeId,
        positions: numPositions,
        minYearsExperience: expYears,
        salaryMin: parsedSalaryMin,
        salaryMax: parsedSalaryMax,
        salaryCurrencyCode: currencyCode,
        salaryPeriodId: targetPeriodId,
        description: description.trim(),
        responsibilities: parsedResponsibilities.length > 0 ? parsedResponsibilities : [
          "Provide comprehensive clinical care and management in the specialized department",
          "Collaborate with interdisciplinary healthcare teams for optimal patient outcomes",
          "Ensure adherence to international medical protocols and hospital standards",
        ],
        requirements: parsedRequirements.length > 0 ? parsedRequirements : [
          "Accredited Medical Degree / Clinical Board Certification (CCT, American Board, Arab Board, or equivalent)",
          "Active professional license and registration with relevant healthcare authority",
          "Demonstrated clinical proficiency and dedication to patient safety",
        ],
        benefits: parsedBenefits.length > 0 ? parsedBenefits : [
          "Tax-free competitive salary package",
          "Comprehensive medical insurance coverage",
          "Annual leave allowance and flight benefits",
        ],
        isUrgent: Boolean(isUrgent),
        status: "PENDING_REVIEW",
        submittedAt: now,
      },
      include: {
        specialty: true,
        country: true,
        city: true,
        employmentType: true,
      },
    });

    // Notify facility user
    await prisma.notification.create({
      data: {
        userId: user.id,
        type: "JOB_REVIEW",
        data: {
          title: "Job Requisition Submitted for Platform Review",
          body: `Your job requisition for '${newJob.title}' (REF: JO${String(newJob.referenceNumber).padStart(10, "0")}) has been submitted and is currently pending platform review.`,
          jobId: newJob.id,
          status: "PENDING_REVIEW",
        },
      },
    });

    const formattedRef = `JO${String(newJob.referenceNumber).padStart(10, "0")}`;

    res.status(201).json({
      status: "success",
      message: "Job requisition submitted successfully for platform review.",
      job: {
        id: newJob.id,
        referenceNumber: formattedRef,
        rawReferenceNumber: newJob.referenceNumber,
        title: newJob.title,
        status: newJob.status,
        specialty: newJob.specialty.nameEn,
        location: `${newJob.city.nameEn}, ${newJob.country.nameEn}`,
        positions: newJob.positions,
        submittedAt: newJob.submittedAt,
      },
    });
  } catch (error) {
    console.error("Facility submit job error:", error);
    res.status(500).json({ status: "error", message: "Failed to submit job requisition." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/facility/jobs
// List all jobs belonging to the authenticated facility with status filter
// ---------------------------------------------------------------------------
facilityRouter.get("/jobs", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;

    const facility = await prisma.facility.findUnique({
      where: { userId: user.id },
    });

    if (!facility) {
      res.status(404).json({ status: "error", message: "Facility record not found." });
      return;
    }

    const statusQuery = (req.query.status as string) || "ALL";

    const where: any = { facilityId: facility.id };
    if (statusQuery !== "ALL") {
      where.status = statusQuery;
    }

    const jobs = await prisma.job.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      include: {
        specialty: true,
        city: true,
        country: true,
        employmentType: true,
        salaryCurrency: true,
        salaryPeriod: true,
        healthcareType: { select: { nameEn: true, nameAr: true } },
        rank: { select: { nameEn: true, nameAr: true } },
        _count: { select: { candidates: { where: { status: { in: FACILITY_VISIBLE } } } } },
      },
    });

    const [quantityEnabled, progress] = await Promise.all([candidateRequestsAvailable(), latestRequestProgress(jobs.map((j) => j.id))]);

    res.json({
      status: "success",
      candidateRequestsEnabled: quantityEnabled,
      jobs: jobs.map((j) => ({
        id: j.id,
        referenceNumber: `JO${String(j.referenceNumber).padStart(10, "0")}`,
        rawReferenceNumber: j.referenceNumber,
        title: j.title,
        status: j.status,
        reviewNote: j.reviewNote,
        submittedAt: j.submittedAt,
        publishedAt: j.publishedAt,
        specialty: j.specialty.nameEn,
        category: j.healthcareType?.nameEn ?? null,
        level: j.rank?.nameEn ?? null,
        location: `${j.city.nameEn}, ${j.country.nameEn}`,
        positions: j.positions,
        minYearsExperience: j.minYearsExperience,
        salary:
          j.salaryMin && j.salaryMax
            ? `${j.salaryCurrency?.code ?? "SAR"} ${Number(j.salaryMin).toLocaleString()}–${Number(j.salaryMax).toLocaleString()}/${j.salaryPeriod?.nameEn ?? "mo"}`
            : "Competitive package",
        employmentType: j.employmentType.nameEn,
        isUrgent: j.isUrgent,
        applicantsCount: j._count.candidates,
        moreCandidatesRequestedAt: j.moreCandidatesRequestedAt,
        candidateRequest: progress.get(j.id) ?? null,
      })),
    });
  } catch (error) {
    console.error("Facility list jobs error:", error);
    res.status(500).json({ status: "error", message: "Failed to list facility jobs." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/facility/jobs/:id
// One of the facility's own jobs, in full, for editing. Includes the platform's reason when changes were requested.
// ---------------------------------------------------------------------------
facilityRouter.get("/jobs/:id", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    const job = await prisma.job.findFirst({
      where: { id: String(req.params.id), facility: { userId: user.id } },
      include: {
        specialty: true,
        country: true,
        city: true,
        employmentType: true,
        salaryPeriod: true,
        // Hospitals only see FORWARDED / SELECTED / HIRED candidates, anonymised
        candidates: {
          where: { status: { in: FACILITY_VISIBLE } },
          include: { anonymousSpecialty: { select: { nameEn: true } }, doctor: { select: { rankId: true, rank: { select: { nameEn: true } } } } },
          orderBy: [{ forwardedAt: "desc" }, { createdAt: "desc" }],
        },
      },
    });
    if (!job) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    res.json({
      status: "success",
      job: {
        id: job.id,
        referenceNumber: `JO${String(job.referenceNumber).padStart(10, "0")}`,
        title: job.title,
        status: job.status,
        reviewNote: job.reviewNote,
        reviewedAt: job.reviewedAt,
        canEdit: job.status === "CHANGES_REQUESTED",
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
        salaryPeriodId: job.salaryPeriodId,
        isUrgent: job.isUrgent,
        healthcareTypeId: job.healthcareTypeId,
        rankId: job.rankId,
        specialtyId: job.specialtyId,
        countryId: job.countryId,
        cityId: job.cityId,
        employmentTypeId: job.employmentTypeId,
        moreCandidatesRequestedAt: job.moreCandidatesRequestedAt,
        candidateRequest: (await latestRequestProgress([job.id])).get(job.id) ?? null,
        candidates: user.status === "APPROVED" ? job.candidates.map((c) => facilityCandidateView(c, job.rankId)) : [],
      },
    });
  } catch (error) {
    console.error("Facility get job error:", error);
    res.status(500).json({ status: "error", message: "Failed to load job." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/jobs/:id/request-more-candidates
// Asks the platform for more candidates on one of the facility's jobs.
// Once per 24 h per job (429 MORE_CANDIDATES_COOLDOWN with retryAt). Notifies platform admins.
// ---------------------------------------------------------------------------
const MORE_CANDIDATES_COOLDOWN_MS = 24 * 60 * 60 * 1000;

facilityRouter.post("/jobs/:id/request-more-candidates", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    if (user.status !== "APPROVED") {
      res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your facility account is not approved." });
      return;
    }
    const id = String(req.params.id);
    const job = UUID_RE.test(id)
      ? await prisma.job.findFirst({
          where: { id, facility: { userId: user.id } },
          select: { id: true, title: true, status: true, referenceNumber: true, facilityId: true, facility: { select: { name: true } } },
        })
      : null;
    if (!job) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    if (job.status !== "PUBLISHED") {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: "Candidates can only be requested for a published job." });
      return;
    }

    // Quantity + note need the prepared CandidateRequest table; without it the request stores a date only.
    const withQuantity = await candidateRequestsAvailable();
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!withQuantity && ((b.quantity !== undefined && b.quantity !== null && b.quantity !== "") || (typeof b.note === "string" && b.note.trim()))) {
      // Never drop what the hospital typed: refuse until the quantity table exists.
      res.status(503).json({ status: "error", code: "QUANTITY_REQUESTS_UNAVAILABLE", message: "Requests with a quantity or note are not available yet. Send the request without them, or try again later." });
      return;
    }
    const parsed = parseRequestBody(req.body);
    if (withQuantity && "error" in parsed) {
      res.status(400).json({ status: "error", code: "VALIDATION_ERROR", message: parsed.error });
      return;
    }
    const ask = withQuantity && !("error" in parsed) ? parsed : null;
    if (ask) {
      const open = (await latestRequestProgress([job.id])).get(job.id);
      if (open && !open.fulfilled) {
        res.status(409).json({
          status: "error",
          code: "REQUEST_OUTSTANDING",
          message: `Your request for ${open.quantity} candidate${open.quantity === 1 ? "" : "s"} is still in progress (${open.delivered} sent so far).`,
        });
        return;
      }
    }

    const now = new Date();
    const cutoff = new Date(now.getTime() - MORE_CANDIDATES_COOLDOWN_MS);
    const ref = `JO${String(job.referenceNumber).padStart(10, "0")}`;
    // Conditional update so two parallel requests cannot both pass the cooldown (the job row is the lock).
    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.job.updateMany({
        where: { id: job.id, OR: [{ moreCandidatesRequestedAt: null }, { moreCandidatesRequestedAt: { lte: cutoff } }] },
        data: { moreCandidatesRequestedAt: now },
      });
      if (count === 0) return null;

      const created = ask
        ? await tx.candidateRequest.create({
            data: { jobId: job.id, facilityId: job.facilityId, quantity: ask.quantity, note: ask.note, createdAt: now },
            select: { id: true },
          })
        : null;

      const admins = await tx.user.findMany({
        where: { role: "PLATFORM_ADMIN", status: "APPROVED" },
        select: { id: true },
      });
      if (admins.length > 0) {
        await tx.notification.createMany({
          data: admins.map((admin) => ({
            userId: admin.id,
            type: "MORE_CANDIDATES_REQUESTED" as const,
            data: {
              title: `More candidates requested: ${job.title}`,
              body: ask
                ? `${job.facility.name} asked for ${ask.quantity} more candidate${ask.quantity === 1 ? "" : "s"} on ${ref}.`
                : `${job.facility.name} asked for more candidates on ${ref}.`,
              jobId: job.id,
            },
          })),
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "MORE_CANDIDATES_REQUESTED",
          entityType: "Job",
          entityId: job.id,
          metadata: { quantity: ask?.quantity ?? null, hasNote: !!ask?.note, candidateRequestId: created?.id ?? null },
        },
      });
      return { requestId: created?.id ?? null };
    });

    if (!updated) {
      const current = await prisma.job.findUnique({ where: { id: job.id }, select: { moreCandidatesRequestedAt: true } });
      const last = current?.moreCandidatesRequestedAt ?? now;
      res.status(429).json({
        status: "error",
        code: "MORE_CANDIDATES_COOLDOWN",
        message: "You can ask for more candidates on this job once every 24 hours.",
        retryAt: new Date(last.getTime() + MORE_CANDIDATES_COOLDOWN_MS).toISOString(),
      });
      return;
    }

    res.json({ status: "success", moreCandidatesRequestedAt: now.toISOString(), candidateRequestId: updated.requestId, quantityEnabled: withQuantity });
  } catch (error) {
    console.error("Facility request more candidates error:", error);
    res.status(500).json({ status: "error", message: "Failed to request more candidates." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/facility/jobs/:id/close
// Closes a PUBLISHED job of this facility; waiting candidates become NOT_SELECTED (see closeJobAndSweep).
// ---------------------------------------------------------------------------
facilityRouter.post("/jobs/:id/close", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    if (user.status !== "APPROVED") {
      res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your facility account is not approved." });
      return;
    }
    const id = String(req.params.id);
    const job = UUID_RE.test(id)
      ? await prisma.job.findFirst({ where: { id, facility: { userId: user.id } }, select: { id: true, status: true } })
      : null;
    if (!job) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    const result = await prisma.$transaction((tx) => closeJobAndSweep(tx, job.id, { id: user.id, role: "FACILITY" }));
    if (!result) {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: "Only a published job can be closed." });
      return;
    }
    res.json({ status: "success", message: "Job closed.", job: { id: job.id, status: "CLOSED" } });
  } catch (error) {
    console.error("Facility close job error:", error);
    res.status(500).json({ status: "error", message: "Failed to close job." });
  }
});

// ---------------------------------------------------------------------------
// PATCH /api/facility/jobs/:id
// Edit and resubmit a job the platform sent back (CHANGES_REQUESTED -> PENDING_REVIEW).
// Any other state cannot be edited here. The job stays unpublished until an admin approves it again.
// ---------------------------------------------------------------------------
facilityRouter.patch("/jobs/:id", async (req: Request, res: Response) => {
  try {
    const user = (req as any).facilityUser;
    if (user.status !== "APPROVED") {
      res.status(403).json({ status: "error", code: "ACCOUNT_NOT_APPROVED", message: "Your facility account is not approved." });
      return;
    }
    const id = String(req.params.id);
    const job = await prisma.job.findFirst({ where: { id, facility: { userId: user.id } } });
    if (!job) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Job not found." });
      return;
    }
    if (job.status !== "CHANGES_REQUESTED") {
      res.status(409).json({
        status: "error",
        code: "INVALID_TRANSITION",
        message: "This job can only be edited when the platform has asked for changes.",
      });
      return;
    }

    const b = req.body ?? {};
    const bad = (field: string, message: string, code = "INVALID_INPUT") => res.status(400).json({ status: "error", code, field, message });
    const changes: Record<string, unknown> = {};
    const text = (field: string, value: unknown, required: boolean, max: number): string | null | undefined => {
      if (value === undefined) return undefined;
      const t = typeof value === "string" ? value.trim() : "";
      if (required && !t) { bad(field, `${field === "title" ? "Job title" : "Description"} is required.`); return undefined; }
      if (t.length > max) { bad(field, `That text is too long (max ${max} characters).`); return undefined; }
      return t || null;
    };

    if (b.title !== undefined) { const t = text("title", b.title, true, 200); if (t === undefined) return; changes.title = t; }
    if (b.description !== undefined) { const t = text("description", b.description, true, 10000); if (t === undefined) return; changes.description = t; }
    if (b.aboutHospital !== undefined) { const t = text("aboutHospital", b.aboutHospital, false, 5000); if (t === undefined) return; changes.aboutHospital = t; }
    for (const field of ["responsibilities", "requirements", "benefits"] as const) {
      if (b[field] !== undefined) {
        const items = parseTextList(b[field]);
        if (items.length === 0) return void bad(field, "Please keep at least one item.");
        changes[field] = items;
      }
    }
    if (b.positions !== undefined) changes.positions = Math.max(1, parseInt(String(b.positions), 10) || 1);
    if (b.minYearsExperience !== undefined) changes.minYearsExperience = b.minYearsExperience === null || b.minYearsExperience === "" ? null : Math.max(0, parseInt(String(b.minYearsExperience), 10) || 0);
    for (const field of ["salaryMin", "salaryMax"] as const) {
      if (b[field] !== undefined) changes[field] = b[field] === null || b[field] === "" ? null : Number(b[field]) || null;
    }
    if (b.salaryCurrencyCode !== undefined) changes.salaryCurrencyCode = b.salaryCurrencyCode ? String(b.salaryCurrencyCode).trim().toUpperCase() : null;
    if (b.salaryPeriodId !== undefined) changes.salaryPeriodId = b.salaryPeriodId ? String(b.salaryPeriodId) : null;
    if (b.isUrgent !== undefined) changes.isUrgent = Boolean(b.isUrgent);
    for (const field of ["specialtyId", "countryId", "cityId", "employmentTypeId"] as const) {
      if (b[field] !== undefined) {
        if (!b[field] || typeof b[field] !== "string") return void bad(field, "Please choose a value.");
        changes[field] = b[field];
      }
    }
    // Category and level: a category change without a (valid) level is rejected, never silently kept
    if (b.healthcareTypeId !== undefined) changes.healthcareTypeId = typeof b.healthcareTypeId === "string" && b.healthcareTypeId ? b.healthcareTypeId : null;
    if (b.rankId !== undefined) changes.rankId = typeof b.rankId === "string" && b.rankId ? b.rankId : null;

    // The job exactly as it would be saved: validate THIS content (not just the fields that were sent)
    const merged: Record<string, any> = { ...job, salaryMin: job.salaryMin === null ? null : Number(job.salaryMin), salaryMax: job.salaryMax === null ? null : Number(job.salaryMax), ...changes };
    const contentError = validateJobContent(merged as any);
    if (contentError) return void bad(contentError.field, contentError.message, "MISSING_FIELDS");
    const classificationError = await validateClassification(
      { healthcareTypeId: merged.healthcareTypeId, rankId: merged.rankId, specialtyId: merged.specialtyId },
      { healthcareTypeId: job.healthcareTypeId, rankId: job.rankId, specialtyId: job.specialtyId },
    );
    if (classificationError) return void bad(classificationError.field, classificationError.message, classificationError.code);

    // Only fields that actually differ count as changes
    const stored: Record<string, any> = { ...job, salaryMin: job.salaryMin === null ? null : Number(job.salaryMin), salaryMax: job.salaryMax === null ? null : Number(job.salaryMax) };
    const changedFields = Object.keys(changes).filter((k) => JSON.stringify(changes[k]) !== JSON.stringify(stored[k]));
    if (changedFields.length === 0) {
      res.status(400).json({ status: "error", code: "NO_CHANGES", message: "Please make at least one change before resubmitting." });
      return;
    }

    // Privacy review state belongs to the content that was reviewed: re-check the latest text and clear the old review.
    // Identity hits are recorded for the admin (field + reason only, never the text); an old "reviewed" mark never carries over.
    const facilityRow = await prisma.facility.findUniqueOrThrow({ where: { id: job.facilityId }, select: { name: true, officerName: true } });
    const identityHits = findIdentifyingText(
      { title: merged.title, description: merged.description, aboutHospital: merged.aboutHospital, responsibilities: merged.responsibilities, requirements: merged.requirements, benefits: merged.benefits },
      facilityRow,
    );

    const now = new Date();
    const previousReason = job.reviewNote;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.job.updateMany({
        where: { id, status: "CHANGES_REQUESTED", facility: { userId: user.id } },
        data: { ...(changes as any), status: "PENDING_REVIEW", submittedAt: now, reviewNote: null, identityReviewedAt: null, identityReviewedById: null, identityReviewNote: null },
      });
      if (claimed.count === 0) throw Object.assign(new Error("changed"), { code: "STATE_CHANGED" });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "JOB_RESUBMITTED",
          entityType: "Job",
          entityId: id,
          metadata: { jobTitle: (changes.title as string) ?? job.title, referenceNumber: job.referenceNumber, facilityId: job.facilityId, changedFields, previousReason, identityHits: identityHits as any, previousIdentityReview: job.identityReviewedAt ? { at: job.identityReviewedAt, by: job.identityReviewedById } : null },
        },
      });
      await tx.notification.create({
        data: {
          userId: user.id,
          type: "JOB_REVIEW",
          data: {
            title: "Job resubmitted for platform review",
            body: `Your updated job '${(changes.title as string) ?? job.title}' was resubmitted and is pending review.`,
            jobId: id,
            status: "PENDING_REVIEW",
          },
        },
      });
    });

    res.json({
      status: "success",
      message: "Job resubmitted for platform review. It stays private until it is approved.",
      changedFields,
      // Fields only (never the matched text): the job is public after approval, so it must not name the hospital or give contact details
      privacyWarnings: Array.from(new Set(identityHits.map((h) => h.field))),
    });
  } catch (error: any) {
    if (error?.code === "STATE_CHANGED") {
      res.status(409).json({ status: "error", code: "INVALID_TRANSITION", message: "This job was updated elsewhere. Reload and try again." });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ status: "error", code: "INVALID_INPUT", field: "cityId", message: "The selected city does not belong to the selected country." });
      return;
    }
    console.error("Facility resubmit job error:", error);
    res.status(500).json({ status: "error", message: "Failed to resubmit job." });
  }
});
