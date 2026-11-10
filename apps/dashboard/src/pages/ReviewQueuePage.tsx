import { tr } from "../i18n";
import { useEffect, useMemo, useState } from "react";
import type { ReviewQueueAccount, ReviewQueueMeta } from "../types";
import { HEALTHCARE_TYPES } from "../types";
import { getReviewAccounts } from "../api";
import { useRouter } from "../router";
import { Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { ListSearch, codeText } from "../components/ListSearch";
import { formatDate } from "../lib/format";

type Status = "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "SUSPENDED" | "DRAFT" | "ALL";
const DEFAULT_STATUS: Status = "PENDING_REVIEW";
const TABS: Array<{ id: Status; label: string }> = [
  { id: "PENDING_REVIEW", label: tr("To review") },
  { id: "APPROVED", label: tr("Approved") },
  { id: "REJECTED", label: tr("Rejected") },
  { id: "SUSPENDED", label: tr("Suspended") },
  { id: "DRAFT", label: tr("Draft") },
  { id: "ALL", label: tr("All") },
];
const PAGE_SIZE = 20;

// "healthcare": healthcare professional registrations only (role DOCTOR); "hospitals": hospital/clinic registrations only.
export function ReviewQueuePage({ scope = "hospitals" }: { scope?: "healthcare" | "hospitals" }) {
  const { search: qs, navigate } = useRouter();
  const healthcare = scope === "healthcare";
  const basePath = healthcare ? "/healthcare-registrations" : "/accounts";
  const role: "DOCTOR" | "FACILITY" = healthcare ? "DOCTOR" : "FACILITY";

  const params = useMemo(() => new URLSearchParams(qs), [qs]);
  const rawStatus = params.get("status") as Status | null;
  const status: Status = rawStatus && TABS.some((t) => t.id === rawStatus) ? rawStatus : DEFAULT_STATUS;
  const healthcareType = params.get("healthcareType") || "all";
  const search = params.get("q") || "";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);

  // Old links to the combined doctor queue (/accounts?role=DOCTOR) now open the healthcare registrations queue
  useEffect(() => {
    if (scope === "hospitals" && params.get("role") === "DOCTOR") {
      const next = new URLSearchParams(params);
      next.delete("role");
      const q = next.toString();
      navigate(q ? `/healthcare-registrations?${q}` : "/healthcare-registrations", { replace: true });
    }
  }, [scope, params, navigate]);

  const [accounts, setAccounts] = useState<ReviewQueueAccount[]>([]);
  const [meta, setMeta] = useState<Pick<ReviewQueueMeta, "page" | "total" | "totalPages">>({ page: 1, total: 0, totalPages: 1 });
  const [counts, setCounts] = useState<Partial<Record<Status, number>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const filters = { role, search: search || undefined, healthcareType: healthcare ? healthcareType : undefined };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getReviewAccounts({ ...filters, status, page, limit: PAGE_SIZE })
      .then((res) => { if (alive) { setAccounts(res.data); setMeta(res.meta); } })
      .catch((err) => alive && setError(err.message || tr("Could not load registrations.")))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, status, search, healthcareType, page, reloadKey]);

  // Tab counts: one small request per status (the API only returns totals for the selected status).
  useEffect(() => {
    let alive = true;
    Promise.all(TABS.map((t) => getReviewAccounts({ ...filters, status: t.id, page: 1, limit: 1 }).then((r) => [t.id, r.meta.total] as const).catch(() => [t.id, undefined] as const)))
      .then((pairs) => { if (alive) setCounts(Object.fromEntries(pairs.filter(([, n]) => n !== undefined))); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, search, healthcareType, reloadKey]);

  const go = (next: { status?: Status; healthcareType?: string; search?: string; page?: number }) => {
    const q = new URLSearchParams();
    const s = next.status ?? status;
    const t = next.healthcareType ?? healthcareType;
    const text = next.search ?? search;
    if (s !== DEFAULT_STATUS) q.set("status", s);
    if (healthcare && t !== "all") q.set("healthcareType", t);
    if (text) q.set("q", text);
    if (next.page && next.page > 1) q.set("page", String(next.page));
    const str = q.toString();
    navigate(str ? `${basePath}?${str}` : basePath);
  };

  const columns = ([
    {
      key: "name",
      header: healthcare ? tr("Professional") : tr("Hospital / clinic"),
      width: "28%",
      render: (a) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{a.applicantName}</span>
          <span className="uiCellSecondary">
            {healthcare
              ? [a.summary.jobTitle, a.summary.specialty].filter(Boolean).join(" · ") || "—"
              : [codeText(a.summary.type), a.summary.officerName].filter(Boolean).join(" · ") || "—"}
          </span>
        </div>
      ),
    },
    healthcare
      ? { key: "type", header: tr("Healthcare type"), render: (a) => <span className="appsCellText">{a.summary.healthcareType ?? tr("Not set")}</span> }
      : null,
    {
      key: "contact",
      header: tr("Contact"),
      render: (a) => (
        <div className="appsCell">
          <span className="appsCellText cellTrunc" title={a.email || undefined}>{a.email || "—"}</span>
          {a.mobileE164 && <span className="uiCellSecondary">{a.mobileE164}</span>}
        </div>
      ),
    },
    { key: "location", header: tr("Location"), render: (a) => <span className="appsCellText">{a.location || "—"}</span> },
    { key: "submitted", header: tr("Submitted"), width: 130, render: (a) => <span className="appsCellDate">{formatDate(a.submittedForReviewAt || a.createdAt)}</span> },
    // DataFlow helps while reviewing; the All view keeps the account status instead
    healthcare && status !== "ALL"
      ? { key: "dataflow", header: tr("DataFlow"), width: 140, render: (a) => (a.summary.dataflowStatus ? <StatusPill value={a.summary.dataflowStatus} kind="dataflow" /> : <span className="uiMuted">—</span>) }
      : null,
    { key: "status", header: tr("Status"), width: 150, render: (a) => <StatusPill value={a.status} kind="account" /> },
  ] as Array<DataColumn<ReviewQueueAccount> | null>).filter(Boolean) as DataColumn<ReviewQueueAccount>[];

  const hasFilters = !!search || (healthcare && healthcareType !== "all");

  return (
    <div className="appsPage">
      <PageHeader
        title={healthcare ? (status === "ALL" ? tr("All healthcare professionals") : tr("Healthcare registrations")) : tr("Facility registrations")}
        subtitle={healthcare
          ? status === "ALL"
            ? tr("Every registered professional and the status of their account. Approved professionals also appear in the Talent pool.")
            : tr("Review submitted professional profiles and their private documents, then approve or reject each registration.")
          : tr("Review submitted hospital and clinic registrations, then approve or reject each one.")}
      />

      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel={tr("Registration status")}
            active={status}
            onChange={(id) => go({ status: id as Status, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts[t.id] ?? null }))}
          />
          <div className="appsFilterRow">
            <ListSearch
              value={search}
              label={tr("Search registrations")}
              placeholder={healthcare ? tr("Search name, email or phone") : tr("Search hospital, officer, email or phone")}
              onSearch={(v) => go({ search: v, page: 1 })}
            />
            {healthcare && (
              <select className="p4aSelect" aria-label={tr("Healthcare type")} value={healthcareType} onChange={(e) => go({ healthcareType: e.target.value, page: 1 })}>
                <option value="all">{tr("All healthcare types")}</option>
                {HEALTHCARE_TYPES.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}
              </select>
            )}
          </div>
        </div>

        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption={healthcare ? tr("Healthcare registrations") : tr("Facility registrations")}
            columns={columns}
            rows={accounts}
            loading={loading}
            getRowKey={(a) => a.id}
            rowLabel={(a) => a.applicantName}
            onRowClick={(a) => navigate(`${basePath}/${a.id}`)}
            empty={
              <div>
                <EmptyState
                  title={hasFilters ? tr("No matching registrations") : tr("Nothing here")}
                  text={hasFilters ? tr("Try a different search or clear the filters.") : status === "PENDING_REVIEW" ? tr("Nothing is waiting for review.") : tr("No registrations with this status.")}
                />
                {hasFilters && <Button compact onClick={() => go({ search: "", healthcareType: "all", page: 1 })}>{tr("Clear filters")}</Button>}
              </div>
            }
          />
        )}
        <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPage={(p) => go({ page: p })} />
      </Card>
    </div>
  );
}
