import { getLang, tr } from "../i18n";
import { useCallback, useEffect, useState } from "react";
import type { HospitalCandidateRequest, RecruitmentJobFilterOptions, RecruitmentJobRow, RecruitmentJobsResponse } from "../types";
import { getRecruitmentJobFilters, getRecruitmentJobs } from "../api";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, Pagination, StatusPill, type DataColumn } from "./ui";
import { formatDate } from "../lib/format";
import { statusLabel } from "../status";

const LIMIT = 20;
const JOB_STATUSES = ["PUBLISHED", "PENDING_REVIEW", "CHANGES_REQUESTED", "CLOSED", "REJECTED"] as const;

const nameOf = (n: { nameEn: string; nameAr: string | null } | null | undefined) => (n ? (getLang() === "ar" && n.nameAr ? n.nameAr : n.nameEn) : "");

/** A number that reads as zero quietly and as a count otherwise. */
const Num = ({ n, strong }: { n: number; strong?: boolean }) => (
  <span className={`rjNum ${n === 0 ? "rjNumZero" : ""} ${strong && n > 0 ? "rjNumStrong" : ""}`}>{n}</span>
);

/**
 * "Jobs & Matching": a job-centric overview. Every number comes from GET /admin/recruitment/jobs (real counts).
 * Filters live in the URL with a "j" prefix so they don't collide with the tracking view's filters.
 */
