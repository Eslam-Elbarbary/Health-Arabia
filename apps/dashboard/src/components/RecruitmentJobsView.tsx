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

const nameOf = (n: { nameEn: string; nameAr: string } | null | undefined) => (n ? (getLang() === "ar" && n.nameAr ? n.nameAr : n.nameEn) : "");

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
  const status = params.get("jstatus") || "";
  const needsCandidates = params.get("jneeds") === "1";
  const newApplicants = params.get("jnew") === "1";
  const outstanding = params.get("jreq") === "1";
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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getRecruitmentJobs({ facilityId, countryId, specialtyId, status, q, needsCandidates, newApplicants, outstanding, page, limit: LIMIT }));
    } catch (e: any) {
      setError(e.message || tr("Could not load jobs."));
    } finally {
      setLoading(false);
    }
  }, [facilityId, countryId, specialtyId, status, q, needsCandidates, newApplicants, outstanding, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { getRecruitmentJobFilters().then(setFilters).catch(() => setFilters(null)); }, []);
  useEffect(() => setText(q), [q]);

  const open = (jobId: string) => navigate(`/recruitment/jobs/${jobId}`);
  const hasFilters = !!(facilityId || countryId || specialtyId || status || q || needsCandidates || newApplicants || outstanding);
  const ov = data?.overview;

  const stat = (label: string, value: number | undefined, onClick?: () => void, active?: boolean) => (
    <button type="button" className={`rjStat ${active ? "rjStatOn" : ""}`} onClick={onClick} disabled={!onClick} aria-pressed={onClick ? !!active : undefined}>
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
        {stat(tr("Published jobs"), ov?.publishedJobs, () => setParam({ jstatus: status === "PUBLISHED" ? "" : "PUBLISHED" }), status === "PUBLISHED")}
        {stat(tr("Jobs requesting more candidates"), ov?.jobsRequestingCandidates, () => setParam({ jreq: outstanding ? "" : "1" }), outstanding)}
        {stat(tr("Applications awaiting review"), ov?.applicationsAwaitingReview, () => setParam({ jnew: newApplicants ? "" : "1" }), newApplicants)}
        {stat(tr("Jobs needing attention"), ov?.jobsNeedingAttention)}
        {stat(tr("Forwarded candidates"), ov?.forwardedCandidates)}
        {stat(tr("Active cases"), ov?.activeCases)}
        {stat(tr("Hires"), ov?.hires)}
      </div>

      <HospitalRequests requests={data?.requests ?? null} onOpen={open} />

      <Card title={tr("Available jobs")} subtitle={tr("Jobs that need attention come first.")}>
        <form className="rwFilters" role="search" onSubmit={(e) => { e.preventDefault(); setParam({ jq: text.trim() }); }}>
          <input
            type="search"
            className="appsSearchInput jcSearch"
            placeholder={tr("Search job, reference or hospital")}
            aria-label={tr("Search jobs")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() !== q && setParam({ jq: text.trim() })}
          />
          <select className="jcFilter" aria-label={tr("Hospital")} value={facilityId} onChange={(e) => setParam({ jhospital: e.target.value })}>
            <option value="">{tr("All hospitals")}</option>
            {(filters?.hospitals ?? []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <select className="jcFilter" aria-label={tr("Country")} value={countryId} onChange={(e) => setParam({ jcountry: e.target.value })}>
            <option value="">{tr("All countries")}</option>
            {(filters?.countries ?? []).map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
          </select>
          <select className="jcFilter" aria-label={tr("Specialty")} value={specialtyId} onChange={(e) => setParam({ jspecialty: e.target.value })}>
            <option value="">{tr("All specialties")}</option>
            {(filters?.specialties ?? []).map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
          </select>
          <select className="jcFilter" aria-label={tr("Job status")} value={status} onChange={(e) => setParam({ jstatus: e.target.value })}>
            <option value="">{tr("All statuses")}</option>
            {JOB_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, "job")}</option>)}
          </select>
          <label className="rwToggle">
            <input type="checkbox" checked={needsCandidates} onChange={(e) => setParam({ jneeds: e.target.checked ? "1" : "" })} />
            <span>{tr("Needs candidates")}</span>
          </label>
          <label className="rwToggle">
            <input type="checkbox" checked={newApplicants} onChange={(e) => setParam({ jnew: e.target.checked ? "1" : "" })} />
            <span>{tr("New applicants")}</span>
          </label>
          <label className="rwToggle">
            <input type="checkbox" checked={outstanding} onChange={(e) => setParam({ jreq: e.target.checked ? "1" : "" })} />
            <span>{tr("Outstanding requests")}</span>
          </label>
          {hasFilters && <button type="button" className="appsLinkButton" onClick={() => navigate("/recruitment?view=jobs")}>{tr("Clear filters")}</button>}
        </form>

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
