export type UserRole = "DOCTOR" | "FACILITY" | "PLATFORM_ADMIN";

export type AccountStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "SUSPENDED"
  | "DEACTIVATED";

export interface AdminUser {
  id: string;
  email: string | null;
  displayName: string | null;
  role: UserRole;
  status: AccountStatus;
}

export interface ReviewQueueAccount {
  id: string;
  role: "DOCTOR" | "FACILITY";
  status: AccountStatus;
  applicantName: string;
  email: string | null;
  mobileE164: string | null;
  location: string;
  submittedForReviewAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  reviewedBy: {
    id: string;
    displayName: string | null;
    email: string | null;
  } | null;
  createdAt: string;
  hasCv: boolean;
  hasLogo: boolean;
  summary: {
    jobTitle?: string | null;
    specialty?: string | null;
    yearsOfExperience?: number | null;
    type?: string | null;
    officerName?: string | null;
    hospitalEmail?: string | null;
    healthcareType?: string | null;
    healthcareTypeSlug?: string | null;
    dataflowStatus?: DataflowStatus | null;
  };
}

export type DataflowStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";

// The eight Healthcare Types (managed reference data on the API). Separate from medical Specialty.
export const HEALTHCARE_TYPES: { slug: string; name: string }[] = [
  { slug: "doctors", name: "Doctors" },
  { slug: "nurses", name: "Nurses" },
  { slug: "physiotherapy", name: "Physiotherapy" },
  { slug: "dentistry", name: "Dentistry" },
  { slug: "laboratories", name: "Laboratories" },
  { slug: "radiology-technicians", name: "Radiology Technicians" },
  { slug: "pharmacy-technicians", name: "Pharmacy Technicians" },
  { slug: "pharmacists", name: "Pharmacists" },
];

export const DATAFLOW_LABELS: Record<DataflowStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

export interface ProfessionalDocument {
  id: string;
  type: "CERTIFICATE" | "DATAFLOW";
  title: string;
  issuer: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  file: { id: string; name: string; mimeType: string; sizeBytes: number };
}

export interface ReviewQueueMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  counts: {
    pending: number;
    approved: number;
    rejected: number;
    doctorsPending: number;
    facilitiesPending: number;
  };
}

export interface DoctorEducation {
  id: string;
  degree: string;
  institution: string;
  graduationYear: number;
  isPrimary: boolean;
}

export interface DoctorLicense {
  id: string;
  licenseType: string;
  registrationNumber: string;
  issuingAuthority: string;
  expiryDate: string | null;
}

export interface DoctorExperience {
  id: string;
  organization: string;
  position: string;
  startDate: string;
  endDate: string | null;
  responsibilities: string | null;
}

export interface DoctorDetailProfile {
  id: string;
  fullName: string;
  gender: string | null;
  dateOfBirth: string | null;
  jobTitle: string | null;
  about: string | null;
  yearsOfExperience: number | null;
  currentPosition: string | null;
  specialty?: string | null;
  healthcareType?: { slug: string; name: string } | null;
  additionalSpecialties?: string[];
  preferredCountries?: string[];
  dataflowStatus?: DataflowStatus;
  documents?: ProfessionalDocument[];
  residenceCountry?: string | null;
  nationality?: string | null;
  educations: DoctorEducation[];
  licenses: DoctorLicense[];
  experiences: DoctorExperience[];
  languages: Array<{ language: string; proficiency: string }>;
  cv: {
    id: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    downloadUrl: string;
  } | null;
  photo: {
    id: string;
    name: string;
    downloadUrl: string;
  } | null;
}

export interface FacilityDetailProfile {
  id: string;
  name: string;
  type: string | null;
  description: string | null;
  address: string | null;
  locationUrl: string | null;
  employeeCount: number | null;
  hospitalEmail: string | null;
  inquiryMessage: string | null;
  officerName: string;
  officerEmail?: string | null;
  officerPhoneCountryCode: string | null;
  officerPhone: string | null;
  city?: string | null;
  country?: string | null;
  slug?: string | null;
  publicListing?: {
    isListedPublicly: boolean;
    enabledAt: string | null;
    enabledBy: { id: string; name: string } | null;
  };
  logo: {
    id: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    downloadUrl: string;
  } | null;
}

export interface EntityAuditLog {
  id: string;
  action: string;
  actor: string;
  metadata: any;
  createdAt: string;
}

export interface AccountDetail {
  id: string;
  email: string | null;
  mobileE164: string | null;
  displayName: string | null;
  role: "DOCTOR" | "FACILITY";
  status: AccountStatus;
  submittedForReviewAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  reviewedBy: {
    id: string;
    displayName: string | null;
    email: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
  doctorProfile: DoctorDetailProfile | null;
  facility: FacilityDetailProfile | null;
  auditLogs: EntityAuditLog[];
  subscriptions?: AccountSubscription[];
}

export type ProfileChangeRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface FacilityChangeQueueItem {
  id: string;
  facilityId: string;
  facilityName: string;
  officerName: string;
  officerEmail: string;
  status: ProfileChangeRequestStatus;
  changedFieldCount: number;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: {
    id: string;
    name: string;
  } | null;
}

export interface FacilityChangeQueueMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  counts: {
    PENDING: number;
    APPROVED: number;
    REJECTED: number;
    CANCELLED: number;
    ALL: number;
  };
}

