import { prisma } from "./prisma";
import { syncCandidateFromItem } from "./candidates";

/**
 * Complete a placement for one hire-request item. Shared by
 * POST /admin/hire-requests/items/:itemId/complete-placement and the older
 * POST /admin/applications/:id/complete-placement (which resolves the latest item first).
 *
 * Requires the item AGREED, its identity release APPROVED with consent GRANTED, and the group chat created.
 * item -> HIRED (closed), candidate -> HIRED, hire request -> COMPLETED once all of its items are final.
 * The conversation and its history are kept unchanged.
 */
export type PlacementResult =
  | { ok: true; hireRequestCompleted: boolean }
  | { ok: false; httpStatus: 404 | 409; code: "NOT_FOUND" | "PLACEMENT_NOT_READY" | "PLACEMENT_CONFLICT"; message: string };

class PlacementConflict extends Error {}
const FINAL_ITEM_STATUSES = ["HIRED", "REJECTED", "WITHDRAWN", "CANCELLED"] as const;

export const PLACEMENT_NOT_READY_MESSAGE =
  "A placement can be completed only after the hire request is agreed, the identity release is approved with the doctor's consent, and the group chat exists.";

export async function completePlacementForItem(itemId: string, adminUserId: string, note: string | null): Promise<PlacementResult> {
  const item = await prisma.hireRequestItem.findUnique({
    where: { id: itemId },
    include: {
      identityRelease: { include: { conversation: { select: { id: true } } } },
      jobCandidate: {
        select: {
          id: true,
          candidateCode: true,
          applicationId: true,
          doctor: { select: { userId: true } },
          job: { select: { title: true, facility: { select: { userId: true } } } },
        },
      },
    },
  });
  if (!item) return { ok: false, httpStatus: 404, code: "NOT_FOUND", message: "Hire request item not found." };

  const release = item.identityRelease;
  const conversationId = release?.conversation?.id;
  if (item.status !== "AGREED" || !release || release.status !== "APPROVED" || release.doctorConsentStatus !== "GRANTED" || !conversationId) {
    return { ok: false, httpStatus: 409, code: "PLACEMENT_NOT_READY", message: PLACEMENT_NOT_READY_MESSAGE };
  }

  const candidate = item.jobCandidate;
  const now = new Date();
  try {
    const hireRequestCompleted = await prisma.$transaction(async (tx) => {
      const claimed = await tx.hireRequestItem.updateMany({
        where: { id: item.id, status: "AGREED" },
        data: { status: "HIRED", decidedAt: now, closedAt: now },
      });
      if (claimed.count === 0) throw new PlacementConflict("This placement was already updated by another administrator.");

      await syncCandidateFromItem(tx, item.id);

      const openItems = await tx.hireRequestItem.count({
        where: { hireRequestId: item.hireRequestId, status: { notIn: [...FINAL_ITEM_STATUSES] } },
      });
      const requestCompleted = openItems === 0;
      if (requestCompleted) {
        await tx.hireRequest.update({ where: { id: item.hireRequestId }, data: { status: "COMPLETED", closedAt: now } });
      }

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "PLACEMENT_COMPLETED",
          entityType: "HireRequestItem",
          entityId: item.id,
          metadata: {
            applicationId: candidate.applicationId,
            candidateId: candidate.id,
            hireRequestId: item.hireRequestId,
            identityReleaseId: release.id,
            conversationId,
            hireRequestCompleted: requestCompleted,
            note,
          },
        },
      });

      const ref = candidate.applicationId ? { applicationId: candidate.applicationId } : { hireRequestItemId: item.id };
      await tx.notification.createMany({
        data: [
          {
            userId: candidate.doctor.userId,
            type: "HIRE_REQUEST_UPDATE",
            data: {
              title: "Placement completed",
              body: `Your placement for ${candidate.job.title} has been marked completed by the platform.`,
              ...ref,
            },
          },
          {
            userId: candidate.job.facility.userId,
            type: "HIRE_REQUEST_UPDATE",
            data: {
              title: "Placement completed",
              body: `Candidate ${candidate.candidateCode} placement for ${candidate.job.title} has been marked completed.`,
              candidateId: candidate.id,
            },
          },
        ],
      });
      return requestCompleted;
    });
    return { ok: true, hireRequestCompleted };
  } catch (error) {
    if (error instanceof PlacementConflict) {
      return { ok: false, httpStatus: 409, code: "PLACEMENT_CONFLICT", message: error.message };
    }
    throw error;
  }
}

export function placementSuccessMessage(hireRequestCompleted: boolean) {
  return hireRequestCompleted
    ? "Placement completed. Every candidate on this hire request is now final, so the hire request is completed."
    : "Placement completed.";
}
