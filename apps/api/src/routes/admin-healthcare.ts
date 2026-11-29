import { Router, type Request, type Response } from "express";
import { prisma } from "../lib/prisma";
import { recordAdminIdentityRead } from "../lib/admin-audit";
import { requirePlatformAdmin } from "./admin-accounts";
import { worldCountryOptions } from "../lib/world-countries";
import type { Prisma } from "../generated/prisma/client";

// Admin-only Healthcare Database: search and filters, saved searches (private to the Admin who saved them)
// and named lists. Every route sits behind requirePlatformAdmin, so hospitals and professionals are refused.
export const adminHealthcareRouter = Router();
adminHealthcareRouter.use(requirePlatformAdmin);

const DATAFLOW = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"] as const;
const STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "SUSPENDED", "DEACTIVATED"] as const;
const SORT_KEYS = ["name", "registered", "experience", "type", "updated"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;

export type HealthcareFilters = {
  q?: string;
  healthcareType?: string[];
  /** Level/rank slugs; "not-set" finds legacy profiles whose level was never provided */
  rank?: string[];
  specialty?: string[];
  residence?: string[];
  nationality?: string[];
  destination?: string[];
  minYears?: number;
  maxYears?: number;
  qualification?: string;
  certification?: string;
  hasCertificates?: boolean;
  dataflow?: (typeof DATAFLOW)[number][];
  status?: (typeof STATUSES)[number][];
  available?: boolean;
};

class FilterError extends Error {}

const asList = (value: unknown): string[] => {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return Array.from(new Set(raw.map((v) => String(v).trim()).filter(Boolean)));
};
const asBool = (value: unknown): boolean | undefined => (value === true || value === "true" ? true : value === false || value === "false" ? false : undefined);
const asText = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  if (t.length > max) throw new FilterError("A search text is too long.");
  return t || undefined;
};
const asYears = (value: unknown, label: string): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 70) throw new FilterError(`${label} must be a whole number from 0 to 70.`);
  return n;
};

/** Validates and normalises filters from a query string or a saved JSON object. Unknown keys are dropped. */
export function parseFilters(input: Record<string, unknown>): HealthcareFilters {
  const f: HealthcareFilters = {};
  const q = asText(input.q, 100);
  if (q) f.q = q;

  const slugs = (key: "healthcareType" | "rank" | "specialty" | "destination") => {
    const list = asList(input[key]);
    if (list.some((s) => !SLUG.test(s)) || list.length > 20) throw new FilterError(`Filter "${key}" is not valid.`);
    if (list.length) f[key] = list;
  };
  slugs("healthcareType");
  slugs("rank");
  slugs("specialty");
  slugs("destination");

  for (const key of ["residence", "nationality"] as const) {
    const list = asList(input[key]).map((s) => s.toUpperCase());
    if (list.some((s) => !/^[A-Z]{2}$/.test(s)) || list.length > 30) throw new FilterError(`Filter "${key}" is not valid.`);
    if (list.length) f[key] = list;
  }

  const dataflow = asList(input.dataflow);
  if (dataflow.some((s) => !(DATAFLOW as readonly string[]).includes(s))) throw new FilterError("DataFlow status filter is not valid.");
  if (dataflow.length) f.dataflow = dataflow as HealthcareFilters["dataflow"];
  const status = asList(input.status);
  if (status.some((s) => !(STATUSES as readonly string[]).includes(s))) throw new FilterError("Registration status filter is not valid.");
  if (status.length) f.status = status as HealthcareFilters["status"];

  const minYears = asYears(input.minYears, "Minimum experience");
  const maxYears = asYears(input.maxYears, "Maximum experience");
  if (minYears !== undefined && maxYears !== undefined && minYears > maxYears) throw new FilterError("Minimum experience cannot be above maximum experience.");
  if (minYears !== undefined) f.minYears = minYears;
  if (maxYears !== undefined) f.maxYears = maxYears;

  const qualification = asText(input.qualification, 100);
  if (qualification) f.qualification = qualification;
  const certification = asText(input.certification, 100);
  if (certification) f.certification = certification;
  const hasCertificates = asBool(input.hasCertificates);
  if (hasCertificates !== undefined) f.hasCertificates = hasCertificates;
  const available = asBool(input.available);
  if (available !== undefined) f.available = available;
  return f;
}

function parseSort(value: unknown): { key: (typeof SORT_KEYS)[number]; dir: "asc" | "desc" } {
  const [key, dir] = typeof value === "string" ? value.split(":") : [];
  return {
    key: (SORT_KEYS as readonly string[]).includes(key) ? (key as (typeof SORT_KEYS)[number]) : "registered",
    dir: dir === "asc" ? "asc" : "desc",
  };
}