export interface FieldComparison {
  key: string;
  label: string;
  type: string;
  hasChanged: boolean;
  currentValue: any;
  proposedValue: any;
  currentDisplay: string;
  proposedDisplay: string;
  currentImageUrl?: string | null;
  proposedImageUrl?: string | null;
}

export interface FacilityChangeDetail {
  id: string;
  facilityId: string;
  status: ProfileChangeRequestStatus;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: {
    id: string;
    name: string;
    email: string | null;
  } | null;
  facility: {
    id: string;
    name: string;
    currentOfficerName: string;
    officerEmail: string;
    accountStatus: AccountStatus;
  };
  comparisons: FieldComparison[];
  currentValues: Record<string, any>;
  proposedValues: Record<string, any>;
}

export interface DoctorChangeQueueItem {
  id: string;
  doctorId: string;
  doctorName: string;
  jobTitle: string;
  email: string;
  mobileE164: string;
  status: ProfileChangeRequestStatus;
  changedFieldCount: number;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: {
    id: string;
    name: string;
    email: string | null;
  } | null;
}

export interface DoctorChangeDetail {
  id: string;
  doctorId: string;
  status: ProfileChangeRequestStatus;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewer: {
    id: string;
    name: string;
    email: string | null;
  } | null;
  doctor: {
    id: string;
    fullName: string;
    jobTitle: string | null;
    email: string;
    mobileE164: string;
    accountStatus: AccountStatus;
  };
  comparisons: Array<
    FieldComparison & {
      currentFileName?: string | null;
      proposedFileName?: string | null;
    }
  >;
  listComparisons: {
    preferredCountries: { hasChanged: boolean; current: string[]; proposed: string[] };
    additionalSpecialties: { hasChanged: boolean; current: string[]; proposed: string[] };
    educations: { hasChanged: boolean; current: any[]; proposed: any[] };
    licenses: { hasChanged: boolean; current: any[]; proposed: any[] };
    experiences: { hasChanged: boolean; current: any[]; proposed: any[] };
    languages: { hasChanged: boolean; current: any[]; proposed: any[] };
  };
  currentValues: Record<string, any>;
  proposedValues: Record<string, any>;
}

export type JobModerationStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "CHANGES_REQUESTED"
  | "PUBLISHED"
  | "REJECTED"
  | "CLOSED";

export interface JobSubmissionItem {
  id: string;
  referenceNumber: string;
  rawReferenceNumber: number;
  title: string;
  status: JobModerationStatus;
  specialty: string;
  category?: { id: string; nameEn: string; nameAr: string | null } | null;
  level?: { id: string; nameEn: string; nameAr: string } | null;
  location: string;
  employmentType: string;
  positions: number;
  minYearsExperience: number | null;
  salary: string | null;
  isUrgent: boolean;
  submittedAt: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  reviewNote: string | null;
  reviewerName: string | null;
  applicationsCount: number;
  /** Candidates waiting for platform review / with the hospital (forwarded or selected). */
  candidateCounts: { toReview: number; withHospital: number; total: number };
  moreCandidatesRequestedAt: string | null;
  closedAt: string | null;
  facility: {
    id: string;
    name: string;
    type: string | null;
    accountStatus: AccountStatus;
    loginEmail: string | null;
    hospitalEmail: string | null;
    officerName: string;
    officerPhone: string;
    logoUrl: string | null;
  };
}

export interface JobQueueMeta {
  counts: {
    all: number;
    pendingReview: number;
    published: number;
    rejected: number;
    changesRequested?: number;
    closed?: number;
    draft?: number;
  };
}

/** One job timeline entry from the audit log. Batched candidate events are folded (count > 1). */
export interface JobHistoryEntry { action: string; at: string; actorName: string | null; count: number; note: string | null }

export interface JobSubmissionDetail {
  id: string;
  referenceNumber: string;
  rawReferenceNumber: number;
  title: string;
  status: JobModerationStatus;
  category?: { id: string; nameEn: string; nameAr: string | null } | null;
  level?: { id: string; nameEn: string; nameAr: string; descriptionEn?: string | null } | null;
  /** Privacy review of the latest saved text (admin only). */
  identityHits?: Array<{ field: string; reason: string }>;
  identityReview?: { at: string; note: string | null } | null;
  aboutHospital: string | null;
  description: string;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  positions: number;
  minYearsExperience: number | null;
  salaryMin: string | null;
  salaryMax: string | null;
  salaryCurrencyCode: string | null;
  salaryPeriodName: string;
  isUrgent: boolean;
  specialty: {
    id: string;
    nameEn: string;
    nameAr: string;
  };
  location: {
    countryId: string;
    countryName: string;
    cityId: string;
    cityName: string;
  };
  employmentType: {
    id: string;
    code: string;
    nameEn: string;
  };
  submittedAt: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  closedAt: string | null;
  moreCandidatesRequestedAt: string | null;
  history: JobHistoryEntry[];
  reviewNote: string | null;
  reviewer: {
    id: string;
    name: string;
    email: string | null;
  } | null;
  stats: {
    applicationsCount: number;
    hireRequestsCount: number;
    candidatesCount?: number;
  };
  facility: {
    id: string;
    /** Hospital account (user) id, for /accounts/:id. */
    userId: string;
    name: string;
    type: string | null;
    description: string | null;
    address: string | null;
    locationUrl: string | null;
    employeeCount: number | null;
    countryName: string | null;
    cityName: string | null;
    logoUrl: string | null;
    accountStatus: AccountStatus;
    userCreatedAt: string;
    recruitmentOfficer: {
      name: string;
      loginEmail: string | null;
      hospitalEmail: string | null;
      phoneCountryCode: string | null;
      phone: string | null;
      fullPhone: string;
    };
  };
}

