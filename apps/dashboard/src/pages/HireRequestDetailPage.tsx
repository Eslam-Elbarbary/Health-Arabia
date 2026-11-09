import { useEffect, useState } from "react";
import type { AdminHireRequestDetail } from "../types";
import { approveIdentityRelease, completePlacementForItem, getAdminHireRequestDetail, rejectIdentityRelease, revokeIdentityRelease } from "../api";
import { useRouter } from "../router";
import { Button, Card, ConfirmDialog, DetailLayout, ErrorState, LoadingState, PageHeader, StatusPill, Timeline, type TimelineItem } from "../components/ui";
import { ConversationModal } from "../components/ConversationModal";
import { Fields, MetaList, codeText } from "../components/ListSearch";
import { HISTORY_ACTION, formatDateTime, nextAction } from "../lib/format";
import { humanize, type StatusTone } from "../status";

type Item = AdminHireRequestDetail["items"][number];
type Dialog = { kind: "approve" | "reject" | "revoke" | "complete"; item: Item } | null;

const DIALOG_COPY = {
  approve: { title: "Approve this identity release?", confirm: "Approve release", danger: false, label: "Note for the record", required: false,
    text: "The facility will be able to see this doctor's name, contact details and CV, and a three-party chat will open. This is recorded in the activity history." },
  reject: { title: "Decline this identity release?", confirm: "Decline release", danger: true, label: "Reason", required: true,
    text: "The facility will not receive the doctor's identity. The reason is saved in the activity history." },
  revoke: { title: "Revoke this identity release?", confirm: "Revoke release", danger: true, label: "Reason", required: true,
    text: "The facility loses access to the doctor's identity and documents, and the chat becomes read only. Earlier messages are kept." },
  complete: { title: "Complete this placement?", confirm: "Complete placement", danger: false, label: "Note for the record", required: false,
    text: "This marks the doctor as hired for this job. It cannot be undone." },
} as const;

function historyTone(action: string): StatusTone {
  if (/APPROVED|GRANTED|COMPLETED/.test(action)) return "success";
  if (/REJECTED|DECLINED|REVOKED|CANCEL/.test(action)) return "danger";
  return "info";
}

function itemNext(it: Item) {
  const r = it.identityRelease;
  return nextAction({ status: it.status, identityRelease: r ? { status: r.status, doctorConsentStatus: r.doctorConsentStatus, conversation: r.conversation } : null });
}