export function RecruitmentJobsView() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const facilityId = params.get("jhospital") || "";
  const countryId = params.get("jcountry") || "";
  const specialtyId = params.get("jspecialty") || "";
  const categoryId = params.get("jcategory") || "";
  const levelId = params.get("jlevel") || "";
  const status = params.get("jstatus") || "";
  const needsCandidates = params.get("jneeds") === "1";
  const newApplicants = params.get("jnew") === "1";
  const outstanding = params.get("jreq") === "1";
  const attention = params.get("jattn") === "1";
  const forwarded = params.get("jfwd") === "1";
  const activeCases = params.get("jactive") === "1";
  const hired = params.get("jhired") === "1";
  const q = params.get("jq") || "";
  const page = Math.max(1, parseInt(params.get("jpage") || "1", 10) || 1);

  const [data, setData] = useState<RecruitmentJobsResponse | null>(null);
  const [filters, setFilters] = useState<RecruitmentJobFilterOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(q);

  const setParam = (changes: Record<string, string>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    if (!("jpage" in changes)) p.delete("jpage");
    p.set("view", "jobs");
    navigate(`/recruitment?${p.toString()}`);
  };

  // Overview tiles are mutually exclusive: a tile replaces the previous tile filter; the active tile clears itself.
  // (jstatus is shared with the status dropdown; it counts as a tile filter only while it is PUBLISHED.)
  const TILE_CLEAR: Record<string, string> = { jreq: "", jnew: "", jattn: "", jfwd: "", jactive: "", jhired: "" };
  const tile = (key: "jstatus" | "jreq" | "jnew" | "jattn" | "jfwd" | "jactive" | "jhired", isOn: boolean) => {
    const clear: Record<string, string> = { ...TILE_CLEAR };
    if (status === "PUBLISHED") clear.jstatus = "";
    if (!isOn) clear[key] = key === "jstatus" ? "PUBLISHED" : "1";
    setParam(clear);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getRecruitmentJobs({ facilityId, countryId, specialtyId, healthcareTypeId: categoryId, rankId: levelId, status, q, needsCandidates, newApplicants, outstanding, attention, forwarded, activeCases, hired, page, limit: LIMIT }));
    } catch (e: any) {
      setError(e.message || tr("Could not load jobs."));
    } finally {
      setLoading(false);
    }
  }, [facilityId, countryId, specialtyId, categoryId, levelId, status, q, needsCandidates, newApplicants, outstanding, attention, forwarded, activeCases, hired, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { getRecruitmentJobFilters().then(setFilters).catch(() => setFilters(null)); }, []);
  useEffect(() => setText(q), [q]);

  const open = (jobId: string) => navigate(`/recruitment/jobs/${jobId}`);
  const hasFilters = !!(facilityId || countryId || specialtyId || categoryId || levelId || status || q || needsCandidates || newApplicants || outstanding || attention || forwarded || activeCases || hired);
  const reset = () => { setText(""); navigate("/recruitment?view=jobs"); };
  // Active-filter chips: what is applied right now, each removable
  const chips: Array<{ key: string; label: string; clear: Record<string, string> }> = [
    ...(q ? [{ key: "q", label: `${tr("Search")}: ${q}`, clear: { jq: "" } }] : []),
    ...(facilityId ? [{ key: "h", label: (filters?.hospitals ?? []).find((h) => h.id === facilityId)?.name ?? tr("Hospital"), clear: { jhospital: "" } }] : []),
    ...(countryId ? [{ key: "c", label: nameOf((filters?.countries ?? []).find((c) => c.id === countryId)) || tr("Country"), clear: { jcountry: "" } }] : []),
    ...(categoryId ? [{ key: "cat", label: nameOf((filters?.categories ?? []).find((c) => c.id === categoryId)) || tr("Category"), clear: { jcategory: "", jlevel: "" } }] : []),
    ...(levelId ? [{ key: "lvl", label: nameOf((filters?.categories ?? []).flatMap((c) => c.ranks).find((r) => r.id === levelId)) || tr("Level"), clear: { jlevel: "" } }] : []),
    ...(specialtyId ? [{ key: "s", label: nameOf((filters?.specialties ?? []).find((s) => s.id === specialtyId)) || tr("Specialty"), clear: { jspecialty: "" } }] : []),
    ...(status ? [{ key: "st", label: statusLabel(status, "job"), clear: { jstatus: "" } }] : []),
    ...(needsCandidates ? [{ key: "n", label: tr("Needs candidates"), clear: { jneeds: "" } }] : []),
    ...(newApplicants ? [{ key: "na", label: tr("New applicants"), clear: { jnew: "" } }] : []),
    ...(outstanding ? [{ key: "o", label: tr("Outstanding requests"), clear: { jreq: "" } }] : []),
    ...(attention ? [{ key: "a", label: tr("Jobs needing attention"), clear: { jattn: "" } }] : []),
    ...(forwarded ? [{ key: "f", label: tr("Forwarded candidates"), clear: { jfwd: "" } }] : []),
    ...(activeCases ? [{ key: "ac", label: tr("Active cases"), clear: { jactive: "" } }] : []),
    ...(hired ? [{ key: "hi", label: tr("Hires"), clear: { jhired: "" } }] : []),
  ];
  const on = (v: unknown) => (v ? " jcFilterOn" : "");
  const ov = data?.overview;

  const stat = (label: string, value: number | undefined, onClick?: () => void, active?: boolean) => (
    <button type="button" className={`rjStat ${active ? "rjStatOn" : ""}`} onClick={onClick} disabled={!onClick} aria-pressed={onClick ? !!active : undefined} title={tr("Show the matching jobs below")}>
      <span className="rjStatNum">{value ?? "–"}</span>
      <span className="rjStatLabel">{label}</span>
    </button>
  );

  const columns: DataColumn<RecruitmentJobRow>[] = [
    {
      key: "job",
      header: tr("Job"),
      render: (j) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{j.title}</span>
          <span className="uiCellSecondary"><bdi>{j.ref}</bdi> · {nameOf(j.specialty)}</span>
        </div>
      ),
    },
    {
      key: "classification",
      header: tr("Category / level"),
      render: (j) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{nameOf(j.category) || <span className="uiMuted">{tr("Not set")}</span>}</span>
          <span className="uiCellSecondary">{nameOf(j.level) || tr("Level not set")}</span>
        </div>
      ),
    },
    {
      key: "hospital",
      header: tr("Hospital"),
      render: (j) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{j.hospital.name}</span>
          <span className="uiCellSecondary">{[nameOf(j.city), nameOf(j.country)].filter(Boolean).join(", ")}</span>
        </div>
      ),
    },
    { key: "status", header: tr("Status"), render: (j) => <StatusPill value={j.status} kind="job" /> },
    { key: "vacancies", header: tr("Vacancies"), render: (j) => <Num n={j.vacancies} /> },
    { key: "applicants", header: tr("Applicants"), render: (j) => <Num n={j.applicants} /> },
    { key: "review", header: tr("Awaiting review"), render: (j) => <Num n={j.awaitingReview} strong /> },
    { key: "recs", header: tr("Recommendations"), render: (j) => <Num n={j.recommendations} /> },
    { key: "fwd", header: tr("Forwarded"), render: (j) => <Num n={j.forwarded} /> },
    { key: "active", header: tr("Active"), render: (j) => <Num n={j.active} /> },
    { key: "hired", header: tr("Hired"), render: (j) => <Num n={j.hired} /> },
    {
      key: "request",
      header: tr("Hospital request"),
      render: (j) =>
        j.outstandingRequest ? (
          <StatusPill label={tr("More candidates requested")} tone="warning" />
        ) : j.needsCandidates ? (
          <span className="uiCellSecondary">{tr("Needs candidates")}</span>
        ) : (
          <span className="uiMuted">—</span>
        ),
    },
    {
      key: "action",
      header: tr("Action"),
      render: (j) => (
        <Button compact variant={j.needsAttention ? "primary" : "secondary"} onClick={(e) => { e.stopPropagation(); open(j.id); }}>
          {tr("Manage candidates")}
        </Button>
      ),
    },
  ];

  return (
    <>
      <div className="rjStats" role="group" aria-label={tr("Recruitment overview")}>
        {stat(tr("Published jobs"), ov?.publishedJobs, () => tile("jstatus", status === "PUBLISHED"), status === "PUBLISHED")}
        {stat(tr("Jobs requesting more candidates"), ov?.jobsRequestingCandidates, () => tile("jreq", outstanding), outstanding)}
        {stat(tr("Applications awaiting review"), ov?.applicationsAwaitingReview, () => tile("jnew", newApplicants), newApplicants)}
        {stat(tr("Jobs needing attention"), ov?.jobsNeedingAttention, () => tile("jattn", attention), attention)}
        {stat(tr("Forwarded candidates"), ov?.forwardedCandidates, () => tile("jfwd", forwarded), forwarded)}
        {stat(tr("Active cases"), ov?.activeCases, () => tile("jactive", activeCases), activeCases)}
        {stat(tr("Hires"), ov?.hires, () => tile("jhired", hired), hired)}
      </div>

      <HospitalRequests requests={data?.requests ?? null} onOpen={open} />

      <Card title={tr("Available jobs")} subtitle={data ? tr("{n} jobs. Jobs that need attention come first.", { n: data.meta.total }) : tr("Jobs that need attention come first.")}>
        <form className="rwFilters" role="search" onSubmit={(e) => { e.preventDefault(); setParam({ jq: text.trim() }); }}>
          <input
            type="search"
            className={`appsSearchInput jcSearch${on(q)}`}
            placeholder={tr("Search job, reference or hospital")}
            aria-label={tr("Search jobs")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() !== q && setParam({ jq: text.trim() })}
          />
          <select className={`jcFilter${on(facilityId)}`} aria-label={tr("Hospital")} value={facilityId} onChange={(e) => setParam({ jhospital: e.target.value })}>
            <option value="">{tr("All hospitals")}</option>
            {(filters?.hospitals ?? []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <select className={`jcFilter${on(countryId)}`} aria-label={tr("Country")} value={countryId} onChange={(e) => setParam({ jcountry: e.target.value })}>
            <option value="">{tr("All countries")}</option>
            {(filters?.countries ?? []).map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
          </select>
          <select className={`jcFilter${on(categoryId)}`} aria-label={tr("Category")} value={categoryId} onChange={(e) => setParam({ jcategory: e.target.value, jlevel: "" })}>
            <option value="">{tr("All categories")}</option>
            {(filters?.categories ?? []).map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
          </select>
          <select className={`jcFilter${on(levelId)}`} aria-label={tr("Level")} value={levelId} onChange={(e) => setParam({ jlevel: e.target.value })} disabled={!categoryId}>
            <option value="">{categoryId ? tr("All levels") : tr("Choose a category first")}</option>
            {((filters?.categories ?? []).find((c) => c.id === categoryId)?.ranks ?? []).map((r) => <option key={r.id} value={r.id}>{nameOf(r)}</option>)}
          </select>
          <select className={`jcFilter${on(specialtyId)}`} aria-label={tr("Specialty")} value={specialtyId} onChange={(e) => setParam({ jspecialty: e.target.value })}>
            <option value="">{tr("All specialties")}</option>
            {(filters?.specialties ?? []).map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
          </select>
          <select className={`jcFilter${on(status)}`} aria-label={tr("Job status")} value={status} onChange={(e) => setParam({ jstatus: e.target.value })}>
            <option value="">{tr("All statuses")}</option>
            {JOB_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, "job")}</option>)}
          </select>
          <label className={`rwToggle${on(needsCandidates)}`}>
            <input type="checkbox" checked={needsCandidates} onChange={(e) => setParam({ jneeds: e.target.checked ? "1" : "" })} />
            <span>{tr("Needs candidates")}</span>
          </label>
          <label className={`rwToggle${on(newApplicants)}`}>
            <input type="checkbox" checked={newApplicants} onChange={(e) => setParam({ jnew: e.target.checked ? "1" : "" })} />
            <span>{tr("New applicants")}</span>
          </label>
          <label className={`rwToggle${on(outstanding)}`}>
            <input type="checkbox" checked={outstanding} onChange={(e) => setParam({ jreq: e.target.checked ? "1" : "" })} />
            <span>{tr("Outstanding requests")}</span>
          </label>
          <button type="button" className="rjReset" onClick={reset} disabled={!hasFilters}>{tr("Reset filters")}</button>
        </form>
        {chips.length > 0 && (
          <div className="rjChips" role="group" aria-label={tr("Active filters")}>
            <span className="rjChipsLabel">{tr("Active filters")}:</span>
            {chips.map((c) => (
              <button key={c.key} type="button" className="rjChip" onClick={() => { if ("jq" in c.clear) setText(""); setParam(c.clear); }} aria-label={`${tr("Remove filter")}: ${c.label}`}>{c.label} <span aria-hidden="true">×</span></button>
            ))}
          </div>
        )}

        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <>
            <div className="rjTableWrap">
              <DataTable
                caption={tr("Available jobs")}
                columns={columns}
                rows={data?.items ?? []}
                getRowKey={(j) => j.id}
                rowLabel={(j) => j.title}
                onRowClick={(j) => open(j.id)}
                loading={loading}
                empty={<EmptyState title={hasFilters ? tr("No job matches these filters") : tr("No jobs yet")} text={hasFilters ? undefined : tr("Jobs appear here once hospitals submit them.")} />}
              />
            </div>
            {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => setParam({ jpage: String(p) })} />}
          </>
        )}
      </Card>
    </>
  );
}

