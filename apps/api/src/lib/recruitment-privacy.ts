/**
 * Recruitment V2 privacy policy: the single place that decides what each party may see or do.
 *
 * Three reversible, admin-controlled permissions live on IdentityRelease (one per hire-request item):
 *   doctorIdentityVisible   - the hospital may see the doctor's identity (never contact details or documents)
 *   hospitalIdentityVisible - the doctor may see the hospital's identity (never recruitment-officer contacts)
 *   communicationEnabled    - in-platform chat between them; requires both identities (database CHECK)
 * They are independent from the recruitment lifecycle: changing them never closes a case.
 *
 * Every serializer for hospitals and doctors must build its response from the allowlists below.
 * The candidate source (applied vs. database match) never leaves admin endpoints.
 */
import { prisma } from "./prisma";

export interface ReleasePermissionFields {
  status: string;
  doctorIdentityVisible: boolean;
  hospitalIdentityVisible: boolean;
  communicationEnabled: boolean;
}

export interface RecruitmentPermissions {
  doctorIdentityVisible: boolean;
  hospitalIdentityVisible: boolean;
  communicationEnabled: boolean;
}

export const NO_PERMISSIONS: RecruitmentPermissions = {
  doctorIdentityVisible: false,
  hospitalIdentityVisible: false,
  communicationEnabled: false,
};

/** Select clause for the permission fields of an IdentityRelease. */
export const RELEASE_PERMISSION_SELECT = {
  id: true,
  status: true,
  doctorIdentityVisible: true,
  hospitalIdentityVisible: true,
  communicationEnabled: true,
} as const;

export function permissionsOf(release: ReleasePermissionFields | null | undefined): RecruitmentPermissions {
  if (!release || release.status === "REVOKED") return NO_PERMISSIONS;
  return {
    doctorIdentityVisible: release.doctorIdentityVisible,
    hospitalIdentityVisible: release.hospitalIdentityVisible,
    communicationEnabled: release.communicationEnabled && release.doctorIdentityVisible && release.hospitalIdentityVisible,
  };
}

interface ItemLike {
  status: string;
  closedAt: Date | string | null;
  offerStatus: string | null;
  identityRelease: ReleasePermissionFields | null;
}

/** An open case: not hired, not closed. */
export const isOpenItem = (item: Pick<ItemLike, "closedAt"> | null | undefined) => !!item && item.closedAt === null;

/**
 * A hospital may send an actionable employment offer only when both identities are disclosed (Decision 1),
 * the case is open and has passed the admin's first disclosure (AGREED), and no offer is pending or answered.
 * Communication is not required.
 */
export function canMakeOffer(item: ItemLike | null | undefined): boolean {
  if (!item || !isOpenItem(item) || item.status !== "AGREED") return false;
  const p = permissionsOf(item.identityRelease);
  if (!p.doctorIdentityVisible || !p.hospitalIdentityVisible) return false;
  return item.offerStatus === null || item.offerStatus === "WITHDRAWN";
}

// ---------------------------------------------------------------------------------------------------
// Allowlisted views
// ---------------------------------------------------------------------------------------------------

/**
 * Professional document types a hospital may open once the doctor's identity is disclosed for its case.
 * (DoctorDocument types; identity documents such as passports or national IDs are not stored as
 * DoctorDocument and are never shareable.)
 */
export const HOSPITAL_SHAREABLE_DOCUMENT_TYPES = ["CERTIFICATE", "DATAFLOW"] as const;
const DOCUMENT_GROUP: Record<string, "certificates" | "qualifications"> = { CERTIFICATE: "certificates", DATAFLOW: "qualifications" };

type FileLike = { id: string; originalName: string; sizeBytes: number | bigint | null };
const fileView = (f: FileLike) => ({
  id: f.id,
  originalName: f.originalName,
  sizeBytes: f.sizeBytes == null ? null : Number(f.sizeBytes),
  viewUrl: `/api/files/${f.id}/download`,
  downloadUrl: `/api/files/${f.id}/download?download=1`,
});

