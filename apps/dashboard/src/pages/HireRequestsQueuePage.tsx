import { useEffect, useState } from "react";
import type { AdminHireRequestsResponse } from "../types";
import { getAdminHireRequests } from "../api";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { ListSearch } from "../components/ListSearch";
import { formatDate, nextAction, type NextAction } from "../lib/format";

type Row = AdminHireRequestsResponse["hireRequests"][number];
type Meta = AdminHireRequestsResponse["meta"];

// Tabs combine the two existing URL filters: `attention` (what needs doing) and `status` (request status).
const TABS: Array<{ id: string; label: string; attention?: string; status?: string; count: (m: Meta) => number }> = [
  { id: "decision", label: "Needs your decision", attention: "decision", count: (m) => m.pendingReleaseCount },
  { id: "complete", label: "Ready to complete", attention: "complete", count: (m) => m.placementsReadyCount },
  { id: "consent", label: "Waiting for doctor", attention: "consent", count: (m) => m.pendingConsentCount },
  { id: "SUBMITTED", label: "Submitted", status: "SUBMITTED", count: (m) => m.counts.submitted },
  { id: "IN_COORDINATION", label: "In coordination", status: "IN_COORDINATION", count: (m) => m.counts.inCoordination },
  { id: "COMPLETED", label: "Completed", status: "COMPLETED", count: (m) => m.counts.completed },
  { id: "CANCELLED", label: "Cancelled", status: "CANCELLED", count: (m) => m.counts.cancelled },
  { id: "ALL", label: "All", count: (m) => m.counts.submitted + m.counts.inCoordination + m.counts.completed + m.counts.cancelled },
];

const RANK: Record<NextAction["kind"], number> = { decide: 0, complete: 1, wait: 2, none: 3, done: 4 };

/** The most urgent next step across the request's applicants. */
function topAction(hr: Row): NextAction | null {
  const acts = hr.items.map(nextAction).sort((a, b) => RANK[a.kind] - RANK[b.kind]);
  return acts[0] ?? null;
}

export function HireRequestsQueuePage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const status = params.get("status") || "ALL";
  const attention = params.get("attention") || "";
  const term = params.get("search") || "";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const active = attention || (TABS.some((t) => t.id === status) ? status : "ALL");

  const [data, setData] = useState<AdminHireRequestsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getAdminHireRequests({ status, attention, search: term, page, limit: 20 })
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message || "Could not load hire requests."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [status, attention, term, page, reloadKey]);

  const go = (next: { tab?: string; search?: string; page?: number }) => {
    const n = new URLSearchParams();
    const tab = TABS.find((t) => t.id === (next.tab ?? active));
    const t = next.search ?? term;
    if (tab?.status) n.set("status", tab.status);
    if (tab?.attention) n.set("attention", tab.attention);
    if (t) n.set("search", t);
    if (next.page && next.page > 1) n.set("page", String(next.page));
    const str = n.toString();
    navigate(`/hire-requests${str ? `?${str}` : ""}`);
  };

  const columns: DataColumn<Row>[] = [
    {
      key: "job", header: "Job", width: "26%",
      render: (hr) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{hr.job.title}</span>
          <span className="uiCellSecondary">{hr.job.ref}</span>
        </div>
      ),
    },
    {
      key: "hospital", header: "Hospital",
      render: (hr) => (
        <div className="appsCell">
          <span className="appsCellText">{hr.facility.name}</span>
          {hr.facility.location && <span className="uiCellSecondary">{hr.facility.location}</span>}
        </div>
      ),
    },
    {
      key: "applicants", header: "Doctors", width: 160,
      render: (hr) => (
        <div className="appsCell">
          <span className="appsCellText">{hr.items.length} {hr.items.length === 1 ? "doctor" : "doctors"}</span>
          <span className="uiCellSecondary">{hr.items.map((it) => it.candidateCode).slice(0, 3).join(", ")}{hr.items.length > 3 ? "…" : ""}</span>
        </div>
      ),
    },
    {
      key: "next", header: "Next step", width: "24%",
      render: (hr) => {
        const a = topAction(hr);
        if (!a) return <span className="uiMuted">—</span>;
        return <span className={a.kind === "decide" || a.kind === "complete" ? "p4aNextNeeds" : "appsCellText"}>{a.text}</span>;
      },
    },
    { key: "status", header: "Status", width: 150, render: (hr) => <StatusPill value={hr.status} kind="hireRequest" /> },
    { key: "submitted", header: "Submitted", width: 120, render: (hr) => <span className="appsCellDate">{formatDate(hr.submittedAt)}</span> },
  ];

  return (
    <div className="appsPage">
      <PageHeader title="Hire requests" subtitle="Requests from hospitals to hire doctors who applied through the platform. Open a request to see its doctors, who needs to act next, and the history." />
      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel="Hire request filter"
            active={active}
            onChange={(id) => go({ tab: id, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: data ? t.count(data.meta) : null }))}
          />
          <div className="appsFilterRow">
            <ListSearch value={term} label="Search hire requests" placeholder="Search hospital, job or candidate code" onSearch={(v) => go({ search: v, page: 1 })} />
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption="Hire requests"
            columns={columns}
            rows={data?.hireRequests ?? []}
            loading={loading}
            getRowKey={(hr) => hr.id}
            rowLabel={(hr) => `${hr.job.title}, ${hr.facility.name}`}
            onRowClick={(hr) => navigate(`/hire-requests/${hr.id}`)}
            empty={
              <div>
                <EmptyState title={term ? "No matching hire requests" : "Nothing here"} text={term ? "Try a different search." : "No hire requests match this filter."} />
                {term && <Button compact onClick={() => go({ search: "", page: 1 })}>Clear search</Button>}
              </div>
            }
          />
        )}
        {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go({ page: p })} />}
      </Card>
    </div>
  );
}
