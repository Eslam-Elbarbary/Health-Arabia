import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { DoctorChangeQueueItem, ProfileChangeRequestStatus } from "../types";
import { getDoctorChangeRequests } from "../api";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { ListSearch } from "../components/ListSearch";
import { formatDate } from "../lib/format";

type TabKey = "ALL" | ProfileChangeRequestStatus;
const DEFAULT_STATUS: TabKey = "PENDING";
const TABS: Array<{ id: TabKey; label: string }> = [
  { id: "PENDING", label: tr("To review") },
  { id: "APPROVED", label: tr("Approved") },
  { id: "REJECTED", label: tr("Rejected") },
  { id: "CANCELLED", label: tr("Cancelled") },
  { id: "ALL", label: tr("All") },
];

export function DoctorChangeQueuePage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const raw = params.get("status") as TabKey | null;
  const status: TabKey = raw && TABS.some((t) => t.id === raw) ? raw : DEFAULT_STATUS;
  const q = params.get("search") || "";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<DoctorChangeQueueItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pg, setPg] = useState({ page: 1, total: 0, totalPages: 1 });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getDoctorChangeRequests({ status, search: q, page, limit: 20 })
      .then((res) => { if (alive) { setItems(res.requests); setCounts(res.counts); setPg(res.pagination); } })
      .catch((err) => alive && setError(err.message || tr("Could not load change requests.")))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [status, q, page, reloadKey]);

  const go = (next: { status?: TabKey; search?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = next.status ?? status;
    const text = next.search ?? q;
    if (s !== DEFAULT_STATUS) p.set("status", s);
    if (text) p.set("search", text);
    if (next.page && next.page > 1) p.set("page", String(next.page));
    const str = p.toString();
    navigate(`/doctor-changes${str ? `?${str}` : ""}`);
  };

  const columns: DataColumn<DoctorChangeQueueItem>[] = [
    {
      key: "doctor", header: tr("Doctor"), width: "28%",
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.doctorName}</span>
          <span className="uiCellSecondary">{r.jobTitle || "—"}</span>
        </div>
      ),
    },
    {
      key: "contact", header: tr("Contact"),
      render: (r) => (
        <div className="appsCell">
          <span className="appsCellText">{r.email || "—"}</span>
          {r.mobileE164 && <span className="uiCellSecondary">{r.mobileE164}</span>}
        </div>
      ),
    },
    { key: "changes", header: tr("Changes"), width: 140, render: (r) => <span className="appsCellText">{r.changedFieldCount} {r.changedFieldCount === 1 ? "field" : "fields"}</span> },
    { key: "submitted", header: tr("Submitted"), width: 130, render: (r) => <span className="appsCellDate">{formatDate(r.createdAt)}</span> },
    { key: "status", header: tr("Status"), width: 170, render: (r) => <StatusPill value={r.status} kind="profileChange" /> },
  ];

  return (
    <div className="appsPage">
      <PageHeader title={tr("Doctor profile changes")} subtitle={tr("Review profile updates, qualifications, licenses, experience and documents sent by registered doctors.")} />
      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel={tr("Request status")}
            active={status}
            onChange={(id) => go({ status: id as TabKey, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] ?? (loading ? null : 0) }))}
          />
          <div className="appsFilterRow">
            <ListSearch value={q} label={tr("Search change requests")} placeholder={tr("Search doctor name, email or phone")} onSearch={(v) => go({ search: v, page: 1 })} />
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption={tr("Doctor profile change requests")}
            columns={columns}
            rows={items}
            loading={loading}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.doctorName}
            onRowClick={(r) => navigate(`/doctor-changes/${r.id}`)}
            empty={
              <div>
                <EmptyState title={q ? tr("No matching requests") : tr("Nothing here")} text={q ? tr("Try a different search.") : status === "PENDING" ? tr("No doctor profile changes are waiting for review.") : tr("No requests with this status.")} />
                {q && <Button compact onClick={() => go({ search: "", page: 1 })}>{tr("Clear search")}</Button>}
              </div>
            }
          />
        )}
        <Pagination page={pg.page} totalPages={pg.totalPages} total={pg.total} onPage={(p) => go({ page: p })} />
      </Card>
    </div>
  );
}