/**
 * What a hospital may see of a doctor once the doctor's identity is disclosed for this case.
 * The original profile CV and professional documents are included (the CV may contain contact details;
 * that is accepted as part of the authorized disclosure). The profile API itself never adds the personal
 * phone, email, date of birth, address, national ID/passport, free-text bio, internal notes or the source.
 * Only the profile CV is used (never an application copy), so applicants and database matches look the same.
 */
export function revealedDoctorForHospital(d: {
  fullName: string;
  jobTitle: string | null;
  yearsOfExperience: number | null;
  nationality: string | null;
  residenceCountry: string | null;
  specialties: string[];
  educations: Array<{ degree: string | null; institution: string | null; graduationYear: number | null }>;
  licenses: Array<{ licenseType: string | null; issuingAuthority: string | null; expiryDate: Date | null }>;
  experiences: Array<{ position: string | null; organization: string | null; startDate: Date | null; endDate: Date | null }>;
  cv: FileLike | null;
  documents: Array<{ type: string; title: string; file: FileLike }>;
}) {
  const shareable = d.documents.filter((doc) => (HOSPITAL_SHAREABLE_DOCUMENT_TYPES as readonly string[]).includes(doc.type));
  const grouped = { certificates: [] as Array<ReturnType<typeof fileView> & { title: string }>, qualifications: [] as Array<ReturnType<typeof fileView> & { title: string }> };
  for (const doc of shareable) grouped[DOCUMENT_GROUP[doc.type]].push({ ...fileView(doc.file), title: doc.title });
  return {
    fullName: d.fullName,
    currentJobTitle: d.jobTitle,
    yearsOfExperience: d.yearsOfExperience,
    nationality: d.nationality,
    currentLocation: d.residenceCountry,
    specialties: d.specialties,
    educations: d.educations,
    licenses: d.licenses,
    experiences: d.experiences,
    // Contact fields are never added by the API (the original CV is shared as a file).
    email: null,
    phone: null,
    cv: d.cv ? fileView(d.cv) : null,
    documents: grouped,
    // Flat list kept for the current hospital web client.
    supportingDocuments: [...grouped.certificates, ...grouped.qualifications],
    documentsShared: true,
  };
}

/**
 * May this hospital user open this private file? Only the doctor's profile CV or a shareable professional
 * document, only for a doctor in one of this hospital's OPEN cases whose identity is visible right now.
 * Re-evaluated on every request, so revocation or case completion takes effect immediately.
 * Returns the release that authorizes access (for the audit log), or null.
 */
export async function facilityFileAccess(facilityUserId: string, fileId: string): Promise<{ releaseId: string; facilityId: string } | null> {
  const release = await prisma.identityRelease.findFirst({
    where: {
      doctorIdentityVisible: true,
      status: "APPROVED",
      hireRequestItem: {
        closedAt: null,
        hireRequest: { facility: { userId: facilityUserId } },
        jobCandidate: {
          doctor: {
            OR: [
              { cvId: fileId },
              { documents: { some: { fileId, type: { in: [...HOSPITAL_SHAREABLE_DOCUMENT_TYPES] } } } },
            ],
          },
        },
      },
    },
    select: { id: true, hireRequestItem: { select: { hireRequest: { select: { facilityId: true } } } } },
  });
  return release ? { releaseId: release.id, facilityId: release.hireRequestItem.hireRequest.facilityId } : null;
}

/** What a doctor may see of the hospital for one case. Never recruitment-officer contacts. */
export function hospitalForDoctor(
  facility: { name: string; type?: string | null; city?: { nameEn: string } | null; country?: { nameEn: string } | null; logoId?: string | null },
  visible: boolean,
) {
  if (!visible) return { identityVisible: false as const, name: CONFIDENTIAL_FACILITY, logoUrl: null, type: null };
  return {
    identityVisible: true as const,
    name: facility.name,
    logoUrl: facility.logoId ? `/api/files/${facility.logoId}/download` : null,
    type: facility.type ?? null,
  };
}