function buildWhere(f: HealthcareFilters): Prisma.DoctorProfileWhereInput {
  const and: Prisma.DoctorProfileWhereInput[] = [{ user: { role: "DOCTOR" } }];
  if (f.status) and.push({ user: { status: { in: f.status } } });
  if (f.healthcareType) and.push({ healthcareType: { slug: { in: f.healthcareType } } });
  if (f.rank) {
    const real = f.rank.filter((r) => r !== "not-set");
    and.push({ OR: [...(real.length ? [{ rank: { slug: { in: real } } }] : []), ...(f.rank.includes("not-set") ? [{ rankId: null }] : [])] });
  }
  if (f.specialty) {
    and.push({ OR: [{ primarySpecialty: { slug: { in: f.specialty } } }, { additionalSpecialties: { some: { slug: { in: f.specialty } } } }] });
  }
  if (f.residence) and.push({ residenceIso: { in: f.residence } });
  if (f.nationality) and.push({ nationalityIso: { in: f.nationality } });
  if (f.destination) and.push({ preferredCountries: { some: { slug: { in: f.destination } } } });
  if (f.minYears !== undefined) and.push({ yearsOfExperience: { gte: f.minYears } });
  if (f.maxYears !== undefined) and.push({ yearsOfExperience: { lte: f.maxYears } });
  if (f.qualification) {
    and.push({
      educations: {
        some: {
          OR: [
            { degree: { contains: f.qualification, mode: "insensitive" } },
            { institution: { contains: f.qualification, mode: "insensitive" } },
          ],
        },
      },
    });
  }
  if (f.certification) {
    and.push({
      documents: {
        some: {
          type: "CERTIFICATE",
          OR: [
            { title: { contains: f.certification, mode: "insensitive" } },
            { issuer: { contains: f.certification, mode: "insensitive" } },
          ],
        },
      },
    });
  }
  if (f.hasCertificates === true) and.push({ documents: { some: { type: "CERTIFICATE" } } });
  if (f.hasCertificates === false) and.push({ documents: { none: { type: "CERTIFICATE" } } });
  if (f.dataflow) and.push({ dataflowStatus: { in: f.dataflow } });
  if (f.available !== undefined) and.push({ isAvailable: f.available });
  if (f.q) {
    and.push({
      OR: [
        { fullName: { contains: f.q, mode: "insensitive" } },
        { jobTitle: { contains: f.q, mode: "insensitive" } },
        { currentPosition: { contains: f.q, mode: "insensitive" } },
        { user: { email: { contains: f.q, mode: "insensitive" } } },
        { user: { mobileE164: { contains: f.q } } },
      ],
    });
  }
  return { AND: and };
}

function buildOrderBy(sort: ReturnType<typeof parseSort>): Prisma.DoctorProfileOrderByWithRelationInput[] {
  const dir = sort.dir;
  const primary: Prisma.DoctorProfileOrderByWithRelationInput =
    sort.key === "name"
      ? { fullName: dir }
      : sort.key === "experience"
      ? { yearsOfExperience: { sort: dir, nulls: "last" } }
      : sort.key === "type"
      ? { healthcareType: { nameEn: dir } }
      : sort.key === "updated"
      ? { updatedAt: dir }
      : { createdAt: dir };
  return [primary, { id: "asc" }]; // id keeps paging stable when values tie
}

const rowSelect = {
  id: true,
  userId: true,
  fullName: true,
  jobTitle: true,
  currentPosition: true,
  yearsOfExperience: true,
  isAvailable: true,
  dataflowStatus: true,
  residenceIso: true,
  nationalityIso: true,
  cvId: true,
  photoId: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { email: true, mobileE164: true, status: true, submittedForReviewAt: true } },
  healthcareType: { select: { slug: true, nameEn: true } },
  rank: { select: { slug: true, nameEn: true } },
  primarySpecialty: { select: { slug: true, nameEn: true } },
  additionalSpecialties: { select: { slug: true, nameEn: true } },
  residenceWorldCountry: { select: { nameEn: true } },
  nationalityCountry: { select: { nameEn: true } },
  preferredCountries: { select: { slug: true, nameEn: true } },
  documents: { select: { type: true } },
  _count: { select: { educations: true } },
  listMemberships: { select: { list: { select: { id: true, name: true } } } },
} satisfies Prisma.DoctorProfileSelect;

type Row = Prisma.DoctorProfileGetPayload<{ select: typeof rowSelect }>;

