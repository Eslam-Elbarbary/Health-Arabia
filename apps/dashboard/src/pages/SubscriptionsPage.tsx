import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "../router";
import { cancelSubscription, getSubscriptions, rejectSubscription } from "../api";
import type { SubscriptionRow, SubscriptionStatus, SubscriptionsResponse } from "../types";
import { ActivateDialog, ReasonDialog } from "../components/PlanDialogs";
import { priceText } from "./PlansPage";

const TABS: Array<[string, string]> = [
  ["PENDING_ACTIVATION", "Pending"],
  ["ACTIVE", "Active"],
  ["EXPIRED", "Expired"],
  ["CANCELLED", "Cancelled"],
  ["REJECTED", "Declined"],
  ["ALL", "All"],
];
const STATUS_LABEL: Record<SubscriptionStatus, string> = { PENDING_ACTIVATION: "Pending", ACTIVE: "Active", EXPIRED: "Expired", CANCELLED: "Cancelled", REJECTED: "Declined" };
const STATUS_CLASS: Record<SubscriptionStatus, string> = { PENDING_ACTIVATION: "statusPill-pending", ACTIVE: "statusPill-approved", EXPIRED: "statusPill-draft", CANCELLED: "statusPill-draft", REJECTED: "statusPill-rejected" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");

type Dialog = { kind: "activate" | "reject" | "cancel"; row: SubscriptionRow };

export function SubscriptionsPage({ onActionComplete }: { onActionComplete?: (message: string) => void }) {
  const { navigate, search } = useRouter();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const status = params.get("status") || "PENDING_ACTIVATION";
  const page = parseInt(params.get("page") || "1", 10) || 1;
  const [q, setQ] = useState(params.get("q") ?? "");
  const [data, setData] = useState<SubscriptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v && !(k === "status" && v === "PENDING_ACTIVATION") && !(k === "page" && v === "1")) next.set(k, v);
      else next.delete(k);
    }
    const qs = next.toString();
    navigate(qs ? `/subscriptions?${qs}` : "/subscriptions");
  };

  const search_q = params.get("q") ?? "";
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getSubscriptions({ status, q: search_q || undefined, page })
      .then((r) => setData({ data: r.data, meta: r.meta }))
      .catch((e) => setError(e.message || "Could not load the plan requests."))
      .finally(() => setLoading(false));
  }, [status, search_q, page]);
  useEffect(() => {
    load();
  }, [load]);

  // Debounced search box
  useEffect(() => {
    if (q === search_q) return;
    const t = window.setTimeout(() => go({ q, page: "1" }), 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
    onActionComplete?.(message);
    load();
  };

  const counts = data?.meta.counts;
  const rows = data?.data ?? [];
  const actions = (r: SubscriptionRow) => (
    <div className="plRowActions">
      {r.status === "PENDING_ACTIVATION" && (
        <>
          <button type="button" className="confirmApproveBtn btnCompact" onClick={() => setDialog({ kind: "activate", row: r })}>Activate</button>
          <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setDialog({ kind: "reject", row: r })}>Decline</button>
        </>
      )}
      {r.status === "ACTIVE" && (
        <button type="button" className="secondaryButton btnCompact hcDanger" onClick={() => setDialog({ kind: "cancel", row: r })}>Cancel plan</button>
      )}
    </div>
  );
  const pill = (r: SubscriptionRow) => <span className={`statusPill ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span>;
  const hospitalLink = (r: SubscriptionRow) => (
    <button type="button" className="hcListName" onClick={() => navigate(`/accounts/${r.facility.accountId}`)}>
      {r.facility.name}
    </button>
  );

  return (
    <div className="queuePageWrapper hcPage">
      <div className="queueHeaderRow">
        <div>
          <h1 className="queueTitle">Plan requests</h1>
          <p className="queueSubtitle">Hospitals ask for a plan when they register or change plan. Confirm payment, then activate it so the hospital can post jobs. A free plan is active at once and needs no action.</p>
        </div>
        <div className="queueHeaderStatsPill">
          <span className="liveBadgeDot" />
          <span>{counts?.PENDING_ACTIVATION ?? 0} awaiting activation</span>
        </div>
      </div>

      {notice && (
        <div className="noticeBanner" role="status">
          {notice}{" "}
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <div className="queueFiltersCard">
        <div className="filterTabsRow" role="tablist" aria-label="Plan request status">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={`filterTabBtn ${status === k ? "filterTabActive" : ""}`} onClick={() => go({ status: k, page: "1" })}>
              <span>{l}</span>
              {counts && k !== "ALL" && <span className="tabCounterPill">{counts[k as SubscriptionStatus]}</span>}
            </button>
          ))}
        </div>
        <div className="filterSection" style={{ marginTop: 12 }}>
          <div className="searchBox">
            <input type="search" className="searchInput" placeholder="Search by hospital name" aria-label="Search by hospital name" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>

      {error && (
        <div className="alertBox" role="alert">
          <div className="alertContentWithRetry">
            <span>{error}</span>
            <button type="button" className="retryButton" onClick={load}>Retry</button>
          </div>
        </div>
      )}

      <div className="tableContainer">
        {loading && !data ? (
          <div className="tableLoadingState"><div className="tableSpinner" /><p>Loading plan requests...</p></div>
        ) : rows.length === 0 && !error ? (
          <div className="tableEmptyState">
            <h3 className="emptyStateTitle">{status === "PENDING_ACTIVATION" ? "No requests waiting" : "Nothing here"}</h3>
            <p className="emptyStateSubtitle">{status === "PENDING_ACTIVATION" ? "When a hospital asks for a paid plan it will appear here." : "Try another status or clear the search."}</p>
          </div>
        ) : (
          <>
            <table className="desktopTable plTable">
              <thead>
                <tr><th>Hospital</th><th>Plan</th><th>Price</th><th>Requested</th><th>Status</th><th>Payment reference</th><th style={{ textAlign: "right" }}>Actions</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{hospitalLink(r)}</td>
                    <td>{r.plan.name}<div className="hcSub">{r.plan.maxActiveJobs === null ? "Unlimited jobs" : `${r.plan.maxActiveJobs} open job${r.plan.maxActiveJobs === 1 ? "" : "s"}`}</div></td>
                    <td>{priceText(r.price.amount, r.price.currency, r.price.period)}</td>
                    <td>{fmt(r.requestedAt)}{r.endsAt && <div className="hcSub">Ends {fmt(r.endsAt)}</div>}</td>
                    <td>{pill(r)}{r.note && <div className="hcSub plNote" title={r.note}>{r.note}</div>}</td>
                    <td>{r.paymentReference || "—"}</td>
                    <td style={{ textAlign: "right" }}>{actions(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="plCards">
              {rows.map((r) => (
                <li key={r.id} className="plRowCard">
                  <div className="plRowCardTop">{hospitalLink(r)}{pill(r)}</div>
                  <div className="hcSub">{r.plan.name} · {priceText(r.price.amount, r.price.currency, r.price.period)}</div>
                  <div className="hcSub">Requested {fmt(r.requestedAt)}{r.paymentReference ? ` · Ref ${r.paymentReference}` : ""}</div>
                  {r.note && <div className="hcSub plNote">{r.note}</div>}
                  {actions(r)}
                </li>
              ))}
            </ul>
            {data && data.meta.totalPages > 1 && (
              <div className="plPager">
                <span className="hcSub">Page {data.meta.page} of {data.meta.totalPages} · {data.meta.total} total</span>
                <div className="plRowActions">
                  <button type="button" className="secondaryButton btnCompact" disabled={page <= 1} onClick={() => go({ page: String(page - 1) })}>Previous</button>
                  <button type="button" className="secondaryButton btnCompact" disabled={page >= data.meta.totalPages} onClick={() => go({ page: String(page + 1) })}>Next</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {dialog?.kind === "activate" && (
        <ActivateDialog subscriptionId={dialog.row.id} hospital={dialog.row.facility.name} planName={dialog.row.plan.name} amount={dialog.row.price.amount} currency={dialog.row.price.currency} period={dialog.row.price.period} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog?.kind === "reject" && (
        <ReasonDialog title={`Decline ${dialog.row.plan.name} for ${dialog.row.facility.name}?`} label="Reason (shown in the history)" confirmLabel="Decline request" onClose={() => setDialog(null)} onSubmit={async (reason) => { await rejectSubscription(dialog.row.id, reason); done("Request declined."); }} />
      )}
      {dialog?.kind === "cancel" && (
        <ReasonDialog title={`Cancel ${dialog.row.facility.name}'s ${dialog.row.plan.name} plan?`} label="Reason (shown in the history)" confirmLabel="Cancel plan" onClose={() => setDialog(null)} onSubmit={async (reason) => { await cancelSubscription(dialog.row.id, reason); done("Plan cancelled. The hospital cannot post new jobs until it has an active plan."); }} />
      )}
    </div>
  );
}
