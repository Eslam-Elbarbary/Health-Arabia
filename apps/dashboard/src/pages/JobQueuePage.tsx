import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { JobModerationStatus, JobQueueMeta, JobSubmissionItem } from "../types";
import { getJobSubmissions } from "../api";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { formatDate } from "../lib/format";

type TabKey = "ALL" | JobModerationStatus;
const DEFAULT_STATUS: TabKey = "PENDING_REVIEW";

const TABS: Array<{ id: TabKey; label: string; count: (c: JobQueueMeta["counts"]) => number | undefined }> = [
  { id: "PENDING_REVIEW", label: tr("To approve"), count: (c) => c.pendingReview },
  { id: "PUBLISHED", label: tr("Live"), count: (c) => c.published },
  { id: "CHANGES_REQUESTED", label: tr("Changes requested"), count: (c) => c.changesRequested },
  { id: "REJECTED", label: tr("Rejected"), count: (c) => c.rejected },
  { id: "CLOSED", label: tr("Closed"), count: (c) => c.closed },
  { id: "DRAFT", label: tr("Drafts"), count: (c) => c.draft },
  { id: "ALL", label: tr("All"), count: (c) => c.all },
];

const EMPTY_TEXT: Record<TabKey, string> = {
  PENDING_REVIEW: "No job is waiting for approval. New hospital jobs will appear here.",
  PUBLISHED: "No job is live right now.",
  CHANGES_REQUESTED: "No job is waiting for the hospital to make changes.",
  REJECTED: "No job was rejected.",
  CLOSED: "No job has been closed yet.",
  DRAFT: "No hospital has a job in draft.",
  ALL: "No hospital has created a job yet.",
};

const MORE_REQUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** True when the hospital asked for more candidates within the last 7 days. */
export const askedForMoreRecently = (at: string | null | undefined) => !!at && Date.now() - new Date(at).getTime() < MORE_REQUEST_WINDOW_MS;

/** Where the job page's "Back" link returns to (keeps tab, search and page). */
export const JOBS_LIST_KEY = "ha.jobs.listUrl";

