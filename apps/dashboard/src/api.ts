import type {
  AccountDetail,
  AdminUser,
  ReviewQueueAccount,
  ReviewQueueMeta,
  FacilityChangeDetail,
  FacilityChangeQueueItem,
  FacilityChangeQueueMeta,
  DoctorChangeDetail,
  DoctorChangeQueueItem,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:4000/api";
// Authentication is the API's HttpOnly admin session cookie (sent via credentials: "include").
// No token is ever read, stored or sent from JavaScript.
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: "include",
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg = data?.message || `Request failed with status ${response.status}`;
    const error = new Error(errorMsg);
    (error as any).status = response.status;
    (error as any).code = data?.code;
    (error as any).field = data?.field;
    (error as any).data = data;
    throw error;
  }

  return data as T;
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export async function loginAdmin(email: string, password: string): Promise<AdminUser> {
  const data = await request<{
    status: string;
    user: AdminUser;
  }>("/auth/login/admin", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  return data.user;
}

export async function getCurrentAdmin(): Promise<AdminUser | null> {
  try {
    const data = await request<{ status: string; user: AdminUser | null }>("/auth/me?scope=admin");
    return data.user?.role === "PLATFORM_ADMIN" ? data.user : null;
  } catch {
    return null;
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await request("/auth/logout?scope=admin", { method: "POST" });
  } catch {}
}

// ---------------------------------------------------------------------------
// Review Queue & Account Details
// ---------------------------------------------------------------------------

export interface ReviewQueueFilters {
  role?: "ALL" | "DOCTOR" | "FACILITY";
  status?: "ALL" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED" | "DRAFT";
  search?: string;
  healthcareType?: string;
  page?: number;
  limit?: number;
}

export async function getReviewAccounts(filters: ReviewQueueFilters = {}): Promise<{
  data: ReviewQueueAccount[];
  meta: ReviewQueueMeta;
}> {
  const params = new URLSearchParams();
  if (filters.role && filters.role !== "ALL") params.set("role", filters.role);
  // "ALL" is sent explicitly: without a status the API shows only registrations waiting for review.
  if (filters.status) params.set("status", filters.status);
  if (filters.search) params.set("search", filters.search);
  if (filters.healthcareType && filters.healthcareType !== "all") params.set("healthcareType", filters.healthcareType);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));

  return request<{
    status: string;
    data: ReviewQueueAccount[];
    meta: ReviewQueueMeta;
  }>(`/admin/accounts?${params.toString()}`);
}

export async function getAccountDetail(id: string): Promise<AccountDetail> {
  const res = await request<{ status: string; account: AccountDetail }>(`/admin/accounts/${id}`);
  return res.account;
}

export async function approveAccount(id: string, note?: string): Promise<void> {
  await request(`/admin/accounts/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export async function rejectAccount(id: string, reason: string): Promise<void> {
  await request(`/admin/accounts/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function suspendAccount(id: string, reason: string): Promise<void> {
  await request(`/admin/accounts/${id}/suspend`, { method: "POST", body: JSON.stringify({ reason }) });
}

export async function unsuspendAccount(id: string, reason: string): Promise<void> {
  await request(`/admin/accounts/${id}/unsuspend`, { method: "POST", body: JSON.stringify({ reason }) });
}

export async function getDeletionRequests(params: { status?: string; search?: string; page?: number }): Promise<import("./types").DeletionRequestsResponse> {
  const q = new URLSearchParams();
  if (params.status && params.status !== "ALL") q.set("status", params.status);
  if (params.search) q.set("search", params.search);
  if (params.page) q.set("page", String(params.page));
  const qs = q.toString();
  return request(`/admin/deletion-requests${qs ? `?${qs}` : ""}`);
}

export async function getDeletionRequest(id: string): Promise<import("./types").DeletionRequestDetail> {
  const res = await request<{ request: import("./types").DeletionRequestDetail }>(`/admin/deletion-requests/${id}`);
  return res.request;
}

export async function decideDeletionRequest(id: string, action: "review" | "reject" | "complete", text?: string): Promise<void> {
  await request(`/admin/deletion-requests/${id}/${action}`, { method: "POST", body: JSON.stringify(action === "reject" ? { reason: text } : { note: text }) });
}

export function getFileDownloadUrl(fileId: string): string {
  return `${API_BASE}/files/${fileId}/download`;
}

// API payloads store file links as site-relative "/api/..." paths; on the dashboard origin
// those must point at the API server instead.
export function resolveApiUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/api/") ? `${API_BASE.replace(/\/api\/?$/, "")}${url}` : url;
}

// ---------------------------------------------------------------------------
// Facility Profile Changes
// ---------------------------------------------------------------------------

export interface FacilityChangeFilters {
  status?: "ALL" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  search?: string;
  page?: number;
  limit?: number;
}

export async function getFacilityChangeRequests(filters: FacilityChangeFilters = {}): Promise<{
  data: FacilityChangeQueueItem[];
  meta: FacilityChangeQueueMeta;
}> {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== "ALL") params.set("status", filters.status);
  if (filters.search) params.set("search", filters.search);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));

  return request<{
    status: string;
    data: FacilityChangeQueueItem[];
    meta: FacilityChangeQueueMeta;
  }>(`/admin/facility-changes?${params.toString()}`);
}

