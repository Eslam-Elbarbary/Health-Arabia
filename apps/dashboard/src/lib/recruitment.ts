import { getLang, tr } from "../i18n";
import type { RecruitmentCase, RecruitmentStage, RecruitmentState } from "../types";
import type { StatusTone } from "../status";

/**
 * Recruitment V2 display labels. The API derives stage, outcome, permissions, next action and available
 * actions (apps/api/src/lib/recruitment.ts); this file only turns those codes into words. No business rules here.
 */

// Approved stage names (EN / AR). Kept here so the shared "Completed" word elsewhere keeps its own translation.
const ar = getLang() === "ar";
export const STAGES: Array<{ id: RecruitmentStage; label: string; hint: string }> = [
  { id: "MATCHING", label: ar ? "الترشيح" : "Matching", hint: tr("Review and send candidates") },
  { id: "DISCUSSION", label: ar ? "التفاوض" : "Discussion", hint: tr("Hospital is interested") },
  { id: "OFFER", label: ar ? "عروض التوظيف" : "Offers", hint: tr("Waiting for answers") },
  { id: "COMPLETED", label: ar ? "المكتملة" : "Completed", hint: tr("Hired or closed") },
];

export const stageLabel = (s: RecruitmentStage) => STAGES.find((x) => x.id === s)?.label ?? s;

export const STAGE_TONE: Record<RecruitmentStage, StatusTone> = {
  MATCHING: "warning",
  DISCUSSION: "info",
  OFFER: "info",
  COMPLETED: "neutral",
};

export function outcomeLabel(o: RecruitmentState["outcome"]): string | null {
  if (o === "HIRED") return tr("Hired");
  if (o === "CLOSED_WITHOUT_HIRE") return tr("Closed without hire");
  return null;
}

/** What the admin should do next, in plain words (backend action codes). */
export const ACTION_LABEL: Record<string, string> = {
  REVIEW_CANDIDATE: tr("Review candidate"),
  FORWARD_TO_HOSPITAL: tr("Send to hospital"),
  REJECT_CANDIDATE: tr("Reject"),
  GRANT_DOCTOR_IDENTITY: tr("Reveal doctor to hospital"),
  REVOKE_DOCTOR_IDENTITY: tr("Hide doctor from hospital"),
  GRANT_HOSPITAL_IDENTITY: tr("Reveal hospital to doctor"),
  REVOKE_HOSPITAL_IDENTITY: tr("Hide hospital from doctor"),
  ENABLE_COMMUNICATION: tr("Enable communication"),
  PAUSE_COMMUNICATION: tr("Pause communication"),
  RECORD_HIRE: tr("Record hire"),
  CLOSE_CASE: tr("Close recruitment"),
};

/** One line for the table: the admin's next action, or who the case is waiting for. */
export function nextStepText(c: Pick<RecruitmentState, "nextAction" | "waitingFor" | "stage" | "outcome">): { text: string; mine: boolean } {
  if (c.stage === "COMPLETED") return { text: outcomeLabel(c.outcome) ?? tr("Completed"), mine: false };
  if (c.nextAction && ACTION_LABEL[c.nextAction]) return { text: ACTION_LABEL[c.nextAction], mine: true };
  if (c.waitingFor === "HOSPITAL") return { text: tr("Waiting for the hospital"), mine: false };
  if (c.waitingFor === "DOCTOR") return { text: tr("Waiting for the candidate"), mine: false };
  if (c.waitingFor === "ADMIN") return { text: tr("Manage privacy"), mine: true };
  return { text: "—", mine: false };
}

export function offerLabel(status: string | null | undefined): string | null {
  switch (status) {
    case "PENDING": return tr("Waiting for the candidate");
    case "ACCEPTED": return tr("Candidate accepted");
    case "DECLINED": return tr("Candidate declined");
    case "WITHDRAWN": return tr("Offer withdrawn");
    default: return null;
  }
}

export const offerTone = (status: string | null | undefined): StatusTone =>
  status === "ACCEPTED" ? "success" : status === "DECLINED" ? "danger" : status === "PENDING" ? "warning" : "neutral";

export const sourceLabel = (s: RecruitmentCase["source"]) => (s === "APPLIED" ? tr("Applicant") : tr("Database match"));

/** Timeline wording for recruitment audit actions (admin only). */
export const TIMELINE_LABEL: Record<string, string> = {
  APPLICATION_SUBMITTED: tr("Applied to the job"),
  CANDIDATE_RECOMMENDED: tr("Added from the healthcare database"),
  RECOMMENDATION_FOLLOWED_BY_APPLICATION: tr("Applied after being added from the database"),
  CANDIDATE_FORWARDED: tr("Sent to the hospital"),
  CANDIDATE_REJECTED: tr("Rejected by the platform"),
  HOSPITAL_INTERESTED: tr("Hospital is interested"),
  FACILITY_NOT_INTERESTED: tr("Hospital not interested"),
  IDENTITY_RELEASE_APPROVED: tr("Doctor revealed to the hospital"),
  IDENTITY_RELEASE_REJECTED: tr("Disclosure declined"),
  IDENTITY_RELEASE_REVOKED: tr("Disclosure revoked"),
  RECRUITMENT_PERMISSIONS_CHANGED: tr("Privacy updated"),
  RECRUITMENT_PERMISSIONS_BACKFILLED: tr("Privacy settings migrated"),
  EMPLOYMENT_OFFER_MADE: tr("Hospital made an offer"),
  EMPLOYMENT_OFFER_WITHDRAWN: tr("Hospital withdrew the offer"),
  EMPLOYMENT_OFFER_ACCEPTED: tr("Candidate accepted the offer"),
  EMPLOYMENT_OFFER_DECLINED: tr("Candidate declined the offer"),
  HIRE_ITEM_CLOSED_WITHOUT_HIRE: tr("Closed without hire"),
  PLACEMENT_COMPLETED: tr("Hire recorded"),
  JOB_CLOSED: tr("Job closed"),
  DOCTOR_CONSENT_GRANTED: tr("Doctor agreed to share their identity (old flow)"),
  DOCTOR_CONSENT_DECLINED: tr("Doctor declined to share their identity (old flow)"),
  DOCTOR_CONSENT_REVOKED: tr("Doctor withdrew consent (old flow)"),
};

const CHANGE_LABEL: Record<string, string> = {
  "doctorIdentityVisible:on": tr("doctor revealed to hospital"),
  "doctorIdentityVisible:off": tr("doctor hidden from hospital"),
  "hospitalIdentityVisible:on": tr("hospital revealed to doctor"),
  "hospitalIdentityVisible:off": tr("hospital hidden from doctor"),
  "communicationEnabled:on": tr("communication enabled"),
  "communicationEnabled:off": tr("communication paused"),
  offerWithdrawn: tr("pending offer withdrawn"),
};
export const describeChanges = (changes: string[] | undefined) => (changes ?? []).map((c) => CHANGE_LABEL[c] ?? c).join(", ");

export function timelineTone(action: string): StatusTone {
  if (/ACCEPTED|PLACEMENT|FORWARDED|APPROVED|INTERESTED/.test(action) && !/NOT_INTERESTED/.test(action)) return "success";
  if (/REJECTED|DECLINED|REVOKED|CLOSED|NOT_INTERESTED|WITHDRAWN/.test(action)) return "danger";
  return "info";
}