export interface AdminReleaseSummary {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
  decidedAt: string | null;
  revokedAt: string | null;
  conversationId: string | null;
  conversationStatus: string | null;
}

/** Employment offer: made by the hospital, answered only by the candidate. */
export type OfferStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";
export type HireItemStage = "DISCLOSURE_PENDING" | "DISCLOSED" | "OFFER_PENDING" | "OFFER_ACCEPTED" | "OFFER_DECLINED" | "HIRED" | "CLOSED";
export interface AdminOffer {
  status: OfferStatus | null;
  offeredAt: string | null;
  respondedAt: string | null;
  note?: string | null;
  responseNote?: string | null;
}

export interface AdminHireRequestItem {
  id: string;
  applicationId: string;
  candidateCode: string;
  jobTitle: string;
  specialty: string;
  yearsOfExperience: number;
  status: string;
  stage: HireItemStage;
  offer: AdminOffer;
  identityRelease: AdminReleaseSummary | null;
}

export interface AdminHireRequest {
  id: string;
  status: "SUBMITTED" | "IN_COORDINATION" | "COMPLETED" | "CANCELLED";
  submittedAt: string | null;
  facilityNote: string | null;
  itemsCount: number;
  facility: { id: string; name: string; officerName: string | null; email: string | null; status: string; location: string };
  job: { id: string; ref: string; title: string; location: string };
  items: AdminHireRequestItem[];
}

export interface AdminHireRequestsResponse {
  hireRequests: AdminHireRequest[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    offerWaitingCount: number;
    pendingReleaseCount: number;
    placementsReadyCount: number;
    tabs?: { action: number; waiting: number; done: number };
    counts: { submitted: number; inCoordination: number; completed: number; cancelled: number };
  };
}

export interface AdminHireRequestDetail {
  id: string;
  status: AdminHireRequest["status"];
  facilityNote: string | null;
  submittedAt: string | null;
  closedAt: string | null;
  facility: { id: string; accountId: string; name: string; type: string | null; officerName: string | null; email: string | null; phone: string; accountStatus: string; country?: string; city?: string };
  job: { id: string; ref: string; title: string; specialty: string; location: string };
  coordinator: { id: string; name: string } | null;
  history: Array<{ action: string; at: string; candidateCode: string | null; actor: string; actorRole: string | null; reason: string | null }>;
  items: Array<{
    id: string;
    status: string;
    stage: HireItemStage;
    offer: AdminOffer;
    createdAt: string | null;
    closedAt: string | null;
    application: {
      /** null for recommended candidates (no application). */
      id: string | null;
      candidateCode: string;
      anonymousJobTitle: string;
      specialty: string;
      yearsOfExperience: number;
      status: string;
      doctor: { id: string; userId: string; fullName: string; email: string | null; phone: string | null; status: string; nationality?: string };
    };
    identityRelease: null | {
      id: string;
      status: AdminReleaseSummary["status"];
      decidedAt: string | null;
      decisionNote: string | null;
      decidedBy: { id: string; name: string } | null;
      revokedAt: string | null;
      revocationReason: string | null;
      conversation: null | { id: string; status: string; readOnlyAt: string | null; participants: Array<{ userId: string; role: string; name: string }>; recentMessagesCount: number };
    };
  }>;
}

export interface ContactSubmissionDetail {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  subject: string | null;
  message: string;
  language: string | null;
  status: string;
  nextStatuses: string[];
  internalNote: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  createdAt: string;
  submittedBy: { role: string } | null;
  history: Array<{ at: string; from: string | null; to: string | null; note: string | null; actor: string }>;
}

// ---------------------------------------------------------------------------
// Doctor Applications (GET /api/admin/applications)
// ---------------------------------------------------------------------------
export type ApplicationStatus = "SUBMITTED" | "UNDER_REVIEW" | "HIRE_REQUESTED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN";

// JobCandidate.status: the screening pipeline (platform review -> hospital -> decision)
export type CandidateStatus = "PLATFORM_REVIEW" | "FORWARDED" | "SELECTED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN";

// GET /api/admin/jobs/:jobId/candidates
export interface AdminCandidate {
  id: string;
  /** Set for APPLIED candidates: opens /applications/:applicationId. */
  applicationId: string | null;
  candidateCode: string;
  source: "APPLIED" | "RECOMMENDED";
  status: CandidateStatus;
  doctor: { id: string; fullName: string; specialty: string; yearsOfExperience: number | null };
  forwardedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  /** Latest hire-request item (selected candidates): coordination stage. */
  hire?: {
    hireRequestId: string;
    itemId: string;
    itemStatus: string;
    stage: HireItemStage;
    releaseId: string | null;
    offer: OfferStatus | null;
    release: string | null;
    hasChat: boolean;
  } | null;
}

