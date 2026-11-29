import { randomInt } from "node:crypto";
import type { CandidateSource, CandidateStatus, Prisma } from "../generated/prisma/client";

type Tx = Prisma.TransactionClient;

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const CANDIDATE_CODE_RE = /^CAND-[A-Z0-9]{6}$/;

/** The one candidate code format for every source (apply and recommend), so the code never hints at the source. */
export function generateCandidateCode(): string {
  let out = "CAND-";
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

/** True for a unique violation on a candidateCode column (Application or JobCandidate). */
export function isCandidateCodeConflict(err: unknown): boolean {
  const e = err as { code?: string; meta?: unknown };
  return e?.code === "P2002" && JSON.stringify(e.meta ?? {}).includes("candidateCode");
}

/**
 * Runs `run` (which must generate fresh codes on each call, usually a whole $transaction) and retries
 * when it fails only because a generated candidate code collided. Other errors are rethrown.
 */
export async function withCandidateCodeRetry<T>(run: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (err) {
      if (i >= attempts || !isCandidateCodeConflict(err)) throw err;
    }
  }
}

function invalidTransition(message = "Invalid candidate status transition") {
  return Object.assign(new Error(message), { statusCode: 409, code: "INVALID_TRANSITION" });
}

export const CANDIDATE_TRANSITIONS: Record<CandidateStatus, CandidateStatus[]> = {
  PLATFORM_REVIEW: ["FORWARDED", "NOT_SELECTED", "WITHDRAWN"],
  FORWARDED: ["SELECTED", "NOT_SELECTED", "WITHDRAWN"],
  SELECTED: ["HIRED", "NOT_SELECTED", "WITHDRAWN", "FORWARDED"],
  HIRED: [],
  NOT_SELECTED: [],
  WITHDRAWN: [],
};

export function canTransition(from: CandidateStatus, to: CandidateStatus): boolean {
  return CANDIDATE_TRANSITIONS[from].includes(to);
}

const TERMINAL: CandidateStatus[] = ["HIRED", "NOT_SELECTED", "WITHDRAWN"];

/** Conditional bulk transition; throws 409 INVALID_TRANSITION if any id is not in a `from` status. */
export async function transitionCandidates(
  tx: Tx,
  ids: string[],
  from: CandidateStatus[],
  to: CandidateStatus,
  data: Prisma.JobCandidateUncheckedUpdateManyInput = {},
): Promise<number> {
  for (const f of from) {
    if (!canTransition(f, to)) throw invalidTransition(`Cannot move candidate from ${f} to ${to}`);
  }
  const unique = [...new Set(ids)];
  const { count } = await tx.jobCandidate.updateMany({
    where: { id: { in: unique }, status: { in: from } },
    data: { ...(TERMINAL.includes(to) ? { closedAt: new Date() } : {}), ...data, status: to },
  });
  if (count !== unique.length) throw invalidTransition();
  return count;
}

/**
 * Inside a transaction: true when the job is PUBLISHED, holding a share lock on the job row until commit,
 * so a concurrent close (which updates the row) runs strictly before or after this transaction.
 */
