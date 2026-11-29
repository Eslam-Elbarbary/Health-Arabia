/**
 * Shared hiring filters (Prisma `where` fragments for HireRequestItem) used by admin counts and queues.
 *
 * Recruitment V2: privacy is three reversible permissions on IdentityRelease (see recruitment-privacy.ts),
 * independent from the lifecycle. The user-facing four-stage model lives in recruitment.ts; these filters
 * are the database-side equivalents used for counting and listing.
 *
 * Flow: hospital interested (open item) -> admin grants doctor + hospital identity (and optionally chat) ->
 * hospital makes an offer -> only the candidate answers -> admin records the hire or closes the case.
 */

/** The hospital is interested but the admin has not disclosed the doctor's identity (yet, or anymore). */
export const ITEM_DISCLOSURE_PENDING = {
  closedAt: null,
  identityRelease: { is: { doctorIdentityVisible: false } },
};

/** Doctor identity disclosed; no offer pending or answered. */
export const ITEM_DISCLOSED_NO_OFFER = {
  closedAt: null,
  identityRelease: { is: { doctorIdentityVisible: true } },
  OR: [{ offerStatus: null }, { offerStatus: "WITHDRAWN" as const }],
};

/** The hospital made an offer; waiting for the candidate's own answer. */
export const ITEM_OFFER_WAITING = { closedAt: null, offerStatus: "PENDING" as const };

/** The candidate accepted the offer: the admin records the hire. */
export const ITEM_READY_TO_RECORD_HIRE = { closedAt: null, status: "AGREED" as const, offerStatus: "ACCEPTED" as const };

/** The candidate declined the offer: the admin closes the case (with a reason). */
export const ITEM_OFFER_DECLINED_OPEN = { closedAt: null, offerStatus: "DECLINED" as const };

/** Items where the platform admin must act now. */
export const ITEM_NEEDS_ADMIN = {
  OR: [ITEM_DISCLOSURE_PENDING, ITEM_READY_TO_RECORD_HIRE, ITEM_OFFER_DECLINED_OPEN],
};

export type OfferStatusValue = "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";

/**
 * Legacy admin-screen stage for one item (kept for existing dashboard pages; new code uses recruitment.ts).
 * DISCLOSURE_PENDING now means "the hospital cannot see the doctor's identity".
 */
export function itemStage(item: {
  status: string;
  closedAt?: Date | null;
  offerStatus: OfferStatusValue | null;
  identityRelease: { status: string; doctorIdentityVisible?: boolean } | null;
}): "DISCLOSURE_PENDING" | "DISCLOSED" | "OFFER_PENDING" | "OFFER_ACCEPTED" | "OFFER_DECLINED" | "HIRED" | "CLOSED" {
  if (item.status === "HIRED") return "HIRED";
  if (["REJECTED", "WITHDRAWN", "CANCELLED"].includes(item.status)) return "CLOSED";
  if (item.offerStatus === "PENDING") return "OFFER_PENDING";
  if (item.offerStatus === "ACCEPTED") return "OFFER_ACCEPTED";
  if (item.offerStatus === "DECLINED") return "OFFER_DECLINED";
  if (!item.identityRelease?.doctorIdentityVisible) return "DISCLOSURE_PENDING";
  return "DISCLOSED";
}
