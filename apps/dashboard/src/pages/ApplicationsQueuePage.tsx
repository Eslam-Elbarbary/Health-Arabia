import { useEffect, useState } from "react";
import type { AdminApplicationItem, CandidateStatus } from "../types";
import { forwardCandidates, getAdminApplications } from "../api";
import { useRouter } from "../router";
import { ActionBar, Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { formatDate } from "../lib/format";

type TabKey = "ALL" | CandidateStatus;
const DEFAULT_STATUS: TabKey = "PLATFORM_REVIEW";

const TABS: Array<{ id: TabKey; label: string }> = [
  { id: "PLATFORM_REVIEW", label: "To review" },
  { id: "FORWARDED", label: "With hospital" },
  { id: "SELECTED", label: "Selected" },
  { id: "HIRED", label: "Hired" },
  { id: "NOT_SELECTED", label: "Not selected" },
  { id: "WITHDRAWN", label: "Withdrawn" },
  { id: "ALL", label: "All" },
];

const EMPTY_TEXT: Record<TabKey, string> = {
  PLATFORM_REVIEW: "Nothing is waiting for review. New applications will appear here.",
  FORWARDED: "No applications are with a hospital right now.",
  SELECTED: "No hospital has selected a doctor yet.",
  HIRED: "No completed placements yet.",
  NOT_SELECTED: "No applications were turned down.",
  WITHDRAWN: "No doctor has withdrawn an application.",
  ALL: "No doctor has applied to a job yet.",
};

/** Where the application page's "Back" link returns to (keeps tab, search and page). */
export const APPLICATIONS_LIST_KEY = "ha.applications.listUrl";

export function ApplicationsQueuePage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const rawStatus = params.get("status") as TabKey | null;
  const currentStatus: TabKey = rawStatus && TABS.some((t) => t.id === rawStatus) ? rawStatus : DEFAULT_STATUS;
  const currentSearch = params.get("search") || "";
  const currentJobId = params.get("jobId") || "";
  const currentPage = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const isReview = currentStatus === "PLATFORM_REVIEW";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<AdminApplicationItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [searchInput, setSearchInput] = useState(currentSearch);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [forwarding, setForwarding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Remember the list URL so the application page can link straight back to this view.
  useEffect(() => {
    try { sessionStorage.setItem(APPLICATIONS_LIST_KEY, `/applications${search}`); } catch { /* storage unavailable */ }
  }, [search]);

  useEffect(() => setSearchInput(currentSearch), [currentSearch]);
  useEffect(() => setSelected([]), [currentStatus, currentSearch, currentJobId, currentPage]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    getAdminApplications({ status: currentStatus, search: currentSearch, jobId: currentJobId, page: currentPage, limit: 20 })
      .then((res) => {
        if (!mounted) return;
        setItems(res.items);
        setCounts(res.meta.counts);
        setMeta(res.meta);
      })
      .catch((err) => mounted && setError(err.message || "Could not load applications."))
      .finally(() => mounted && setLoading(false));
    return () => { mounted = false; };
  }, [currentStatus, currentSearch, currentJobId, currentPage, reloadKey]);

  const go = (next: { status?: TabKey; search?: string; page?: number; jobId?: string }) => {
    const q = new URLSearchParams();
    const s = next.status ?? currentStatus;
    const text = next.search ?? currentSearch;
    const job = next.jobId ?? currentJobId;
    if (s !== DEFAULT_STATUS) q.set("status", s);
    if (text) q.set("search", text);
    if (job) q.set("jobId", job);
    if (next.page && next.page > 1) q.set("page", String(next.page));
    const qs = q.toString();
    navigate(`/applications${qs ? `?${qs}` : ""}`);
  };

  const selectedRows = items.filter((a) => selected.includes(a.candidateId));
  const unpublished = selectedRows.filter((a) => a.job.status !== "PUBLISHED");

  const forwardSelected = async () => {
    setForwarding(true);
    setActionError(null);
    setNotice(null);
    try {
      const res = await forwardCandidates(selected);
      setNotice(`${res.forwarded} ${res.forwarded === 1 ? "application was" : "applications were"} sent to the hospital.`);
      setSelected([]);
      setReloadKey((k) => k + 1);
    } catch (e: any) {
      setActionError(e.message || "Could not forward the selected applications.");
    } finally {
      setForwarding(false);
    }
  };

  const columns: DataColumn<AdminApplicationItem>[] = [
    {
      key: "doctor",
      header: "Doctor",
      width: "26%",
      render: (a) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{a.doctor.fullName}</span>
          <span className="uiCellSecondary">{a.candidateCode}</span>
        </div>
      ),
    },
    {
      key: "job",
      header: "Job",
      width: "28%",
      render: (a) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{a.job.title}</span>
          <span className="uiCellSecondary">{a.job.ref}</span>
          <span className="uiCellSecondary appsJobHospital">{a.facility.name}</span>
        </div>
      ),
    },
    { key: "hospital", header: "Hospital", render: (a) => <span className="appsCellText">{a.facility.name}</span> },
    { key: "status", header: "Status", width: 140, render: (a) => <StatusPill value={a.status} kind="candidate" /> },
    { key: "submitted", header: "Submitted", width: 120, render: (a) => <span className="appsCellDate">{formatDate(a.submittedAt)}</span> },
  ];

  const hasFilters = !!currentSearch || !!currentJobId;
  const filteredJobTitle = currentJobId ? items[0]?.job.title : null;

  return (
    <div className="appsPage">
      <PageHeader
        title="Applications"
        subtitle="Review new applications, then follow each doctor through the hospital's decision and hiring."
      />

      {notice && (
        <div className="appsNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="appsLinkButton" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}
      {actionError && <ErrorState message={actionError} />}

      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel="Application status"
            active={currentStatus}
            onChange={(id) => go({ status: id as TabKey, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] ?? (loading ? null : 0) }))}
          />
          <div className="appsFilterRow">
            <form
              className="appsSearch"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                go({ search: searchInput.trim(), page: 1 });
              }}
            >
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="search"
                className="appsSearchInput"
                placeholder="Search doctor, candidate code, job or hospital"
                aria-label="Search applications"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </form>
            {currentJobId && (
              <span className="appsFilterChip">
                Job: {filteredJobTitle ?? "selected job"}
                <button type="button" aria-label="Show all jobs" onClick={() => go({ jobId: "", page: 1 })}>×</button>
              </span>
            )}
          </div>
        </div>

        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption="Applications"
            columns={columns}
            rows={items}
            loading={loading}
            getRowKey={(a) => a.candidateId}
            rowLabel={(a) => `${a.doctor.fullName}, ${a.job.title}`}
            // Rows whose application record is gone (older data) open the job instead.
            onRowClick={(a) => navigate(a.id ? `/applications/${a.id}` : `/jobs/${a.job.id}`)}
            selectable={isReview}
            selectedIds={selected}
            onSelect={setSelected}
            empty={
              <div>
                <EmptyState
                  title={hasFilters ? "No matching applications" : "Nothing here"}
                  text={hasFilters ? "Try a different search or clear the filters." : EMPTY_TEXT[currentStatus]}
                />
                {hasFilters && (
                  <Button compact onClick={() => { setSearchInput(""); go({ search: "", jobId: "", page: 1 }); }}>Clear filters</Button>
                )}
              </div>
            }
          />
        )}

        <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPage={(p) => go({ page: p })} />
      </Card>

      {isReview && (
        <ActionBar
          count={selected.length}
          label={`${selected.length} selected${unpublished.length ? ` · ${unpublished.length} on a job that is not published` : ""}`}
          onClear={() => setSelected([])}
        >
          <button type="button" className="appsBarPrimary" onClick={forwardSelected} disabled={forwarding || unpublished.length > 0} aria-busy={forwarding || undefined}>
            {forwarding ? "Forwarding..." : `Forward selected (${selected.length})`}
          </button>
        </ActionBar>
      )}
    </div>
  );
}
