import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { getAuthenticatedUser } from "./auth";
import { completePlacementForItem, placementSuccessMessage } from "../lib/placement";
import { ITEM_DISCLOSURE_PENDING, ITEM_NEEDS_ADMIN, ITEM_OFFER_WAITING, ITEM_READY_TO_RECORD_HIRE, itemStage } from "../lib/hiring";
import { recruitmentFields } from "../lib/recruitment";
import { changeRecruitmentPermissions, closeCaseWithoutHire, RecruitmentActionError } from "../lib/recruitment-actions";

/** Send a controlled business error, or a generic 500. */
function sendActionError(res: Response, error: unknown, fallback: string) {
  if (error instanceof RecruitmentActionError) {
    res.status(error.httpStatus).json({ status: "error", code: error.code, message: error.message });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ status: "error", message: fallback });
}

export const adminHireRequestsRouter = Router();

// A hire-request item the platform must act on: decide identity disclosure, record a hire the candidate
// accepted, or close an item whose offer the candidate declined. No doctor consent step exists.
const ACTION_ITEM = ITEM_NEEDS_ADMIN;

// Middleware: Require PLATFORM_ADMIN role
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await getAuthenticatedUser(req, "admin");
    if (!user) {
      res.status(401).json({ status: "error", message: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    if (user.role !== "PLATFORM_ADMIN") {
      res.status(403).json({ status: "error", message: "Access restricted to platform administrators.", code: "FORBIDDEN" });
      return;
    }
    (req as any).adminUser = user;
    next();
  } catch (error) {
    console.error("Admin authorization error:", error);
    res.status(500).json({ status: "error", message: "Internal authentication error." });
  }
}

adminHireRequestsRouter.use(requireAdmin);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// POST /api/admin/hire-requests/items/:itemId/complete-placement   body: { note?: string }
// Works for every candidate (applied or recommended); see completePlacementForItem.
// ---------------------------------------------------------------------------
adminHireRequestsRouter.post("/items/:itemId/complete-placement", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const itemId = String(req.params.itemId);
    if (!UUID_RE.test(itemId)) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Hire request item not found." });
      return;
    }
    const rawNote = req.body?.note;
    const note = typeof rawNote === "string" && rawNote.trim() ? rawNote.trim().slice(0, 1000) : null;
    const result = await completePlacementForItem(itemId, adminUser.id, note);
    if (!result.ok) {
      res.status(result.httpStatus).json({ status: "error", code: result.code, message: result.message });
      return;
    }
    res.json({ status: "success", message: placementSuccessMessage(result.hireRequestCompleted), hireRequestCompleted: result.hireRequestCompleted });
  } catch (error) {
    console.error("Admin complete placement (item) error:", error);
    res.status(500).json({ status: "error", message: "Failed to complete placement." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/hire-requests/items/:itemId/close-without-hire   body: { note: string }
// The explicit, only way to terminate a case without a hire (reason required). Atomic and conditional:
// a concurrent "record hire" or second close gets 409. A pending offer is withdrawn; an accepted or declined
// answer is kept as the candidate gave it. Doctor and hospital get neutral notifications.
// ---------------------------------------------------------------------------
adminHireRequestsRouter.post("/items/:itemId/close-without-hire", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) : "";
    const r = await closeCaseWithoutHire(adminUser.id, String(req.params.itemId), note);
    res.json({ status: "success", message: `Candidate ${r.candidateCode} recorded as not hired.` });
  } catch (error) {
    sendActionError(res, error, "Failed to record the outcome.");
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/hire-requests
// List hire requests with items, consent status, and release status
// ---------------------------------------------------------------------------
adminHireRequestsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const { status, search, page = "1", limit = "20" } = req.query;
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(String(limit), 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (status && status !== "ALL") {
      // One status, or several separated by commas (the "Done" tab: COMPLETED,CANCELLED)
      const list = String(status).split(",").map((v) => v.trim()).filter(Boolean);
      where.status = list.length > 1 ? { in: list } : list[0];
    }
    if (search) {
      const q = String(search).trim();
      where.OR = [
        { job: { title: { contains: q, mode: "insensitive" } } },
        { facility: { name: { contains: q, mode: "insensitive" } } },
        { items: { some: { jobCandidate: { candidateCode: { contains: q, mode: "insensitive" } } } } },
      ];
    }
    // Requests that need something from someone right now (the same definitions the Overview counts use)
    const attention = String(req.query.attention ?? "");
    if (attention === "decision") where.items = { some: ITEM_DISCLOSURE_PENDING };
    if (attention === "offer") where.items = { some: ITEM_OFFER_WAITING };
    if (attention === "complete") where.items = { some: ITEM_READY_TO_RECORD_HIRE };
    // Simple tabs: "action" = the platform must act (approve a release or record a hire); "waiting" = open, nothing for the platform yet
    if (attention === "action") where.items = { some: ACTION_ITEM };
    if (attention === "waiting") {
      where.status = { in: ["SUBMITTED", "IN_COORDINATION"] };
      where.NOT = { items: { some: ACTION_ITEM } };
    }

    const [
      hireRequests,
      totalCount,
      pendingCount,
      inCoordinationCount,
      completedCount,
      cancelledCount,
      offerWaitingCount,
      pendingReleaseCount,
      placementsReadyCount,
      actionCount,
      waitingCount,
    ] = await Promise.all([
        prisma.hireRequest.findMany({
          where,
          include: {
            facility: {
              select: { id: true, name: true, officerName: true, city: { select: { nameEn: true } }, country: { select: { nameEn: true } }, user: { select: { email: true, status: true } } },
            },
            job: {
              select: {
                id: true,
                title: true,
                referenceNumber: true,
                city: { select: { nameEn: true } },
                country: { select: { nameEn: true } },
              },
            },
            items: {
              include: {
                jobCandidate: {
                  select: {
                    id: true,
                    applicationId: true,
                    candidateCode: true,
                    anonymousJobTitle: true,
                    anonymousYearsOfExperience: true,
                    anonymousSpecialty: { select: { nameEn: true } },
                    status: true,
                  },
                },
                identityRelease: {
                  select: {
                    id: true,
                    status: true,
                    decidedAt: true,
                    revokedAt: true,
                    revocationReason: true,
                    doctorIdentityVisible: true,
                    hospitalIdentityVisible: true,
                    communicationEnabled: true,
                    conversation: { select: { id: true, status: true } },
                  },
                },
              },
            },
          },
          orderBy: { submittedAt: "desc" },
          skip,
          take: limitNum,
        }),
        prisma.hireRequest.count({ where }),
        prisma.hireRequest.count({ where: { status: "SUBMITTED" } }),
        prisma.hireRequest.count({ where: { status: "IN_COORDINATION" } }),
        prisma.hireRequest.count({ where: { status: "COMPLETED" } }),
        prisma.hireRequest.count({ where: { status: "CANCELLED" } }),
        // Offers waiting on the candidate, disclosures waiting on the admin, and hires ready to record.
        prisma.hireRequestItem.count({ where: ITEM_OFFER_WAITING }),
        prisma.hireRequestItem.count({ where: ITEM_DISCLOSURE_PENDING }),
        prisma.hireRequestItem.count({ where: ITEM_READY_TO_RECORD_HIRE }),
        prisma.hireRequest.count({ where: { items: { some: ACTION_ITEM } } }),
        prisma.hireRequest.count({ where: { status: { in: ["SUBMITTED", "IN_COORDINATION"] }, NOT: { items: { some: ACTION_ITEM } } } }),
      ]);

    res.json({
      status: "success",
      hireRequests: hireRequests.map((hr) => ({
        id: hr.id,
        facility: {
          id: hr.facility.id,
          name: hr.facility.name,
          officerName: hr.facility.officerName,
          email: hr.facility.user.email,
          status: hr.facility.user.status,
          location: [hr.facility.city?.nameEn, hr.facility.country?.nameEn].filter(Boolean).join(", "),
        },
        job: {
          id: hr.job.id,
          ref: `JO${String(hr.job.referenceNumber).padStart(10, "0")}`,
          title: hr.job.title,
          location: `${hr.job.city.nameEn}, ${hr.job.country.nameEn}`,
        },
        status: hr.status,
        facilityNote: hr.facilityNote,
        submittedAt: hr.submittedAt,
        itemsCount: hr.items.length,
        items: hr.items.map((it) => ({
          id: it.id,
          candidateId: it.jobCandidateId,
          applicationId: it.jobCandidate.applicationId,
          candidateCode: it.jobCandidate.candidateCode,
          jobTitle: it.jobCandidate.anonymousJobTitle,
          specialty: it.jobCandidate.anonymousSpecialty.nameEn,
          yearsOfExperience: it.jobCandidate.anonymousYearsOfExperience,
          status: it.status,
          stage: itemStage(it),
          recruitment: recruitmentFields({ status: it.jobCandidate.status }, it, "ADMIN"),
          offer: { status: it.offerStatus, offeredAt: it.offeredAt, respondedAt: it.offerRespondedAt },
          identityRelease: it.identityRelease
            ? {
                id: it.identityRelease.id,
                status: it.identityRelease.status,
                doctorIdentityVisible: it.identityRelease.doctorIdentityVisible,
                hospitalIdentityVisible: it.identityRelease.hospitalIdentityVisible,
                communicationEnabled: it.identityRelease.communicationEnabled,
                decidedAt: it.identityRelease.decidedAt,
                revokedAt: it.identityRelease.revokedAt,
                conversationId: it.identityRelease.conversation?.id || null,
                conversationStatus: it.identityRelease.conversation?.status || null,
              }
            : null,
        })),
      })),
      meta: {
        page: pageNum,
        limit: limitNum,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limitNum),
        offerWaitingCount,
        pendingReleaseCount,
        placementsReadyCount,
        tabs: { action: actionCount, waiting: waitingCount, done: completedCount + cancelledCount },
        counts: {
          submitted: pendingCount,
          inCoordination: inCoordinationCount,
          completed: completedCount,
          cancelled: cancelledCount,
        },
      },
    });
  } catch (error) {
    console.error("Admin list hire requests error:", error);
    res.status(500).json({ status: "error", message: "Failed to load hire requests." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/admin/hire-requests/:id
// Get full detail of hire request
// ---------------------------------------------------------------------------
adminHireRequestsRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);

    const hireRequest = await prisma.hireRequest.findUnique({
      where: { id },
      include: {
        facility: {
          include: {
            country: true,
            city: true,
            user: { select: { id: true, email: true, status: true, createdAt: true } },
          },
        },
        job: {
          include: {
            specialty: true,
            city: true,
            country: true,
          },
        },
        coordinator: { select: { id: true, displayName: true, email: true } },
        items: {
          include: {
            jobCandidate: {
              include: {
                anonymousSpecialty: true,
                doctor: {
                  include: {
                    user: { select: { id: true, email: true, mobileE164: true, status: true } },
                    primarySpecialty: true,
                    nationality: true,
                    residenceCountry: true,
                    nationalityCountry: true,
                  },
                },
              },
            },
            identityRelease: {
              include: {
                decidedBy: { select: { id: true, displayName: true, email: true } },
                conversation: {
                  include: {
                    participants: {
                      include: {
                        user: { select: { id: true, displayName: true, role: true } },
                      },
                    },
                    messages: {
                      orderBy: { createdAt: "desc" },
                      take: 5,
                      include: {
                        sender: { select: { id: true, displayName: true, role: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!hireRequest) {
      res.status(404).json({ status: "error", message: "Hire request not found." });
      return;
    }

    // Everything that happened to this request's identity releases and placements, oldest first
    const releaseIds = hireRequest.items.map((it) => it.identityRelease?.id).filter((x): x is string => !!x);
    const itemIds = hireRequest.items.map((it) => it.id);
    const historyRows = await prisma.auditLog.findMany({
      where: { OR: [{ entityType: "IdentityRelease", entityId: { in: releaseIds } }, { entityType: "HireRequestItem", entityId: { in: itemIds } }] },
      orderBy: { createdAt: "asc" },
      include: { actor: { select: { displayName: true, email: true, role: true } } },
    });
    const codeByEntity = new Map<string, string>();
    for (const it of hireRequest.items) {
      codeByEntity.set(it.id, it.jobCandidate.candidateCode);
      if (it.identityRelease) codeByEntity.set(it.identityRelease.id, it.jobCandidate.candidateCode);
    }

    // Detail exposes each applicant's doctor identity/contact to the platform admin
    await recordAdminIdentityRead({
      actorId: (req as any).adminUser.id,
      entityType: "HireRequest",
      entityIds: [hireRequest.id],
      context: "GET /api/admin/hire-requests/:id",
    });

    res.json({
      status: "success",
      hireRequest: {
        id: hireRequest.id,
        status: hireRequest.status,
        facilityNote: hireRequest.facilityNote,
        submittedAt: hireRequest.submittedAt,
        closedAt: hireRequest.closedAt,
        facility: {
          id: hireRequest.facility.id,
          accountId: hireRequest.facility.user.id,
          name: hireRequest.facility.name,
          type: hireRequest.facility.type,
          officerName: hireRequest.facility.officerName,
          email: hireRequest.facility.user.email,
          phone: `${hireRequest.facility.officerPhoneCountryCode ?? ""} ${hireRequest.facility.officerPhone ?? ""}`.trim(),
          accountStatus: hireRequest.facility.user.status,
          country: hireRequest.facility.country?.nameEn,
          city: hireRequest.facility.city?.nameEn,
        },
        job: {
          id: hireRequest.job.id,
          ref: `JO${String(hireRequest.job.referenceNumber).padStart(10, "0")}`,
          title: hireRequest.job.title,
          specialty: hireRequest.job.specialty.nameEn,
          location: `${hireRequest.job.city.nameEn}, ${hireRequest.job.country.nameEn}`,
        },
        coordinator: hireRequest.coordinator
          ? { id: hireRequest.coordinator.id, name: hireRequest.coordinator.displayName || hireRequest.coordinator.email }
          : null,
        history: historyRows.map((h) => {
          const m = (h.metadata ?? {}) as Record<string, any>;
          const reason = [m.reason, m.rejectionReason, m.decisionNote, m.note].find((v) => typeof v === "string" && v.trim()) ?? null;
          return { action: h.action, at: h.createdAt, candidateCode: codeByEntity.get(h.entityId) ?? null, actor: h.actor ? (h.actor.displayName ?? h.actor.email) : "System", actorRole: h.actor?.role ?? null, reason };
        }),
        items: hireRequest.items.map((it) => {
          const release = it.identityRelease;
          const app = it.jobCandidate;
          const doctor = app.doctor;

          return {
            id: it.id,
            status: it.status,
            stage: itemStage(it),
            createdAt: it.createdAt,
            closedAt: it.closedAt,
            // Employment offer: made by the hospital, answered only by the candidate.
            offer: {
              status: it.offerStatus,
              offeredAt: it.offeredAt,
              note: it.offerNote,
              respondedAt: it.offerRespondedAt,
              responseNote: it.offerResponseNote,
            },
            application: {
              id: app.applicationId,
              candidateId: app.id,
              source: app.source,
              candidateCode: app.candidateCode,
              anonymousJobTitle: app.anonymousJobTitle,
              specialty: app.anonymousSpecialty.nameEn,
              yearsOfExperience: app.anonymousYearsOfExperience,
              status: app.status,
              doctor: {
                id: doctor.id,
                userId: doctor.userId,
                fullName: doctor.fullName,
                email: doctor.user.email,
                phone: doctor.user.mobileE164,
                status: doctor.user.status,
                nationality: doctor.nationalityCountry?.nameEn ?? doctor.nationality?.nameEn,
              },
            },
            recruitment: recruitmentFields({ status: app.status }, it, "ADMIN"),
            identityRelease: release
              ? {
                  id: release.id,
                  status: release.status,
                  doctorIdentityVisible: release.doctorIdentityVisible,
                  hospitalIdentityVisible: release.hospitalIdentityVisible,
                  communicationEnabled: release.communicationEnabled,
                  permissionsChangedAt: {
                    doctorIdentity: release.doctorIdentityChangedAt,
                    hospitalIdentity: release.hospitalIdentityChangedAt,
                    communication: release.communicationChangedAt,
                  },
                  decidedAt: release.decidedAt,
                  decisionNote: release.decisionNote,
                  decidedBy: release.decidedBy
                    ? { id: release.decidedBy.id, name: release.decidedBy.displayName || release.decidedBy.email }
                    : null,
                  revokedAt: release.revokedAt,
                  revocationReason: release.revocationReason,
                  conversation: release.conversation
                    ? {
                        id: release.conversation.id,
                        status: release.conversation.status,
                        readOnlyAt: release.conversation.readOnlyAt,
                        participants: release.conversation.participants.map((p) => ({
                          userId: p.userId,
                          role: p.role,
                          name: p.user.displayName || p.role,
                        })),
                        recentMessagesCount: release.conversation.messages.length,
                      }
                    : null,
                }
              : null,
          };
        }),
      },
    });
  } catch (error) {
    console.error("Admin get hire request error:", error);
    res.status(500).json({ status: "error", message: "Failed to retrieve hire request details." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/admin/hire-requests/releases/:id/permissions
//   body: { doctorIdentity?: boolean, hospitalIdentity?: boolean, communication?: boolean, note?: string }
// Recruitment V2: the admin controls three reversible permissions for one case. Never closes the case.
// Revoking an identity pauses communication and withdraws a pending offer (answered offers stay).
// ---------------------------------------------------------------------------
adminHireRequestsRouter.post("/releases/:id/permissions", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const body = req.body ?? {};
    const pick = (v: unknown) => (typeof v === "boolean" ? v : undefined);
    const changes = { doctorIdentity: pick(body.doctorIdentity), hospitalIdentity: pick(body.hospitalIdentity), communication: pick(body.communication) };
    if (changes.doctorIdentity === undefined && changes.hospitalIdentity === undefined && changes.communication === undefined) {
      res.status(400).json({ status: "error", code: "VALIDATION_ERROR", message: "Send at least one of doctorIdentity, hospitalIdentity, communication (true/false)." });
      return;
    }
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 1000) : null;
    const r = await changeRecruitmentPermissions(adminUser.id, String(req.params.id), changes, note, "PERMISSIONS");
    res.json({ status: "success", permissions: r.after, previous: r.before, conversationId: r.conversationId, offerWithdrawn: r.offerWithdrawn });
  } catch (error) {
    sendActionError(res, error, "Failed to update the permissions.");
  }
});

// ---------------------------------------------------------------------------
// Legacy endpoints (kept for compatibility; they go through the same rules):
//   approve -> grants the doctor's identity only (no longer the hospital identity or the chat)
//   reject  -> only while the doctor's identity was never disclosed and the case is open; records the
//              decision and keeps the case open (close it explicitly with close-without-hire)
//   revoke  -> suspends all three permissions; the case stays open (no longer cancels the item)
// ---------------------------------------------------------------------------
adminHireRequestsRouter.post("/releases/:id/approve", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const note = typeof req.body?.decisionNote === "string" && req.body.decisionNote.trim() ? req.body.decisionNote.trim().slice(0, 1000) : null;
    const releaseId = String(req.params.id);
    const current = /^[0-9a-f-]{36}$/i.test(releaseId) ? await prisma.identityRelease.findUnique({ where: { id: releaseId }, select: { doctorIdentityVisible: true } }) : null;
    if (current?.doctorIdentityVisible) {
      res.status(400).json({ status: "error", code: "ALREADY_DISCLOSED", message: "The candidate's identity is already disclosed." });
      return;
    }
    const r = await changeRecruitmentPermissions(adminUser.id, releaseId, { doctorIdentity: true }, note, "LEGACY_APPROVE");
    res.json({
      status: "success",
      message: "Candidate identity disclosed to the hospital. Hospital identity and chat are separate permissions.",
      identityReleaseId: releaseId,
      conversationId: r.conversationId,
      permissions: r.after,
    });
  } catch (error) {
    sendActionError(res, error, "Failed to approve identity release.");
  }
});

adminHireRequestsRouter.post("/releases/:id/reject", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const releaseId = String(req.params.id);
    const decisionNote = typeof req.body?.decisionNote === "string" && req.body.decisionNote.trim() ? req.body.decisionNote.trim().slice(0, 1000) : "Disclosure declined by the platform.";
    if (!/^[0-9a-f-]{36}$/i.test(releaseId)) {
      res.status(404).json({ status: "error", code: "NOT_FOUND", message: "Identity release record not found." });
      return;
    }
    const now = new Date();
    // Conditional: only a never-disclosed release on an open case can be declined.
    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.identityRelease.updateMany({
        where: { id: releaseId, status: "PENDING", doctorIdentityVisible: false, hireRequestItem: { closedAt: null } },
        data: { decidedById: adminUser.id, decidedAt: now, decisionNote },
      });
      if (r.count === 0) return false;
      await tx.auditLog.create({
        data: { actorId: adminUser.id, action: "IDENTITY_RELEASE_REJECTED", entityType: "IdentityRelease", entityId: releaseId, metadata: { decisionNote, caseKeptOpen: true } },
      });
      return true;
    });
    if (!updated) {
      const exists = await prisma.identityRelease.findUnique({ where: { id: releaseId }, select: { id: true } });
      res.status(exists ? 409 : 404).json({
        status: "error",
        code: exists ? "INVALID_TRANSITION" : "NOT_FOUND",
        message: exists ? "Only an undisclosed candidate on an open case can be declined." : "Identity release record not found.",
      });
      return;
    }
    res.json({ status: "success", message: "Disclosure declined. The case stays open; close it with a reason if the candidate will not continue." });
  } catch (error) {
    sendActionError(res, error, "Failed to reject identity release.");
  }
});

adminHireRequestsRouter.post("/releases/:id/revoke", async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).adminUser;
    const note = typeof req.body?.reasonNote === "string" && req.body.reasonNote.trim() ? req.body.reasonNote.trim().slice(0, 1000) : null;
    const r = await changeRecruitmentPermissions(
      adminUser.id,
      String(req.params.id),
      { doctorIdentity: false, hospitalIdentity: false, communication: false },
      note,
      "LEGACY_REVOKE",
    );
    res.json({
      status: "success",
      message: "Profile sharing and chat suspended. The recruitment case stays open.",
      permissions: r.after,
      offerWithdrawn: r.offerWithdrawn,
    });
  } catch (error) {
    sendActionError(res, error, "Failed to revoke identity release.");
  }
});