/**
 * Hospital requests for more candidates. Only the request date is stored (no quantity or note),
 * so progress is "candidates forwarded since the request"; a request counts as answered once one is forwarded.
 */
function HospitalRequests({ requests, onOpen }: { requests: HospitalCandidateRequest[] | null; onOpen: (jobId: string) => void }) {
  if (!requests || requests.length === 0) return null;
  const columns: DataColumn<HospitalCandidateRequest>[] = [
    { key: "hospital", header: tr("Hospital"), render: (r) => <span className="uiCellPrimary">{r.hospital.name}</span> },
    {
      key: "job",
      header: tr("Job"),
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.jobTitle}</span>
          <span className="uiCellSecondary"><bdi>{r.ref}</bdi></span>
        </div>
      ),
    },
    { key: "date", header: tr("Requested on"), render: (r) => <span className="uiCellSecondary">{formatDate(r.requestedAt)}</span> },
    { key: "vacancies", header: tr("Vacancies"), render: (r) => <Num n={r.vacancies} /> },
    { key: "asked", header: tr("Requested"), render: (r) => (r.requestedQuantity ? <span title={r.requestNote ?? undefined}><Num n={r.requestedQuantity} /></span> : <span className="uiCellSecondary">—</span>) },
    {
      key: "since",
      header: tr("Sent since the request"),
      render: (r) => (r.requestedQuantity ? <span>{tr("{n} of {total}", { n: r.delivered ?? 0, total: r.requestedQuantity })}</span> : <Num n={r.forwardedSince} />),
    },
    {
      key: "state",
      header: tr("Status"),
      render: (r) => (r.outstanding ? <StatusPill label={tr("Waiting for candidates")} tone="warning" /> : <StatusPill label={tr("Candidates sent")} tone="success" />),
    },
    {
      key: "action",
      header: tr("Action"),
      render: (r) => <Button compact variant={r.outstanding ? "primary" : "secondary"} onClick={(e) => { e.stopPropagation(); onOpen(r.jobId); }}>{tr("Manage candidates")}</Button>,
    },
  ];
  const waiting = requests.filter((r) => r.outstanding).length;
  return (
    <Card
      title={tr("Hospital candidate requests")}
      subtitle={waiting ? tr("{n} waiting for candidates. Hospitals do not specify a quantity.", { n: waiting }) : tr("All requests have received candidates. Hospitals do not specify a quantity.")}
    >
      <DataTable
        caption={tr("Hospital candidate requests")}
        columns={columns}
        rows={requests}
        getRowKey={(r) => r.jobId}
        rowLabel={(r) => `${r.hospital.name} · ${r.jobTitle}`}
        onRowClick={(r) => onOpen(r.jobId)}
        loading={false}
        empty={null}
      />
    </Card>
  );
}
