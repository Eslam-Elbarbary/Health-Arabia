import { useEffect, useState } from "react";
import type { DeletionAction, DeletionRequestDetail, DeletionRequestsResponse } from "../types";
import { decideDeletionRequest, getDeletionRequest, getDeletionRequests } from "../api";
import { useRouter } from "../router";
import { statusInfo, statusLabel } from "../status";
import { Button, Card, ConfirmDialog, DataTable, DetailLayout, EmptyState, ErrorState, LoadingState, PageHeader, Pagination, StatusPill, Tabs, Timeline, type DataColumn } from "../components/ui";
import { Fields, ListSearch, MetaList, codeText } from "../components/ListSearch";
import { formatDate, formatDateTime } from "../lib/format";

type Row = DeletionRequestsResponse["items"][number];
const ACTION_LABEL: Record<DeletionAction, string> = { review: "Start review", reject: "Decline request", complete: "Complete and deactivate" };
const TABS: Array<{ id: string; label: string }> = [
  { id: "ALL", label: "All" },
  { id: "REQUESTED", label: "Requested" },
  { id: "IN_REVIEW", label: "In review" },
  { id: "COMPLETED", label: "Completed" },
  { id: "REJECTED", label: "Rejected" },
  { id: "CANCELLED", label: "Cancelled" },
];
const roleLabel = (role: string) => (role === "DOCTOR" ? "Healthcare professional" : role === "FACILITY" ? "Hospital" : statusLabel(role));

export function DeletionRequestsPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const raw = params.get("status") || "ALL";
  const status = TABS.some((t) => t.id === raw) ? raw : "ALL";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const q = params.get("search") || "";
  const [data, setData] = useState<DeletionRequestsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    getDeletionRequests({ status, search: q, page }).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message || "Could not load deletion requests."));
    return () => { alive = false; };
  }, [status, q, page, reloadKey]);

  const go = (next: { status?: string; page?: number; search?: string }) => {
    const n = new URLSearchParams();
    const s = next.status ?? status;
    const term = next.search ?? q;
    if (s !== "ALL") n.set("status", s);
    if (term) n.set("search", term);
    if (next.page && next.page > 1) n.set("page", String(next.page));
    const str = n.toString();
    navigate(`/deletion-requests${str ? `?${str}` : ""}`);
  };

  const columns: DataColumn<Row>[] = [
    {
      key: "account", header: "Account", width: "34%",
      render: (r) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{r.account.name}</span>
          <span className="uiCellSecondary">{r.account.email ?? "No email"}</span>
        </div>
      ),
    },
    { key: "type", header: "Type", render: (r) => <span className="appsCellText">{roleLabel(r.account.role)}</span> },
    { key: "accountStatus", header: "Account", width: 170, render: (r) => <StatusPill value={r.account.status} kind="account" /> },
    { key: "requested", header: "Requested", width: 130, render: (r) => <span className="appsCellDate">{formatDate(r.requestedAt)}</span> },
    { key: "status", header: "Request", width: 150, render: (r) => <StatusPill value={r.status} kind="deletion" /> },
  ];

  return (
    <div className="appsPage">
      <PageHeader title="Deletion requests" subtitle="Doctors and hospitals who asked to close their account. Completing a request deactivates the account; no records are deleted." />
      <Card flush className="p4aCard">
        <div className="appsToolbar">
          <Tabs
            ariaLabel="Request status"
            active={status}
            onChange={(id) => go({ status: id, page: 1 })}
            items={TABS.map((t) => ({ id: t.id, label: t.label, count: data ? data.meta.counts[t.id] ?? 0 : null }))}
          />
          <div className="appsFilterRow">
            <ListSearch value={q} label="Search deletion requests" placeholder="Search name or email" onSearch={(v) => go({ search: v, page: 1 })} />
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <DataTable
            caption="Deletion requests"
            columns={columns}
            rows={data?.items ?? []}
            loading={!data}
            getRowKey={(r) => r.id}
            rowLabel={(r) => r.account.name}
            onRowClick={(r) => navigate(`/deletion-requests/${r.id}`)}
            empty={
              <div>
                <EmptyState title={q ? "No matching requests" : "Nothing here"} text={q ? "Try a different search." : "No deletion requests with this status."} />
                {q && <Button compact onClick={() => go({ search: "", page: 1 })}>Clear search</Button>}
              </div>
            }
          />
        )}
        {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go({ page: p })} />}
      </Card>
    </div>
  );
}

