import { tr } from "./i18n";
import type { HcFilterState, HcOptions } from "./types";

// Helpers shared by the Healthcare Database pages. Filters live in the URL query string (arrays comma-separated),
// so a filtered view survives a reload and can be shared between Admin tabs.

export const EMPTY_FILTERS: HcFilterState = {
  q: "",
  healthcareType: [],
  rank: [],
  specialty: [],
  residence: [],
  nationality: [],
  destination: [],
  minYears: "",
  maxYears: "",
  qualification: "",
  certification: "",
  hasCertificates: "",
  dataflow: [],
  status: [],
  available: "",
};

export const ARRAY_KEYS = ["healthcareType", "rank", "specialty", "residence", "nationality", "destination", "dataflow", "status"] as const;
export const SORTS: { value: string; label: string }[] = [
  { value: "registered", label: tr("Registered") },
  { value: "name", label: tr("Name") },
  { value: "experience", label: tr("Experience") },
  { value: "type", label: tr("Healthcare Type") },
  { value: "updated", label: tr("Last updated") },
];

const csv = (v: string | null) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export function filtersFromParams(p: URLSearchParams): HcFilterState {
  const tri = (v: string | null): "" | "true" | "false" => (v === "true" || v === "false" ? v : "");
  return {
    q: p.get("q") ?? "",
    healthcareType: csv(p.get("healthcareType")),
    rank: csv(p.get("rank")),
    specialty: csv(p.get("specialty")),
    residence: csv(p.get("residence")),
    nationality: csv(p.get("nationality")),
    destination: csv(p.get("destination")),
    minYears: p.get("minYears") ?? "",
    maxYears: p.get("maxYears") ?? "",
    qualification: p.get("qualification") ?? "",
    certification: p.get("certification") ?? "",
    hasCertificates: tri(p.get("hasCertificates")),
    dataflow: csv(p.get("dataflow")),
    status: csv(p.get("status")),
    available: tri(p.get("available")),
  };
}

/** Writes only the non-empty filters, so the URL and the API request stay short. */
export function filtersToParams(f: HcFilterState, into: URLSearchParams = new URLSearchParams()): URLSearchParams {
  for (const key of ARRAY_KEYS) if (f[key].length) into.set(key, f[key].join(","));
  for (const key of ["q", "minYears", "maxYears", "qualification", "certification", "hasCertificates", "available"] as const) {
    const v = f[key].trim();
    if (v) into.set(key, v);
  }
  return into;
}

/** JSON stored with a saved search (arrays stay arrays). */
export function filtersToJson(f: HcFilterState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ARRAY_KEYS) if (f[key].length) out[key] = f[key];
  for (const key of ["q", "minYears", "maxYears", "qualification", "certification"] as const) {
    const v = f[key].trim();
    if (v) out[key] = key.endsWith("Years") ? Number(v) : v;
  }
  if (f.hasCertificates) out.hasCertificates = f.hasCertificates === "true";
  if (f.available) out.available = f.available === "true";
  return out;
}

export function filtersFromJson(json: Record<string, unknown> | null | undefined): HcFilterState {
  const j = json ?? {};
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const tri = (v: unknown): "" | "true" | "false" => (v === true || v === "true" ? "true" : v === false || v === "false" ? "false" : "");
  return {
    q: typeof j.q === "string" ? j.q : "",
    healthcareType: arr(j.healthcareType),
    rank: arr(j.rank),
    specialty: arr(j.specialty),
    residence: arr(j.residence),
    nationality: arr(j.nationality),
    destination: arr(j.destination),
    minYears: j.minYears !== undefined ? String(j.minYears) : "",
    maxYears: j.maxYears !== undefined ? String(j.maxYears) : "",
    qualification: typeof j.qualification === "string" ? j.qualification : "",
    certification: typeof j.certification === "string" ? j.certification : "",
    hasCertificates: tri(j.hasCertificates),
    dataflow: arr(j.dataflow),
    status: arr(j.status),
    available: tri(j.available),
  };
}

export const normalizeSort = (sort: string | null | undefined) => {
  const [key, dir] = (sort ?? "").split(":");
  return `${SORTS.some((s) => s.value === key) ? key : "registered"}:${dir === "asc" ? "asc" : "desc"}`;
};

