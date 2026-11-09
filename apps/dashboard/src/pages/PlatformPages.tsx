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
// Public Hospitals directory listing controls
// ---------------------------------------------------------------------------
type DirFilter = "ALL" | "LISTED" | "APPROVED_UNLISTED" | "NOT_APPROVED";
const DIR_TABS: Array<{ id: DirFilter; label: string }> = [
  { id: "ALL", label: "All facilities" },
  { id: "LISTED", label: "Listed" },
  { id: "APPROVED_UNLISTED", label: "Approved, not listed" },
  { id: "NOT_APPROVED", label: "Not approved" },
];

export function DirectoryPage({ onActionComplete }: { onActionComplete?: (m: string) => void }) {
  const { navigate, search } = useRouter();
  const raw = new URLSearchParams(search).get("filter") as DirFilter | null;
  const filter: DirFilter = raw && DIR_TABS.some((t) => t.id === raw) ? raw : "ALL";
  const [rows, setRows] = useState<FacilityListingRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => getFacilityListings(filter).then(setRows).catch((e) => setError(e.message));
  useEffect(() => {
    setRows(null);
    setError(null);
    load();
  }, [filter]);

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
      header: "Facility",
      width: "30%",
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.name}</span>
          <span className="uiCellSecondary">{r.location ?? "No location"} · {r.jobsCount} {r.jobsCount === 1 ? "job" : "jobs"}</span>
        </div>
      ),
    },
    { key: "account", header: "Account", width: 160, render: (r) => <StatusPill value={r.accountStatus} kind="account" /> },
    {
      key: "directory",
      header: "Directory",
      width: 160,
      render: (r) => <StatusPill label={r.isPubliclyVisible ? "Visible publicly" : "Hidden"} tone={r.isPubliclyVisible ? "success" : "neutral"} />,
    },
    {
      key: "enabled",
      header: "Last enabled",
      render: (r) =>
        r.enabledAt ? (
          <div className="appsCell">
            <span className="appsCellDate">{fmt(r.enabledAt)}</span>
            {r.enabledBy && <span className="uiCellSecondary">{r.enabledBy}</span>}
          </div>
        ) : (
          <span className="uiCellSecondary">Never enabled</span>
        ),
    },
    {
      key: "action",
      header: <span className="uiVisuallyHidden">Directory action</span>,
      width: 200,
      align: "right",
      render: (r) => (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {r.isListedPublicly ? (
            <Button compact loading={busy === r.id} onClick={() => toggle(r, false)}>Remove from directory</Button>
          ) : r.accountStatus === "APPROVED" ? (
            <Button compact loading={busy === r.id} onClick={() => toggle(r, true)}>List in directory</Button>
          ) : (
            <span className="uiCellSecondary">Review the account first</span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        title="Hospitals directory"
        subtitle="Only approved facilities that an administrator has explicitly listed appear on the public Hospitals page. Job listings stay anonymous either way. Click a row to open the account."
      />
      {error && rows && <div className="appInlineError" role="alert">{error}</div>}
      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel="Directory filter" active={filter} onChange={(id) => navigate(`/directory${id === "ALL" ? "" : `?filter=${id}`}`)} items={DIR_TABS.map((t) => ({ id: t.id, label: t.label }))} />
        </div>
        {error && !rows ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => { setError(null); load(); }} /></div>
        ) : (
          <DataTable
            caption="Facilities"
            columns={columns}
            rows={rows ?? []}
            loading={!rows}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.name}
            onRowClick={(r) => navigate(`/accounts/${r.accountId}`)}
            empty={<EmptyState title="No facilities" text="No facilities match this filter." />}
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
    { key: "when", header: "When", width: 190, render: (l) => <span className="appsCellDate">{fmt(l.createdAt)}</span> },
    { key: "action", header: "Action", width: "24%", render: (l) => <span className="uiCellPrimary">{humanizeCode(l.action)}</span> },
    {
      key: "by",
      header: "By",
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
      header: "Record",
      width: "16%",
      render: (l) => (
        <div className="appsCell">
          <span className="appsCellText">{humanizeCode(l.entityType)}</span>
          <span className="uiCellSecondary">{l.entityId === "batch" ? "Several records" : `Ref. ${l.entityId.slice(0, 8)}`}</span>
        </div>
      ),
    },
    {
      key: "meta",
      header: "Details",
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
        title="Activity history"
        subtitle="Append-only record of administrator decisions, status changes, listing changes and reads of doctor identity data. Entries hold record references, never the sensitive values."
      />
      <Card flush className="appsCard">
        <div className="appsToolbar p4bToolbarPlain">
          <div className="appsFilterRow">
            <label className="p4bFilterLabel" htmlFor="auditActionFilter">Action</label>
            <select id="auditActionFilter" className="p4bSelect p4bSelectWide" value={action} onChange={(e) => go(e.target.value)}>
              <option value="">All actions</option>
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
            caption="Activity history"
            columns={columns}
            rows={data?.items ?? []}
            loading={!data}
            getRowKey={(l) => l.id}
            empty={<EmptyState title="No activity yet" text="Nothing has been recorded for this filter." />}
          />
        )}
        {data && data.meta.totalPages > 1 && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go(action, p)} />}
      </Card>
    </div>
  );
}
