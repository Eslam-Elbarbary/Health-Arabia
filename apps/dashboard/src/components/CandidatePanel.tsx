import { tr } from "../i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AdminCandidateDetail } from "../types";
import {
  approveIdentityRelease,
  closeItemWithoutHire,
  completePlacementForItem,
  forwardCandidates,
  getAdminCandidate,
  rejectCandidate,
  rejectIdentityRelease,
  resolveApiUrl,
  revokeIdentityRelease,
} from "../api";
import { useRouter } from "../router";
import { Button, ConfirmDialog, ErrorState, LoadingState, StatusPill, Timeline, type TimelineItem } from "./ui";
import { ConversationModal } from "./ConversationModal";
import { HISTORY_ACTION, formatDate, formatDateTime } from "../lib/format";
import { humanize, type StatusTone } from "../status";

/** Plain-words history for one candidate (job events + hire events). */
const TIMELINE_LABEL: Record<string, string> = {
  ...HISTORY_ACTION,
  APPLICATION_SUBMITTED: "Applied to the job",
  CANDIDATE_FORWARDED: "Sent to the hospital",
  CANDIDATE_REJECTED: "Rejected by the platform",
  CANDIDATE_RECOMMENDED: "Added from the healthcare database",
  RECOMMENDATION_FOLLOWED_BY_APPLICATION: "Applied after being added from the database",
  JOB_CLOSED: "Job closed",
};

function tone(action: string): StatusTone {
  if (/APPROVED|ACCEPTED|COMPLETED|FORWARDED/.test(action)) return "success";
  if (/REJECTED|DECLINED|REVOKED|CLOSED_WITHOUT|CANCEL/.test(action)) return "danger";
  return "info";
}

type Act = "forward" | "reject" | "disclose" | "decline" | "revoke" | "hire" | "notHired";
const ACT_COPY: Record<Act, { title: string; text: string; confirm: string; danger: boolean; label?: string; required?: boolean }> = {
  forward: { title: tr("Send to the hospital?"), text: tr("The hospital sees only the anonymous profile: code, specialty and experience. It never sees how the candidate reached the job."), confirm: tr("Send to hospital"), danger: false },
  reject: { title: tr("Reject this candidate?"), text: tr("They will not be sent to the hospital. Doctors who applied are told they were not selected. The note is internal."), confirm: tr("Reject"), danger: true, label: tr("Internal note") },
  disclose: { title: tr("Disclose this candidate to the hospital?"), text: tr("This is your decision; the doctor is not asked first. The hospital will see the name, contact details, CV and documents, and a three-party chat opens."), confirm: tr("Disclose identity"), danger: false, label: tr("Note for the record") },
  decline: { title: tr("Decline to disclose?"), text: tr("The hospital will not receive the doctor's identity, and this candidate is closed on the hire request."), confirm: tr("Decline disclosure"), danger: true, label: tr("Reason"), required: true },
  revoke: { title: tr("Revoke the disclosure?"), text: tr("The hospital loses access to the identity and documents, and the chat becomes read only. Earlier messages are kept."), confirm: tr("Revoke disclosure"), danger: true, label: tr("Reason"), required: true },
  hire: { title: tr("Record this hire?"), text: tr("The candidate accepted the hospital's offer from their own account. This marks them as hired. It cannot be undone."), confirm: tr("Record hire"), danger: false, label: tr("Note for the record") },
  notHired: { title: tr("Record as not hired?"), text: tr("Closes this candidate. A pending offer is withdrawn; the candidate's own answer is kept as given. The hospital loses access to the identity."), confirm: tr("Record not hired"), danger: true, label: tr("Reason"), required: true },
};

function Row({ k, v }: { k: string; v: ReactNode }) {
  if (v == null || v === "") return null;
  return <div className="appField"><dt>{k}</dt><dd>{v}</dd></div>;
}

/**
 * Side panel for one candidate on one job: next step and its actions, the admin's disclosure decision and the
 * candidate's own offer answer (separate), details, documents and timeline.
 */
