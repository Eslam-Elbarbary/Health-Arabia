import { t } from "./i18n";
// One place that turns every status / enum code the dashboard shows into a human label and a colour tone.
// Components should never render raw enum strings: use statusInfo(), statusLabel() or <StatusPill>.

/** Colour family for a status. Matches the `--status-*` tokens in dashboard.css. */
export type StatusTone = "info" | "success" | "warning" | "danger" | "neutral";

/** Human label plus tone for one status value. */
export interface StatusInfo { label: string; tone: StatusTone }

/** Which enum a value belongs to. Pass it when the same code means different things (e.g. PENDING). */
export type StatusKind =
  | "account" | "job" | "application" | "candidate" | "hireRequest" | "hireRequestItem"
  | "identityRelease" | "offer" | "profileChange" | "dataflow" | "deletion"
  | "staffingRequest" | "contact" | "subscription";

type StatusMap = Record<string, StatusInfo>;
const s = (label: string, tone: StatusTone): StatusInfo => ({ label, tone });

const BY_KIND: Record<StatusKind, StatusMap> = {
  account: {
    DRAFT: s("Draft", "neutral"), PENDING_REVIEW: s("Waiting for review", "warning"), APPROVED: s("Approved", "success"),
    REJECTED: s("Rejected", "danger"), SUSPENDED: s("Suspended", "danger"), DEACTIVATED: s("Deactivated", "neutral"),
  },
  job: {
    DRAFT: s("Draft", "neutral"), PENDING_REVIEW: s("Waiting for review", "warning"), CHANGES_REQUESTED: s("Changes requested", "warning"),
    PUBLISHED: s("Live", "success"), REJECTED: s("Rejected", "danger"), CLOSED: s("Closed", "neutral"),
  },
  application: {
    SUBMITTED: s("Submitted", "info"), UNDER_REVIEW: s("Under review", "warning"), HIRE_REQUESTED: s("Hire requested", "info"),
    HIRED: s("Hired", "success"), NOT_SELECTED: s("Not selected", "neutral"), WITHDRAWN: s("Withdrawn", "neutral"),
  },
  candidate: {
    PLATFORM_REVIEW: s("To review", "warning"), FORWARDED: s("With hospital", "info"), SELECTED: s("Selected", "info"),
    HIRED: s("Hired", "success"), NOT_SELECTED: s("Not selected", "neutral"), WITHDRAWN: s("Withdrawn", "neutral"),
  },
  hireRequest: {
    SUBMITTED: s("Submitted", "warning"), IN_COORDINATION: s("In coordination", "info"),
    COMPLETED: s("Completed", "success"), CANCELLED: s("Cancelled", "neutral"),
  },
  hireRequestItem: {
    REQUESTED: s("Requested", "warning"), IN_COORDINATION: s("In coordination", "info"), AGREED: s("Agreed", "info"),
    HIRED: s("Hired", "success"), REJECTED: s("Not selected", "neutral"), WITHDRAWN: s("Withdrawn", "neutral"), CANCELLED: s("Cancelled", "neutral"),
  },
  identityRelease: {
    PENDING: s("Not disclosed", "neutral"), APPROVED: s("Identity disclosed", "success"),
    REJECTED: s("Disclosure declined", "danger"), REVOKED: s("Disclosure revoked", "danger"),
  },
  // The hospital's employment offer; only the candidate answers it.
  offer: {
    NONE: s("No offer yet", "neutral"), PENDING: s("Waiting for the candidate", "warning"),
    ACCEPTED: s("Candidate accepted", "success"), DECLINED: s("Candidate declined", "danger"), WITHDRAWN: s("Offer withdrawn", "neutral"),
  },
  profileChange: {
    PENDING: s("Waiting for review", "warning"), APPROVED: s("Approved", "success"),
    REJECTED: s("Rejected", "danger"), CANCELLED: s("Cancelled", "neutral"),
  },
  dataflow: { NOT_STARTED: s("Not started", "neutral"), IN_PROGRESS: s("In progress", "info"), COMPLETED: s("Completed", "success") },
  deletion: {
    REQUESTED: s("Requested", "warning"), IN_REVIEW: s("In review", "info"), COMPLETED: s("Completed", "success"),
    REJECTED: s("Rejected", "danger"), CANCELLED: s("Cancelled", "neutral"),
  },
  staffingRequest: {
    SUBMITTED: s("Submitted", "warning"), IN_REVIEW: s("In review", "info"), FULFILLED: s("Fulfilled", "success"),
    CLOSED: s("Closed", "neutral"), CANCELLED: s("Cancelled", "neutral"),
  },
  contact: { NEW: s("New", "warning"), IN_REVIEW: s("In review", "info"), RESOLVED: s("Resolved", "success"), SPAM: s("Spam", "neutral") },
  subscription: {
    PENDING_ACTIVATION: s("Pending", "warning"), ACTIVE: s("Active", "success"), EXPIRED: s("Expired", "neutral"),
    CANCELLED: s("Cancelled", "neutral"), REJECTED: s("Declined", "danger"),
  },
};

// Used when no kind is given. For codes shared between enums, later spreads win; neutral wording is forced below.
const GENERIC: StatusMap = {
  ...BY_KIND.subscription, PENDING_ACTIVATION: s("Pending activation", "warning"),
  ...BY_KIND.dataflow,
  ...BY_KIND.contact,
  ...BY_KIND.staffingRequest,
  ...BY_KIND.deletion,
  ...BY_KIND.hireRequest,
  ...BY_KIND.application,
  ...BY_KIND.candidate,
  ...BY_KIND.job,
  ...BY_KIND.account,
  GRANTED: s("Granted", "success"), DECLINED: s("Declined", "danger"), REVOKED: s("Revoked", "danger"),
  REQUESTED: s("Requested", "warning"), AGREED: s("Agreed", "info"), IN_COORDINATION: s("In coordination", "info"),
  OPEN: s("Open", "info"), ARCHIVED: s("Archived", "neutral"),
  // Shared codes keep plain wording rather than borrowing one enum's phrasing.
  PENDING: s("Pending", "warning"), REJECTED: s("Rejected", "danger"), CANCELLED: s("Cancelled", "neutral"),
  HIRED: s("Hired", "success"), WITHDRAWN: s("Withdrawn", "neutral"), NOT_SELECTED: s("Not selected", "neutral"),
};

/** Sentence-case any code: "ADMIN_VIEWED_DOCTOR_IDENTITY" -> "Admin viewed doctor identity". */
export function humanize(code: string | null | undefined): string {
  if (!code) return "";
  const words = String(code).replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return t(words.replace(/^\w/, (c) => c.toUpperCase()));
}

/** Label + tone for a status value. `kind` disambiguates shared codes; unknown codes are humanized with a neutral tone. */
export function statusInfo(value: string | null | undefined, kind?: StatusKind): StatusInfo {
  if (!value) return s("—", "neutral");
  const hit = (kind && BY_KIND[kind][value]) || GENERIC[value];
  return hit ? s(t(hit.label), hit.tone) : s(t(humanize(value)), "neutral");
}

/** Just the human label for a status value (see statusInfo). */
export const statusLabel = (value: string | null | undefined, kind?: StatusKind): string => statusInfo(value, kind).label;
