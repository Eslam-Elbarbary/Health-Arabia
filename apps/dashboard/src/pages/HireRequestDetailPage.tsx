import { tr } from "../i18n";
import { useEffect, useState } from "react";
import type { AdminHireRequestDetail } from "../types";
import { approveIdentityRelease, closeItemWithoutHire, completePlacementForItem, getAdminHireRequestDetail, rejectIdentityRelease, revokeIdentityRelease } from "../api";
import { useRouter } from "../router";
import { Button, Card, ConfirmDialog, DetailLayout, ErrorState, LoadingState, PageHeader, StatusPill, Timeline, type TimelineItem } from "../components/ui";
import { ConversationModal } from "../components/ConversationModal";
import { Fields, MetaList, codeText } from "../components/ListSearch";
import { HISTORY_ACTION, formatDateTime, nextAction } from "../lib/format";
import { humanize, type StatusTone } from "../status";

type Item = AdminHireRequestDetail["items"][number];
type Dialog = { kind: "approve" | "reject" | "revoke" | "complete" | "notHired"; item: Item } | null;

const DIALOG_COPY = {
  approve: { title: tr("Disclose this candidate to the hospital?"), confirm: tr("Disclose identity"), danger: false, label: tr("Note for the record"), required: false,
    text: tr("This is your decision; the doctor is not asked first. The hospital will see the doctor's name, contact details, CV and documents, and a three-party chat opens. It is recorded in the activity history.") },
  reject: { title: tr("Decline to disclose this candidate?"), confirm: tr("Decline disclosure"), danger: true, label: tr("Reason"), required: true,
    text: tr("The hospital will not receive the doctor's identity. The reason is saved in the activity history.") },
  revoke: { title: tr("Revoke this disclosure?"), confirm: tr("Revoke disclosure"), danger: true, label: tr("Reason"), required: true,
    text: tr("The hospital loses access to the doctor's identity and documents, and the chat becomes read only. Earlier messages are kept.") },
  complete: { title: tr("Record this hire?"), confirm: tr("Record hire"), danger: false, label: tr("Note for the record"), required: false,
    text: tr("The candidate accepted the hospital's offer from their own account. This marks the doctor as hired for this job. It cannot be undone.") },
  notHired: { title: tr("Record as not hired?"), confirm: tr("Record not hired"), danger: true, label: tr("Reason"), required: true,
    text: tr("Closes this candidate on the hire request. A pending offer is withdrawn; the candidate's own answer is kept as given. The hospital loses access to the identity.") },
} as const;

function historyTone(action: string): StatusTone {
  if (/APPROVED|GRANTED|COMPLETED/.test(action)) return "success";
  if (/REJECTED|DECLINED|REVOKED|CANCEL/.test(action)) return "danger";
  return "info";
}