// ---------------------------------------------------------------------------
// Recruitment V2: four visible stages, three independent permissions (all derived by the API)
// ---------------------------------------------------------------------------
export type RecruitmentStage = "MATCHING" | "DISCUSSION" | "OFFER" | "COMPLETED";
export type RecruitmentOutcome = "HIRED" | "CLOSED_WITHOUT_HIRE" | null;
export interface RecruitmentPermissions { doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean }
export interface RecruitmentState {
  stage: RecruitmentStage;
  outcome: RecruitmentOutcome;
  permissions: RecruitmentPermissions;
  waitingFor: "ADMIN" | "HOSPITAL" | "DOCTOR" | null;
  nextAction: string | null;
  availableActions: string[];
  anomaly?: string | null;
}
/** GET /api/admin/recruitment — one recruitment case (candidate on a job). */
export interface RecruitmentCase extends RecruitmentState {
  id: string;
  candidateCode: string;
  source: "APPLIED" | "RECOMMENDED";
  status: CandidateStatus;
  applicationId: string | null;
  decisionNote: string | null;
  doctor: { id: string; fullName: string; specialty: string; level?: string | null; levelPending?: boolean };
  job: { id: string; title: string; status: string; ref: string; category?: string | null; level?: string | null };
  rankMatch?: { status: RankMatchStatus; label: string };
  hospital: { id: string; name: string };
  hire: null | {
    hireRequestId: string;
    itemId: string;
    itemStatus: string;
    releaseId: string | null;
    offer: { status: OfferStatus | null; offeredAt: string | null; respondedAt: string | null };
    conversation: { id: string; status: string } | null;
  };
  latestActivityAt: string;
}
export interface RecruitmentListResponse {
  items: RecruitmentCase[];
  meta: { page: number; limit: number; total: number; totalPages: number; stages: Record<RecruitmentStage, number>; needsAction: number };
}
export type RankMatchStatus = "MATCH" | "DIFFERENT" | "CATEGORY_MISMATCH" | "CANDIDATE_RANK_MISSING" | "JOB_RANK_NOT_SET";
export interface CategoryFilterOption { id: string; slug: string; nameEn: string; nameAr: string | null; ranks: Array<{ id: string; nameEn: string; nameAr: string }> }
export interface RecruitmentFilterOptions {
  categories?: CategoryFilterOption[];
  hospitals: Array<{ id: string; name: string }>;
  jobs: Array<{ id: string; title: string; ref: string; hospitalId: string; status: string }>;
  specialties: Array<{ id: string; nameEn: string; nameAr: string | null }>;
}

/** GET /api/admin/candidates/:id — one candidate on one job, for the admin side panel. */
export interface AdminCandidateDetail extends RecruitmentState {
  id: string;
  candidateCode: string;
  source: "APPLIED" | "RECOMMENDED";
  status: CandidateStatus;
  applicationId: string | null;
  appliedAt: string | null;
  createdAt: string;
  forwardedAt: string | null;
  decisionNote: string | null;
  job: { id: string; title: string; status: string; hospital: string; category?: string | null; level?: string | null };
  classification?: Omit<LevelClassification, "category" | "jobLevel">;
  doctor: {
    id: string;
    fullName: string;
    jobTitle: string | null;
    specialty: string;
    yearsOfExperience: number | null;
    email: string | null;
    phone: string | null;
    accountStatus: string;
    nationality: string | null;
    residence: string | null;
  };
  documents: Array<{ id: string; label: string; name: string; sizeBytes: number | null; url: string; category: string; sharedWithHospitalAfterDisclosure: boolean }>;
  licenses: Array<{ licenseType: string | null; issuingAuthority: string | null; registrationNumber: string | null; expiryDate: string | null }>;
  hire: null | {
    hireRequestId: string;
    itemId: string;
    itemStatus: string;
    stage: HireItemStage;
    closedAt: string | null;
    disclosure: null | { id: string; status: string; doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean; decidedAt: string | null; decisionNote: string | null; conversationId: string | null; conversationStatus: string | null };
    offer: AdminOffer;
  };
  timeline: Array<{ action: string; at: string; actor: string; actorRole: string | null; note: string | null; changes?: string[] }>;
}

// GET /api/admin/jobs/:jobId/candidate-suggestions
export interface CandidateSuggestion {
  doctorId: string;
  fullName: string;
  specialty: string | null;
  yearsOfExperience: number | null;
  matchedOn: Array<"primary" | "additional" | "experience" | "country">;
  /** Category is a hard rule; the level is compared and explained (never assumed). */
  category?: string | null;
  rank?: string | null;
  rankStatus?: RankMatchStatus;
  rankLabel?: string;
  jobTitle?: string | null;
  isAvailable?: boolean;
  qualifications?: number;
  licenses?: number;
  documents?: number;
}