export const CONFIDENTIAL_FACILITY = "Confidential Client Institution";
export const CONFIDENTIAL_CANDIDATE = "Candidate";

/** Display name of a conversation participant as seen by `viewerRole` for this case. Never an email. */
export function participantName(
  participant: { role: string; displayName: string | null },
  viewerRole: string,
  perms: RecruitmentPermissions,
): string {
  if (participant.role === "PLATFORM" || participant.role === "PLATFORM_ADMIN") return "Health Arabia";
  if (viewerRole === "PLATFORM_ADMIN") return participant.displayName || roleLabel(participant.role);
  if (participant.role === "DOCTOR") return viewerRole === "DOCTOR" || perms.doctorIdentityVisible ? participant.displayName || "Candidate" : CONFIDENTIAL_CANDIDATE;
  if (participant.role === "FACILITY") return viewerRole === "FACILITY" || perms.hospitalIdentityVisible ? participant.displayName || "Hospital" : "Hospital";
  return roleLabel(participant.role);
}

function roleLabel(role: string) {
  return role === "DOCTOR" ? "Candidate" : role === "FACILITY" ? "Hospital" : "Health Arabia";
}

// ---------------------------------------------------------------------------------------------------
// Notifications: new ones are written without identities (data.safe = true); older stored ones are
// replaced by neutral text unless the counterpart identity is visible to the viewer right now.
// ---------------------------------------------------------------------------------------------------

const SENSITIVE_TYPES = new Set(["IDENTITY_RELEASE", "IDENTITY_CONSENT_REQUEST", "EMPLOYMENT_OFFER", "HIRE_REQUEST_UPDATE", "NEW_MESSAGE"]);

type StoredNotification = { id: string; type: string; data: unknown; createdAt: Date; readAt: Date | null };

export async function sanitizeNotificationsFor(
  viewer: { id: string; role: string },
  rows: StoredNotification[],
): Promise<Array<{ id: string; title: string; body: string; createdAt: Date; readAt: Date | null; type: string }>> {
  const neutral = viewer.role === "FACILITY"
    ? { title: "Candidate update", body: "There is an update on one of your candidates." }
    : { title: "Opportunity update", body: "There is an update on one of your opportunities." };

  const isAdmin = viewer.role === "PLATFORM_ADMIN";
  const needsCheck = rows.filter((n) => !isAdmin && SENSITIVE_TYPES.has(n.type) && !(n.data as any)?.safe);
  const itemIds = new Set<string>();
  const convIds = new Set<string>();
  const candIds = new Set<string>();
  for (const n of needsCheck) {
    const d = (n.data ?? {}) as Record<string, unknown>;
    if (typeof d.hireRequestItemId === "string") itemIds.add(d.hireRequestItemId);
    if (typeof d.conversationId === "string") convIds.add(d.conversationId);
    if (typeof d.candidateId === "string") candIds.add(d.candidateId);
  }
  const [items, convs, cands] = await Promise.all([
    itemIds.size ? prisma.hireRequestItem.findMany({ where: { id: { in: [...itemIds] } }, select: { id: true, identityRelease: { select: RELEASE_PERMISSION_SELECT } } }) : [],
    convIds.size ? prisma.conversation.findMany({ where: { id: { in: [...convIds] } }, select: { id: true, identityRelease: { select: RELEASE_PERMISSION_SELECT } } }) : [],
    candIds.size
      ? prisma.jobCandidate.findMany({
          where: { id: { in: [...candIds] } },
          select: { id: true, hireRequestItems: { orderBy: { createdAt: "desc" }, take: 1, select: { identityRelease: { select: RELEASE_PERMISSION_SELECT } } } },
        })
      : [],
  ]);
  const byItem = new Map(items.map((i) => [i.id, permissionsOf(i.identityRelease)]));
  const byConv = new Map(convs.map((c) => [c.id, permissionsOf(c.identityRelease)]));
  const byCand = new Map(cands.map((c) => [c.id, permissionsOf(c.hireRequestItems[0]?.identityRelease)]));

  return rows.map((n) => {
    const d = (n.data ?? {}) as Record<string, any>;
    let title: string = d.title || n.type.replace(/_/g, " ");
    let body: string = d.body || neutral.body;
    if (!isAdmin && SENSITIVE_TYPES.has(n.type) && !d.safe) {
      const perms = (typeof d.hireRequestItemId === "string" && byItem.get(d.hireRequestItemId))
        || (typeof d.conversationId === "string" && byConv.get(d.conversationId))
        || (typeof d.candidateId === "string" && byCand.get(d.candidateId))
        || null;
      const counterpartVisible = !!perms && (viewer.role === "FACILITY" ? perms.doctorIdentityVisible : perms.hospitalIdentityVisible);
      // Message previews may carry identities or contact details: never replay them.
      if (!counterpartVisible || n.type === "NEW_MESSAGE") {
        title = n.type === "NEW_MESSAGE" ? "New message" : neutral.title;
        body = n.type === "NEW_MESSAGE" ? "You have a new message in your Health Arabia chat." : neutral.body;
      }
    }
    return { id: n.id, title, body, createdAt: n.createdAt, readAt: n.readAt, type: n.type };
  });
}