export function DeletionRequestDetailPage({ requestId, onActionComplete }: { requestId: string; onActionComplete?: (m: string) => void }) {
  const { navigate } = useRouter();
  const [req, setReq] = useState<DeletionRequestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DeletionAction | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = () => getDeletionRequest(requestId).then(setReq).catch((e) => setError(e.message || "Could not load this request."));
  useEffect(() => { setReq(null); setError(null); load(); }, [requestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (action: DeletionAction) => {
    if (action === "reject" && text.trim().length < 3) { setActionError("Please give a reason of at least 3 characters."); return; }
    setBusy(true); setActionError(null);
    try {
      await decideDeletionRequest(requestId, action, text.trim() || undefined);
      setDialog(null); setText("");
      onActionComplete?.(action === "complete" ? "Request completed. The account is now deactivated." : action === "reject" ? "Request declined." : "Review started.");
      await load();
    } catch (e: any) { setActionError(e.message || "The action failed."); } finally { setBusy(false); }
  };

  const back = { label: "Deletion requests", to: "/deletion-requests" };
  if (error) return <div className="appsPage"><PageHeader title="Deletion request" back={back} /><ErrorState message={error} onRetry={() => { setError(null); load(); }} /></div>;
  if (!req) return <div className="appsPage"><LoadingState text="Loading request..." /></div>;

  const accountPath = req.account.role === "DOCTOR" ? `/healthcare-registrations/${req.account.id}` : `/accounts/${req.account.id}`;

  const side = (
    <>
      <Card title="Actions">
        <div className="p4aSideActions">
          {req.nextActions.length === 0 ? (
            <p className="appActionText">{req.status === "COMPLETED" ? "Completed. The account is deactivated." : "No further actions."}</p>
          ) : (
            <p className="appActionText">Completing the request deactivates the account. Records are kept.</p>
          )}
          {req.nextActions.map((a) => (
            <Button
              key={a}
              variant={a === "reject" ? "danger" : a === "complete" ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => { setActionError(null); setText(""); if (a === "review") run("review"); else setDialog(a); }}
            >
              {ACTION_LABEL[a]}
            </Button>
          ))}
          {actionError && !dialog && <div className="appInlineError" role="alert">{actionError}</div>}
          <Button onClick={() => navigate(accountPath)}>Open account page</Button>
        </div>
      </Card>
      <Card title="Account">
        <MetaList rows={[
          ["Type", roleLabel(req.account.role)],
          ["Status", <StatusPill value={req.account.status} kind="account" />],
          ["Email", req.account.email],
          ["Mobile", req.account.mobile],
          ["Member since", formatDate(req.account.createdAt)],
          req.account.deactivatedAt ? ["Deactivated", formatDate(req.account.deactivatedAt)] : null,
        ]} />
      </Card>
      <Card title="History">
        <Timeline
          empty="No decisions yet."
          items={[
            { id: "req", title: "Deletion requested", time: formatDateTime(req.requestedAt), tone: "warning" as const },
            ...req.history.map((h, i) => {
              const code = h.action.replace("ACCOUNT_DELETION_", "");
              return { id: String(i), title: statusLabel(code, "deletion"), time: formatDateTime(h.at), meta: [h.actor ? `by ${h.actor}` : null, h.reason ? `Reason: ${codeText(h.reason)}` : null].filter(Boolean).join(" · "), tone: statusInfo(code, "deletion").tone };
            }),
          ]}
        />
      </Card>
    </>
  );

  const main = (
    <>
      <Card title="Request">
        <Fields rows={[
          ["Requested", formatDateTime(req.requestedAt)],
          ["Status", <StatusPill value={req.status} kind="deletion" />],
          req.processedAt ? ["Processed", `${formatDateTime(req.processedAt)}${req.processedBy ? ` by ${req.processedBy}` : ""}`] : null,
          ["Reason given", req.reason ?? "No reason given", "wide"],
          req.resolutionNote ? ["Resolution note", req.resolutionNote, "wide"] : null,
        ]} />
      </Card>
      <Card title="Records that are kept" subtitle="Completing a request only deactivates the account. Nothing below is deleted.">
        <Fields rows={[
          ["Applications", String(req.preserved.applications)],
          ["Hire request items", String(req.preserved.hireRequestItems)],
          ["Chats", String(req.preserved.conversations)],
          ["Messages sent", String(req.preserved.messages)],
          ["Jobs", String(req.preserved.jobs)],
        ]} />
      </Card>
    </>
  );

  return (
    <div className="appsPage">
      <PageHeader back={back} title={req.account.name} meta={<StatusPill value={req.status} kind="deletion" />} subtitle={`${roleLabel(req.account.role)} · requested ${formatDate(req.requestedAt)}`} />
      <DetailLayout main={main} side={side} />
      {dialog && dialog !== "review" && (
        <ConfirmDialog
          title={dialog === "complete" ? "Deactivate this account?" : "Decline this request?"}
          message={dialog === "complete"
            ? `${req.account.name} will be signed out everywhere and can no longer sign in. This is final: deactivated accounts cannot be reactivated. All records are kept.`
            : "The account stays active. The person is told that the request was declined."}
          confirmLabel={dialog === "complete" ? "Deactivate account" : "Decline request"}
          danger
          busy={busy}
          error={actionError}
          reasonLabel={dialog === "reject" ? "Reason" : "Note"}
          reasonRequired={dialog === "reject"}
          reason={text}
          onReason={setText}
          onConfirm={() => run(dialog)}
          onCancel={() => setDialog(null)}
        />
      )}
    </div>
  );
}
