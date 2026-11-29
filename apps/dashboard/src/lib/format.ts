import { dateLocale, getLang } from "../i18n";
// Shared display helpers for the Admin dashboard: dates and human-readable status wording.
import { statusLabel } from "../status";

export const EMPTY = "—";

const toDate = (value: string | number | Date | null | undefined): Date | null => {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "12 Oct 2026", or an em dash when the value is missing or not a valid date. */
export function formatDate(value: string | number | Date | null | undefined, fallback = EMPTY): string {
  const d = toDate(value);
  return d ? d.toLocaleDateString(getLang() === "ar" ? dateLocale() : undefined, { day: "numeric", month: "short", year: "numeric" }) : fallback;
}

/** "12 Oct 2026, 14:05", or an em dash when the value is missing or not a valid date. */
export function formatDateTime(value: string | number | Date | null | undefined, fallback = EMPTY): string {
  const d = toDate(value);
  return d ? d.toLocaleString(getLang() === "ar" ? dateLocale() : undefined, { dateStyle: "medium", timeStyle: "short" }) : fallback;
}

export const orDash = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? EMPTY : String(value));

/** Human label for any status/enum code (delegates to status.ts so wording is shared). */
export const humanize = (value: string) => statusLabel(value);

export type Tone = "success" | "warning" | "danger" | "info" | "neutral";
export interface Labeled { label: string; tone: Tone }

export const REQUEST_STATUS: Record<string, Labeled> = {
  SUBMITTED: { label: "Submitted", tone: "warning" },
  IN_COORDINATION: { label: "In coordination", tone: "info" },
  COMPLETED: { label: "Completed", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const ITEM_STATUS: Record<string, Labeled> = {
  REQUESTED: { label: "Requested", tone: "warning" },
  IN_COORDINATION: { label: "In coordination", tone: "info" },
  AGREED: { label: "Agreed", tone: "info" },
  HIRED: { label: "Hired", tone: "success" },
  REJECTED: { label: "Not selected", tone: "neutral" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

/** The hospital's employment offer, answered only by the candidate. */
export const OFFER_STATUS: Record<string, Labeled> = {
  NONE: { label: "No offer yet", tone: "neutral" },
  PENDING: { label: "Waiting for the candidate", tone: "warning" },
  ACCEPTED: { label: "Candidate accepted", tone: "success" },
  DECLINED: { label: "Candidate declined", tone: "danger" },
  WITHDRAWN: { label: "Offer withdrawn", tone: "neutral" },
};

export const RELEASE_STATUS: Record<string, Labeled> = {
  PENDING: { label: "Not disclosed", tone: "neutral" },
  APPROVED: { label: "Identity disclosed", tone: "success" },
  REJECTED: { label: "Disclosure declined", tone: "danger" },
  REVOKED: { label: "Disclosure revoked", tone: "danger" },
};

export const CONTACT_STATUS: Record<string, Labeled> = {
  NEW: { label: "New", tone: "warning" },
  IN_REVIEW: { label: "In review", tone: "info" },
  RESOLVED: { label: "Resolved", tone: "success" },
  SPAM: { label: "Spam", tone: "neutral" },
};

export const HISTORY_ACTION: Record<string, string> = {
  // Old rows from before disclosure became an admin-only decision
  DOCTOR_CONSENT_GRANTED: "Doctor agreed to share their identity (old flow)",
  DOCTOR_CONSENT_DECLINED: "Doctor declined to share their identity (old flow)",
  DOCTOR_CONSENT_REVOKED: "Doctor withdrew consent (old flow)",
  IDENTITY_RELEASE_APPROVED: "Identity disclosed to the hospital",
  IDENTITY_RELEASE_REJECTED: "Disclosure declined",
  IDENTITY_RELEASE_REVOKED: "Disclosure revoked",
  EMPLOYMENT_OFFER_MADE: "Hospital made an offer",
  EMPLOYMENT_OFFER_WITHDRAWN: "Hospital withdrew the offer",
  EMPLOYMENT_OFFER_ACCEPTED: "Candidate accepted the offer",
  EMPLOYMENT_OFFER_DECLINED: "Candidate declined the offer",
  HIRE_ITEM_CLOSED_WITHOUT_HIRE: "Recorded as not hired",
  PLACEMENT_COMPLETED: "Hire recorded",
};

export type NextActionKind = "decide" | "complete" | "close" | "wait" | "done" | "none";
export interface NextAction { kind: NextActionKind; text: string; tone: Tone }

interface ItemLike {
  status: string;
  offerStatus?: string | null;
  offer?: { status: string | null } | null;
  identityRelease: { status: string; conversationId?: string | null; conversation?: { id: string } | null } | null;
}

/**
 * The single next step for one hire-request item.
 * Disclosure is the admin's decision (no doctor consent). The hospital may then make an offer; only the candidate
 * answers it. The admin records the outcome: hired after an accepted offer, or not hired.
 */
export function nextAction(item: ItemLike): NextAction {
  const r = item.identityRelease;
  const offer = item.offer?.status ?? item.offerStatus ?? null;
  if (item.status === "HIRED") return { kind: "done", text: "Hire recorded", tone: "success" };
  if (["REJECTED", "WITHDRAWN", "CANCELLED"].includes(item.status)) return { kind: "done", text: "Closed — no further action", tone: "neutral" };
  if (!r) return { kind: "none", text: "No disclosure decision started", tone: "neutral" };
  if (r.status === "PENDING") return { kind: "decide", text: "Your decision: disclose this candidate to the hospital, or decline", tone: "warning" };
  if (r.status === "REJECTED") return { kind: "done", text: "Disclosure was declined", tone: "neutral" };
  if (r.status === "REVOKED") return { kind: "done", text: "Disclosure was revoked", tone: "neutral" };
  if (offer === "ACCEPTED") return { kind: "complete", text: "The candidate accepted the offer — record the hire", tone: "success" };
  if (offer === "DECLINED") return { kind: "close", text: "The candidate declined the offer — record the outcome", tone: "danger" };
  if (offer === "PENDING") return { kind: "wait", text: "Waiting for the candidate to answer the hospital's offer", tone: "warning" };
  return { kind: "wait", text: "Identity disclosed — waiting for the hospital to make an offer", tone: "info" };
}