// ---------------------------------------------------------------------------------------------------
// Identifying text in anonymous job content (Decision 4)
// ---------------------------------------------------------------------------------------------------

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/i;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const PHONE_RE = /(?:\+|00)?\d[\d\s().-]{7,}\d/;

/**
 * Personal contact details in free text (offer notes). Pattern matching cannot catch everything; it blocks
 * the obvious cases (email, phone number, link) with a clear error.
 */
export function findContactInfo(text: string): Array<"EMAIL" | "PHONE" | "URL"> {
  const out: Array<"EMAIL" | "PHONE" | "URL"> = [];
  if (EMAIL_RE.test(text)) out.push("EMAIL");
  if (URL_RE.test(text)) out.push("URL");
  for (const m of text.match(PHONE_RE) ?? []) {
    if (m.replace(/\D/g, "").length >= 9) {
      out.push("PHONE");
      break;
    }
  }
  return out;
}

export interface IdentifyingTextHit { field: string; reason: "FACILITY_NAME" | "EMAIL" | "URL" | "PHONE" | "OFFICER_NAME" }

/**
 * Finds text that would identify the hospital or give contact details in an anonymous job.
 * Confirmed hits block publication until corrected or reviewed by an admin (see admin job approval).
 */
export function findIdentifyingText(
  fields: Record<string, string | string[] | null | undefined>,
  facility: { name: string; officerName?: string | null },
): IdentifyingTextHit[] {
  const hits: IdentifyingTextHit[] = [];
  const name = facility.name.trim().toLowerCase();
  const officer = (facility.officerName ?? "").trim().toLowerCase();
  for (const [field, raw] of Object.entries(fields)) {
    const text = (Array.isArray(raw) ? raw.join("\n") : raw ?? "").toLowerCase();
    if (!text) continue;
    if (name.length >= 4 && text.includes(name)) hits.push({ field, reason: "FACILITY_NAME" });
    if (officer.length >= 4 && text.includes(officer)) hits.push({ field, reason: "OFFICER_NAME" });
    if (EMAIL_RE.test(text)) hits.push({ field, reason: "EMAIL" });
    if (URL_RE.test(text)) hits.push({ field, reason: "URL" });
    const phone = text.match(PHONE_RE)?.[0];
    if (phone && phone.replace(/\D/g, "").length >= 9) hits.push({ field, reason: "PHONE" });
  }
  return hits;
}