export function CandidatePanel({ candidateId, onClose, onChanged }: { candidateId: string; onClose: () => void; onChanged: (message: string) => void }) {
  const { navigate } = useRouter();
  const [c, setC] = useState<AdminCandidateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [act, setAct] = useState<Act | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const load = useCallback(() => getAdminCandidate(candidateId).then((d) => { setC(d); setError(null); }).catch((e) => setError(e.message || tr("Could not load the candidate."))), [candidateId]);
  useEffect(() => { setC(null); void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !act && !chatId && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, act, chatId]);

  const run = async () => {
    if (!c || !act) return;
    const copy = ACT_COPY[act];
    if (copy.required && note.trim().length < 3) { setActError(tr("Please give a reason of at least 3 characters.")); return; }
    setBusy(true);
    setActError(null);
    try {
      const h = c.hire;
      let msg = "";
      if (act === "forward") { await forwardCandidates([c.id]); msg = tr("Sent to {hospital}.", { hospital: c.job.hospital }); }
      if (act === "reject") { await rejectCandidate(c.id, note.trim() || undefined); msg = tr("Candidate rejected."); }
      if (act === "disclose" && h?.disclosure) { await approveIdentityRelease(h.disclosure.id, note.trim() || "Disclosed by the platform."); msg = tr("Identity disclosed. The three-party chat is open."); }
      if (act === "decline" && h?.disclosure) { await rejectIdentityRelease(h.disclosure.id, note.trim()); msg = tr("Disclosure declined."); }
      if (act === "revoke" && h?.disclosure) { await revokeIdentityRelease(h.disclosure.id, note.trim()); msg = tr("Disclosure revoked."); }
      if (act === "hire" && h) { await completePlacementForItem(h.itemId, note.trim() || undefined); msg = tr("Hire recorded."); }
      if (act === "notHired" && h) { await closeItemWithoutHire(h.itemId, note.trim()); msg = tr("Recorded as not hired."); }
      setAct(null);
      setNote("");
      await load();
      onChanged(msg);
    } catch (e: any) {
      setActError(e.message || tr("That action could not be completed."));
    } finally {
      setBusy(false);
    }
  };
  const ask = (a: Act) => { setNote(""); setActError(null); setAct(a); };

  const h = c?.hire ?? null;
  const open = h && !h.closedAt;
  const disclosure = h?.disclosure?.status ?? null;
  const offer = h?.offer.status ?? null;

  // The one next step, in plain words, and the buttons for it.
  let next: { text: string; tone: StatusTone; actions: ReactNode } | null = null;
  if (c) {
    const live = c.job.status === "PUBLISHED";
    if (c.status === "PLATFORM_REVIEW") {
      next = {
        text: live ? tr("Review this applicant. Send them to the hospital or reject.") : tr("The job is not live; this applicant cannot be sent."),
        tone: "warning",
        actions: live && <><Button variant="primary" onClick={() => ask("forward")}>{tr("Send to hospital")}</Button><Button onClick={() => ask("reject")}>{tr("Reject")}</Button></>,
      };
    } else if (c.status === "FORWARDED") {
      next = { text: tr("With the hospital. Nothing to do until they ask to hire this candidate."), tone: "info", actions: null };
    } else if (c.status === "HIRED") {
      next = { text: tr("Hired. Nothing more to do."), tone: "success", actions: null };
    } else if (c.status === "NOT_SELECTED" || c.status === "WITHDRAWN") {
      next = { text: c.decisionNote ? `${humanize(c.status)} · “${c.decisionNote}”` : humanize(c.status), tone: "neutral", actions: null };
    } else if (open && disclosure === "PENDING") {
      next = {
        text: tr("The hospital asked to hire this candidate. Your decision: disclose their identity, or decline."),
        tone: "warning",
        actions: <><Button variant="primary" onClick={() => ask("disclose")}>{tr("Disclose identity")}</Button><Button variant="danger" onClick={() => ask("decline")}>{tr("Decline disclosure")}</Button></>,
      };
    } else if (open && offer === "ACCEPTED") {
      next = { text: tr("The candidate accepted the offer. Record the hire."), tone: "success", actions: <><Button variant="primary" onClick={() => ask("hire")}>{tr("Record hire")}</Button><Button onClick={() => ask("notHired")}>{tr("Record not hired")}</Button></> };
    } else if (open && offer === "DECLINED") {
      next = { text: tr("The candidate declined the offer. Record the outcome."), tone: "danger", actions: <Button variant="primary" onClick={() => ask("notHired")}>{tr("Record not hired")}</Button> };
    } else if (open && offer === "PENDING") {
      next = { text: tr("Waiting for the candidate to accept or decline the hospital's offer. Only the candidate can answer."), tone: "warning", actions: <Button onClick={() => ask("notHired")}>{tr("Record not hired")}</Button> };
    } else if (open && disclosure === "APPROVED") {
      next = { text: tr("Identity disclosed. Waiting for the hospital to make an offer."), tone: "info", actions: <><Button onClick={() => ask("notHired")}>{tr("Record not hired")}</Button><Button onClick={() => ask("revoke")}>{tr("Revoke disclosure")}</Button></> };
    } else {
      next = { text: tr("No action available."), tone: "neutral", actions: null };
    }
  }

  const timeline: TimelineItem[] = (c?.timeline ?? []).map((t, i) => ({
    id: String(i),
    title: TIMELINE_LABEL[t.action] ?? humanize(t.action),
    time: formatDateTime(t.at),
    meta: [t.actor ? tr("by {name}", { name: t.actor }) : null, t.note ? `“${t.note}”` : null].filter(Boolean).join(" · "),
    tone: tone(t.action),
  }));

  return (
    <>
    <div className="modalBackdrop jobDrawerBackdrop" role="presentation" onClick={onClose}>
      <aside className="jobDrawer cpPanel" role="dialog" aria-modal="true" aria-labelledby="cpTitle" onClick={(e) => e.stopPropagation()}>
        <header className="jobDrawerHead">
          <div className="cpHeadText">
            <h2 id="cpTitle" className="uiCardTitle">{c?.doctor.fullName ?? tr("Candidate")}</h2>
            {c && (
              <p className="cpSub">
                <span className="cpCode">{c.candidateCode}</span>
                <span className={`cpSource ${c.source === "RECOMMENDED" ? "cpSourceDb" : ""}`}>{c.source === "APPLIED" ? tr("Applicant") : tr("Database match")}</span>
                <StatusPill value={c.status} kind="candidate" />
              </p>
            )}
          </div>
          <button type="button" className="uiBtnGhost" onClick={onClose} autoFocus aria-label={tr("Close")}>{tr("Close")}</button>
        </header>

        {error && <ErrorState message={error} onRetry={load} />}
        {!c && !error && <LoadingState text={tr("Loading candidate...")} />}

        {c && next && (
          <div className="cpBody">
            <section className={`cpNext cpNext-${next.tone}`} aria-label={tr("Next step")}>
              <span className="cpNextLabel">{tr("Next step")}</span>
              <p className="cpNextText">{next.text}</p>
              {next.actions && <div className="cpNextActions">{next.actions}</div>}
            </section>

            {h && (
              <div className="cpTwo">
                <section className="cpBox">
                  <h3 className="cpBoxTitle">{tr("Identity disclosure")}</h3>
                  <p className="cpBoxHint">{tr("Your decision. The doctor is not asked.")}</p>
                  <StatusPill value={disclosure ?? "PENDING"} kind="identityRelease" />
                  {h.disclosure?.decidedAt && <p className="cpBoxMeta">{formatDateTime(h.disclosure.decidedAt)}{h.disclosure.decisionNote ? ` · “${h.disclosure.decisionNote}”` : ""}</p>}
                  {h.disclosure?.conversationId && (
                    <button type="button" className="appsLinkButton" onClick={() => setChatId(h.disclosure!.conversationId!)}>
                      {h.disclosure.conversationStatus === "READ_ONLY" ? tr("View chat history") : tr("Open chat")}
                    </button>
                  )}
                </section>
                <section className="cpBox">
                  <h3 className="cpBoxTitle">{tr("Offer and candidate's answer")}</h3>
                  <p className="cpBoxHint">{tr("The hospital makes the offer. Only the candidate accepts or declines.")}</p>
                  <StatusPill value={offer ?? "NONE"} kind="offer" />
                  {h.offer.offeredAt && <p className="cpBoxMeta">{tr("Offered {date}", { date: formatDateTime(h.offer.offeredAt) })}{h.offer.note ? ` · “${h.offer.note}”` : ""}</p>}
                  {h.offer.respondedAt && <p className="cpBoxMeta">{tr("Answered {date}", { date: formatDateTime(h.offer.respondedAt) })}{h.offer.responseNote ? ` · “${h.offer.responseNote}”` : ""}</p>}
                </section>
              </div>
            )}

            <section className="cpSection">
              <h3 className="appSubheading">{tr("Details")}</h3>
              <dl className="appFields jobDrawerFields">
                <Row k={tr("Specialty")} v={c.doctor.specialty} />
                <Row k={tr("Job category · required rank")} v={[c.job.category, c.job.level].filter(Boolean).join(" · ") || null} />
                <Row k={tr("Professional rank")} v={c.classification?.professionalLevel ? `${c.classification.professionalLevel}${c.classification.levelPending ? ` (${tr("pending approval; approved rank: {r}", { r: c.classification.approvedLevel ?? tr("not set") })})` : ""}` : tr("Not set")} />
                <Row k={tr("Rank match")} v={c.classification?.levelMatch?.label ?? null} />
                <Row k={tr("Experience")} v={c.doctor.yearsOfExperience != null ? tr("{n} years", { n: c.doctor.yearsOfExperience }) : null} />
                <Row k={tr("Current title")} v={c.doctor.jobTitle} />
                <Row k={tr("Email")} v={c.doctor.email ? <span dir="ltr">{c.doctor.email}</span> : null} />
                <Row k={tr("Phone")} v={c.doctor.phone ? <span dir="ltr">{c.doctor.phone}</span> : null} />
                <Row k={tr("Nationality")} v={c.doctor.nationality} />
                <Row k={tr("Lives in")} v={c.doctor.residence} />
                <Row k={tr("How they came")} v={c.source === "APPLIED" ? tr("Applied on {date}", { date: formatDate(c.appliedAt ?? c.createdAt) }) : tr("Added from the database on {date}", { date: formatDate(c.createdAt) })} />
                <Row k={tr("Sent to the hospital")} v={c.forwardedAt ? formatDate(c.forwardedAt) : tr("Not sent")} />
              </dl>
              <p className="appHint">{tr("Only you see how the candidate came. The hospital sees the same anonymous profile for applicants and database matches.")}</p>
            </section>

            <section className="cpSection">
              <h3 className="appSubheading">{tr("Documents ({n})", { n: c.documents.length })}</h3>
              {c.documents.length === 0 ? <p className="uiMuted">{tr("No documents uploaded.")}</p> : (
                <ul className="cpDocs">
                  {c.documents.map((d) => (
                    <li key={d.id}>
                      <a className="appFileLink" href={resolveApiUrl(d.url) ?? "#"} target="_blank" rel="noreferrer">{d.label}</a>
                      <span className="uiMuted"> · {d.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="cpSection">
              <h3 className="appSubheading">{tr("Timeline")}</h3>
              <Timeline items={timeline} />
            </section>

            <div className="cpLinks">
              {h && <button type="button" className="appsLinkButton" onClick={() => navigate(`/hire-requests/${h.hireRequestId}`)}>{tr("Open hire request")}</button>}
              {c.applicationId && <button type="button" className="appsLinkButton" onClick={() => navigate(`/applications/${c.applicationId}`)}>{tr("Open application")}</button>}
              <button type="button" className="appsLinkButton" onClick={() => navigate(`/healthcare-database/${c.doctor.id}`)}>{tr("Open full profile")}</button>
            </div>
          </div>
        )}
      </aside>
    </div>

      {act && c && (
        <ConfirmDialog
          title={ACT_COPY[act].title}
          message={<>{ACT_COPY[act].text}<br /><strong>{c.doctor.fullName} · {c.candidateCode}</strong></>}
          confirmLabel={ACT_COPY[act].confirm}
          danger={ACT_COPY[act].danger}
          busy={busy}
          error={actError}
          reasonLabel={ACT_COPY[act].label}
          reasonRequired={ACT_COPY[act].required}
          reason={note}
          onReason={setNote}
          onConfirm={run}
          onCancel={() => !busy && setAct(null)}
        />
      )}
      {chatId && <ConversationModal conversationId={chatId} onClose={() => { setChatId(null); void load(); }} />}
    </>
  );
}