/** Same filters (order of values ignored)? Used to tell whether a saved search has unsaved changes. */
export function sameFilters(a: HcFilterState, b: HcFilterState): boolean {
  const norm = (f: HcFilterState) => JSON.stringify(filtersToJson({ ...f, ...Object.fromEntries(ARRAY_KEYS.map((k) => [k, [...f[k]].sort()])) } as HcFilterState));
  return norm(a) === norm(b);
}

export function hasAnyFilter(f: HcFilterState): boolean {
  return Object.keys(filtersToJson(f)).length > 0;
}

export interface FilterChip { key: keyof HcFilterState; value?: string; label: string }

export function activeChips(f: HcFilterState, o: HcOptions | null): FilterChip[] {
  const name = (list: { value: string; label: string }[] | undefined, v: string) => list?.find((x) => x.value === v)?.label ?? v;
  const chips: FilterChip[] = [];
  if (f.q) chips.push({ key: "q", label: tr("Search: {v}", { v: f.q }) });
  f.healthcareType.forEach((v) => chips.push({ key: "healthcareType", value: v, label: tr("Healthcare Type: {v}", { v: name(o?.healthcareTypes, v) }) }));
  f.rank.forEach((v) => chips.push({ key: "rank", value: v, label: tr("Level: {v}", { v: v === "not-set" ? tr("Not set") : name(o?.ranks, v) }) }));
  f.specialty.forEach((v) => chips.push({ key: "specialty", value: v, label: tr("Specialty: {v}", { v: name(o?.specialties, v) }) }));
  f.residence.forEach((v) => chips.push({ key: "residence", value: v, label: tr("Residence: {v}", { v: name(o?.worldCountries, v) }) }));
  f.nationality.forEach((v) => chips.push({ key: "nationality", value: v, label: tr("Nationality: {v}", { v: name(o?.worldCountries, v) }) }));
  f.destination.forEach((v) => chips.push({ key: "destination", value: v, label: tr("Job destination: {v}", { v: name(o?.destinations, v) }) }));
  if (f.minYears) chips.push({ key: "minYears", label: tr("Experience from {n} years", { n: f.minYears }) });
  if (f.maxYears) chips.push({ key: "maxYears", label: tr("Experience up to {n} years", { n: f.maxYears }) });
  if (f.qualification) chips.push({ key: "qualification", label: tr("Qualification: {v}", { v: f.qualification }) });
  if (f.certification) chips.push({ key: "certification", label: tr("Certification: {v}", { v: f.certification }) });
  if (f.hasCertificates) chips.push({ key: "hasCertificates", label: f.hasCertificates === "true" ? tr("Has certificates") : tr("No certificates") });
  f.dataflow.forEach((v) => chips.push({ key: "dataflow", value: v, label: tr("DataFlow: {v}", { v: name(o?.dataflowStatuses, v) }) }));
  f.status.forEach((v) => chips.push({ key: "status", value: v, label: tr("Registration: {status}", { status: name(o?.registrationStatuses, v) }) }));
  if (f.available) chips.push({ key: "available", label: f.available === "true" ? tr("Available") : tr("Not available") });
  return chips;
}

export function removeChip(f: HcFilterState, chip: FilterChip): HcFilterState {
  const next = { ...f };
  if ((ARRAY_KEYS as readonly string[]).includes(chip.key)) {
    const key = chip.key as (typeof ARRAY_KEYS)[number];
    next[key] = f[key].filter((v) => v !== chip.value);
  } else {
    (next as Record<string, unknown>)[chip.key] = "";
  }
  return next;
}

export const statusLabel = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const dataflowLabel = (s: string) => (s === "NOT_STARTED" ? "Not started" : s === "IN_PROGRESS" ? "In progress" : "Completed");

export function formatDate(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatBytes(n?: number): string {
  if (!n && n !== 0) return "";
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** A back link is only followed when it points at another Healthcare Database page. */
export function safeBack(raw: string | null, fallback: string): string {
  return raw && /^\/healthcare-(database|lists)(\/|\?|$)/.test(raw) ? raw : fallback;
}
