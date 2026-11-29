// Shared parsing/validation of hospital job content (create and resubmit use the same rules).

/**
 * Text or array -> clean list of lines. Only a real list marker is removed ("- ", "* ", "• ", "1. ", "2) "):
 * a line that merely starts with a number ("5 years experience", "24/7 on-call") keeps it.
 * (The old rule stripped every leading digit, which silently corrupted such lines on every resubmit.)
 */
export function parseTextList(value: unknown): string[] {
  const items = Array.isArray(value) ? value.map((i) => String(i)) : typeof value === "string" ? value.split("\n") : [];
  return items
    .map((line) => line.replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)/, "").trim())
    .filter(Boolean);
}

export type JobContent = {
  title: string | null;
  description: string | null;
  aboutHospital: string | null;
  responsibilities: unknown;
  requirements: unknown;
  benefits: unknown;
  positions: number | null;
  minYearsExperience: number | null;
  salaryMin: unknown;
  salaryMax: unknown;
  salaryCurrencyCode: string | null;
};

const blankText = (v: unknown) => (Array.isArray(v) ? !v.some((x) => typeof x === "string" && x.trim()) : typeof v !== "string" || !v.trim());

/** The complete job as it would be saved: every required field present and consistent. Returns the first problem. */
export function validateJobContent(j: JobContent): { field: string; message: string } | null {
  if (blankText(j.title)) return { field: "title", message: "Job title is required." };
  if (blankText(j.description)) return { field: "description", message: "Job description is required." };
  if (blankText(j.aboutHospital)) return { field: "aboutHospital", message: "About the hospital is required." };
  if (!(Number(j.positions) >= 1)) return { field: "positions", message: "Number of positions is required." };
  if (j.minYearsExperience === null || j.minYearsExperience === undefined || Number.isNaN(Number(j.minYearsExperience))) return { field: "minYearsExperience", message: "Minimum experience is required." };
  const min = Number(j.salaryMin);
  const max = Number(j.salaryMax);
  if (!(min > 0) || !(max > 0)) return { field: "salaryMin", message: "Minimum and maximum salary are required." };
  if (max < min) return { field: "salaryMax", message: "Maximum salary must be more than or equal to minimum salary." };
  if (blankText(j.salaryCurrencyCode)) return { field: "salaryCurrencyCode", message: "Currency is required." };
  if (parseTextList(j.responsibilities).length === 0) return { field: "responsibilities", message: "Key responsibilities are required." };
  if (parseTextList(j.requirements).length === 0) return { field: "requirements", message: "Requirements are required." };
  if (parseTextList(j.benefits).length === 0) return { field: "benefits", message: "Benefits are required." };
  return null;
}