function mapRow(p: Row) {
  return {
    id: p.id,
    userId: p.userId,
    name: p.fullName,
    email: p.user.email,
    mobile: p.user.mobileE164,
    registrationStatus: p.user.status,
    submittedAt: p.user.submittedForReviewAt ?? p.createdAt,
    healthcareType: p.healthcareType ? { slug: p.healthcareType.slug, name: p.healthcareType.nameEn } : null,
    rank: p.rank ? { slug: p.rank.slug, name: p.rank.nameEn } : null,
    specialty: p.primarySpecialty?.nameEn ?? null,
    additionalSpecialties: p.additionalSpecialties.map((s) => s.nameEn),
    jobTitle: p.jobTitle,
    yearsOfExperience: p.yearsOfExperience,
    residence: p.residenceWorldCountry?.nameEn ?? null,
    nationality: p.nationalityCountry?.nameEn ?? null,
    destinations: p.preferredCountries.map((c) => c.nameEn),
    dataflowStatus: p.dataflowStatus,
    isAvailable: p.isAvailable,
    qualifications: p._count.educations,
    certificates: p.documents.filter((d) => d.type === "CERTIFICATE").length,
    dataflowDocuments: p.documents.filter((d) => d.type === "DATAFLOW").length,
    hasCv: Boolean(p.cvId),
    lists: p.listMemberships.map((m) => ({ id: m.list.id, name: m.list.name })),
  };
}

function pageParams(req: Request) {
  const page = Math.max(1, parseInt(String(req.query.page), 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit), 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

async function runSearch(args: { filters: HealthcareFilters; sort: ReturnType<typeof parseSort>; page: number; limit: number; skip: number; adminId: string; context: string; listId?: string }) {
  const base = buildWhere(args.filters);
  // Optional `listId` (Talent pool): only members of that Healthcare list. Not part of saved filters.
  const where: Prisma.DoctorProfileWhereInput = args.listId ? { AND: [base, { listMemberships: { some: { listId: args.listId } } }] } : base;
  const [total, rows] = await prisma.$transaction([
    prisma.doctorProfile.count({ where }),
    prisma.doctorProfile.findMany({ where, orderBy: buildOrderBy(args.sort), skip: args.skip, take: args.limit, select: rowSelect }),
  ]);
  // The list shows names and contact details, so the read is audited like the other Admin identity views
  await recordAdminIdentityRead({ actorId: args.adminId, entityType: "User", entityIds: rows.map((r) => r.userId), context: args.context });
  return {
    data: rows.map(mapRow),
    meta: { page: args.page, limit: args.limit, total, totalPages: Math.max(1, Math.ceil(total / args.limit)), sort: `${args.sort.key}:${args.sort.dir}` },
  };
}

const adminOf = (req: Request) => (req as any).adminUser as { id: string; email: string | null };
const bad = (res: Response, message: string, code = "INVALID_INPUT") => res.status(400).json({ status: "error", message, code });
const notFound = (res: Response, what: string) => res.status(404).json({ status: "error", message: `${what} not found.`, code: "NOT_FOUND" });
const paramId = (req: Request) => String(req.params.id);
/** `?listId=` limits a search to one list; anything that is not a uuid is a filter error. */
const listScope = (req: Request): string | undefined => {
  const v = req.query.listId;
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string" || !UUID.test(v)) throw new FilterError("List filter is not valid.");
  return v;
};

async function audit(adminId: string, action: string, entityType: string, entityId: string, metadata: Record<string, unknown>) {
  await prisma.auditLog.create({ data: { actorId: adminId, action, entityType, entityId, metadata: metadata as Prisma.InputJsonValue } });
}

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------
adminHealthcareRouter.get("/options", async (_req, res) => {
  const [types, specialties, worldCountries, destinations, ranks] = await Promise.all([
    prisma.healthcareType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    prisma.specialty.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], include: { healthcareTypes: { select: { slug: true } } } }),
    worldCountryOptions(),
    prisma.country.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    prisma.professionalRank.findMany({ orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }], include: { healthcareType: { select: { slug: true } } } }),
  ]);
  res.json({
    status: "success",
    // Levels/ranks (all, so old profiles stay filterable); the screen narrows them to the chosen categories
    ranks: ranks.map((r) => ({ value: r.slug, label: r.nameEn, healthcareTypes: [r.healthcareType.slug], active: r.isActive })),
    healthcareTypes: types.map((t) => ({ value: t.slug, label: t.nameEn })),
    // healthcareTypes lets the screen narrow the specialty list to the Healthcare Types chosen in the filters
    specialties: specialties.map((s) => ({ value: s.slug, label: s.nameEn, healthcareTypes: s.healthcareTypes.map((t) => t.slug) })),
    worldCountries: worldCountries.map((c) => ({ value: c.isoCode, label: c.name })),
    destinations: destinations.map((c) => ({ value: c.slug, label: c.nameEn })),
    dataflowStatuses: DATAFLOW.map((s) => ({ value: s, label: s === "NOT_STARTED" ? "Not started" : s === "IN_PROGRESS" ? "In progress" : "Completed" })),
    registrationStatuses: STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) })),
    sorts: SORT_KEYS,
  });
});

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
adminHealthcareRouter.get("/profiles", async (req, res) => {
  try {
    const filters = parseFilters(req.query as Record<string, unknown>);
    // Talent pool view (?pool=1): approved professionals only
    if (req.query.pool === "1") filters.status = ["APPROVED"];
    const sort = parseSort(req.query.sort);
    res.json({
      status: "success",
      filters,
      ...(await runSearch({ filters, sort, ...pageParams(req), adminId: adminOf(req).id, context: "GET /api/admin/healthcare/profiles", listId: listScope(req) })),
    });
  } catch (error) {
    if (error instanceof FilterError) return bad(res, error.message, "INVALID_FILTER");
    console.error("Healthcare search failed:", error);
    res.status(500).json({ status: "error", message: "Failed to search the Healthcare Database." });
  }
});