export async function getFacilityChangeRequestDetail(id: string): Promise<FacilityChangeDetail> {
  const res = await request<{ status: string; changeRequest: FacilityChangeDetail }>(
    `/admin/facility-changes/${id}`
  );
  return res.changeRequest;
}

export async function approveFacilityChangeRequest(id: string): Promise<void> {
  await request(`/admin/facility-changes/${id}/approve`, {
    method: "POST",
  });
}

export async function rejectFacilityChangeRequest(id: string, rejectionReason: string): Promise<void> {
  await request(`/admin/facility-changes/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ rejectionReason }),
  });
}

// ---------------------------------------------------------------------------
// Doctor Profile Changes API
// ---------------------------------------------------------------------------

export async function getDoctorChangeRequests(query: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{
  requests: DoctorChangeQueueItem[];
  counts: Record<string, number>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const params = new URLSearchParams();
  if (query.status && query.status !== "ALL") params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (query.page) params.set("page", String(query.page));
  if (query.limit) params.set("limit", String(query.limit));

  const res = await request<{
    status: string;
    requests: DoctorChangeQueueItem[];
    counts: Record<string, number>;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>(`/admin/doctor-changes?${params.toString()}`);

  return {
    requests: res.requests,
    counts: res.counts,
    pagination: res.pagination,
  };
}

export async function getDoctorChangeRequestDetail(id: string): Promise<DoctorChangeDetail> {
  const res = await request<{ status: string; changeRequest: DoctorChangeDetail }>(
    `/admin/doctor-changes/${id}`
  );
  return res.changeRequest;
}

export async function approveDoctorChangeRequest(id: string): Promise<void> {
  await request(`/admin/doctor-changes/${id}/approve`, {
    method: "POST",
  });
}

export async function rejectDoctorChangeRequest(id: string, reason: string): Promise<void> {
  await request(`/admin/doctor-changes/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

// ---------------------------------------------------------------------------
// Job Submissions Moderation API
// ---------------------------------------------------------------------------

export async function getJobSubmissions(params: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{
  jobs: import("./types").JobSubmissionItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  meta: import("./types").JobQueueMeta;
}> {
  const q = new URLSearchParams();
  if (params.status && params.status !== "ALL") q.set("status", params.status);
  if (params.search) q.set("search", params.search);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));

  const qs = q.toString();
  return request(`/admin/jobs${qs ? `?${qs}` : ""}`);
}

export async function getJobSubmissionDetail(id: string): Promise<import("./types").JobSubmissionDetail> {
  const res = await request<{ status: string; job: import("./types").JobSubmissionDetail }>(`/admin/jobs/${id}`);
  return res.job;
}

export async function requestJobChanges(id: string, reason: string): Promise<{ message: string }> {
  return request(`/admin/jobs/${id}/request-changes`, { method: "POST", body: JSON.stringify({ reason }) });
}

/** `identityReview` records the admin's check when the text could identify the hospital (the API refuses without it). */
export async function approveJobSubmission(id: string, identityReview?: { note: string }): Promise<void> {
  await request(`/admin/jobs/${id}/approve`, {
    method: "POST",
    ...(identityReview ? { body: JSON.stringify({ identityReview: { acknowledged: true, note: identityReview.note } }) } : {}),
  });
}

export async function rejectJobSubmission(id: string, reason: string): Promise<void> {
  await request(`/admin/jobs/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

// ---------------------------------------------------------------------------
// Hire Requests & Identity Releases
// ---------------------------------------------------------------------------

export async function getAdminHireRequests(params: {
  status?: string;
  search?: string;
  attention?: string;
  page?: number;
  limit?: number;
}): Promise<import("./types").AdminHireRequestsResponse> {
  const q = new URLSearchParams();
  if (params.status && params.status !== "ALL") q.set("status", params.status);
  if (params.search) q.set("search", params.search);
  if (params.attention) q.set("attention", params.attention);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));

  const qs = q.toString();
  return request(`/admin/hire-requests${qs ? `?${qs}` : ""}`);
}

export async function getAdminHireRequestDetail(id: string): Promise<import("./types").AdminHireRequestDetail> {
  const data = await request<{ hireRequest: import("./types").AdminHireRequestDetail }>(`/admin/hire-requests/${id}`);
  return data.hireRequest;
}

export async function getContactSubmission(id: string): Promise<import("./types").ContactSubmissionDetail> {
  const data = await request<{ submission: import("./types").ContactSubmissionDetail }>(`/admin/contact-submissions/${id}`);
  return data.submission;
}

// ---------------------------------------------------------------------------
// Doctor Applications (platform view: doctor identity + job + facility)
// ---------------------------------------------------------------------------

export async function getAdminApplications(params: {
  status?: string;
  search?: string;
  jobId?: string;
  facilityId?: string;
  page?: number;
  limit?: number;
}): Promise<import("./types").AdminApplicationsResponse> {
  const q = new URLSearchParams();
  // The API defaults to PLATFORM_REVIEW, so ALL is sent explicitly
  if (params.status) q.set("status", params.status);
  if (params.search) q.set("search", params.search);
  if (params.jobId) q.set("jobId", params.jobId);
  if (params.facilityId) q.set("facilityId", params.facilityId);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));
  const qs = q.toString();
  return request(`/admin/applications${qs ? `?${qs}` : ""}`);
}

export async function getAdminApplicationDetail(id: string): Promise<import("./types").AdminApplicationDetail> {
  const data = await request<{ application: import("./types").AdminApplicationDetail }>(`/admin/applications/${id}`);
  return data.application;
}

export async function completePlacement(id: string, note?: string): Promise<{ message: string; hireRequestCompleted: boolean }> {
  return request(`/admin/applications/${id}/complete-placement`, { method: "POST", body: JSON.stringify({ note }) });
}

/** Works for applied and recommended candidates (recommended ones have no application). */
export async function completePlacementForItem(itemId: string, note?: string): Promise<{ message: string; hireRequestCompleted: boolean }> {
  return request(`/admin/hire-requests/items/${itemId}/complete-placement`, { method: "POST", body: JSON.stringify({ note }) });
}

// ---- Recruitment V2 workspace ----
export interface RecruitmentQuery {
  stage?: string; outcome?: string; jobId?: string; facilityId?: string; specialtyId?: string; categoryId?: string; rankId?: string;
  source?: string; q?: string; needsAction?: boolean; forwarded?: boolean; page?: number; limit?: number;
}
export async function getRecruitment(query: RecruitmentQuery): Promise<RecruitmentListResponse> {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === "" || v === false) continue;
    p.set(k, v === true ? "1" : String(v));
  }
  return request(`/admin/recruitment?${p.toString()}`);
}
export interface RecruitmentJobsQuery {
  facilityId?: string; countryId?: string; specialtyId?: string; status?: string; q?: string;
  needsCandidates?: boolean; newApplicants?: boolean; outstanding?: boolean;
  healthcareTypeId?: string; rankId?: string;
  attention?: boolean; forwarded?: boolean; activeCases?: boolean; hired?: boolean; page?: number; limit?: number;
}
export async function getRecruitmentJobs(query: RecruitmentJobsQuery): Promise<import("./types").RecruitmentJobsResponse> {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === "" || v === false) continue;
    p.set(k, v === true ? "1" : String(v));
  }
  return request(`/admin/recruitment/jobs?${p.toString()}`);
}
export async function getRecruitmentJobFilters(): Promise<import("./types").RecruitmentJobFilterOptions> {
  return request("/admin/recruitment/jobs/filters");
}
export async function getRecruitmentJob(id: string): Promise<import("./types").RecruitmentJobSummary> {
  return (await request<{ job: import("./types").RecruitmentJobSummary }>(`/admin/recruitment/jobs/${id}`)).job;
}
export async function getRecruitmentFilters(): Promise<RecruitmentFilterOptions> {
  return request("/admin/recruitment/filters");
}
/** Change any of the three case permissions (the API enforces every rule and never closes the case). */
export async function setRecruitmentPermissions(
  releaseId: string,
  changes: { doctorIdentity?: boolean; hospitalIdentity?: boolean; communication?: boolean; note?: string },
): Promise<{ permissions: RecruitmentPermissions; previous: RecruitmentPermissions; conversationId: string | null; offerWithdrawn: boolean }> {
  return request(`/admin/hire-requests/releases/${releaseId}/permissions`, { method: "POST", body: JSON.stringify(changes) });
}

export async function getAdminCandidate(candidateId: string): Promise<AdminCandidateDetail> {
  const r = await request<{ candidate: AdminCandidateDetail }>(`/admin/candidates/${candidateId}`);
  return r.candidate;
}

/** Record "not hired" (e.g. the candidate declined the offer). Never answers the offer for the candidate. */
export async function closeItemWithoutHire(itemId: string, note: string): Promise<{ message: string }> {
  return request(`/admin/hire-requests/items/${itemId}/close-without-hire`, { method: "POST", body: JSON.stringify({ note }) });
}

// ---------------------------------------------------------------------------
// Candidate pipeline: platform screening, recommendations, close job
// ---------------------------------------------------------------------------
import type { AdminCandidate, AdminCandidateDetail, CandidateStatus, CandidateSuggestion, RecruitmentFilterOptions, RecruitmentListResponse, RecruitmentPermissions } from "./types";

export async function getJobCandidates(
  jobId: string,
  status?: CandidateStatus,
): Promise<{ items: AdminCandidate[]; moreCandidatesRequestedAt: string | null }> {
  const qs = status ? `?status=${status}` : "";
  const data = await request<{ items: AdminCandidate[]; moreCandidatesRequestedAt: string | null }>(`/admin/jobs/${jobId}/candidates${qs}`);
  return { items: data.items, moreCandidatesRequestedAt: data.moreCandidatesRequestedAt };
}

export async function getCandidateSuggestions(
  jobId: string,
  page = 1,
): Promise<{ items: CandidateSuggestion[]; page: number; hasMore: boolean; total?: number }> {
  const data = await request<{ items: CandidateSuggestion[]; page: number; hasMore: boolean; total?: number }>(`/admin/jobs/${jobId}/candidate-suggestions?page=${page}`);
  return { items: data.items, page: data.page, hasMore: data.hasMore, total: data.total };
}

export async function recommendCandidates(jobId: string, doctorIds: string[]): Promise<{ created: number }> {
  return request(`/admin/jobs/${jobId}/candidates/recommend`, { method: "POST", body: JSON.stringify({ doctorIds }) });
}

/** Saved Healthcare lists ranked for this job (counts use the suggestion matching rule). */
export async function getJobSavedLists(jobId: string): Promise<{ jobOpen: boolean; items: import("./types").JobSavedList[] }> {
  return request(`/admin/jobs/${jobId}/candidates/lists`);
}
/** One list's members for this job: paged, ranked, with optional search and "matching only". */
export async function getListMembersForJob(
  jobId: string,
  listId: string,
  opts: { q?: string; matchingOnly?: boolean; eligibleOnly?: boolean; page: number; limit?: number },
): Promise<import("./types").ListPreview> {
  const qs = new URLSearchParams({ listId, page: String(opts.page), limit: String(opts.limit ?? 20) });
  if (opts.q) qs.set("q", opts.q);
  if (opts.matchingOnly) qs.set("show", "matching");
  if (opts.eligibleOnly) qs.set("eligibleOnly", "1");
  return request(`/admin/jobs/${jobId}/candidates/list-preview?${qs.toString()}`);
}
export async function getListPreview(jobId: string, listId: string): Promise<import("./types").ListPreview> {
  return request(`/admin/jobs/${jobId}/candidates/list-preview?listId=${encodeURIComponent(listId)}`);
}

/** Recommends every eligible list member (or `doctorIds` only); ineligible ones come back in `skipped`. */
export async function recommendFromList(jobId: string, listId: string, doctorIds?: string[]): Promise<import("./types").RecommendListResult> {
  return request(`/admin/jobs/${jobId}/candidates/recommend-list`, { method: "POST", body: JSON.stringify(doctorIds ? { listId, doctorIds } : { listId }) });
}

export async function forwardCandidates(candidateIds: string[]): Promise<{ forwarded: number }> {
  return request("/admin/candidates/forward", { method: "POST", body: JSON.stringify({ candidateIds }) });
}

export async function rejectCandidate(candidateId: string, note?: string): Promise<void> {
  await request(`/admin/candidates/${candidateId}/reject`, { method: "POST", body: JSON.stringify(note ? { note } : {}) });
}

export async function closeJob(jobId: string): Promise<void> {
  await request(`/admin/jobs/${jobId}/close`, { method: "POST" });
}

// ---------------------------------------------------------------------------
// Platform areas: overview, directory listings, reference data, contact submissions, audit history
// ---------------------------------------------------------------------------

export async function getAdminOverview(days = 30): Promise<import("./types").AdminOverview> {
  const data = await request<{ overview: import("./types").AdminOverview }>(`/admin/overview?days=${days}`);
  return data.overview;
}

export async function getFacilityListings(filter = "ALL", q = "", type = ""): Promise<import("./types").FacilityListingRow[]> {
  const qs = new URLSearchParams({ filter });
  if (q) qs.set("q", q);
  if (type) qs.set("type", type);
  const data = await request<{ facilities: import("./types").FacilityListingRow[] }>(`/admin/facility-listings?${qs.toString()}`);
  return data.facilities;
}

// Content / reference-data editing (all admin-only; nothing is deleted, records are hidden or deactivated)
type Save = { changed?: boolean; message: string; id?: string };
const send = (method: string, path: string, body: unknown): Promise<Save> => request(path, { method, body: JSON.stringify(body) });

export const getHiringDesk = () => request<{ status: string } & import("./types").HiringDesk>("/admin/hiring/desk");
export const getBadgeCounts = () => request<{ counts: import("./types").BadgeCounts }>("/admin/badge-counts").then((r) => r.counts);
export const getContentBlocks = (q: { page?: string; locale?: string }) => request<{ blocks: import("./types").ContentBlockRow[] }>(`/admin/content/blocks?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`).then((r) => r.blocks);
export const updateContentBlock = (id: string, body: Record<string, unknown>) => send("PATCH", `/admin/content/blocks/${id}`, body);
export const getFaqs = () => request<{ faqs: import("./types").FaqRow[] }>("/admin/content/faqs").then((r) => r.faqs);
export const createFaq = (body: Record<string, unknown>) => send("POST", "/admin/content/faqs", body);
export const updateFaq = (id: string, body: Record<string, unknown>) => send("PATCH", `/admin/content/faqs/${id}`, body);
export const getCountryContent = () => request<{ countries: import("./types").CountryContentRow[] }>("/admin/content/countries").then((r) => r.countries);
export const createCountry = (body: Record<string, unknown>) => send("POST", "/admin/content/countries", body) as Promise<{ id: string; message?: string }>;
export const getSiteGeneral = () => request<{ general: import("./types").SiteGeneral; builtIn: { brandName: string; logoUrl: string } }>("/admin/settings/general");
export const saveSiteGeneral = (body: Record<string, unknown>) => send("PATCH", "/admin/settings/general", body);
export const getSeoSettings = () => request<import("./types").SeoSettings>("/admin/settings/seo");
export const saveSeoSettings = (scope: string, values: Record<string, unknown>) => send("PATCH", "/admin/settings/seo", { scope, values });
export const updateCountry = (id: string, body: Record<string, unknown>) => send("PATCH", `/admin/content/countries/${id}`, body);
export const addGuideSection = (countryId: string, body: Record<string, unknown>) => send("POST", `/admin/content/countries/${countryId}/sections`, body);
export const updateGuideSection = (id: string, body: Record<string, unknown>) => send("PATCH", `/admin/content/sections/${id}`, body);
export const uploadCountryImage = (countryId: string, body: { filename: string; mimeType: string; base64Data: string }) => send("POST", `/admin/content/countries/${countryId}/image`, body);
export const removeCountryImage = (countryId: string) => send("POST", `/admin/content/countries/${countryId}/image/remove`, {});
// Content image URLs are site-relative: uploads come from the API (/api/files/...), seeded images from the website.
// Media library (website images)
export const getMedia = (q: { q?: string; page?: number }) => {
  const qs = new URLSearchParams();
  if (q.q) qs.set("q", q.q);
  if (q.page) qs.set("page", String(q.page));
  return request<{ data: import("./types").MediaItem[]; meta: { page: number; total: number; totalPages: number } }>(`/admin/content/media?${qs.toString()}`);
};
export const uploadMedia = (body: { filename: string; mimeType: string; base64Data: string }) =>
  request<{ image: import("./types").MediaItem; message: string }>("/admin/content/media", { method: "POST", body: JSON.stringify(body) });
export const contentImageUrl = (url: string | null | undefined) =>
  !url ? null : url.startsWith("/api/") ? API_BASE.replace(/\/api$/, "") + url : (import.meta.env.VITE_WEB_URL || "http://localhost:3000") + url;
export const getContentLists = () => request<{ lists: Record<string, import("./types").ListRow[]> }>("/admin/content/lists").then((r) => r.lists);
export const updateListItem = (list: string, id: string, body: Record<string, unknown>) => send("PATCH", `/admin/content/lists/${list}/${id}`, body);
export const createListItem = (list: string, body: Record<string, unknown>) => send("POST", `/admin/content/lists/${list}`, body);

export async function getReferenceData(): Promise<import("./types").ReferenceDataResponse> {
  return request("/admin/reference-data");
}

export async function getContactSubmissions(params: { status?: string; search?: string; page?: number }): Promise<import("./types").ContactSubmissionsResponse> {
  const q = new URLSearchParams();
  if (params.status && params.status !== "ALL") q.set("status", params.status);
  if (params.search) q.set("search", params.search);
  if (params.page) q.set("page", String(params.page));
  const qs = q.toString();
  return request(`/admin/contact-submissions${qs ? `?${qs}` : ""}`);
}

export async function updateContactSubmissionStatus(id: string, status: string, internalNote?: string): Promise<{ message: string }> {
  return request(`/admin/contact-submissions/${id}/status`, { method: "POST", body: JSON.stringify({ status, internalNote }) });
}

export async function getAuditLogs(params: { action?: string; entityType?: string; page?: number }): Promise<import("./types").AuditLogsResponse> {
  const q = new URLSearchParams();
  if (params.action) q.set("action", params.action);
  if (params.entityType) q.set("entityType", params.entityType);
  if (params.page) q.set("page", String(params.page));
  const qs = q.toString();
  return request(`/admin/audit-logs${qs ? `?${qs}` : ""}`);
}

// Facility public Hospitals-directory listing (approved facilities only)
export async function setFacilityPublicListing(
  accountId: string,
  enabled: boolean
): Promise<{ changed: boolean; isListedPublicly: boolean; message: string }> {
  return request(`/admin/accounts/${accountId}/public-listing`, {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export async function approveIdentityRelease(
  releaseId: string,
  decisionNote?: string
): Promise<{ status: string; release: any; conversation: any }> {
  return request(`/admin/hire-requests/releases/${releaseId}/approve`, {
    method: "POST",
    body: JSON.stringify({ decisionNote }),
  });
}

export async function rejectIdentityRelease(
  releaseId: string,
  decisionNote?: string
): Promise<{ status: string; release: any }> {
  return request(`/admin/hire-requests/releases/${releaseId}/reject`, {
    method: "POST",
    body: JSON.stringify({ decisionNote }),
  });
}

export async function revokeIdentityRelease(
  releaseId: string,
  reasonNote?: string
): Promise<{ status: string; release: any }> {
  return request(`/admin/hire-requests/releases/${releaseId}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reasonNote }),
  });
}

