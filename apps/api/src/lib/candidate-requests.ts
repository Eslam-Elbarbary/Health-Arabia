/**
 * Quantity-based "more candidates" requests (T-05).
 *
 * The CandidateRequest table comes from migration 20261128100000, which is PREPARED but may not be applied.
 * Until it exists every caller falls back to the date-only request (Job.moreCandidatesRequestedAt), so the
 * main API keeps working on the current schema. Progress is derived, never stored: candidates forwarded on
 * the job after the request was made. A request is fulfilled once that count reaches the quantity.
 */
import { prisma } from "./prisma";

export const MAX_REQUEST_QUANTITY = 50;
export const MAX_REQUEST_NOTE = 500;

let cached: { value: boolean; at: number } | null = null;

/** Is the CandidateRequest table present? True is cached for good; false is re-checked every minute. */
export async function candidateRequestsAvailable(): Promise<boolean> {
  if (cached && (cached.value || Date.now() - cached.at < 60_000)) return cached.value;
  try {
    const rows = await prisma.$queryRaw<Array<{ ok: boolean }>>`SELECT to_regclass('public."CandidateRequest"') IS NOT NULL AS ok`;
    cached = { value: !!rows[0]?.ok, at: Date.now() };
  } catch {
    cached = { value: false, at: Date.now() };
  }
  return cached.value;
}

export interface RequestProgress {
  id: string;
  quantity: number;
  note: string | null;
  requestedAt: Date;
  delivered: number;
  fulfilled: boolean;
}

/**
 * Latest non-cancelled request per job with its progress. Empty map when the table is missing.
 * The note is shown only to the hospital that wrote it and to admins.
 */
export async function latestRequestProgress(jobIds: string[]): Promise<Map<string, RequestProgress>> {
  const out = new Map<string, RequestProgress>();
  if (jobIds.length === 0 || !(await candidateRequestsAvailable())) return out;
  const rows = await prisma.candidateRequest.findMany({
    where: { jobId: { in: jobIds }, cancelledAt: null },
    orderBy: { createdAt: "desc" },
    distinct: ["jobId"],
    select: { id: true, jobId: true, quantity: true, note: true, createdAt: true },
  });
  const counts = await Promise.all(
    rows.map((r) => prisma.jobCandidate.count({ where: { jobId: r.jobId, forwardedAt: { gt: r.createdAt } } })),
  );
  rows.forEach((r, i) => {
    const delivered = Math.min(counts[i], r.quantity);
    out.set(r.jobId, { id: r.id, quantity: r.quantity, note: r.note, requestedAt: r.createdAt, delivered, fulfilled: counts[i] >= r.quantity });
  });
  return out;
}

/** Validated quantity/note from a request body, or an error message. */
export function parseRequestBody(body: unknown): { quantity: number; note: string | null } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const raw = b.quantity === undefined || b.quantity === null || b.quantity === "" ? 1 : Number(b.quantity);
  if (!Number.isInteger(raw) || raw < 1 || raw > MAX_REQUEST_QUANTITY) {
    return { error: `Choose between 1 and ${MAX_REQUEST_QUANTITY} candidates.` };
  }
  const note = typeof b.note === "string" && b.note.trim() ? b.note.trim() : null;
  if (note && note.length > MAX_REQUEST_NOTE) return { error: `Keep the note under ${MAX_REQUEST_NOTE} characters.` };
  return { quantity: raw, note };
}