adminHealthcareRouter.get("/profiles/:id", async (req, res) => {
  try {
    const id = paramId(req);
    if (!UUID.test(id)) return notFound(res, "Profile");
    const p = await prisma.doctorProfile.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, mobileE164: true, status: true, submittedForReviewAt: true, reviewedAt: true, reviewNote: true, reviewedBy: { select: { displayName: true, email: true } } } },
        healthcareType: { select: { slug: true, nameEn: true } },
        rank: { select: { slug: true, nameEn: true, descriptionEn: true } },
        primarySpecialty: { select: { nameEn: true } },
        additionalSpecialties: { select: { nameEn: true } },
        preferredCountries: { select: { nameEn: true } },
        residenceWorldCountry: { select: { nameEn: true } },
        nationalityCountry: { select: { nameEn: true } },
        educations: { orderBy: { sortOrder: "asc" } },
        licenses: true,
        experiences: { orderBy: { startDate: "desc" } },
        languages: true,
        documents: { orderBy: [{ type: "asc" }, { createdAt: "asc" }], include: { file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } } } },
        cv: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
        photo: { select: { id: true, originalName: true } },
        listMemberships: { select: { addedAt: true, list: { select: { id: true, name: true } } } },
      },
    });
    if (!p) return notFound(res, "Profile");
    // Talent pool profile page: every job this professional is a candidate on, and a short activity history.
    const candidacies = await prisma.jobCandidate.findMany({
      where: { doctorId: p.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, status: true, source: true, applicationId: true, createdAt: true, forwardedAt: true, decidedAt: true,
        job: { select: { id: true, title: true, referenceNumber: true, status: true, facility: { select: { name: true } } } },
      },
    });
    const activityRows = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entityId: { in: [p.userId, p.id, ...candidacies.map((c) => c.id), ...candidacies.flatMap((c) => (c.applicationId ? [c.applicationId] : []))] } },
          { entityType: "HealthcareList", action: "HEALTHCARE_LIST_MEMBERS_ADDED", metadata: { path: ["profileIds"], array_contains: p.id } },
          { entityType: "HealthcareList", action: "HEALTHCARE_LIST_MEMBER_REMOVED", metadata: { path: ["profileId"], equals: p.id } },
        ],
        action: { notIn: ["ADMIN_VIEWED_DOCTOR_IDENTITY", "ADMIN_VIEWED_PRIVATE_DOCUMENT"] },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, action: true, entityId: true, createdAt: true, metadata: true, actor: { select: { displayName: true, email: true, role: true } } },
    });
    await recordAdminIdentityRead({ actorId: adminOf(req).id, entityType: "User", entityIds: [p.userId], context: "GET /api/admin/healthcare/profiles/:id" });
    res.json({
      status: "success",
      profile: {
        id: p.id,
        userId: p.userId,
        name: p.fullName,
        email: p.user.email,
        mobile: p.user.mobileE164,
        registrationStatus: p.user.status,
        submittedAt: p.user.submittedForReviewAt,
        reviewedAt: p.user.reviewedAt,
        reviewNote: p.user.reviewNote,
        reviewedBy: p.user.reviewedBy?.displayName ?? p.user.reviewedBy?.email ?? null,
        healthcareType: p.healthcareType ? { slug: p.healthcareType.slug, name: p.healthcareType.nameEn } : null,
        rank: p.rank ? { slug: p.rank.slug, name: p.rank.nameEn, description: p.rank.descriptionEn } : null,
        specialty: p.primarySpecialty?.nameEn ?? null,
        additionalSpecialties: p.additionalSpecialties.map((s) => s.nameEn),
        jobTitle: p.jobTitle,
        currentPosition: p.currentPosition,
        about: p.about,
        yearsOfExperience: p.yearsOfExperience,
        gender: p.gender,
        dateOfBirth: p.dateOfBirth ? p.dateOfBirth.toISOString().split("T")[0] : null,
        residence: p.residenceWorldCountry?.nameEn ?? null,
        nationality: p.nationalityCountry?.nameEn ?? null,
        destinations: p.preferredCountries.map((c) => c.nameEn),
        isAvailable: p.isAvailable,
        dataflowStatus: p.dataflowStatus,
        educations: p.educations.map((e) => ({ id: e.id, degree: e.degree, institution: e.institution, graduationYear: e.graduationYear })),
        licenses: p.licenses.map((l) => ({ id: l.id, licenseType: l.licenseType, registrationNumber: l.registrationNumber, issuingAuthority: l.issuingAuthority, expiryDate: l.expiryDate })),
        experiences: p.experiences.map((x) => ({ id: x.id, organization: x.organization, position: x.position, startDate: x.startDate, endDate: x.endDate })),
        languages: p.languages.map((l) => ({ language: l.language, proficiency: l.proficiency })),
        documents: p.documents.map((d) => ({
          id: d.id,
          type: d.type,
          title: d.title,
          issuer: d.issuer,
          issueDate: d.issueDate,
          expiryDate: d.expiryDate,
          file: { id: d.file.id, name: d.file.originalName, mimeType: d.file.mimeType, sizeBytes: d.file.sizeBytes },
        })),
        cv: p.cv ? { id: p.cv.id, name: p.cv.originalName, mimeType: p.cv.mimeType, sizeBytes: p.cv.sizeBytes } : null,
        photo: p.photo ? { id: p.photo.id, name: p.photo.originalName } : null,
        lists: p.listMemberships.map((m) => ({ id: m.list.id, name: m.list.name, addedAt: m.addedAt })),
        candidacies: candidacies.map((c) => ({
          id: c.id,
          status: c.status,
          source: c.source,
          applicationId: c.applicationId,
          createdAt: c.createdAt,
          forwardedAt: c.forwardedAt,
          decidedAt: c.decidedAt,
          job: { id: c.job.id, title: c.job.title, referenceNumber: c.job.referenceNumber, status: c.job.status, hospital: c.job.facility.name },
        })),
        activity: activityRows.map((a) => {
          const m = (a.metadata ?? {}) as Record<string, unknown>;
          return {
            id: a.id,
            action: a.action,
            entityId: a.entityId,
            createdAt: a.createdAt,
            actor: a.actor ? a.actor.displayName ?? a.actor.email : null,
            listName: typeof m.listName === "string" ? m.listName : null,
          };
        }),
      },
    });
  } catch (error) {
    console.error("Healthcare profile detail failed:", error);
    res.status(500).json({ status: "error", message: "Failed to load the profile." });
  }
});

