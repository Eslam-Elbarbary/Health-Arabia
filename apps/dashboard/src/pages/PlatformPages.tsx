import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { AuditLogsResponse, FacilityListingRow } from "../types";
import { getAuditLogs, getFacilityListings, setFacilityPublicListing } from "../api";
import { useRouter } from "../router";
import { humanize as humanizeCode } from "../status";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";

const fmt = (d: string) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const ENUM_RE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;
/** Human text for one audit metadata value: codes are humanized, id arrays are counted. */
const metaValue = (v: unknown): string => {
  if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? "record" : "records"}`;
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return ENUM_RE.test(s) ? humanizeCode(s) : s;
};

// ---------------------------------------------------------------------------
// Healthcare facilities: every hospital, clinic and other facility, and whether it shows on the public website
// ---------------------------------------------------------------------------
type DirFilter = "ALL" | "LISTED" | "APPROVED_UNLISTED" | "NOT_APPROVED";
const DIR_TABS: Array<{ id: DirFilter; label: string }> = [
  { id: "ALL", label: tr("All") },
  { id: "LISTED", label: tr("Shown on website") },
  { id: "APPROVED_UNLISTED", label: tr("Approved, hidden") },
  { id: "NOT_APPROVED", label: tr("Not approved yet") },
];
const FACILITY_TYPES: Array<{ id: string; label: string }> = [
  { id: "GOVERNMENT", label: tr("Government") },
  { id: "MILITARY", label: tr("Military") },
  { id: "UNIVERSITY", label: tr("University") },
  { id: "PRIVATE", label: tr("Private") },
  { id: "CLINIC", label: tr("Clinic") },
  { id: "OTHER", label: tr("Other") },
];
const typeLabel = (t: string | null) => FACILITY_TYPES.find((x) => x.id === t)?.label ?? "Not set";

export function DirectoryPage({ onActionComplete }: { onActionComplete?: (m: string) => void }) {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const raw = params.get("filter") as DirFilter | null;
  const filter: DirFilter = raw && DIR_TABS.some((t) => t.id === raw) ? raw : "ALL";
  const q = params.get("q") ?? "";
  const type = params.get("type") ?? "";
  const [searchInput, setSearchInput] = useState(q);
  const [rows, setRows] = useState<FacilityListingRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const go = (next: { filter?: DirFilter; q?: string; type?: string }) => {
    const n = new URLSearchParams();
    const f = next.filter ?? filter;
    const nq = next.q ?? q;
    const nt = next.type ?? type;
    if (f !== "ALL") n.set("filter", f);
    if (nq) n.set("q", nq);
    if (nt) n.set("type", nt);
    navigate(`/directory${n.toString() ? `?${n}` : ""}`);
  };

  const load = () => getFacilityListings(filter, q, type).then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    setRows(null);
    setError(null);
    load();
  }, [filter, q, type]);

  const toggle = async (r: FacilityListingRow, enabled: boolean) => {
    setBusy(r.id);
    setError(null);
    try {
      const res = await setFacilityPublicListing(r.accountId, enabled);
      onActionComplete?.(res.message);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const columns: DataColumn<FacilityListingRow>[] = [
    {
      key: "facility",
      header: tr("Facility"),
      width: "30%",
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.name}</span>
          <span className="uiCellSecondary">{r.location ?? tr("No location")} · {r.jobsCount} {r.jobsCount === 1 ? "job" : "jobs"}</span>
        </div>
      ),
    },
    { key: "type", header: tr("Type"), width: 120, render: (r) => <span className="appsCellText">{typeLabel(r.type)}</span> },
    { key: "plan", header: tr("Plan"), width: 140, render: (r) => (r.plan ? <span className="appsCellText">{r.plan}</span> : <span className="uiCellSecondary">{tr("No active plan")}</span>) },
    { key: "account", header: tr("Account"), width: 140, render: (r) => <StatusPill value={r.accountStatus} kind="account" /> },
    {
      key: "website",
      header: tr("On website"),
      width: 120,
      render: (r) => (
        <div className="appsCell">
          <StatusPill label={r.isPubliclyVisible ? tr("Shown") : tr("Hidden")} tone={r.isPubliclyVisible ? "success" : "neutral"} />
        </div>
      ),
    },
    {
      key: "action",
      header: <span className="uiVisuallyHidden">{tr("Website action")}</span>,
      width: 190,
      align: "right",
      render: (r) => (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {r.isListedPublicly ? (
            <Button compact loading={busy === r.id} onClick={() => toggle(r, false)}>{tr("Hide from website")}</Button>
          ) : r.accountStatus === "APPROVED" ? (
            <Button compact variant="primary" loading={busy === r.id} onClick={() => toggle(r, true)}>{tr("Show on website")}</Button>
          ) : (
            <span className="uiCellSecondary">{tr("Approve the account first")}</span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title={tr("Healthcare facilities")}
        subtitle={tr("Every hospital, clinic and other facility on the platform. Choose which approved facilities show on the public website; job listings stay anonymous either way. Click a row to open the facility.")}
      />
      {error && rows && <div className="appInlineError" role="alert">{error}</div>}
      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel={tr("Facility filter")} active={filter} onChange={(id) => go({ filter: id as DirFilter })} items={DIR_TABS.map((t) => ({ id: t.id, label: t.label }))} />
          <div className="appsFilterRow">
            <form
              className="appsSearch"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                go({ q: searchInput.trim() });
              }}
            >
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input type="search" className="appsSearchInput" placeholder={tr("Search facility name")} aria-label={tr("Search facilities")} value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
            </form>
            <select className="filterSelect" aria-label={tr("Facility type")} value={type} onChange={(e) => go({ type: e.target.value })}>
              <option value="">{tr("All types")}</option>
              {FACILITY_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>
        </div>
        {error && !rows ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => { setError(null); load(); }} /></div>
        ) : (
          <DataTable
            caption={tr("Healthcare facilities")}
            columns={columns}
            rows={rows ?? []}
            loading={!rows}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.name}
            onRowClick={(r) => navigate(`/accounts/${r.accountId}`)}
            empty={<EmptyState title={tr("No facilities")} text={q || type ? tr("No facilities match this search.") : tr("No facilities match this filter.")} />}
          />
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit history (append-only)
// ---------------------------------------------------------------------------
type AuditItem = AuditLogsResponse["items"][number];

export function AuditPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const action = params.get("action") || "";
  const page = parseInt(params.get("page") || "1", 10);
  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    setData(null);
    setError(null);
    getAuditLogs({ action, page }).then(setData).catch((e) => setError(e.message));
  }, [search, reloadKey]);
  const go = (a: string, p = 1) => {
    const n = new URLSearchParams();
    if (a) n.set("action", a);
    if (p > 1) n.set("page", String(p));
    navigate(`/audit${n.toString() ? `?${n}` : ""}`);
  };

  const columns: DataColumn<AuditItem>[] = [
    { key: "when", header: tr("When"), width: 190, render: (l) => <span className="appsCellDate">{fmt(l.createdAt)}</span> },
    { key: "action", header: tr("Action"), width: "24%", render: (l) => <span className="uiCellPrimary">{humanizeCode(l.action)}</span> },
    {
      key: "by",
      header: tr("By"),
      width: "16%",
      render: (l) => (
        <div className="appsCell">
          <span className="appsCellText">{l.actor}</span>
          {l.actorRole && <span className="uiCellSecondary">{humanizeCode(l.actorRole)}</span>}
        </div>
      ),
    },
    {
      key: "record",
      header: tr("Record"),
      width: "16%",
      render: (l) => (
        <div className="appsCell">
          <span className="appsCellText">{humanizeCode(l.entityType)}</span>
          <span className="uiCellSecondary">{l.entityId === "batch" ? tr("Several records") : `Ref. ${l.entityId.slice(0, 8)}`}</span>
        </div>
      ),
    },
    {
      key: "meta",
      header: tr("Details"),
      render: (l) => {
        const entries = Object.entries(l.metadata);
        if (!entries.length) return <span className="uiCellSecondary">—</span>;
        return (
          <dl className="p4bMeta">
            {entries.map(([k, v]) => (
              <div key={k} className="p4bMetaItem">
                <dt>{humanizeCode(k)}</dt>
                <dd>{metaValue(v)}</dd>
              </div>
            ))}
          </dl>
        );
      },
    },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title={tr("Activity history")}
        subtitle={tr("Append-only record of administrator decisions, status changes, listing changes and reads of doctor identity data. Entries hold record references, never the sensitive values.")}
      />
      <Card flush className="appsCard">
        <div className="appsToolbar p4bToolbarPlain">
          <div className="appsFilterRow">
            <label className="p4bFilterLabel" htmlFor="auditActionFilter">{tr("Action")}</label>
            <select id="auditActionFilter" className="p4bSelect p4bSelectWide" value={action} onChange={(e) => go(e.target.value)}>
              <option value="">{tr("All actions")}</option>
              {data?.filters.actions.map((a) => (
                <option key={a.value} value={a.value}>
                  {humanizeCode(a.value)} ({a.count})
                </option>
              ))}
            </select>
            {data && <span className="p4bHint">{data.meta.total.toLocaleString()} {data.meta.total === 1 ? "entry" : "entries"}</span>}
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption={tr("Activity history")}
            columns={columns}
            rows={data?.items ?? []}
            loading={!data}
            getRowKey={(l) => l.id}
            empty={<EmptyState title={tr("No activity yet")} text={tr("Nothing has been recorded for this filter.")} />}
          />
        )}
        {data && data.meta.totalPages > 1 && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go(action, p)} />}
      </Card>
    </div>
  );
}