// GET /api/admin/recruitment/jobs (job-centric overview; counts are real, rule-based only)
type Named = { id: string; nameEn: string; nameAr: string };
export interface RecruitmentJobRow {
  id: string;
  title: string;
  ref: string;
  status: JobModerationStatus;
  hospital: { id: string; name: string };
  country: Named;
  city: { nameEn: string; nameAr: string };
  specialty: Named;
  category?: (Named & { id: string; slug?: string }) | null;
  level?: (Named & { id: string; slug?: string; descriptionEn?: string | null }) | null;
  vacancies: number;
  publishedAt: string | null;
  applicants: number;
  awaitingReview: number;
  recommendations: number;
  forwarded: number;
  active: number;
  hired: number;
  moreCandidatesRequestedAt: string | null;
  outstandingRequest: boolean;
  needsCandidates: boolean;
  needsAttention: boolean;
}
export interface HospitalCandidateRequest {
  jobId: string;
  jobTitle: string;
  ref: string;
  jobStatus: JobModerationStatus;
  hospital: { id: string; name: string };
  requestedAt: string;
  vacancies: number;
  forwardedSince: number;
  outstanding: boolean;
  /** Quantity-based request (null while the prepared migration is not applied). */
  requestedQuantity?: number | null;
  requestNote?: string | null;
  delivered?: number | null;
}
export interface CandidateRequestProgress {
  id: string;
  quantity: number;
  note: string | null;
  requestedAt: string;
  delivered: number;
  fulfilled: boolean;
}
export interface RecruitmentJobsResponse {
  items: RecruitmentJobRow[];
  requests: HospitalCandidateRequest[];
  overview: {
    publishedJobs: number; jobsRequestingCandidates: number; applicationsAwaitingReview: number; jobsNeedingAttention: number;
    forwardedCandidates: number; activeCases: number; hires: number;
  };
  meta: { page: number; limit: number; total: number; totalPages: number };
}
export interface RecruitmentJobFilterOptions {
  categories?: CategoryFilterOption[];
  hospitals: Array<{ id: string; name: string }>;
  countries: Named[];
  specialties: Array<Named & { slug: string }>;
}
export interface RecruitmentJobSummary extends Omit<RecruitmentJobRow, "country" | "specialty" | "needsCandidates" | "needsAttention"> {
  minYearsExperience: number | null;
  candidateRequest?: CandidateRequestProgress | null;
  country: Named & { isoCode: string; slug: string };
  specialty: Named & { slug: string };
}

// GET /api/admin/jobs/:jobId/candidates/list-preview
export type RecommendEligibility = "ELIGIBLE" | "ALREADY_CANDIDATE" | "NOT_APPROVED" | "NOT_AVAILABLE" | "NO_EXPERIENCE" | "CATEGORY_MISMATCH";
export interface ListPreviewItem {
  doctorId: string;
  name: string;
  specialty: string | null;
  jobTitle: string | null;
  yearsOfExperience: number | null;
  eligibility: RecommendEligibility;
  // Job matching (same rule as the suggestions) and profile facts; present on current API responses.
  matches?: boolean;
  matchedOn?: Array<"primary" | "additional" | "experience" | "country">;
  category?: string | null;
  level?: string | null;
  rankStatus?: RankMatchStatus;
  rankLabel?: string;
  residence?: string | null;
  hasCv?: boolean;
  qualifications?: number;
  licenses?: number;
  documents?: number;
}
export interface ListPreview {
  list: { id: string; name: string; memberCount: number; description?: string | null };
  jobOpen: boolean;
  eligibleCount: number;
  matchingCount?: number;
  eligibleMatchingCount?: number;
  alreadyCount?: number;
  items: ListPreviewItem[];
  meta?: { page: number; limit: number; total: number; totalPages: number };
}
// GET /api/admin/jobs/:jobId/candidates/lists (saved Healthcare lists ranked for one job)
export interface JobSavedList {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  matchingCount: number;
  eligibleMatchingCount: number;
  eligibleCount: number;
  alreadyCount: number;
  reasons: Record<"primary" | "additional" | "experience" | "country", number>;
  lastUpdatedAt: string;
}
// POST /api/admin/jobs/:jobId/candidates/recommend-list
export interface RecommendListResult {
  created: number;
  skipped: Array<{ doctorId: string; name: string | null; reason: RecommendEligibility | "NOT_IN_LIST" | "NOT_FOUND" }>;
}

// List rows are APPLIED candidates: `id` is the application id, `candidateId` drives forward/reject.
export interface AdminApplicationItem {
  id: string;
  candidateId: string;
  candidateCode: string;
  status: CandidateStatus;
  submittedAt: string;
  anonymous: { jobTitle: string; specialty: string; yearsOfExperience: number };
  doctor: { id: string; accountId: string; fullName: string; email: string | null; mobileE164: string | null; accountStatus: string };
  job: { id: string; ref: string; title: string; status: string };
  facility: {
    id: string;
    accountId: string;
    name: string;
    accountStatus: string;
    hospitalEmail: string | null;
    recruitmentContact: { name: string; email: string | null; phone: string | null };
  };
  hireRequest: {
    itemId: string;
    itemStatus: string;
    requestId: string;
    requestStatus: string;
    requestedAt: string;
    identityReleaseStatus: string | null;
    offerStatus: OfferStatus | null;
  } | null;
}

export interface AdminApplicationsResponse {
  status: string;
  items: AdminApplicationItem[];
  meta: { page: number; limit: number; total: number; totalPages: number; counts: Record<string, number> };
}