// ---------------------------------------------------------------------------
// Saved searches: each Admin sees and changes only their own
// ---------------------------------------------------------------------------
const MAX_SAVED_SEARCHES = 100;

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= 80 ? name : null;
}

const searchJson = (s: { id: string; name: string; filters: unknown; sort: string | null; lastRunAt: Date | null; createdAt: Date; updatedAt: Date }) => ({
  id: s.id,
  name: s.name,
  filters: s.filters,
  sort: s.sort,
  lastRunAt: s.lastRunAt,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

adminHealthcareRouter.get("/saved-searches", async (req, res) => {
  const rows = await prisma.healthcareSavedSearch.findMany({ where: { ownerId: adminOf(req).id }, orderBy: { name: "asc" } });
  res.json({ status: "success", data: rows.map(searchJson) });
});

adminHealthcareRouter.post("/saved-searches", async (req, res) => {
  try {
    const admin = adminOf(req);
    const name = cleanName(req.body?.name);
    if (!name) return bad(res, "Give the search a name of 1 to 80 characters.", "INVALID_NAME");
    const filters = parseFilters(req.body?.filters ?? {});
    const sort = parseSort(req.body?.sort);
    if ((await prisma.healthcareSavedSearch.count({ where: { ownerId: admin.id } })) >= MAX_SAVED_SEARCHES) return bad(res, "You have reached the limit of saved searches. Delete one first.", "LIMIT_REACHED");
    if (await prisma.healthcareSavedSearch.findFirst({ where: { ownerId: admin.id, name: { equals: name, mode: "insensitive" } } })) {
      return res.status(409).json({ status: "error", message: "You already have a saved search with this name.", code: "NAME_EXISTS" });
    }
    const created = await prisma.healthcareSavedSearch.create({ data: { ownerId: admin.id, name, filters: filters as Prisma.InputJsonValue, sort: `${sort.key}:${sort.dir}` } });
    await audit(admin.id, "HEALTHCARE_SAVED_SEARCH_CREATED", "HealthcareSavedSearch", created.id, { name, filterKeys: Object.keys(filters) });
    res.status(201).json({ status: "success", search: searchJson(created) });
  } catch (error) {
    if (error instanceof FilterError) return bad(res, error.message, "INVALID_FILTER");
    console.error("Save search failed:", error);
    res.status(500).json({ status: "error", message: "Failed to save the search." });
  }
});

async function ownSearch(req: Request) {
  const id = paramId(req);
  if (!UUID.test(id)) return null;
  // Someone else's search is indistinguishable from a missing one
  return prisma.healthcareSavedSearch.findFirst({ where: { id, ownerId: adminOf(req).id } });
}

adminHealthcareRouter.patch("/saved-searches/:id", async (req, res) => {
  try {
    const admin = adminOf(req);
    const existing = await ownSearch(req);
    if (!existing) return notFound(res, "Saved search");
    const data: Prisma.HealthcareSavedSearchUpdateInput = {};
    const changed: string[] = [];
    if (req.body?.name !== undefined) {
      const name = cleanName(req.body.name);
      if (!name) return bad(res, "Give the search a name of 1 to 80 characters.", "INVALID_NAME");
      if (name !== existing.name) {
        if (await prisma.healthcareSavedSearch.findFirst({ where: { ownerId: admin.id, id: { not: existing.id }, name: { equals: name, mode: "insensitive" } } })) {
          return res.status(409).json({ status: "error", message: "You already have a saved search with this name.", code: "NAME_EXISTS" });
        }
        data.name = name;
        changed.push("name");
      }
    }
    if (req.body?.filters !== undefined) {
      data.filters = parseFilters(req.body.filters ?? {}) as Prisma.InputJsonValue;
      changed.push("filters");
    }
    if (req.body?.sort !== undefined) {
      const sort = parseSort(req.body.sort);
      data.sort = `${sort.key}:${sort.dir}`;
      changed.push("sort");
    }
    if (!changed.length) return res.json({ status: "success", search: searchJson(existing) });
    const updated = await prisma.healthcareSavedSearch.update({ where: { id: existing.id }, data });
    await audit(admin.id, changed.includes("name") ? "HEALTHCARE_SAVED_SEARCH_RENAMED" : "HEALTHCARE_SAVED_SEARCH_UPDATED", "HealthcareSavedSearch", existing.id, {
      changedFields: changed,
      ...(changed.includes("name") ? { previousName: existing.name, newName: updated.name } : {}),
    });
    res.json({ status: "success", search: searchJson(updated) });
  } catch (error) {
    if (error instanceof FilterError) return bad(res, error.message, "INVALID_FILTER");
    console.error("Update saved search failed:", error);
    res.status(500).json({ status: "error", message: "Failed to update the saved search." });
  }
});

adminHealthcareRouter.delete("/saved-searches/:id", async (req, res) => {
  const existing = await ownSearch(req);
  if (!existing) return notFound(res, "Saved search");
  await prisma.healthcareSavedSearch.delete({ where: { id: existing.id } });
  await audit(adminOf(req).id, "HEALTHCARE_SAVED_SEARCH_DELETED", "HealthcareSavedSearch", existing.id, { name: existing.name });
  res.json({ status: "success" });
});

adminHealthcareRouter.get("/saved-searches/:id/run", async (req, res) => {
  try {
    const admin = adminOf(req);
    const existing = await ownSearch(req);
    if (!existing) return notFound(res, "Saved search");
    const filters = parseFilters((existing.filters ?? {}) as Record<string, unknown>);
    if (req.query.pool === "1") filters.status = ["APPROVED"];
    const sort = parseSort(req.query.sort ?? existing.sort);
    const result = await runSearch({ filters, sort, ...pageParams(req), adminId: admin.id, context: "GET /api/admin/healthcare/saved-searches/:id/run", listId: listScope(req) });
    if (!req.query.page || Number(req.query.page) === 1) {
      await prisma.healthcareSavedSearch.update({ where: { id: existing.id }, data: { lastRunAt: new Date() } });
      await audit(admin.id, "HEALTHCARE_SAVED_SEARCH_RUN", "HealthcareSavedSearch", existing.id, { name: existing.name, total: result.meta.total });
    }
    res.json({ status: "success", search: { id: existing.id, name: existing.name }, filters, ...result });
  } catch (error) {
    if (error instanceof FilterError) return bad(res, error.message, "INVALID_FILTER");
    console.error("Run saved search failed:", error);
    res.status(500).json({ status: "error", message: "Failed to run the saved search." });
  }
});

// ---------------------------------------------------------------------------
// Lists: named, shared between Admins; only APPROVED professionals can be added
// ---------------------------------------------------------------------------
const listJson = (l: { id: string; name: string; description: string | null; createdAt: Date; updatedAt: Date; createdBy?: { displayName: string | null; email: string | null } | null; _count?: { members: number } }) => ({
  id: l.id,
  name: l.name,
  description: l.description,
  memberCount: l._count?.members ?? 0,
  createdBy: l.createdBy ? l.createdBy.displayName ?? l.createdBy.email : null,
  createdAt: l.createdAt,
  updatedAt: l.updatedAt,
});
const listInclude = { createdBy: { select: { displayName: true, email: true } }, _count: { select: { members: true } } } as const;

adminHealthcareRouter.get("/lists", async (_req, res) => {
  const lists = await prisma.healthcareList.findMany({ orderBy: { name: "asc" }, include: listInclude });
  res.json({ status: "success", data: lists.map(listJson) });
});

adminHealthcareRouter.post("/lists", async (req, res) => {
  try {
    const admin = adminOf(req);
    const name = cleanName(req.body?.name);
    if (!name) return bad(res, "Give the list a name of 1 to 80 characters.", "INVALID_NAME");
    const description = typeof req.body?.description === "string" && req.body.description.trim() ? req.body.description.trim().slice(0, 500) : null;
    if (await prisma.healthcareList.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) {
      return res.status(409).json({ status: "error", message: "A list with this name already exists.", code: "NAME_EXISTS" });
    }
    const list = await prisma.healthcareList.create({ data: { name, description, createdById: admin.id }, include: listInclude });
    await audit(admin.id, "HEALTHCARE_LIST_CREATED", "HealthcareList", list.id, { name });
    res.status(201).json({ status: "success", list: listJson(list) });
  } catch (error: any) {
    if (error?.code === "P2002") return res.status(409).json({ status: "error", message: "A list with this name already exists.", code: "NAME_EXISTS" });
    console.error("Create list failed:", error);
    res.status(500).json({ status: "error", message: "Failed to create the list." });
  }
});

async function findList(req: Request) {
  const id = paramId(req);
  if (!UUID.test(id)) return null;
  return prisma.healthcareList.findUnique({ where: { id }, include: listInclude });
}

adminHealthcareRouter.patch("/lists/:id", async (req, res) => {
  try {
    const admin = adminOf(req);
    const list = await findList(req);
    if (!list) return notFound(res, "List");
    const data: Prisma.HealthcareListUpdateInput = {};
    const changed: string[] = [];
    if (req.body?.name !== undefined) {
      const name = cleanName(req.body.name);
      if (!name) return bad(res, "Give the list a name of 1 to 80 characters.", "INVALID_NAME");
      if (name !== list.name) {
        if (await prisma.healthcareList.findFirst({ where: { id: { not: list.id }, name: { equals: name, mode: "insensitive" } } })) {
          return res.status(409).json({ status: "error", message: "A list with this name already exists.", code: "NAME_EXISTS" });
        }
        data.name = name;
        changed.push("name");
      }
    }
    if (req.body?.description !== undefined) {
      data.description = typeof req.body.description === "string" && req.body.description.trim() ? req.body.description.trim().slice(0, 500) : null;
      changed.push("description");
    }
    if (!changed.length) return res.json({ status: "success", list: listJson(list) });
    const updated = await prisma.healthcareList.update({ where: { id: list.id }, data, include: listInclude });
    await audit(admin.id, changed.includes("name") ? "HEALTHCARE_LIST_RENAMED" : "HEALTHCARE_LIST_UPDATED", "HealthcareList", list.id, {
      changedFields: changed,
      ...(changed.includes("name") ? { previousName: list.name, newName: updated.name } : {}),
    });
    res.json({ status: "success", list: listJson(updated) });
  } catch (error: any) {
    if (error?.code === "P2002") return res.status(409).json({ status: "error", message: "A list with this name already exists.", code: "NAME_EXISTS" });
    console.error("Update list failed:", error);
    res.status(500).json({ status: "error", message: "Failed to update the list." });
  }
});

adminHealthcareRouter.delete("/lists/:id", async (req, res) => {
  const list = await findList(req);
  if (!list) return notFound(res, "List");
  await prisma.healthcareList.delete({ where: { id: list.id } }); // memberships go with it; the professionals are untouched
  await audit(adminOf(req).id, "HEALTHCARE_LIST_DELETED", "HealthcareList", list.id, { name: list.name, memberCount: list._count.members });
  res.json({ status: "success" });
});

adminHealthcareRouter.get("/lists/:id", async (req, res) => {
  try {
    const list = await findList(req);
    if (!list) return notFound(res, "List");
    const { page, limit, skip } = pageParams(req);
    const where: Prisma.DoctorProfileWhereInput = { listMemberships: { some: { listId: list.id } } };
    const sort = parseSort(req.query.sort ?? "name:asc");
    const [total, rows] = await prisma.$transaction([
      prisma.doctorProfile.count({ where }),
      prisma.doctorProfile.findMany({ where, orderBy: buildOrderBy(sort), skip, take: limit, select: rowSelect }),
    ]);
    await recordAdminIdentityRead({ actorId: adminOf(req).id, entityType: "User", entityIds: rows.map((r) => r.userId), context: "GET /api/admin/healthcare/lists/:id" });
    res.json({
      status: "success",
      list: listJson(list),
      data: rows.map(mapRow),
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), sort: `${sort.key}:${sort.dir}` },
    });
  } catch (error) {
    console.error("Load list failed:", error);
    res.status(500).json({ status: "error", message: "Failed to load the list." });
  }
});