// ---------------------------------------------------------------------------
// Conversations (3-Party Chat)
// ---------------------------------------------------------------------------

export async function getConversation(conversationId: string): Promise<{ conversation: any }> {
  return request(`/conversations/${conversationId}`);
}

export async function getConversations(): Promise<{ conversations: any[] }> {
  return request("/conversations");
}

/** Real unread counters (counts only) for chats the admin takes part in. */
export async function getUnreadConversations(): Promise<{ total: number; byConversation: Record<string, number> }> {
  return request("/conversations/unread");
}

export async function sendConversationMessage(
  conversationId: string,
  body: string
): Promise<{ message: any }> {
  return request(`/conversations/${conversationId}/messages`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

// ---------------------------------------------------------------------------
// Healthcare Database (Admin-only)
// ---------------------------------------------------------------------------
import type { HcAddResult, HcList, HcMeta, HcOptions, HcProfile, HcRow, HcSavedSearch } from "./types";

type HcPage = { data: HcRow[]; meta: HcMeta; filters?: Record<string, unknown> };

// ---------------------------------------------------------------------------
// Professional levels/ranks per category (Admin)
export async function getRanks(params: { category: string; status: string; q: string }): Promise<import("./types").RanksResponse> {
  const qs = new URLSearchParams(params);
  return request(`/admin/ranks?${qs.toString()}`);
}
export async function createRank(body: Record<string, unknown>): Promise<import("./types").RankRow> {
  return (await request<{ rank: import("./types").RankRow }>("/admin/ranks", { method: "POST", body: JSON.stringify(body) })).rank;
}
export async function updateRank(id: string, body: Record<string, unknown>): Promise<import("./types").RankRow> {
  return (await request<{ rank: import("./types").RankRow }>(`/admin/ranks/${id}`, { method: "PATCH", body: JSON.stringify(body) })).rank;
}

// Specialties by Healthcare Type (Admin)
// ---------------------------------------------------------------------------
import type { SpecialtiesResponse, SpecialtyRow } from "./types";

export async function getSpecialties(params: { type: string; status: string; q: string }): Promise<SpecialtiesResponse> {
  const qs = new URLSearchParams({ type: params.type, status: params.status });
  if (params.q) qs.set("q", params.q);
  return request<SpecialtiesResponse>(`/admin/specialties?${qs.toString()}`);
}
export async function createSpecialty(body: { nameEn: string; nameAr: string; healthcareTypes: string[]; isActive?: boolean; sortOrder?: number }): Promise<SpecialtyRow> {
  return (await request<{ specialty: SpecialtyRow }>("/admin/specialties", { method: "POST", body: JSON.stringify(body) })).specialty;
}
export async function updateSpecialty(id: string, body: Partial<{ nameEn: string; nameAr: string; healthcareTypes: string[]; isActive: boolean; sortOrder: number; confirmDetach: boolean }>): Promise<SpecialtyRow> {
  return (await request<{ specialty: SpecialtyRow }>(`/admin/specialties/${id}`, { method: "PATCH", body: JSON.stringify(body) })).specialty;
}

export async function getHcOptions(): Promise<HcOptions> {
  return request<HcOptions>("/admin/healthcare/options");
}
export async function searchHealthcare(params: URLSearchParams): Promise<HcPage> {
  return request<HcPage>(`/admin/healthcare/profiles?${params.toString()}`);
}
export async function getHcProfile(id: string): Promise<HcProfile> {
  return (await request<{ profile: HcProfile }>(`/admin/healthcare/profiles/${id}`)).profile;
}
export async function getHcSavedSearches(): Promise<HcSavedSearch[]> {
  return (await request<{ data: HcSavedSearch[] }>("/admin/healthcare/saved-searches")).data;
}
export async function createHcSavedSearch(body: { name: string; filters: Record<string, unknown>; sort: string }): Promise<HcSavedSearch> {
  return (await request<{ search: HcSavedSearch }>("/admin/healthcare/saved-searches", { method: "POST", body: JSON.stringify(body) })).search;
}
export async function updateHcSavedSearch(id: string, body: { name?: string; filters?: Record<string, unknown>; sort?: string }): Promise<HcSavedSearch> {
  return (await request<{ search: HcSavedSearch }>(`/admin/healthcare/saved-searches/${id}`, { method: "PATCH", body: JSON.stringify(body) })).search;
}
export async function deleteHcSavedSearch(id: string): Promise<void> {
  await request(`/admin/healthcare/saved-searches/${id}`, { method: "DELETE" });
}
export async function runHcSavedSearch(id: string, params: URLSearchParams): Promise<HcPage> {
  return request<HcPage>(`/admin/healthcare/saved-searches/${id}/run?${params.toString()}`);
}
export async function getHcLists(): Promise<HcList[]> {
  return (await request<{ data: HcList[] }>("/admin/healthcare/lists")).data;
}
export async function createHcList(body: { name: string; description?: string }): Promise<HcList> {
  return (await request<{ list: HcList }>("/admin/healthcare/lists", { method: "POST", body: JSON.stringify(body) })).list;
}
export async function updateHcList(id: string, body: { name?: string; description?: string }): Promise<HcList> {
  return (await request<{ list: HcList }>(`/admin/healthcare/lists/${id}`, { method: "PATCH", body: JSON.stringify(body) })).list;
}
export async function deleteHcList(id: string): Promise<void> {
  await request(`/admin/healthcare/lists/${id}`, { method: "DELETE" });
}
export async function getHcList(id: string, params: URLSearchParams): Promise<{ list: HcList } & HcPage> {
  return request<{ list: HcList } & HcPage>(`/admin/healthcare/lists/${id}?${params.toString()}`);
}
export async function addToHcList(listId: string, profileIds: string[]): Promise<HcAddResult> {
  return request<HcAddResult>(`/admin/healthcare/lists/${listId}/members`, { method: "POST", body: JSON.stringify({ profileIds }) });
}
export async function removeFromHcList(listId: string, profileId: string): Promise<void> {
  await request(`/admin/healthcare/lists/${listId}/members/${profileId}`, { method: "DELETE" });
}

// Country photo gallery
export const getCountryGallery = (countryId: string) => request<import("./types").GalleryResponse>(`/admin/content/countries/${countryId}/gallery`);
export const uploadGalleryPhoto = (countryId: string, body: { filename: string; mimeType: string; base64Data: string } & Partial<Record<"captionEn" | "captionAr" | "credit" | "licence" | "sourceUrl", string>>) =>
  request<{ status: string; image: import("./types").GalleryPhoto }>(`/admin/content/countries/${countryId}/gallery`, { method: "POST", body: JSON.stringify(body) });
export const updateGalleryPhoto = (countryId: string, photoId: string, body: Record<string, unknown>) =>
  request<{ status: string; changed: boolean; image: import("./types").GalleryPhoto }>(`/admin/content/countries/${countryId}/gallery/${photoId}`, { method: "PATCH", body: JSON.stringify(body) });
export const removeGalleryPhoto = (countryId: string, photoId: string) => request<{ status: string }>(`/admin/content/countries/${countryId}/gallery/${photoId}`, { method: "DELETE" });
export const reorderGallery = (countryId: string, order: string[]) => request<{ status: string }>(`/admin/content/countries/${countryId}/gallery/reorder`, { method: "POST", body: JSON.stringify({ order }) });

// Hospital plans and subscriptions
export const getPlans = () => request<{ status: string } & import("./types").PlansResponse>("/admin/plans");
export const createPlan = (body: Record<string, unknown>) => request<{ plan: import("./types").PlanRow }>("/admin/plans", { method: "POST", body: JSON.stringify(body) });
export const updatePlan = (id: string, body: Record<string, unknown>) => request<{ plan: import("./types").PlanRow; changed: boolean }>(`/admin/plans/${id}`, { method: "PATCH", body: JSON.stringify(body) });
export const getSubscriptions = (params: { status?: string; q?: string; page?: number; planId?: string; limit?: number }) => {
  const qs = new URLSearchParams();
  if (params.planId) qs.set("planId", params.planId);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.status) qs.set("status", params.status);
  if (params.q) qs.set("q", params.q);
  if (params.page) qs.set("page", String(params.page));
  return request<{ status: string } & import("./types").SubscriptionsResponse>(`/admin/subscriptions?${qs.toString()}`);
};
export const activateSubscription = (id: string, body: Record<string, unknown>) => request(`/admin/subscriptions/${id}/activate`, { method: "POST", body: JSON.stringify(body) });
export const rejectSubscription = (id: string, reason: string) => request(`/admin/subscriptions/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
export const cancelSubscription = (id: string, reason: string) => request(`/admin/subscriptions/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) });
export const assignPlan = (body: Record<string, unknown>) => request("/admin/subscriptions/assign", { method: "POST", body: JSON.stringify(body) });