// Admin application detail (GET /api/admin/applications/:id)
/** Category + level shown with an application/candidate (levelPending = chosen on the form, not yet approved on the profile). */
export interface LevelClassification {
  category?: string | null;
  jobLevel?: string | null;
  professionalLevel: string | null;
  approvedLevel: string | null;
  levelPending: boolean;
  levelMatch?: { status: RankMatchStatus; label: string };
}
export interface AdminApplicationDetail extends Omit<AdminApplicationItem, "hireRequest"> {
  classification?: LevelClassification;
  hireRequests: Array<{
    itemId: string;
    itemStatus: string;
    itemClosedAt: string | null;
    offerStatus: OfferStatus | null;
    requestId: string;
    requestStatus: string;
    requestedAt: string;
    requestClosedAt: string | null;
    facilityNote: string | null;
    identityRelease: {
      id: string;
      status: string;
      decidedAt: string | null;
      decidedBy: string | null;
      decisionNote: string | null;
      revokedAt: string | null;
      conversation: { id: string; status: string; createdAt: string; messageCount: number } | null;
    } | null;
  }>;
  canCompletePlacement: boolean;
  nextAction: string;
  decisionNote: string | null;
  forwardedAt: string | null;
  decidedAt: string | null;
  withdrawnAt: string | null;
  submission: AdminApplicationSubmission | null;
  documents: AdminFileRef[];
  /** Neighbours in the To-review queue (newest first): prevId = newer, nextId = older (wraps to the newest). */
  reviewQueue: { prevId: string | null; nextId: string | null; total: number };
  history: Array<{ id: string; action: string; entityType: string; actor: string; actorRole: string | null; note: string | null; createdAt: string }>;
}

export interface AdminFileRef { id: string; originalName: string; mimeType: string; sizeBytes: number; downloadUrl: string }

/** Snapshot of what the doctor submitted with the application. */
export interface AdminApplicationSubmission {
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  nationality: string | null;
  currentLocation: string | null;
  currentJobTitle: string | null;
  specialty: string | null;
  mainQualification: string | null;
  qualificationDate: string | null;
  yearsOfExperience: number | null;
  preferredCity: string | null;
  acceptableLocations: string[];
  preferredEmploymentType: string | null;
  noticePeriod: string | null;
  expectedSalary: string | null;
  expectedSalaryCurrency: string | null;
  openToPrivateSector: boolean | null;
  referralSource: string | null;
  additionalNotes: string | null;
  cv: AdminFileRef | null;
}

// GET /api/admin/overview
export interface AdminOverview {
  accounts: { pendingDoctors: number; pendingFacilities: number; approvedDoctors: number; approvedFacilities: number };
  jobs: { pendingReview: number; published: number };
  // keys are CandidateStatus values of APPLIED candidates
  applications: { byStatus: Partial<Record<CandidateStatus, number>>; withoutHireRequest: number };
  hireRequests: { byStatus: Record<string, number>; offersAwaitingCandidate: number; releasesAwaitingDecision: number; placementsReadyToComplete: number };
  profileChanges: { doctorPending: number; facilityPending: number };
  directory: { listed: number; approvedUnlisted: number };
  contact: { new: number; inReview: number };
  audit: { last7Days: number };
  trends: OverviewTrends;
}

export interface OverviewTrends {
  rangeDays: number;
  since: string;
  applicationsPerDay: Array<{ date: string; count: number }>;
  funnel: { applied: number; hireRequested: number; identityReleased: number; offered: number; hired: number };
  placementsCompleted: number;
  placementsPerWeek: Array<{ weekStarting: string; count: number }>;
  applicationsBySpecialty: Array<{ name: string; count: number }>;
  publishedJobsByCountry: Array<{ name: string; count: number }>;
}

export interface FacilityListingRow {
  id: string;
  accountId: string;
  name: string;
  slug: string | null;
  type: string | null;
  plan: string | null;
  location: string | null;
  accountStatus: string;
  isListedPublicly: boolean;
  isPubliclyVisible: boolean;
  enabledAt: string | null;
  enabledBy: string | null;
  jobsCount: number;
}

export interface ReferenceDataResponse {
  editable: boolean;
  managedBy: string;
  countries: Array<{ id: string; nameEn: string; isoCode: string | null; isGcc: boolean; isActive: boolean; isGuidePublished: boolean; citiesCount: number; guideSectionsCount: number }>;
  cities: Array<{ id: string; nameEn: string; country: string; isActive: boolean }>;
  specialties: Array<{ id: string; nameEn: string; slug: string; isActive: boolean }>;
  options: Record<string, Array<{ id?: string; code: string; nameEn: string; isActive: boolean }>>;
  faqs: Array<{ id: string; locale: string; question: string; isPublished: boolean; updatedAt: string }>;
  contentBlocks: Array<{ id: string; page: string; key: string; locale: string; title: string | null; isPublished: boolean; updatedAt: string }>;
  siteSettings: string[];
}

export interface ContactSubmissionRow {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  subject: string | null;
  message: string;
  status: "NEW" | "IN_REVIEW" | "RESOLVED" | "SPAM";
  nextStatuses: string[];
  internalNote: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  createdAt: string;
}

export interface ContactSubmissionsResponse {
  items: ContactSubmissionRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; counts: Record<string, number> };
}