adminHealthcareRouter.post("/lists/:id/members", async (req, res) => {
  try {
    const admin = adminOf(req);
    const list = await findList(req);
    if (!list) return notFound(res, "List");
    const ids: unknown = req.body?.profileIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || ids.some((v) => typeof v !== "string" || !UUID.test(v))) {
      return bad(res, "Choose between 1 and 100 professionals to add.", "INVALID_PROFILES");
    }
    const profileIds = Array.from(new Set(ids as string[]));
    const profiles = await prisma.doctorProfile.findMany({ where: { id: { in: profileIds }, user: { role: "DOCTOR" } }, select: { id: true, user: { select: { status: true } } } });
    const found = new Set(profiles.map((p) => p.id));
    const approved = profiles.filter((p) => p.user.status === "APPROVED").map((p) => p.id);
    const existing = new Set((await prisma.healthcareListMember.findMany({ where: { listId: list.id, doctorId: { in: approved } }, select: { doctorId: true } })).map((m) => m.doctorId));
    const toAdd = approved.filter((id) => !existing.has(id));
    if (toAdd.length) {
      await prisma.healthcareListMember.createMany({ data: toAdd.map((doctorId) => ({ listId: list.id, doctorId, addedById: admin.id })), skipDuplicates: true });
      await audit(admin.id, "HEALTHCARE_LIST_MEMBERS_ADDED", "HealthcareList", list.id, { listName: list.name, profileIds: toAdd, count: toAdd.length });
    }
    res.json({
      status: "success",
      added: toAdd.length,
      alreadyInList: approved.length - toAdd.length,
      notApproved: profiles.filter((p) => p.user.status !== "APPROVED").map((p) => p.id),
      notFound: profileIds.filter((id) => !found.has(id)),
    });
  } catch (error) {
    console.error("Add list members failed:", error);
    res.status(500).json({ status: "error", message: "Failed to add to the list." });
  }
});

adminHealthcareRouter.delete("/lists/:id/members/:profileId", async (req, res) => {
  const admin = adminOf(req);
  const list = await findList(req);
  const profileId = String(req.params.profileId);
  if (!list || !UUID.test(profileId)) return notFound(res, "List member");
  const removed = await prisma.healthcareListMember.deleteMany({ where: { listId: list.id, doctorId: profileId } });
  if (removed.count === 0) return notFound(res, "List member");
  await audit(admin.id, "HEALTHCARE_LIST_MEMBER_REMOVED", "HealthcareList", list.id, { listName: list.name, profileId });
  res.json({ status: "success" });
});
