import { useEffect, useState } from "react";
import type { ContactSubmissionDetail, ContactSubmissionsResponse } from "../types";
import { getContactSubmission, getContactSubmissions, updateContactSubmissionStatus } from "../api";
import { useRouter } from "../router";
import { Button, Card, ConfirmDialog, DataTable, DetailLayout, EmptyState, ErrorState, LoadingState, PageHeader, Pagination, StatusPill, Tabs, Timeline, type DataColumn, type TimelineItem } from "../components/ui";
import { formatDate, formatDateTime, orDash } from "../lib/format";
import { statusInfo, statusLabel } from "../status";

const TABS: Array<[string, string]> = [["ALL", "All"], ["NEW", "New"], ["IN_REVIEW", "In review"], ["RESOLVED", "Resolved"], ["SPAM", "Spam"]];
type Row = ContactSubmissionsResponse["items"][number];

// ---------------------------------------------------------------------------
// List: scan, search and filter. The full message is read on its own page.
// ---------------------------------------------------------------------------
export function ContactSubmissionsPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const status = params.get("status") || "ALL";
  const term = params.get("search") || "";
  const page = parseInt(params.get("page") || "1", 10) || 1;
  const [q, setQ] = useState(term);
  const [data, setData] = useState<ContactSubmissionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    getContactSubmissions({ status, search: term, page })
      .then(setData)
      .catch((e) => setError(e.message || "Failed to load contact messages."))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [search]);
  useEffect(() => { setQ(term); }, [term]);

  const go = (next: { status?: string; search?: string; page?: number }) => {
    const n = new URLSearchParams();
    const s = next.status ?? status, t = next.search ?? term, p = next.page ?? 1;
    if (s !== "ALL") n.set("status", s);
    if (t) n.set("search", t);
    if (p > 1) n.set("page", String(p));
    navigate(`/contact-submissions${n.toString() ? `?${n}` : ""}`);
  };

  const columns: DataColumn<Row>[] = [
    {
      key: "from",
      header: "From",
      width: "22%",
      render: (s) => (
        <div className="appsCell">
          <span className="uiCellPrimary">{s.fullName}</span>
          <span className="uiCellSecondary">{s.email}</span>
        </div>
      ),
    },
    {
      key: "message",
      header: "Message",
      render: (s) => (
        <div className="appsCell">
          <span className="appsCellText p4bStrong">{s.subject ?? "No subject"}</span>
          <span className="uiCellSecondary p4bClamp">{s.message}</span>
        </div>
      ),
    },
    { key: "received", header: "Received", width: 140, render: (s) => <span className="appsCellDate">{formatDate(s.createdAt)}</span> },
    { key: "status", header: "Status", width: 140, render: (s) => <StatusPill value={s.status} kind="contact" /> },
  ];

  return (
    <div className="appsPage p4bPage">
      <PageHeader title="Contact messages" subtitle="Messages sent through the public Contact page. Open a message to read it in full and move it through review." />
      <Card flush className="appsCard">
        <div className="appsToolbar">
          <Tabs ariaLabel="Message status" active={status} onChange={(id) => go({ status: id })} items={TABS.map(([k, l]) => ({ id: k, label: l, count: data ? data.meta.counts[k] ?? 0 : null }))} />
          <div className="appsFilterRow">
            <form className="appsSearch" role="search" onSubmit={(e) => { e.preventDefault(); go({ search: q.trim() }); }}>
              <svg className="appsSearchIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input type="search" className="appsSearchInput" aria-label="Search messages" placeholder="Search name, email or message" value={q} onChange={(e) => setQ(e.target.value)} />
            </form>
          </div>
        </div>
        {error ? (
          <div className="appsStateBox"><ErrorState message={error} onRetry={load} /></div>
        ) : (
          <DataTable
            caption="Contact messages"
            columns={columns}
            rows={data?.items ?? []}
            loading={loading && !data}
            getRowKey={(s) => s.id}
            rowLabel={(s) => `message from ${s.fullName}`}
            onRowClick={(s) => navigate(`/contact-submissions/${s.id}`)}
            empty={
              <div>
                <EmptyState title="No messages found" text={term || status !== "ALL" ? "Nothing matches these filters. Try another status or clear the search." : "Messages sent through the Contact page will appear here."} />
                {term && <Button compact onClick={() => { setQ(""); go({ search: "" }); }}>Clear search</Button>}
              </div>
            }
          />
        )}
        {data && <Pagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={(p) => go({ page: p })} />}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detail: the complete message, who reviewed it, the internal note and the valid next steps
// ---------------------------------------------------------------------------
const ACTIONS: Record<string, { label: string; title: string; text: string; danger: boolean; needsConfirm: boolean; done: string }> = {
  IN_REVIEW: { label: "Start review", title: "Start reviewing this message?", text: "It moves to In review so your team can see someone is handling it.", danger: false, needsConfirm: false, done: "Message moved to in review." },
  RESOLVED: { label: "Mark as resolved", title: "Mark this message as resolved?", text: "Resolved is final: the message cannot be moved again.", danger: false, needsConfirm: true, done: "Message marked as resolved." },
  SPAM: { label: "Mark as spam", title: "Mark this message as spam?", text: "Spam is final: the message cannot be moved again. It is kept, not deleted.", danger: true, needsConfirm: true, done: "Message marked as spam." },
};

export function ContactDetailPage({ submissionId, onActionComplete }: { submissionId: string; onActionComplete?: (m: string) => void }) {
  const [s, setS] = useState<ContactSubmissionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const back = { label: "Contact messages", to: "/contact-submissions" };

  const load = () =>
    getContactSubmission(submissionId)
      .then((d) => { setS(d); setNote(d.internalNote ?? ""); setError(null); })
      .catch((e) => setError(e.message || "Failed to load this message."));
  useEffect(() => { setS(null); load(); }, [submissionId]);

  const move = async (to: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await updateContactSubmissionStatus(submissionId, to, note.trim() || undefined);
      onActionComplete?.(ACTIONS[to].done);
      setConfirming(null);
      await load();
    } catch (e: any) {
      setActionError(e.message || "That change could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  const choose = (to: string) => (ACTIONS[to].needsConfirm ? (setActionError(null), setConfirming(to)) : move(to));

  if (error && !s) return (
    <div className="appsPage p4bPage">
      <PageHeader title="Contact message" back={back} />
      <Card><ErrorState message={error} onRetry={load} /></Card>
    </div>
  );
  if (!s) return <div className="appsPage p4bPage"><LoadingState text="Loading message..." /></div>;
  const stLabel = statusLabel(s.status, "contact");
  const final = s.nextStatuses.length === 0;
  const history: TimelineItem[] = [
    { id: "received", title: "Message received", time: formatDateTime(s.createdAt), tone: "info" },
    ...s.history.map((h, i) => ({
      id: String(i),
      title: (
        <>
          {h.from && h.to ? `${statusLabel(h.from, "contact")} → ${statusLabel(h.to, "contact")}` : "Status changed"}
          {h.note && <div className="p4bTimelineNote">“{h.note}”</div>}
        </>
      ),
      time: formatDateTime(h.at),
      meta: h.actor,
      tone: h.to ? statusInfo(h.to, "contact").tone : undefined,
    })),
  ];

  const main = (
    <>
      <Card title="Message">
        <div className="p4bMessageBody">{s.message}</div>
      </Card>
      <Card title="Sender">
        <dl className="appFields">
          <div className="appField"><dt>Name</dt><dd>{s.fullName}</dd></div>
          <div className="appField"><dt>Email</dt><dd><a className="appLink" href={`mailto:${s.email}`}>{s.email}</a></dd></div>
          <div className="appField"><dt>Phone</dt><dd>{orDash(s.phone)}</dd></div>
          <div className="appField"><dt>Language</dt><dd>{s.language === "AR" ? "Arabic" : s.language === "EN" ? "English" : "—"}</dd></div>
          <div className="appField"><dt>Account</dt><dd>{s.submittedBy ? `Signed-in ${statusLabel(s.submittedBy.role).toLowerCase()}` : "Visitor without an account"}</dd></div>
        </dl>
      </Card>
      <Card title="History">
        <Timeline items={history} />
      </Card>
    </>
  );

  const side = (
    <>
      <Card title="Review">
        <div className="appActions">
          <dl className="appFields p4bFieldsOne">
            <div className="appField"><dt>Status</dt><dd><StatusPill value={s.status} kind="contact" /></dd></div>
            <div className="appField"><dt>Reviewed by</dt><dd>{orDash(s.reviewedBy)}</dd></div>
            <div className="appField"><dt>Reviewed on</dt><dd>{formatDateTime(s.reviewedAt)}</dd></div>
          </dl>
          {final ? (
            <>
              <div className="appPlacement">
                <span className="appLabel">Internal note</span>
                <p className="appNote">{s.internalNote ? s.internalNote : "No note was added."}</p>
              </div>
              <p className="appHint">This message is {stLabel.toLowerCase()} and cannot be changed. It is kept for the record.</p>
            </>
          ) : (
            <div className="appPlacement">
              <label className="appLabel" htmlFor="ctNote">Internal note</label>
              <textarea id="ctNote" className="appTextarea" rows={4} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} disabled={busy} />
              <p className="appHint">Only your team sees this. It is saved when you move the message to its next status.</p>
              {s.nextStatuses.map((to) => ACTIONS[to] && (
                <Button key={to} className="appBlockBtn" variant={to === "SPAM" ? "danger" : to === "RESOLVED" ? "primary" : "secondary"} disabled={busy} loading={busy && confirming === null} onClick={() => choose(to)}>
                  {ACTIONS[to].label}
                </Button>
              ))}
            </div>
          )}
          {actionError && !confirming && <div className="appInlineError" role="alert">{actionError}</div>}
          <p className="appHint">Email delivery is not set up on the platform, so nothing is sent from here. Use the sender's email address to reply from your own mailbox.</p>
        </div>
      </Card>
    </>
  );

  return (
    <div className="appsPage p4bPage">
      <PageHeader
        back={back}
        title={s.subject ?? "Message without a subject"}
        meta={<StatusPill value={s.status} kind="contact" />}
        subtitle={`From ${s.fullName} · received ${formatDateTime(s.createdAt)}`}
      />
      {error && <ErrorState message={error} onRetry={load} />}
      <DetailLayout main={main} side={side} />

      {confirming && (
        <ConfirmDialog
          title={ACTIONS[confirming].title}
          message={ACTIONS[confirming].text}
          confirmLabel={ACTIONS[confirming].label}
          danger={ACTIONS[confirming].danger}
          busy={busy}
          error={actionError}
          onConfirm={() => move(confirming)}
          onCancel={() => !busy && setConfirming(null)}
        />
      )}
    </div>
  );
}