export interface AuditLogsResponse {
  items: Array<{ id: string; action: string; entityType: string; entityId: string; actor: string; actorRole: string | null; metadata: Record<string, unknown>; createdAt: string }>;
  filters: { actions: Array<{ value: string; count: number }>; entityTypes: Array<{ value: string; count: number }> };
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface BadgeCounts { pendingAccounts: number; pendingHealthcare?: number; pendingHospitals?: number; pendingSubscriptions?: number; doctorChanges: number; facilityChanges: number; jobsPending: number; releasesToDecide: number; placementsReady: number; contactNew: number; deletionOpen: number; applicantsToReview?: number; recruitmentNeedsAction?: number }

export interface HiringDeskItem {
  id?: string | null;
  candidateId?: string;
  title?: string;
  reference?: string;
  hospital?: string;
  doctor?: string;
  applicantsWaiting?: number;
  job?: { id: string; title: string; reference: string; hospital: string };
  since?: string | null;
}
type HiringDeskSection = { count: number; items: HiringDeskItem[] };
export interface HiringDesk {
  sections: Record<"jobsToApprove" | "applicationsToReview" | "moreCandidates" | "jobsWithoutCandidates" | "releaseDecisions" | "readyToComplete", HiringDeskSection>;
  waitingForCandidateAnswer: number;
}

export type DeletionAction = "review" | "reject" | "complete";
export interface DeletionRequestRow {
  id: string; status: string; reason: string | null; requestedAt: string; processedAt: string | null;
  account: { id: string; role: string; status: string; name: string; email: string | null };
  nextActions: DeletionAction[];
}
export interface DeletionRequestsResponse { items: DeletionRequestRow[]; meta: { total: number; page: number; totalPages: number; counts: Record<string, number> } }
export interface DeletionRequestDetail {
  id: string; status: string; reason: string | null; requestedAt: string; processedAt: string | null; resolutionNote: string | null; processedBy: string | null;
  nextActions: DeletionAction[];
  account: { id: string; role: string; status: string; name: string; email: string | null; mobile: string | null; createdAt: string; deactivatedAt: string | null };
  preserved: { applications: number; hireRequestItems: number; conversations: number; messages: number; jobs: number };
  history: Array<{ action: string; at: string; actor: string; reason: string | null }>;
}
export interface ContentBlockRow { id: string; page: string; key: string; locale: string; title: string | null; body: string | null; data: unknown; sortOrder: number; isPublished: boolean; updatedAt: string }
export interface FaqRow { id: string; locale: string; question: string; answer: string; sortOrder: number; isPublished: boolean }
export interface CountryContentRow { id: string; slug: string; isoCode: string; isGcc: boolean; nameEn: string; nameAr: string; summaryEn: string | null; summaryAr: string | null; isActive: boolean; isGuidePublished: boolean; showInDirectory: boolean; sortOrder: number; populationEn: string | null; populationAr: string | null; currencyEn: string | null; currencyAr: string | null; heroImage: { url: string | null; name: string } | null; usedBy?: { jobs: number; hospitals: number }; cities?: Array<{ id: string; nameEn: string; nameAr: string; isActive: boolean; sortOrder: number }>; sections: Array<{ id: string; locale: string; title: string; body: string; sortOrder: number; isPublished: boolean }> }

export interface SiteGeneral { brandName: string; logoUrl: string; faviconUrl: string; social: { facebook: string; linkedin: string; x: string }; contact: { address: string; email: string; phone: string; hours: string }; tagline: string }
export interface SeoValues { title?: string; description?: string; ogTitle?: string; ogDescription?: string; ogImage?: string; canonicalUrl?: string; noindex?: boolean }
export interface SeoSettings { seo: Record<string, SeoValues>; builtIn: Record<string, { title: string; description: string }>; pages: string[] }
export interface ListRow { id: string; code: string | null; nameEn: string; nameAr: string; isActive: boolean; sortOrder: number; symbol?: string | null; country?: string; countryId?: string }

// ---------------------------------------------------------------------------
// Healthcare Database (Admin-only search, saved searches and lists)
// ---------------------------------------------------------------------------

export interface HcFilterState {
  rank: string[];
  q: string;
  healthcareType: string[];
  specialty: string[];
  residence: string[];
  nationality: string[];
  destination: string[];
  minYears: string;
  maxYears: string;
  qualification: string;
  certification: string;
  hasCertificates: "" | "true" | "false";
  dataflow: string[];
  status: string[];
  available: "" | "true" | "false";
}

export interface HcOption { value: string; label: string; healthcareTypes?: string[] }

export interface HcOptions {
  healthcareTypes: HcOption[];
  ranks?: Array<HcOption & { healthcareTypes: string[]; active: boolean }>;
  specialties: HcOption[];
  worldCountries: HcOption[];
  destinations: HcOption[];
  dataflowStatuses: HcOption[];
  registrationStatuses: HcOption[];
}

export interface HcRow {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  mobile: string | null;
  registrationStatus: AccountStatus | "DEACTIVATED";
  submittedAt: string;
  healthcareType: { slug: string; name: string } | null;
  rank?: { slug: string; name: string } | null;
  specialty: string | null;
  additionalSpecialties: string[];
  jobTitle: string | null;
  yearsOfExperience: number | null;
  residence: string | null;
  nationality: string | null;
  destinations: string[];
  dataflowStatus: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  isAvailable: boolean;
  qualifications: number;
  certificates: number;
  dataflowDocuments: number;
  hasCv: boolean;
  lists: { id: string; name: string }[];
}

export interface HcMeta { page: number; limit: number; total: number; totalPages: number; sort: string }

export interface HcSavedSearch {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  sort: string | null;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HcList {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HcFileRef { id: string; name: string; mimeType?: string; sizeBytes?: number }

export interface HcProfile {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  mobile: string | null;
  registrationStatus: AccountStatus | "DEACTIVATED";
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  reviewedBy: string | null;
  healthcareType: { slug: string; name: string } | null;
  rank?: { slug: string; name: string; description?: string | null } | null;
  specialty: string | null;
  additionalSpecialties: string[];
  jobTitle: string | null;
  currentPosition: string | null;
  about: string | null;
  yearsOfExperience: number | null;
  gender: string | null;
  dateOfBirth: string | null;
  residence: string | null;
  nationality: string | null;
  destinations: string[];
  isAvailable: boolean;
  dataflowStatus: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  educations: { id: string; degree: string; institution: string; graduationYear: number | null }[];
  licenses: { id: string; licenseType: string; registrationNumber: string; issuingAuthority: string; expiryDate: string | null }[];
  experiences: { id: string; organization: string; position: string; startDate: string; endDate: string | null }[];
  languages: { language: string; proficiency: string }[];
  documents: { id: string; type: "CERTIFICATE" | "DATAFLOW"; title: string; issuer: string | null; issueDate: string | null; expiryDate: string | null; file: HcFileRef }[];
  cv: HcFileRef | null;
  photo: { id: string; name: string } | null;
  lists: { id: string; name: string; addedAt: string }[];
  /** Every job this professional is a candidate on (applied or recommended). */
  candidacies?: HcCandidacy[];
  /** Recent audit events about this professional (human labels via status.ts humanize). */
  activity?: { id: string; action: string; entityId: string; createdAt: string; actor: string | null; listName: string | null }[];
}

export interface HcCandidacy {
  id: string;
  status: string;
  source: "APPLIED" | "RECOMMENDED";
  applicationId: string | null;
  createdAt: string;
  forwardedAt: string | null;
  decidedAt: string | null;
  job: { id: string; title: string; referenceNumber: number; status: string; hospital: string };
}

export interface HcAddResult { added: number; alreadyInList: number; notApproved: string[]; notFound: string[] }

// Specialties by Healthcare Type (Admin)
export interface SpecialtyRow {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  sortOrder: number;
  healthcareTypes: { slug: string; name: string }[];
  usage: { professionals: number; jobs: number; byType: Record<string, number> };
}
export interface RankRow {
  id: string;
  slug: string;
  category: { id: string; slug: string; name: string };
  nameEn: string;
  nameAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  isActive: boolean;
  sortOrder: number;
  usage: { jobs: number; professionals: number };
}
export interface RanksResponse {
  categories: { slug: string; name: string; count: number }[];
  data: RankRow[];
}
export interface SpecialtiesResponse {
  types: { slug: string; name: string; count: number }[];
  totals: { all: number; unassigned: number };
  data: SpecialtyRow[];
}

// Country photo gallery (Admin)
export interface GalleryPhoto {
  id: string;
  url: string | null;
  fileName: string;
  captionEn: string | null;
  captionAr: string | null;
  credit: string | null;
  licence: string | null;
  sourceUrl: string | null;
  width: number | null;
  height: number | null;
  sortOrder: number;
  isPublished: boolean;
}
export interface GalleryResponse {
  max: number;
  data: GalleryPhoto[];
}

// ---------------------------------------------------------------------------
// Hospital plans and subscriptions
// ---------------------------------------------------------------------------

export interface PlanFeatureRow { en: string; ar: string | null }
export interface PlanRow {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  taglineEn: string | null;
  taglineAr: string | null;
  priceAmount: number;
  currencyCode: string;
  billingPeriod: "MONTHLY" | "YEARLY";
  maxActiveJobs: number | null;
  features: PlanFeatureRow[];
  isActive: boolean;
  isPublic: boolean;
  isRecommended: boolean;
  sortOrder: number;
  isFree: boolean;
  subscribers: number;
}
export interface PlansResponse { currencies: Array<{ code: string; nameEn: string; symbol: string | null }>; data: PlanRow[] }

export type SubscriptionStatus = "PENDING_ACTIVATION" | "ACTIVE" | "EXPIRED" | "CANCELLED" | "REJECTED";
export interface SubscriptionRow {
  id: string;
  status: SubscriptionStatus;
  facility: { id: string; name: string; accountId: string; accountStatus: string };
  plan: { slug: string; name: string; maxActiveJobs: number | null };
  price: { amount: number; currency: string; period: "MONTHLY" | "YEARLY" };
  requestedAt: string;
  activatedAt: string | null;
  activatedBy: string | null;
  startsAt: string | null;
  endsAt: string | null;
  endedAt: string | null;
  paymentReference: string | null;
  note: string | null;
}
export interface SubscriptionsResponse {
  data: SubscriptionRow[];
  meta: { page: number; limit: number; total: number; totalPages: number; counts: Record<SubscriptionStatus, number> };
}
export interface AccountSubscription {
  id: string;
  status: SubscriptionStatus;
  plan: { slug: string; name: string; maxActiveJobs: number | null };
  price: { amount: number; currency: string; period: "MONTHLY" | "YEARLY" };
  requestedAt: string;
  activatedAt: string | null;
  endsAt: string | null;
  paymentReference: string | null;
  note: string | null;
}

// ---------------------------------------------------------------------------
// Home page banner slides
// ---------------------------------------------------------------------------
export interface HeroSlideImage {
  id: string;
  url: string | null;
  fileName: string;
}
export interface HeroSlideText {
  title: string;
  body: string | null;
  trustLine: string | null;
  primaryLabel: string | null;
  primaryHref: string | null;
  secondaryLabel: string | null;
  secondaryHref: string | null;
}
export interface HeroSlide extends HeroSlideText {
  id: string;
  desktopImage: HeroSlideImage | null;
  mobileImage: HeroSlideImage | null;
  sortOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaItem {
  id: string;
  url: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}
