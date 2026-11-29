/**
 * Recruitment V2: the single resolver for what every app shows.
 *
 * Four visible stages derived from the authoritative records (no stored stage column):
 *   MATCHING    candidate awaiting admin review, or forwarded to the hospital
 *   DISCUSSION  the hospital is interested (open hire-request item) and no offer is pending/answered
 *   OFFER       an employment offer is pending, accepted or declined on the open item
 *   COMPLETED   HIRED, or CLOSED_WITHOUT_HIRE (admin/hospital rejection, explicit closure, job closed, withdrawn)
 *
 * Terminal outcomes take precedence. Privacy permissions are reported separately and never change the stage.
 * The actions returned here are hints for the UI; every endpoint re-checks authorization itself.
 */
import { canMakeOffer, isOpenItem, permissionsOf, type RecruitmentPermissions, type ReleasePermissionFields } from "./recruitment-privacy";

export type RecruitmentStage = "MATCHING" | "DISCUSSION" | "OFFER" | "COMPLETED";
export type RecruitmentOutcome = "HIRED" | "CLOSED_WITHOUT_HIRE" | null;
export type RecruitmentRole = "ADMIN" | "HOSPITAL" | "DOCTOR";
export type WaitingFor = "ADMIN" | "HOSPITAL" | "DOCTOR" | null;

export type RecruitmentAction =
  // admin
  | "REVIEW_CANDIDATE"
  | "FORWARD_TO_HOSPITAL"
  | "REJECT_CANDIDATE"
  | "GRANT_DOCTOR_IDENTITY"
  | "REVOKE_DOCTOR_IDENTITY"
  | "GRANT_HOSPITAL_IDENTITY"
  | "REVOKE_HOSPITAL_IDENTITY"
  | "ENABLE_COMMUNICATION"
  | "PAUSE_COMMUNICATION"
  | "RECORD_HIRE"
  | "CLOSE_CASE"
  // hospital
  | "MARK_INTERESTED"
  | "MARK_NOT_INTERESTED"
  | "MAKE_OFFER"
  | "WITHDRAW_OFFER"
  | "VIEW_PROFILE"
  // doctor
  | "ACCEPT_OFFER"
  | "DECLINE_OFFER"
  // shared
  | "OPEN_CHAT";

export interface CandidateStateInput {
  status: "PLATFORM_REVIEW" | "FORWARDED" | "SELECTED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN" | string;
  jobStatus?: string | null;
}

export interface ItemStateInput {
  status: string;
  closedAt: Date | string | null;
  offerStatus: string | null;
  identityRelease: ReleasePermissionFields | null;
}

export interface RecruitmentState {
  stage: RecruitmentStage;
  outcome: RecruitmentOutcome;
  /** Offer sub-status inside OFFER (PENDING / ACCEPTED / DECLINED), else null. */
  offerStatus: string | null;
  permissions: RecruitmentPermissions;
  waitingFor: WaitingFor;
  nextAction: RecruitmentAction | null;
  availableActions: RecruitmentAction[];
  /** Data that does not fit the lifecycle (legacy rows or drift); admins should look at it. */
  anomaly: "SELECTED_WITHOUT_OPEN_ITEM" | "OPEN_ITEM_NOT_SELECTED" | null;
}

const TERMINAL_CLOSED = new Set(["NOT_SELECTED", "WITHDRAWN"]);
const OFFER_STATES = new Set(["PENDING", "ACCEPTED", "DECLINED"]);

/** Visible stage and outcome only (no role). */
export function resolveStage(c: CandidateStateInput, item: ItemStateInput | null): Pick<RecruitmentState, "stage" | "outcome" | "offerStatus" | "anomaly"> {
  // 1-2. Terminal outcomes first.
  if (c.status === "HIRED" || item?.status === "HIRED") return { stage: "COMPLETED", outcome: "HIRED", offerStatus: item?.offerStatus ?? null, anomaly: null };
  if (TERMINAL_CLOSED.has(c.status)) return { stage: "COMPLETED", outcome: "CLOSED_WITHOUT_HIRE", offerStatus: item?.offerStatus ?? null, anomaly: null };
  // 3-6. An open case (the hospital is interested).
  if (item && isOpenItem(item)) {
    const anomaly = c.status !== "SELECTED" ? "OPEN_ITEM_NOT_SELECTED" : null;
    if (item.offerStatus && OFFER_STATES.has(item.offerStatus)) return { stage: "OFFER", outcome: null, offerStatus: item.offerStatus, anomaly };
    return { stage: "DISCUSSION", outcome: null, offerStatus: item.offerStatus, anomaly };
  }
  if (c.status === "SELECTED") return { stage: "DISCUSSION", outcome: null, offerStatus: null, anomaly: "SELECTED_WITHOUT_OPEN_ITEM" };
  // 7-8. Matching (includes a case returned to the hospital by a cancelled item while the job is live).
  return { stage: "MATCHING", outcome: null, offerStatus: null, anomaly: null };
}