// Home page banner slides (hero slider)
type HeroSlide = import("./types").HeroSlide;
const HERO = "/admin/content/hero-slides";
export const getHeroSlides = () => request<{ status: string; data: HeroSlide[] }>(HERO).then((r) => r.data);
export const createHeroSlide = (body: import("./types").HeroSlideText) =>
  request<{ status: string; slide: HeroSlide; message: string }>(HERO, { method: "POST", body: JSON.stringify(body) });
export const updateHeroSlide = (id: string, body: Partial<import("./types").HeroSlideText> & { isPublished?: boolean }) =>
  request<{ status: string; changed: boolean; slide: HeroSlide; message?: string }>(`${HERO}/${id}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteHeroSlide = (id: string) => request<{ status: string; message: string }>(`${HERO}/${id}`, { method: "DELETE" });
export const reorderHeroSlides = (ids: string[]) =>
  request<{ status: string; data: HeroSlide[] }>(`${HERO}/reorder`, { method: "POST", body: JSON.stringify({ ids }) }).then((r) => r.data);
export const uploadHeroSlideImage = (id: string, body: { kind: "desktop" | "mobile"; filename: string; mimeType: string; base64Data: string }) =>
  request<{ status: string; slide: HeroSlide; message: string }>(`${HERO}/${id}/image`, { method: "POST", body: JSON.stringify(body) });
export const removeHeroSlideImage = (id: string, kind: "desktop" | "mobile") =>
  request<{ status: string; changed: boolean; slide: HeroSlide; message: string }>(`${HERO}/${id}/image/remove`, { method: "POST", body: JSON.stringify({ kind }) });

/** Talent pool: recommend selected professionals to one live job. Ineligible ones come back in `skipped`. */
export async function recommendToJob(jobId: string, doctorIds: string[]): Promise<import("./types").RecommendListResult> {
  return request(`/admin/candidates/recommend-to-job`, { method: "POST", body: JSON.stringify({ jobId, doctorIds }) });
}

export async function requestPasswordReset(email: string): Promise<string> {
  const data = await request<{ message: string }>("/auth/password-reset/request", { method: "POST", body: JSON.stringify({ email }) });
  return data.message;
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<string> {
  const data = await request<{ message: string }>("/auth/password-reset/confirm", { method: "POST", body: JSON.stringify({ token, newPassword }) });
  return data.message;
}