export async function lockPublishedJob(tx: Tx, jobId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT status::text AS status FROM "Job" WHERE id = ${jobId}::uuid FOR SHARE`;
  return rows[0]?.status === "PUBLISHED";
}

/** Mirror a hire-request item outcome onto its candidate. Non-terminal item statuses change nothing. */
export async function syncCandidateFromItem(tx: Tx, itemId: string): Promise<void> {
  const item = await tx.hireRequestItem.findUnique({
    where: { id: itemId },
    select: { status: true, jobCandidateId: true, jobId: true },
  });
  if (!item) return;

  let target: CandidateStatus | null = null;
  switch (item.status) {
    case "HIRED":
      target = "HIRED";
      break;
    case "REJECTED":
      target = "NOT_SELECTED";
      break;
    case "WITHDRAWN":
      target = "WITHDRAWN";
      break;
    case "CANCELLED": {
      const job = await tx.job.findUnique({ where: { id: item.jobId }, select: { status: true } });
      target = job?.status === "PUBLISHED" ? "FORWARDED" : "NOT_SELECTED";
      break;
    }
    default:
      return;
  }

  await tx.jobCandidate.updateMany({
    where: { id: item.jobCandidateId, status: "SELECTED" },
    data: { status: target, closedAt: TERMINAL.includes(target) ? new Date() : null },
  });
}

/**
 * Job closed: candidates still waiting become NOT_SELECTED. Returns the doctor ids to notify: applicants, plus
 * recommended professionals who were ever selected (they already know the job; never-selected ones do not).
 */
export async function sweepClosedJob(tx: Tx, jobId: string): Promise<string[]> {
  const rows = await tx.jobCandidate.findMany({
    where: { jobId, status: { in: ["PLATFORM_REVIEW", "FORWARDED"] } },
    select: { id: true, doctorId: true, source: true, _count: { select: { hireRequestItems: true } } },
  });
  if (rows.length === 0) return [];
  await tx.jobCandidate.updateMany({
    where: { id: { in: rows.map((r) => r.id) }, status: { in: ["PLATFORM_REVIEW", "FORWARDED"] } },
    data: { status: "NOT_SELECTED", closedAt: new Date() },
  });
  return [...new Set(rows.filter((r) => r.source === "APPLIED" || r._count.hireRequestItems > 0).map((r) => r.doctorId))];
}

export type DoctorFacingStatus = "UNDER_REVIEW" | "OFFER_RECEIVED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN";

/** null = hide from the professional (RECOMMENDED candidates before SELECTED). */
export function doctorFacingStatus(
  c: { status: CandidateStatus; source: CandidateSource },
  offerPending: boolean,
  everSelected = false,
): DoctorFacingStatus | null {
  if (c.source === "RECOMMENDED" && !everSelected && c.status !== "SELECTED" && c.status !== "HIRED") return null;
  switch (c.status) {
    case "PLATFORM_REVIEW":
      return "UNDER_REVIEW";
    case "FORWARDED":
      // Reached only by APPLIED, or by RECOMMENDED once ever selected (then it behaves like APPLIED).
      return "UNDER_REVIEW";
    case "SELECTED":
      return offerPending ? "OFFER_RECEIVED" : "UNDER_REVIEW";
    case "HIRED":
      return "HIRED";
    case "NOT_SELECTED":
      return "NOT_SELECTED";
    case "WITHDRAWN":
      return "WITHDRAWN";
  }
}

export const FACILITY_VISIBLE: CandidateStatus[] = ["FORWARDED", "SELECTED", "HIRED"];
/** Closed without hire. Shown to the hospital only as a read-only archive, and only if it was forwarded. */
export const FACILITY_ARCHIVED: CandidateStatus[] = ["NOT_SELECTED", "WITHDRAWN"];

/**
 * The only candidate shape hospital routes may return.
 * The title is structured from the approved specialty, never the doctor's free-text job title (which could
 * carry a name, contact details or an identifying employer). The free text stays admin-only.
 */
export function facilityCandidateView(c: {
  id: string;
  candidateCode: string;
  anonymousJobTitle: string;
  anonymousYearsOfExperience: number;
  anonymousSpecialty: { nameEn: string };
  status: CandidateStatus;
  // Professional level only (never identifying): shown so the hospital can see how it relates to the level its job asks for
  doctor?: { rankId: string | null; rank: { nameEn: string } | null } | null;
}, jobRankId?: string | null) {
  const level = c.doctor?.rank?.nameEn ?? null;
  return {
    level,
    // true = same level as the job requires, false = different, null = unknown (legacy job or profile without a level)
    levelMatchesJob: jobRankId && c.doctor?.rankId ? jobRankId === c.doctor.rankId : null,
    candidateId: c.id,
    candidateCode: c.candidateCode,
    title: `${c.anonymousSpecialty.nameEn} specialist`,
    specialty: c.anonymousSpecialty.nameEn,
    yearsOfExperience: c.anonymousYearsOfExperience,
    status: c.status,
  };
}

/**
 * Close a PUBLISHED job in the caller's transaction: sweep waiting candidates, notify swept applicants
 * (neutral copy, never the hospital's choice) and write the audit entry.
 * Returns null when the job was not PUBLISHED (nothing written).
 */
export async function closeJobAndSweep(
  tx: Tx,
  jobId: string,
  actor: { id: string; role: "FACILITY" | "PLATFORM_ADMIN" },
): Promise<{ sweptDoctorIds: string[] } | null> {
  const now = new Date();
  const claimed = await tx.job.updateMany({
    where: { id: jobId, status: "PUBLISHED" },
    data: { status: "CLOSED", closedAt: now },
  });
  if (claimed.count === 0) return null;
  const sweptDoctorIds = await sweepClosedJob(tx, jobId);
  if (sweptDoctorIds.length > 0) {
    const doctors = await tx.doctorProfile.findMany({ where: { id: { in: sweptDoctorIds } }, select: { userId: true } });
    await tx.notification.createMany({
      data: doctors.map((d) => ({
        userId: d.userId,
        type: "APPLICATION_UPDATE" as const,
        data: { title: "Application update", body: "This opportunity is no longer open.", jobId },
      })),
    });
  }
  const job = await tx.job.findUniqueOrThrow({ where: { id: jobId }, select: { title: true, referenceNumber: true, facilityId: true } });
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      action: "JOB_CLOSED",
      entityType: "Job",
      entityId: jobId,
      metadata: { jobTitle: job.title, referenceNumber: job.referenceNumber, facilityId: job.facilityId, closedBy: actor.role, sweptCount: sweptDoctorIds.length },
    },
  });
  return { sweptDoctorIds };
}
