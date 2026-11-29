/**
 * Recruitment V2 state changes shared by the new and the legacy endpoints.
 * Every change runs in one transaction with a row lock or a conditional update, writes an audit row,
 * and returns a controlled business error (RecruitmentActionError) instead of a database error.
 */
import { prisma } from "./prisma";
import { syncCandidateFromItem } from "./candidates";

export class RecruitmentActionError extends Error {
  constructor(public httpStatus: 400 | 403 | 404 | 409, public code: string, message: string) {
    super(message);
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export interface PermissionChanges {
  doctorIdentity?: boolean;
  hospitalIdentity?: boolean;
  communication?: boolean;
}

export interface PermissionChangeResult {
  before: { doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean };
  after: { doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean };
  conversationId: string | null;
  offerWithdrawn: boolean;
}

const jobRefOf = (n: number) => `JO${String(n).padStart(10, "0")}`;

/**
 * Change the privacy permissions of one case. Never closes the case.
 * Revoking either identity disables communication and withdraws a pending offer (accepted/declined offers
 * are history and stay as answered). Enabling communication requires both identities; the conversation is
 * created on first enable and kept (paused, not closed) afterwards.
 */
export async function changeRecruitmentPermissions(
  adminId: string,
  releaseId: string,
  changes: PermissionChanges,
  note: string | null,
  source: "PERMISSIONS" | "LEGACY_APPROVE" | "LEGACY_REVOKE",
): Promise<PermissionChangeResult> {
  if (!/^[0-9a-f-]{36}$/i.test(releaseId)) throw new RecruitmentActionError(404, "NOT_FOUND", "Recruitment case not found.");
  return prisma.$transaction(async (tx) => {
    // Serialize with offers and other permission changes on the same case.
    await tx.$queryRaw`SELECT "id" FROM "IdentityRelease" WHERE "id" = ${releaseId}::uuid FOR UPDATE`;
    const release = await tx.identityRelease.findUnique({
      where: { id: releaseId },
      include: {
        conversation: { select: { id: true, status: true } },
        hireRequestItem: {
          include: {
            hireRequest: {
              select: {
                id: true,
                job: { select: { id: true, title: true, referenceNumber: true } },
                facility: { select: { id: true, userId: true, user: { select: { status: true } } } },
              },
            },
            jobCandidate: { select: { id: true, candidateCode: true, doctor: { select: { userId: true } } } },
          },
        },
      },
    });
    if (!release) throw new RecruitmentActionError(404, "NOT_FOUND", "Recruitment case not found.");
    const item = release.hireRequestItem;
    const before = {
      doctorIdentityVisible: release.doctorIdentityVisible,
      hospitalIdentityVisible: release.hospitalIdentityVisible,
      communicationEnabled: release.communicationEnabled,
    };
    const next = {
      doctorIdentityVisible: changes.doctorIdentity ?? before.doctorIdentityVisible,
      hospitalIdentityVisible: changes.hospitalIdentity ?? before.hospitalIdentityVisible,
      communicationEnabled: changes.communication ?? before.communicationEnabled,
    };
    const granting =
      (next.doctorIdentityVisible && !before.doctorIdentityVisible) ||
      (next.hospitalIdentityVisible && !before.hospitalIdentityVisible) ||
      (next.communicationEnabled && !before.communicationEnabled);

    if (granting && release.status === "REVOKED") {
      throw new RecruitmentActionError(409, "CASE_TERMINATED", "This recruitment case was terminated; permissions cannot be granted.");
    }
    if (granting && item.closedAt) {
      throw new RecruitmentActionError(409, "CASE_CLOSED", "This recruitment case is completed and archived; permissions cannot be granted.");
    }
    if (granting && item.hireRequest.facility.user.status !== "APPROVED") {
      throw new RecruitmentActionError(409, "FACILITY_NOT_APPROVED", "The hospital account is not approved.");
    }
    if (changes.communication === true && !(next.doctorIdentityVisible && next.hospitalIdentityVisible)) {
      throw new RecruitmentActionError(409, "COMMUNICATION_REQUIRES_IDENTITIES", "Enable both identities before enabling communication.");
    }
    if (next.communicationEnabled && !before.communicationEnabled && release.conversation?.status === "READ_ONLY") {
      throw new RecruitmentActionError(409, "CONVERSATION_CLOSED", "This conversation was closed permanently and cannot be resumed.");
    }
    // Revoking an identity always pauses communication.
    if (!next.doctorIdentityVisible || !next.hospitalIdentityVisible) next.communicationEnabled = false;

    const changed = (k: keyof typeof next) => next[k] !== before[k];
    if (!changed("doctorIdentityVisible") && !changed("hospitalIdentityVisible") && !changed("communicationEnabled")) {
      return { before, after: next, conversationId: release.conversation?.id ?? null, offerWithdrawn: false };
    }
    const now = new Date();
    await tx.identityRelease.update({
      where: { id: release.id },
      data: {
        doctorIdentityVisible: next.doctorIdentityVisible,
        hospitalIdentityVisible: next.hospitalIdentityVisible,
        communicationEnabled: next.communicationEnabled,
        ...(changed("doctorIdentityVisible") ? { doctorIdentityChangedAt: now } : {}),
        ...(changed("hospitalIdentityVisible") ? { hospitalIdentityChangedAt: now } : {}),
        ...(changed("communicationEnabled") ? { communicationChangedAt: now } : {}),
        permissionsChangedById: adminId,
        // The first doctor-identity grant is the legacy "approval" (existing triggers rely on APPROVED).
        ...(next.doctorIdentityVisible && release.status !== "APPROVED"
          ? { status: "APPROVED" as const, decidedById: adminId, decidedAt: now, decisionNote: note }
          : {}),
      },
    });

    // First disclosure moves the case into coordination (unchanged lifecycle semantics).
    if (next.doctorIdentityVisible && !item.closedAt && (item.status === "REQUESTED" || item.status === "IN_COORDINATION")) {
      await tx.hireRequestItem.updateMany({ where: { id: item.id, closedAt: null, status: { in: ["REQUESTED", "IN_COORDINATION"] } }, data: { status: "AGREED" } });
      await tx.hireRequest.updateMany({ where: { id: item.hireRequestId, status: "SUBMITTED" }, data: { status: "IN_COORDINATION", coordinatorId: adminId } });
    }

    // An identity was revoked: a pending offer is no longer actionable.
    let offerWithdrawn = false;
    const identityRevoked = (before.doctorIdentityVisible && !next.doctorIdentityVisible) || (before.hospitalIdentityVisible && !next.hospitalIdentityVisible);
    if (identityRevoked) {
      const w = await tx.hireRequestItem.updateMany({ where: { id: item.id, offerStatus: "PENDING" }, data: { offerStatus: "WITHDRAWN" } });
      offerWithdrawn = w.count > 0;
    }

    // Communication enabled for the first time: create the three-party conversation.
    let conversationId = release.conversation?.id ?? null;
    if (next.communicationEnabled && !conversationId) {
      const conv = await tx.conversation.create({ data: { identityReleaseId: release.id, status: "ACTIVE" } });
      conversationId = conv.id;
      await tx.conversationParticipant.createMany({
        data: [
          { conversationId: conv.id, userId: item.jobCandidate.doctor.userId, role: "DOCTOR", joinedAt: now },
          { conversationId: conv.id, userId: item.hireRequest.facility.userId, role: "FACILITY", joinedAt: now },
          { conversationId: conv.id, userId: adminId, role: "PLATFORM", joinedAt: now },
        ],
        skipDuplicates: true,
      });
      await tx.message.create({
        data: {
          conversationId: conv.id,
          senderId: adminId,
          body: `Welcome. Health Arabia opened this chat for '${item.hireRequest.job.title}'. Please keep all contact within this chat.`,
        },
      });
    } else if (next.communicationEnabled && conversationId) {
      // Resuming: the admin is a participant so they can moderate.
      await tx.conversationParticipant.createMany({ data: [{ conversationId, userId: adminId, role: "PLATFORM", joinedAt: now }], skipDuplicates: true });
    }

    // Privacy-safe notifications (no names, no contact details, no source).
    const doctorUserId = item.jobCandidate.doctor.userId;
    const facilityUserId = item.hireRequest.facility.userId;
    const code = item.jobCandidate.candidateCode;
    const job = item.hireRequest.job;
    const notes: Array<{ userId: string; title: string; body: string; type?: "EMPLOYMENT_OFFER" }> = [];
    if (changed("doctorIdentityVisible")) {
      notes.push(next.doctorIdentityVisible
        ? { userId: facilityUserId, title: "Candidate profile available", body: `Health Arabia shared candidate ${code}'s profile for ${job.title}.` }
        : { userId: facilityUserId, title: "Candidate profile unavailable", body: `Candidate ${code}'s profile is no longer available.` });
    }
    if (changed("hospitalIdentityVisible")) {
      notes.push(next.hospitalIdentityVisible
        ? { userId: doctorUserId, title: "Hospital details available", body: `Health Arabia shared the hospital's details for ${job.title}.` }
        : { userId: doctorUserId, title: "Hospital details unavailable", body: `The hospital's details for ${job.title} are no longer available.` });
    }
    if (changed("communicationEnabled")) {
      const t = next.communicationEnabled ? "Chat available" : "Chat paused";
      notes.push({ userId: doctorUserId, title: t, body: next.communicationEnabled ? `You can now chat about ${job.title} through Health Arabia.` : `The chat about ${job.title} is paused.` });
      notes.push({ userId: facilityUserId, title: t, body: next.communicationEnabled ? `You can now chat about candidate ${code} through Health Arabia.` : `The chat about candidate ${code} is paused.` });
    }
    if (offerWithdrawn) {
      notes.push({ userId: doctorUserId, title: "Offer withdrawn", body: `The employment offer for ${job.title} was withdrawn.`, type: "EMPLOYMENT_OFFER" });
      notes.push({ userId: facilityUserId, title: "Offer withdrawn", body: `Your offer to candidate ${code} was withdrawn because profile sharing changed.` });
    }
    if (notes.length) {
      await tx.notification.createMany({
        data: notes.map((n) => ({
          userId: n.userId,
          type: n.type ?? ("HIRE_REQUEST_UPDATE" as const),
          data: { title: n.title, body: n.body, hireRequestItemId: item.id, jobRef: jobRefOf(job.referenceNumber), safe: true },
        })),
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: "RECRUITMENT_PERMISSIONS_CHANGED",
        entityType: "IdentityRelease",
        entityId: release.id,
        metadata: { source, before, after: next, note, offerWithdrawn, hireRequestItemId: item.id, candidateId: item.jobCandidate.id },
      },
    });
    return { before, after: next, conversationId, offerWithdrawn };
  });
}

/**
 * Explicitly close a case without a hire (reason required). The only lifecycle action that terminates a case.
 * A pending offer is withdrawn; an accepted or declined answer is kept as the candidate gave it.
 * Conditional on the item still being open, so a concurrent "record hire" or close gets a clean 409.
 */
export async function closeCaseWithoutHire(adminId: string, itemId: string, note: string) {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw new RecruitmentActionError(404, "NOT_FOUND", "Recruitment case not found.");
  if (!note.trim()) throw new RecruitmentActionError(400, "NOTE_REQUIRED", "Write why this candidate was not hired.");
  return prisma.$transaction(async (tx: Tx) => {
    const item = await tx.hireRequestItem.findUnique({
      where: { id: itemId },
      include: {
        identityRelease: { select: { id: true, status: true } },
        jobCandidate: { select: { id: true, candidateCode: true, doctor: { select: { userId: true } } } },
        hireRequest: { select: { id: true, job: { select: { title: true } }, facility: { select: { userId: true } } } },
      },
    });
    if (!item) throw new RecruitmentActionError(404, "NOT_FOUND", "Recruitment case not found.");
    const now = new Date();
    // Claim the open item first: the first of "close" and "record hire" wins.
    const claimed = await tx.hireRequestItem.updateMany({
      where: { id: item.id, closedAt: null },
      data: { status: "REJECTED", decidedAt: now, closedAt: now },
    });
    if (claimed.count === 0) throw new RecruitmentActionError(409, "CASE_ALREADY_CLOSED", "This recruitment case is already closed.");

    await tx.hireRequestItem.updateMany({ where: { id: item.id, offerStatus: "PENDING" }, data: { offerStatus: "WITHDRAWN" } });
    const release = item.identityRelease;
    if (release?.status === "APPROVED") {
      // Terminal: ends access permanently and makes the chat read-only (history kept).
      await tx.identityRelease.update({
        where: { id: release.id },
        data: {
          status: "REVOKED", revokedAt: now, revocationReason: "PLATFORM_DECISION", decisionNote: note,
          doctorIdentityVisible: false, hospitalIdentityVisible: false, communicationEnabled: false, permissionsChangedById: adminId,
        },
      });
    } else if (release?.status === "PENDING") {
      await tx.identityRelease.update({
        where: { id: release.id },
        data: { status: "REJECTED", decidedById: adminId, decidedAt: now, decisionNote: note, hospitalIdentityVisible: false, communicationEnabled: false },
      });
    }
    await syncCandidateFromItem(tx, item.id);
    await tx.jobCandidate.update({ where: { id: item.jobCandidateId }, data: { decisionNote: note, decidedById: adminId, decidedAt: now } });

    const items: Array<{ status: string; closedAt: Date | null }> = await tx.hireRequestItem.findMany({
      where: { hireRequestId: item.hireRequestId },
      select: { status: true, closedAt: true },
    });
    if (items.every((i) => i.closedAt)) {
      await tx.hireRequest.updateMany({
        where: { id: item.hireRequestId, closedAt: null },
        data: { status: items.some((i) => i.status === "HIRED") ? "COMPLETED" : "CANCELLED", closedAt: now },
      });
    }

    // Neutral notifications: never the internal reason, never names.
    await tx.notification.createMany({
      data: [
        {
          userId: item.jobCandidate.doctor.userId,
          type: "APPLICATION_UPDATE" as const,
          data: { title: "Opportunity closed", body: `The opportunity for ${item.hireRequest.job.title} has closed.`, hireRequestItemId: item.id, safe: true },
        },
        {
          userId: item.hireRequest.facility.userId,
          type: "HIRE_REQUEST_UPDATE" as const,
          data: { title: "Candidate closed", body: `Health Arabia closed candidate ${item.jobCandidate.candidateCode} for ${item.hireRequest.job.title}.`, hireRequestItemId: item.id, safe: true },
        },
      ],
    });
    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: "HIRE_ITEM_CLOSED_WITHOUT_HIRE",
        entityType: "HireRequestItem",
        entityId: item.id,
        metadata: { note, offerStatus: item.offerStatus, candidateId: item.jobCandidateId },
      },
    });
    return { candidateCode: item.jobCandidate.candidateCode };
  });
}