export function JobQueuePage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const rawStatus = params.get("status") as TabKey | null;
  const currentStatus: TabKey = rawStatus && TABS.some((t) => t.id === rawStatus) ? rawStatus : DEFAULT_STATUS;
  const currentSearch = params.get("search") || "";
  const currentPage = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobSubmissionItem[]>([]);
  const [counts, setCounts] = useState<JobQueueMeta["counts"] | null>(null);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [searchInput, setSearchInput] = useState(currentSearch);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    try { sessionStorage.setItem(JOBS_LIST_KEY, `/jobs${search}`); } catch { /* storage unavailable */ }
  }, [search]);
  useEffect(() => setSearchInput(currentSearch), [currentSearch]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    getJobSubmissions({ status: currentStatus, search: currentSearch, page: currentPage, limit: 20 })
      .then((res) => {
        if (!mounted) return;
        setJobs(res.jobs);
        setCounts(res.meta.counts);
        setPagination(res.pagination);
      })
      .catch((err) => mounted && setError(err.message || tr("Could not load jobs.")))
      .finally(() => mounted && setLoading(false));
    return () => { mounted = false; };
  }, [currentStatus, currentSearch, currentPage, reloadKey]);

  const go = (next: { status?: TabKey; search?: string; page?: number }) => {
    const q = new URLSearchParams();
    const s = next.status ?? currentStatus;
    const text = next.search ?? currentSearch;
    if (s !== DEFAULT_STATUS) q.set("status", s);
    if (text) q.set("search", text);
    if (next.page && next.page > 1) q.set("page", String(next.page));
    const qs = q.toString();
    navigate(`/jobs${qs ? `?${qs}` : ""}`);
  };

  const columns: DataColumn<JobSubmissionItem>[] = [
    {
      key: "job",
      header: tr("Job"),
      width: "27%",
      render: (j) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{j.title}</span>
          <span className="uiCellSecondary">
            {j.referenceNumber}
            {j.isUrgent && <span className="jobsUrgent"> {tr("· Urgent")}</span>}
          </span>
          <span className="uiCellSecondary jobsHospitalInline">{j.facility.name}</span>
          {askedForMoreRecently(j.moreCandidatesRequestedAt) && <span className="jobsMoreMarker">{tr("Hospital asked for more")}</span>}
        </div>
      ),
    },
    {
      key: "hospital",
      header: tr("Hospital"),
      width: "18%",
      render: (j) => <span className="appsCellText">{j.facility.name}</span>,
    },
    {
      key: "role",
      header: tr("Specialty · location"),
      width: "20%",
      render: (j) => (
        <div className="appsCell">
          <span className="appsCellText">{[j.category?.nameEn, j.level?.nameEn].filter(Boolean).join(" / ") || tr("Category not set")}</span>
          <span className="uiCellSecondary">{j.specialty} · {j.location}</span>
        </div>
      ),
    },
    {
      key: "candidates",
      header: tr("Candidates"),
      width: 140,
      render: (j) => {
        const c = j.candidateCounts;
        if (!c || c.total === 0) return <span className="uiCellSecondary">{tr("None yet")}</span>;
        return (
          <div className="appsCell jobsCounts">
            <span className={c.toReview ? "jobsCountStrong" : "appsCellText"}>{c.toReview} {tr("to review")}</span>
            <span className="uiCellSecondary">{c.withHospital} {tr("with hospital")}</span>
          </div>
        );
      },
    },
    { key: "status", header: tr("Status"), width: 160, render: (j) => <StatusPill value={j.status} kind="job" /> },
    {
      key: "date",
      header: tr("Date"),
      width: 120,
      render: (j) => {
        const live = j.status === "PUBLISHED" && j.publishedAt;
        return (
          <div className="appsCell">
            <span className="appsCellDate">{formatDate(live ? j.publishedAt : j.closedAt && j.status === "CLOSED" ? j.closedAt : j.submittedAt)}</span>
            <span className="uiCellSecondary">{live ? tr("Published") : j.status === "CLOSED" && j.closedAt ? tr("Closed") : j.submittedAt ? tr("Submitted") : tr("Not submitted")}</span>
          </div>
        );
      },
    },
  ];

  return (
    <div className="appsPage">
      <PageHeader title={tr("Jobs")} subtitle={tr("Approve hospital jobs, then manage each job's candidates from its page.")} />

      <Card flush className="jobsCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel={tr("Job status")}
            active={currentStatus}
            onChange={(id) => go({ status: id as TabKey, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts ? t.count(counts) ?? 0 : null }))}
          />
          <div className="appsFilterRow">
            <form className="appsSearch" role="search" onSubmit={(e) => { e.preventDefault(); go({ search: searchInput.trim(), page: 1 }); }}>
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="search"
                className="appsSearchInput"
                placeholder={tr("Search job title or hospital")}
                aria-label={tr("Search jobs")}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </form>
          </div>
        </div>

        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption={tr("Jobs")}
            columns={columns}
            rows={jobs}
            loading={loading}
            getRowKey={(j) => j.id}
            rowLabel={(j) => `${j.title}, ${j.facility.name}`}
            onRowClick={(j) => navigate(`/jobs/${j.id}`)}
            empty={
              <div>
                <EmptyState title={currentSearch ? tr("No matching jobs") : tr("Nothing here")} text={currentSearch ? tr("Try a different search.") : EMPTY_TEXT[currentStatus]} />
                {currentSearch && <Button compact onClick={() => { setSearchInput(""); go({ search: "", page: 1 }); }}>{tr("Clear search")}</Button>}
              </div>
            }
          />
        )}

        <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} onPage={(p) => go({ page: p })} />
      </Card>
    </div>
  );
}
