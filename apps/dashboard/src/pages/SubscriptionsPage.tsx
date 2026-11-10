import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "../router";
import { getSubscriptions } from "../api";
import type { SubscriptionRow, SubscriptionStatus, SubscriptionsResponse } from "../types";
import { Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, StatusPill, Tabs, type DataColumn } from "../components/ui";
import { ListSearch } from "../components/ListSearch";
import { formatDate } from "../lib/format";
import { priceText } from "./PlansPage";

const TABS: Array<{ id: SubscriptionStatus | "ALL"; label: string }> = [
  { id: "PENDING_ACTIVATION", label: tr("To activate") },
  { id: "ACTIVE", label: tr("Active") },
  { id: "EXPIRED", label: tr("Expired") },
  { id: "CANCELLED", label: tr("Cancelled") },
  { id: "REJECTED", label: tr("Declined") },
  { id: "ALL", label: tr("All") },
];

/** Plan requests. A row opens the hospital's registration page, whose Plan card holds Activate / Decline / Cancel. */
export function SubscriptionsPage(_props: { onActionComplete?: (message: string) => void }) {
  const { navigate, search } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const raw = params.get("status") || "PENDING_ACTIVATION";
  const status = TABS.some((t) => t.id === raw) ? raw : "PENDING_ACTIVATION";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const q = params.get("q") ?? "";
  const [data, setData] = useState<SubscriptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v && !(k === "status" && v === "PENDING_ACTIVATION") && !(k === "page" && v === "1")) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    navigate(qs ? `/subscriptions?${qs}` : "/subscriptions");
  };

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getSubscriptions({ status, q: q || undefined, page })
      .then((r) => setData({ data: r.data, meta: r.meta }))
      .catch((e) => setError(e.message || tr("Could not load the plan requests.")))
      .finally(() => setLoading(false));
  }, [status, q, page]);
  useEffect(() => {
    load();
  }, [load]);

  const counts = data?.meta.counts;
  const allCount = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;

  const columns: DataColumn<SubscriptionRow>[] = [
    { key: "hospital", header: tr("Hospital"), width: "26%", render: (r) => <span className="uiCellPrimary">{r.facility.name}</span> },
    {
      key: "plan", header: tr("Plan"),
      render: (r) => (
        <div className="appsCell">
          <span className="appsCellText">{r.plan.name}</span>
          <span className="uiCellSecondary">{r.plan.maxActiveJobs === null ? tr("Unlimited jobs") : tr("{n} open jobs", { n: r.plan.maxActiveJobs })}</span>
        </div>
      ),
    },
    { key: "price", header: tr("Price"), render: (r) => <span className="appsCellText">{priceText(r.price.amount, r.price.currency, r.price.period)}</span> },
    {
      key: "requested", header: tr("Requested"), width: 140,
      render: (r) => (
        <div className="appsCell">
          <span className="appsCellDate">{formatDate(r.requestedAt)}</span>
          {r.endsAt && <span className="uiCellSecondary">{tr("Ends")} {formatDate(r.endsAt)}</span>}
        </div>
      ),
    },
    { key: "ref", header: tr("Payment ref."), render: (r) => <span className="appsCellText">{r.paymentReference || "—"}</span> },
    {
      key: "status", header: tr("Status"), width: 150,
      render: (r) => (
        <div className="appsCell">
          <StatusPill value={r.status} kind="subscription" />
          {r.note && <span className="uiCellSecondary plNote" title={r.note}>{r.note}</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="appsPage">
      <PageHeader title={tr("Plan requests")} subtitle={tr("Hospitals ask for a plan when they register or change plan. Confirm payment, then activate it on the hospital's page so it can post jobs. A free plan is active at once and needs no action.")} />
      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel={tr("Plan request status")}
            active={status}
            onChange={(id) => go({ status: id, page: "1" })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: counts ? (t.id === "ALL" ? allCount : counts[t.id as SubscriptionStatus] ?? 0) : null }))}
          />
          <div className="appsFilterRow">
            <ListSearch value={q} label={tr("Search by hospital name")} placeholder={tr("Search by hospital name")} onSearch={(v) => go({ q: v, page: "1" })} />
            <span className="appHint">{tr("Open a request to activate, decline or cancel it on the hospital&apos;s page.")}</span>
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption={tr("Plan requests")}
            columns={columns}
            rows={data?.data ?? []}
            loading={loading && !data}
            getRowKey={(r) => r.id}
            rowLabel={(r) => `${r.facility.name}, ${r.plan.name}`}
            onRowClick={(r) => navigate(`/accounts/${r.facility.accountId}`)}
            empty={
              <EmptyState
                title={status === "PENDING_ACTIVATION" && !q ? tr("No requests waiting") : tr("Nothing here")}
                text={status === "PENDING_ACTIVATION" && !q ? tr("When a hospital asks for a paid plan it will appear here.") : tr("Try another status or clear the search.")}
              />
            }
          />
        )}
        {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go({ page: String(p) })} />}
      </Card>
    </div>
  );
}