/** Stage, outcome, permissions and the actions available to `role` for one candidate on one job. */
export function resolveRecruitment(c: CandidateStateInput, item: ItemStateInput | null, role: RecruitmentRole): RecruitmentState {
  const base = resolveStage(c, item);
  const open = !!item && isOpenItem(item);
  const permissions = open || base.outcome === "HIRED" ? permissionsOf(item?.identityRelease) : permissionsOf(null);
  const jobLive = c.jobStatus == null || c.jobStatus === "PUBLISHED";
  const actions: RecruitmentAction[] = [];
  let next: RecruitmentAction | null = null;
  let waitingFor: WaitingFor = null;
  const chat = permissions.communicationEnabled ? (["OPEN_CHAT"] as RecruitmentAction[]) : [];

  if (base.stage === "COMPLETED") {
    return { ...base, permissions, waitingFor: null, nextAction: null, availableActions: role === "DOCTOR" || role === "HOSPITAL" ? chat : [] };
  }

  if (base.stage === "MATCHING") {
    if (c.status === "PLATFORM_REVIEW") {
      waitingFor = "ADMIN";
      if (role === "ADMIN" && jobLive) {
        next = "REVIEW_CANDIDATE";
        actions.push("FORWARD_TO_HOSPITAL", "REJECT_CANDIDATE");
      }
    } else {
      waitingFor = "HOSPITAL";
      if (role === "HOSPITAL" && jobLive) {
        next = "MARK_INTERESTED";
        actions.push("MARK_INTERESTED", "MARK_NOT_INTERESTED");
      }
    }
    return { ...base, permissions, waitingFor, nextAction: next, availableActions: actions };
  }

  // DISCUSSION / OFFER: an open case
  const privacyActions: RecruitmentAction[] = [
    permissions.doctorIdentityVisible ? "REVOKE_DOCTOR_IDENTITY" : "GRANT_DOCTOR_IDENTITY",
    permissions.hospitalIdentityVisible ? "REVOKE_HOSPITAL_IDENTITY" : "GRANT_HOSPITAL_IDENTITY",
    ...(permissions.communicationEnabled
      ? (["PAUSE_COMMUNICATION"] as RecruitmentAction[])
      : permissions.doctorIdentityVisible && permissions.hospitalIdentityVisible
        ? (["ENABLE_COMMUNICATION"] as RecruitmentAction[])
        : []),
  ];

  if (base.stage === "DISCUSSION") {
    const offerable = item ? canMakeOffer(item) : false;
    if (!permissions.doctorIdentityVisible || !permissions.hospitalIdentityVisible) waitingFor = "ADMIN";
    else waitingFor = offerable ? "HOSPITAL" : "ADMIN";
    if (role === "ADMIN") {
      next = !permissions.doctorIdentityVisible ? "GRANT_DOCTOR_IDENTITY" : !permissions.hospitalIdentityVisible ? "GRANT_HOSPITAL_IDENTITY" : null;
      actions.push(...privacyActions, "CLOSE_CASE");
    }
    if (role === "HOSPITAL") {
      if (offerable) next = "MAKE_OFFER";
      if (offerable) actions.push("MAKE_OFFER");
      if (permissions.doctorIdentityVisible) actions.push("VIEW_PROFILE");
      actions.push(...chat);
    }
    if (role === "DOCTOR") actions.push(...chat);
    return { ...base, permissions, waitingFor, nextAction: next, availableActions: actions };
  }

  // OFFER
  const offer = base.offerStatus;
  waitingFor = offer === "PENDING" ? "DOCTOR" : "ADMIN";
  if (role === "ADMIN") {
    if (offer === "ACCEPTED") next = "RECORD_HIRE";
    if (offer === "DECLINED") next = "CLOSE_CASE";
    actions.push(...(offer === "ACCEPTED" ? (["RECORD_HIRE"] as RecruitmentAction[]) : []), ...privacyActions, "CLOSE_CASE");
  }
  if (role === "HOSPITAL") {
    if (offer === "PENDING") actions.push("WITHDRAW_OFFER");
    if (permissions.doctorIdentityVisible) actions.push("VIEW_PROFILE");
    actions.push(...chat);
  }
  if (role === "DOCTOR") {
    if (offer === "PENDING") {
      next = "ACCEPT_OFFER";
      actions.push("ACCEPT_OFFER", "DECLINE_OFFER");
    }
    actions.push(...chat);
  }
  return { ...base, permissions, waitingFor, nextAction: next, availableActions: actions };
}

/** Compact fields added to every recruitment serializer. */
export function recruitmentFields(c: CandidateStateInput, item: ItemStateInput | null, role: RecruitmentRole) {
  const r = resolveRecruitment(c, item, role);
  return {
    stage: r.stage,
    outcome: r.outcome,
    permissions: r.permissions,
    waitingFor: r.waitingFor,
    nextAction: r.nextAction,
    availableActions: r.availableActions,
    ...(role === "ADMIN" ? { anomaly: r.anomaly } : {}),
  };
}
