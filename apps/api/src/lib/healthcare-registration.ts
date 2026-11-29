import type { FileKind } from "../generated/prisma/client";

// Shared helpers for healthcare professional registration.

/** Thrown inside a registration transaction; the route turns it into a 400 response. */
export class RegistrationInputError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly field?: string,
  ) {
    super(message);
  }
}

export const DATAFLOW_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"] as const;
export type DataflowStatusInput = (typeof DATAFLOW_STATUSES)[number];

export const MAX_CERTIFICATES = 10;
export const MAX_DATAFLOW_DOCUMENTS = 5;
export const MAX_LIST_ENTRIES = 20;

/**
 * Parses "YYYY-MM-DD", "DD/MM/YYYY" or the same with spaces around the separators.
 * Returns null for an empty value and throws RegistrationInputError for a value that is not a real calendar date.
 */
export function parseDateInput(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new RegistrationInputError(`${field} is not a valid date.`, "INVALID_DATE", field);
  const parts = value.trim().split(/\s*[\/\-.]\s*/);
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) {
    throw new RegistrationInputError(`${field} must be a date in DD/MM/YYYY format.`, "INVALID_DATE", field);
  }
  const [year, month, day] = parts[0].length === 4 ? [parts[0], parts[1], parts[2]] : [parts[2], parts[1], parts[0]];
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (year.length !== 4 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new RegistrationInputError(`${field} must be a real calendar date.`, "INVALID_DATE", field);
  }
  return date;
}

export function cleanText(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

type FileClaimTx = {
  fileAsset: {
    findFirst: (args: any) => Promise<{ id: string; originalName: string } | null>;
    update: (args: any) => Promise<unknown>;
  };
};

/**
 * Takes ownership of an uploaded private file for a new account. Registration uploads are anonymous until this
 * point, so a file may only be claimed when it is unowned and of the expected kind. A file already owned by someone
 * else, of another kind, or missing is rejected (never silently ignored).
 *
 * `uploaderId` is the signed-in user (if any) whose browser made the upload: the upload endpoint records the signed-in
 * user as the owner, so a registration started from a browser that already has a session (for example an admin
 * registering a test doctor) still owns its own files and may claim them. Files of anyone else stay unclaimable.
 */
export async function claimUploadedFile(
  tx: FileClaimTx,
  fileId: unknown,
  kinds: FileKind[],
  ownerId: string,
  field: string,
  uploaderId: string | null = null,
): Promise<{ id: string; originalName: string }> {
  if (typeof fileId !== "string" || !fileId) {
    throw new RegistrationInputError(`A file is required for ${field}.`, "MISSING_FILE", field);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) {
    throw new RegistrationInputError(`The uploaded file for ${field} is not available. Please upload it again.`, "INVALID_FILE", field);
  }
  const file = await tx.fileAsset.findFirst({
    where: { id: fileId, kind: { in: kinds }, OR: uploaderId ? [{ ownerId: null }, { ownerId: uploaderId }] : [{ ownerId: null }] },
  });
  if (!file) {
    throw new RegistrationInputError(`The uploaded file for ${field} is not available. Please upload it again.`, "INVALID_FILE", field);
  }
  await tx.fileAsset.update({ where: { id: file.id }, data: { ownerId } });
  return file;
}