function itemNext(it: Item) {
  const r = it.identityRelease;
  return nextAction({ status: it.status, offer: it.offer, identityRelease: r ? { status: r.status, conversation: r.conversation } : null });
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

  const load = () => getAdminHireRequestDetail(requestId).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message || tr("Could not load this hire request.")));
  useEffect(() => { setData(null); load(); }, [requestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    if (!dialog) return;
    const copy = DIALOG_COPY[dialog.kind];
    if (copy.required && reason.trim().length < 3) {
      setActionError(tr("Please give a reason of at least 3 characters."));
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const release = dialog.item.identityRelease;
      if (dialog.kind === "approve" && release) {
        const r = await approveIdentityRelease(release.id, reason.trim() || "Identity release approved by the platform.");
        if (r.conversation?.id) setChatId(r.conversation.id);
        onActionComplete?.(tr("Identity disclosed. The three-party chat is open."));
      } else if (dialog.kind === "reject" && release) {
        await rejectIdentityRelease(release.id, reason.trim());
        onActionComplete?.(tr("Disclosure declined."));
      } else if (dialog.kind === "revoke" && release) {
        await revokeIdentityRelease(release.id, reason.trim());
        onActionComplete?.(tr("Disclosure revoked. The chat is now read only."));
      } else if (dialog.kind === "complete") {
        await completePlacementForItem(dialog.item.id, reason.trim() || undefined);
        onActionComplete?.(tr("Hire recorded."));
      } else if (dialog.kind === "notHired") {
        await closeItemWithoutHire(dialog.item.id, reason.trim());
        onActionComplete?.(tr("Recorded as not hired."));
      }
      setDialog(null);
      setReason("");
      await load();
    } catch (e: any) {
      setActionError(e.message || tr("That action could not be completed."));
    } finally {
      setBusy(false);
    }
  };
  const ask = (kind: NonNullable<Dialog>["kind"], item: Item) => { setReason(""); setActionError(null); setDialog({ kind, item }); };

  const back = { label: tr("Hire requests"), to: "/hire-requests" };
  if (error && !data) return <div className="appsPage"><PageHeader title={tr("Hire request")} back={back} /><ErrorState message={error} onRetry={load} /></div>;
  if (!data) return <div className="appsPage"><LoadingState text={tr("Loading hire request...")} /></div>;

  const actionable = data.items.filter((it) => {
    const k = itemNext(it).kind;
    return k === "decide" || k === "complete" || k === "close" || (it.identityRelease?.status === "APPROVED" && !it.closedAt);
  });

  const timeline: TimelineItem[] = [
    { id: "submitted", title: tr("Request submitted"), time: formatDateTime(data.submittedAt), meta: data.facility.name, tone: "info" },
    ...data.history.map((h, i) => ({
      id: String(i),
      title: `${HISTORY_ACTION[h.action] ?? humanize(h.action)}${h.candidateCode ? ` · ${h.candidateCode}` : ""}`,
      time: formatDateTime(h.at),
      meta: [h.actor ? tr("by {name}", { name: h.actor }) : null, h.reason ? `“${codeText(h.reason)}”` : null].filter(Boolean).join(" · "),
      tone: historyTone(h.action),
    })),
  ];

  const side = (
    <>
      <Card title={tr("Actions")}>
        <div className="p4aSideActions">
          {actionable.length === 0 && <p className="appActionText">{tr("Nothing needs your action right now.")}</p>}
          {actionable.map((it) => {
            const next = itemNext(it);
            const r = it.identityRelease;
            return (
              <div key={it.id} className="p4aActionGroup">
                <span className="appLabel">{it.application.candidateCode} · {it.application.doctor.fullName}</span>
                <span className="appHint">{next.text}</span>
                {next.kind === "decide" && (
                  <>
                    <Button variant="primary" onClick={() => ask("approve", it)}>{tr("Disclose identity")}</Button>
                    <Button variant="danger" onClick={() => ask("reject", it)}>{tr("Decline disclosure")}</Button>
                  </>
                )}
                {next.kind === "complete" && <Button variant="primary" onClick={() => ask("complete", it)}>{tr("Record hire")}</Button>}
                {!it.closedAt && r?.status === "APPROVED" && <Button variant={next.kind === "close" ? "primary" : "secondary"} onClick={() => ask("notHired", it)}>{tr("Record not hired")}</Button>}
                {r?.status === "APPROVED" && !it.closedAt && <Button onClick={() => ask("revoke", it)}>{tr("Revoke disclosure")}</Button>}
              </div>
            );
          })}
          <div className="p4aActionGroup">
            <Button onClick={() => navigate(`/accounts/${data.facility.accountId}`)}>{tr("Open hospital account")}</Button>
            <Button onClick={() => navigate(`/jobs/${data.job.id}`)}>{tr("Open job")}</Button>
          </div>
        </div>
      </Card>
      <Card title={tr("Request")}>
        <MetaList rows={[
          [tr("Status"), <StatusPill value={data.status} kind="hireRequest" />],
          [tr("Submitted"), formatDateTime(data.submittedAt)],
          [tr("Closed"), formatDateTime(data.closedAt)],
          [tr("Coordinator"), data.coordinator?.name ?? "Not assigned"],
        ]} />
      </Card>
      <Card title={tr("History")}><Timeline items={timeline} /></Card>
    </>
  );

  const main = (
    <>
      {error && <ErrorState message={error} onRetry={load} />}
      <Card title={tr("Hospital and job")}>
        <Fields rows={[
          [tr("Hospital"), data.facility.name],
          [tr("Location"), [data.facility.city, data.facility.country].filter(Boolean).join(", ")],
          [tr("Recruiter"), data.facility.officerName],
          [tr("Email"), data.facility.email],
          [tr("Phone"), data.facility.phone],
          [tr("Job"), `${data.job.title} (${data.job.ref})`],
          [tr("Specialty"), data.job.specialty],
          [tr("Job location"), data.job.location],
          data.facilityNote ? ["Note from the hospital", <span className="appNote">{data.facilityNote}</span>, "wide"] : null,
        ]} />
      </Card>
      <Card title={tr("Doctors ({n})", { n: data.items.length })} subtitle={tr("Names and contact details are visible to the platform only. A hospital sees them only after you disclose them.")}>
        {data.items.length === 0 && <p className="uiMuted">{tr("No doctors on this request.")}</p>}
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
                  <StatusPill value={r?.status ?? "PENDING"} kind="identityRelease" />
                  <StatusPill value={it.offer?.status ?? "NONE"} kind="offer" />
                </div>
              </div>
              <Fields rows={[
                [tr("Email"), doc.email],
                [tr("Phone"), doc.phone],
                [tr("Nationality"), doc.nationality],
                it.offer?.offeredAt ? [tr("Offer made"), `${formatDateTime(it.offer.offeredAt)}${it.offer.note ? ` · ${codeText(it.offer.note)}` : ""}`] : null,
                it.offer?.respondedAt ? [tr("Candidate's answer"), `${formatDateTime(it.offer.respondedAt)}${it.offer.responseNote ? ` · ${codeText(it.offer.responseNote)}` : ""}`] : null,
                r?.decidedAt ? [tr("Disclosure decision"), `${formatDateTime(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy.name}` : " (automatic)"}${r.decisionNote ? ` · ${codeText(r.decisionNote)}` : ""}`] : null,
                r?.revokedAt ? ["Revoked", `${formatDateTime(r.revokedAt)}${r.revocationReason ? ` · ${codeText(r.revocationReason)}` : ""}`] : null,
                [tr("Next step"), <span className={next.kind === "decide" || next.kind === "complete" || next.kind === "close" ? "p4aNextNeeds" : undefined}>{next.text}</span>, "wide"],
              ]} />
              <div className="p4aLinks">
                {r?.conversation && <button type="button" className="appsLinkButton" onClick={() => setChatId(r.conversation!.id)}>{r.conversation.status === "READ_ONLY" ? tr("View chat history") : tr("Open chat")}</button>}
                {it.application.id && <button type="button" className="appsLinkButton" onClick={() => navigate(`/applications/${it.application.id}`)}>{tr("Open application")}</button>}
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
        subtitle={tr("{ref} · requested by {hospital} · submitted {date}", { ref: data.job.ref, hospital: data.facility.name, date: formatDateTime(data.submittedAt) })}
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