export function HireRequestDetailPage({ requestId, onActionComplete }: { requestId: string; onActionComplete?: (m: string) => void }) {
  const { navigate } = useRouter();
  const [data, setData] = useState<AdminHireRequestDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const load = () => getAdminHireRequestDetail(requestId).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message || "Could not load this hire request."));
  useEffect(() => { setData(null); load(); }, [requestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    if (!dialog) return;
    const copy = DIALOG_COPY[dialog.kind];
    if (copy.required && reason.trim().length < 3) {
      setActionError("Please give a reason of at least 3 characters.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const release = dialog.item.identityRelease;
      if (dialog.kind === "approve" && release) {
        const r = await approveIdentityRelease(release.id, reason.trim() || "Identity release approved by the platform.");
        if (r.conversation?.id) setChatId(r.conversation.id);
        onActionComplete?.("Identity release approved. The three-party chat is open.");
      } else if (dialog.kind === "reject" && release) {
        await rejectIdentityRelease(release.id, reason.trim());
        onActionComplete?.("Identity release declined.");
      } else if (dialog.kind === "revoke" && release) {
        await revokeIdentityRelease(release.id, reason.trim());
        onActionComplete?.("Identity release revoked. The chat is now read only.");
      } else if (dialog.kind === "complete") {
        await completePlacementForItem(dialog.item.id, reason.trim() || undefined);
        onActionComplete?.("Placement completed.");
      }
      setDialog(null);
      setReason("");
      await load();
    } catch (e: any) {
      setActionError(e.message || "That action could not be completed.");
    } finally {
      setBusy(false);
    }
  };
  const ask = (kind: NonNullable<Dialog>["kind"], item: Item) => { setReason(""); setActionError(null); setDialog({ kind, item }); };

  const back = { label: "Hire requests", to: "/hire-requests" };
  if (error && !data) return <div className="appsPage"><PageHeader title="Hire request" back={back} /><ErrorState message={error} onRetry={load} /></div>;
  if (!data) return <div className="appsPage"><LoadingState text="Loading hire request..." /></div>;

  const actionable = data.items.filter((it) => {
    const k = itemNext(it).kind;
    return k === "decide" || k === "complete" || (it.identityRelease?.status === "APPROVED" && it.status !== "HIRED");
  });

  const timeline: TimelineItem[] = [
    { id: "submitted", title: "Request submitted", time: formatDateTime(data.submittedAt), meta: data.facility.name, tone: "info" },
    ...data.history.map((h, i) => ({
      id: String(i),
      title: `${HISTORY_ACTION[h.action] ?? humanize(h.action)}${h.candidateCode ? ` · ${h.candidateCode}` : ""}`,
      time: formatDateTime(h.at),
      meta: [h.actor ? `by ${h.actor}` : null, h.reason ? `“${codeText(h.reason)}”` : null].filter(Boolean).join(" · "),
      tone: historyTone(h.action),
    })),
  ];

  const side = (
    <>
      <Card title="Actions">
        <div className="p4aSideActions">
          {actionable.length === 0 && <p className="appActionText">Nothing needs your action right now.</p>}
          {actionable.map((it) => {
            const next = itemNext(it);
            const r = it.identityRelease;
            return (
              <div key={it.id} className="p4aActionGroup">
                <span className="appLabel">{it.application.candidateCode} · {it.application.doctor.fullName}</span>
                <span className="appHint">{next.text}</span>
                {next.kind === "decide" && (
                  <>
                    <Button variant="primary" onClick={() => ask("approve", it)}>Approve release</Button>
                    <Button variant="danger" onClick={() => ask("reject", it)}>Decline release</Button>
                  </>
                )}
                {next.kind === "complete" && <Button variant="primary" onClick={() => ask("complete", it)}>Complete placement</Button>}
                {r?.status === "APPROVED" && it.status !== "HIRED" && <Button onClick={() => ask("revoke", it)}>Revoke release</Button>}
              </div>
            );
          })}
          <div className="p4aActionGroup">
            <Button onClick={() => navigate(`/accounts/${data.facility.accountId}`)}>Open hospital account</Button>
            <Button onClick={() => navigate(`/jobs/${data.job.id}`)}>Open job</Button>
          </div>
        </div>
      </Card>
      <Card title="Request">
        <MetaList rows={[
          ["Status", <StatusPill value={data.status} kind="hireRequest" />],
          ["Submitted", formatDateTime(data.submittedAt)],
          ["Closed", formatDateTime(data.closedAt)],
          ["Coordinator", data.coordinator?.name ?? "Not assigned"],
        ]} />
      </Card>
      <Card title="History"><Timeline items={timeline} /></Card>
    </>
  );

  const main = (
    <>
      {error && <ErrorState message={error} onRetry={load} />}
      <Card title="Hospital and job">
        <Fields rows={[
          ["Hospital", data.facility.name],
          ["Location", [data.facility.city, data.facility.country].filter(Boolean).join(", ")],
          ["Recruiter", data.facility.officerName],
          ["Email", data.facility.email],
          ["Phone", data.facility.phone],
          ["Job", `${data.job.title} (${data.job.ref})`],
          ["Specialty", data.job.specialty],
          ["Job location", data.job.location],
          data.facilityNote ? ["Note from the hospital", <span className="appNote">{data.facilityNote}</span>, "wide"] : null,
        ]} />
      </Card>
      <Card title={`Doctors (${data.items.length})`} subtitle="Names and contact details are visible to the platform only. A hospital sees them only after the doctor agrees and you approve the release.">
        {data.items.length === 0 && <p className="uiMuted">No doctors on this request.</p>}
        {data.items.map((it) => {
          const next = itemNext(it);
          const r = it.identityRelease;
          const doc = it.application.doctor;
          return (
            <div key={it.id} className="appHire">
              <div className="p4aHireHead">
                <div className="appsCell">
                  <span className="uiCellPrimary">{doc.fullName}</span>
                  <span className="uiCellSecondary">{it.application.candidateCode} · {it.application.specialty} · {it.application.yearsOfExperience} yrs</span>
                </div>
                <div className="p4aPills">
                  <StatusPill value={it.status} kind="hireRequestItem" />
                  <StatusPill value={r?.doctorConsentStatus ?? "PENDING"} kind="consent" />
                  <StatusPill value={r?.status ?? "PENDING"} kind="identityRelease" />
                </div>
              </div>
              <Fields rows={[
                ["Email", doc.email],
                ["Phone", doc.phone],
                ["Nationality", doc.nationality],
                r ? ["Doctor decided", formatDateTime(r.doctorConsentAt)] : null,
                r?.decidedAt ? ["Release decision", `${formatDateTime(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy.name}` : " (automatic)"}${r.decisionNote ? ` · ${codeText(r.decisionNote)}` : ""}`] : null,
                r?.revokedAt ? ["Revoked", `${formatDateTime(r.revokedAt)}${r.revocationReason ? ` · ${codeText(r.revocationReason)}` : ""}`] : null,
                ["Next step", <span className={next.kind === "decide" || next.kind === "complete" ? "p4aNextNeeds" : undefined}>{next.text}</span>, "wide"],
              ]} />
              <div className="p4aLinks">
                {r?.conversation && <button type="button" className="appsLinkButton" onClick={() => setChatId(r.conversation!.id)}>{r.conversation.status === "READ_ONLY" ? "View chat history" : "Open chat"}</button>}
                {it.application.id && <button type="button" className="appsLinkButton" onClick={() => navigate(`/applications/${it.application.id}`)}>Open application</button>}
              </div>
            </div>
          );
        })}
      </Card>
    </>
  );

  return (
    <div className="appsPage">
      <PageHeader
        back={back}
        title={data.job.title}
        meta={<StatusPill value={data.status} kind="hireRequest" />}
        subtitle={`${data.job.ref} · requested by ${data.facility.name} · submitted ${formatDateTime(data.submittedAt)}`}
      />
      <DetailLayout main={main} side={side} />

      {dialog && (
        <ConfirmDialog
          title={DIALOG_COPY[dialog.kind].title}
          message={<>{DIALOG_COPY[dialog.kind].text}<br /><strong>{dialog.item.application.candidateCode}</strong></>}
          confirmLabel={DIALOG_COPY[dialog.kind].confirm}
          danger={DIALOG_COPY[dialog.kind].danger}
          busy={busy}
          error={actionError}
          reasonLabel={DIALOG_COPY[dialog.kind].label}
          reasonRequired={DIALOG_COPY[dialog.kind].required}
          reason={reason}
          onReason={setReason}
          onConfirm={run}
          onCancel={() => !busy && setDialog(null)}
        />
      )}
      {chatId && <ConversationModal conversationId={chatId} onClose={() => { setChatId(null); load(); }} />}
    </div>
  );
}
