import { tr } from "../i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AdminCandidateDetail } from "../types";
import {
  closeItemWithoutHire,
  completePlacementForItem,
  forwardCandidates,
  getAdminCandidate,
  rejectCandidate,
  resolveApiUrl,
  setRecruitmentPermissions,
} from "../api";
import { useRouter } from "../router";
import { Button, ConfirmDialog, ErrorState, LoadingState, StatusPill, Timeline, type TimelineItem } from "./ui";
import { ConversationModal } from "./ConversationModal";
import { formatDate, formatDateTime } from "../lib/format";
import { humanize } from "../status";
import { ACTION_LABEL, STAGE_TONE, TIMELINE_LABEL, describeChanges, offerLabel, offerTone, outcomeLabel, sourceLabel, stageLabel, timelineTone } from "../lib/recruitment";

type PermKey = "doctorIdentity" | "hospitalIdentity" | "communication";
type Dialog =
  | { kind: "forward" }
  | { kind: "reject" }
  | { kind: "hire" }
  | { kind: "close" }
  | { kind: "privacy"; key: PermKey; value: boolean };

const PERM_TEXT: Record<PermKey, { label: string; help: string; on: string; off: string }> = {
  doctorIdentity: {
    label: tr("Reveal doctor identity to hospital"),
    help: tr("The hospital sees the doctor's name, profile, CV and professional documents."),
    on: tr("The hospital will see the doctor's name, profile, CV and professional documents for this job."),
    off: tr("The hospital immediately loses access to the doctor's profile, CV and documents. Communication is paused. The case stays open."),
  },
  hospitalIdentity: {
    label: tr("Reveal hospital identity to doctor"),
    help: tr("The doctor sees the hospital's name and logo for this job."),
    on: tr("The doctor will see the hospital's name and logo for this job."),
    off: tr("The doctor no longer sees the hospital's identity. Communication is paused. The case stays open."),
  },
  communication: {
    label: tr("Enable communication"),
    help: tr("Chat between the doctor and the hospital, inside Health Arabia. Needs both identities."),
    on: tr("The doctor and the hospital can message each other inside Health Arabia."),
    off: tr("New messages are paused. Earlier messages are kept."),
  },
};

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rpSection">
      <div className="rpSectionHead">
        <h3 className="rpSectionTitle">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  if (v == null || v === "") return null;
  return <div className="appField"><dt>{k}</dt><dd>{v}</dd></div>;
}

/**
 * One recruitment case, end to end: summary, the backend's next action, the three privacy switches,
 * offer (read-only for the admin), communication, documents, timeline and the final outcome.
 * Every action is offered only when the API lists it in availableActions; the API re-checks everything.
 */
export function RecruitmentPanel({ candidateId, onClose, onChanged }: { candidateId: string; onClose: () => void; onChanged: (message: string) => void }) {
  const { navigate } = useRouter();
  const [c, setC] = useState<AdminCandidateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const load = useCallback(
    () => getAdminCandidate(candidateId).then((d) => { setC(d); setError(null); }).catch((e) => setError(e.message || tr("Could not load the candidate."))),
    [candidateId],
  );
  useEffect(() => { setC(null); void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !dialog && !chatId && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, dialog, chatId]);

  const can = (action: string) => !!c?.availableActions.includes(action);
  const open = (d: Dialog) => { setNote(""); setDialogError(null); setDialog(d); };

  const run = async () => {
    if (!c || !dialog || busy) return;
    if (dialog.kind === "close" && note.trim().length < 3) { setDialogError(tr("Please give a reason of at least 3 characters.")); return; }
    setBusy(true);
    setDialogError(null);
    try {
      let msg = "";
      const h = c.hire;
      if (dialog.kind === "forward") { await forwardCandidates([c.id]); msg = tr("Sent to {hospital}.", { hospital: c.job.hospital }); }
      if (dialog.kind === "reject") { await rejectCandidate(c.id, note.trim() || undefined); msg = tr("Candidate rejected."); }
      if (dialog.kind === "hire" && h) { await completePlacementForItem(h.itemId, note.trim() || undefined); msg = tr("Hire recorded."); }
      if (dialog.kind === "close" && h) { await closeItemWithoutHire(h.itemId, note.trim()); msg = tr("Recruitment closed."); }
      if (dialog.kind === "privacy" && h?.disclosure) {
        const r = await setRecruitmentPermissions(h.disclosure.id, { [dialog.key]: dialog.value, ...(note.trim() ? { note: note.trim() } : {}) });
        msg = r.offerWithdrawn ? tr("Privacy updated. The pending offer was withdrawn.") : tr("Privacy updated.");
      }
      setDialog(null);
      await load();
      onChanged(msg);
    } catch (e: any) {
      setDialogError(e.message || tr("That action could not be completed."));
    } finally {
      setBusy(false);
    }
  };

  const h = c?.hire ?? null;
  const perms = c?.permissions;
  const completed = c?.stage === "COMPLETED";
  const offer = h?.offer.status ?? null;

  // The single primary action returned by the backend.
  const primary = (() => {
    if (!c || completed) return null;
    switch (c.nextAction) {
      case "REVIEW_CANDIDATE":
        return (
          <>
            {can("FORWARD_TO_HOSPITAL") && <Button variant="primary" onClick={() => open({ kind: "forward" })}>{tr("Send to hospital")}</Button>}
            {can("REJECT_CANDIDATE") && <Button onClick={() => open({ kind: "reject" })}>{tr("Reject")}</Button>}
          </>
        );
      case "GRANT_DOCTOR_IDENTITY":
        return <Button variant="primary" onClick={() => open({ kind: "privacy", key: "doctorIdentity", value: true })}>{ACTION_LABEL.GRANT_DOCTOR_IDENTITY}</Button>;
      case "GRANT_HOSPITAL_IDENTITY":
        return <Button variant="primary" onClick={() => open({ kind: "privacy", key: "hospitalIdentity", value: true })}>{ACTION_LABEL.GRANT_HOSPITAL_IDENTITY}</Button>;
      case "RECORD_HIRE":
        return <Button variant="primary" onClick={() => open({ kind: "hire" })}>{ACTION_LABEL.RECORD_HIRE}</Button>;
      case "CLOSE_CASE":
        return <Button variant="primary" onClick={() => open({ kind: "close" })}>{ACTION_LABEL.CLOSE_CASE}</Button>;
      default:
        return null;
    }
  })();

  const waitingText = !c
    ? ""
    : completed
      ? tr("This case is completed and archived. It is read-only.")
      : c.nextAction === "REVIEW_CANDIDATE" ? tr("Review this candidate: send them to the hospital or reject.")
      : c.nextAction === "GRANT_DOCTOR_IDENTITY" ? tr("The hospital is interested. Decide whether to reveal the doctor to the hospital.")
      : c.nextAction === "GRANT_HOSPITAL_IDENTITY" ? tr("Reveal the hospital to the doctor so the hospital can make an offer.")
      : c.nextAction === "RECORD_HIRE" ? tr("The candidate accepted the offer. Record the hire.")
      : c.nextAction === "CLOSE_CASE" ? tr("The candidate declined the offer. Close the recruitment with a reason.")
      : c.waitingFor === "HOSPITAL" ? (c.stage === "MATCHING" ? tr("With the hospital. Waiting for its decision.") : tr("Waiting for the hospital to make an offer."))
      : c.waitingFor === "DOCTOR" ? tr("Waiting for the candidate to answer the offer. Only the candidate can accept or decline.")
      : tr("No action needed right now.");

  const dialogCopy = (() => {
    if (!dialog || !c) return null;
    switch (dialog.kind) {
      case "forward": return { title: tr("Send to the hospital?"), text: tr("The hospital sees only the anonymous profile. It never sees how the candidate reached the job."), confirm: tr("Send to hospital"), danger: false, label: undefined, required: false };
      case "reject": return { title: tr("Reject this candidate?"), text: tr("They will not be sent to the hospital. Doctors who applied are told they were not selected. The note is internal."), confirm: tr("Reject"), danger: true, label: tr("Internal note"), required: false };
      case "hire": return { title: tr("Record this hire?"), text: tr("The candidate accepted the hospital's offer from their own account. The case is completed and archived. This cannot be undone."), confirm: tr("Record hire"), danger: false, label: tr("Note for the record"), required: false };
      case "close": return { title: tr("Close this recruitment?"), text: tr("The case is completed without a hire and archived. A pending offer is withdrawn; the candidate's own answer is kept. Both sides are told without the reason."), confirm: tr("Close recruitment"), danger: true, label: tr("Reason (required)"), required: true };
      case "privacy": {
        const t = PERM_TEXT[dialog.key];
        const withdrawsOffer = !dialog.value && dialog.key !== "communication" && offer === "PENDING";
        return {
          title: dialog.value ? (dialog.key === "communication" ? tr("Enable communication?") : tr("Reveal identity?")) : (dialog.key === "communication" ? tr("Pause communication?") : tr("Hide identity?")),
          text: `${dialog.value ? t.on : t.off}${withdrawsOffer ? " " + tr("The pending employment offer will be withdrawn and both sides will be told.") : ""}`,
          confirm: dialog.value ? tr("Confirm") : (withdrawsOffer ? tr("Hide and withdraw offer") : tr("Confirm")),
          danger: !dialog.value,
          label: tr("Note for the record"),
          required: false,
        };
      }
    }
  })();

  const timeline: TimelineItem[] = (c?.timeline ?? []).map((t, i) => ({
    id: String(i),
    title: `${TIMELINE_LABEL[t.action] ?? humanize(t.action)}${t.changes?.length ? `: ${describeChanges(t.changes)}` : ""}`,
    time: formatDateTime(t.at),
    meta: [t.actor ? tr("by {name}", { name: t.actor }) : null, t.note ? `“${t.note}”` : null].filter(Boolean).join(" · "),
    tone: timelineTone(t.action),
  }));

  const switchRow = (key: PermKey, value: boolean, disabledReason: string | null) => {
    const t = PERM_TEXT[key];
    const disabled = !!disabledReason || busy;
    return (
      <div className="rpSwitchRow" key={key}>
        <div className="rpSwitchText">
          <span className="rpSwitchLabel" id={`rp-${key}`}>{t.label}</span>
          <span className="rpSwitchHelp">{disabledReason ?? t.help}</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-labelledby={`rp-${key}`}
          className={`rpSwitch ${value ? "rpSwitchOn" : ""}`}
          disabled={disabled}
          onClick={() => open({ kind: "privacy", key, value: !value })}
        >
          <span className="rpSwitchKnob" />
        </button>
      </div>
    );
  };

  const docsBy = (cats: string[]) => (c?.documents ?? []).filter((d) => cats.includes(d.category));

  return (
    <>
      <div className="modalBackdrop jobDrawerBackdrop" role="presentation" onClick={onClose}>
        <aside className="jobDrawer rpPanel" role="dialog" aria-modal="true" aria-labelledby="rpTitle" onClick={(e) => e.stopPropagation()}>
          <header className="jobDrawerHead">
            <div className="rpHeadText">
              <h2 id="rpTitle" className="uiCardTitle">{c?.doctor.fullName ?? tr("Candidate")}</h2>
              {c && (
                <p className="rpSub">
                  <StatusPill value={c.stage} label={stageLabel(c.stage)} tone={STAGE_TONE[c.stage]} />
                  {c.outcome && <StatusPill value={c.outcome} label={outcomeLabel(c.outcome)} tone={c.outcome === "HIRED" ? "success" : "neutral"} />}
                  <span className={`cpSource ${c.source === "RECOMMENDED" ? "cpSourceDb" : ""}`} title={tr("Visible to Health Arabia only")}>{sourceLabel(c.source)}</span>
                  <span className="cpCode">{c.candidateCode}</span>
                </p>
              )}
            </div>
            <button type="button" className="uiBtnGhost" onClick={onClose} autoFocus aria-label={tr("Close")}>{tr("Close")}</button>
          </header>

          {error && <ErrorState message={error} onRetry={load} />}
          {!c && !error && <LoadingState text={tr("Loading candidate...")} />}

          {c && (
            <div className="rpBody">
              {/* Summary */}
              <dl className="appFields rpSummary">
                <Row k={tr("Specialty")} v={c.doctor.specialty} />
                <Row k={tr("Experience")} v={c.doctor.yearsOfExperience != null ? tr("{n} years", { n: c.doctor.yearsOfExperience }) : null} />
                <Row k={tr("Hospital")} v={c.job.hospital} />
                <Row k={tr("Job")} v={<button type="button" className="appsLinkButton" onClick={() => navigate(`/jobs/${c.job.id}`)}>{c.job.title}</button>} />
                <Row k={tr("How they came")} v={c.source === "APPLIED" ? tr("Applied on {date}", { date: formatDate(c.appliedAt ?? c.createdAt) }) : tr("Added from the database on {date}", { date: formatDate(c.createdAt) })} />
                <Row
                  k={tr("Records")}
                  v={
                    <span className="rpLinks">
                      {c.applicationId && <button type="button" className="appsLinkButton" onClick={() => navigate(`/applications/${c.applicationId}`)}>{tr("Open application")}</button>}
                      <button type="button" className="appsLinkButton" onClick={() => navigate(`/healthcare-database/${c.doctor.id}`)}>{tr("Open full profile")}</button>
                    </span>
                  }
                />
              </dl>

              {/* Primary next action */}
              <section className={`cpNext ${completed ? "" : c.nextAction ? "cpNext-warning" : "cpNext-info"}`} aria-label={tr("Next step")}>
                <span className="cpNextLabel">{tr("Next step")}</span>
                <p className="cpNextText">{waitingText}</p>
                {primary && <div className="cpNextActions">{primary}</div>}
                {c.anomaly && <p className="rpAnomaly">{tr("This case has inconsistent legacy data. Check the hire request.")}</p>}
              </section>

              {/* Privacy */}
              {h?.disclosure && perms && (
                <Section title={tr("Privacy")} aside={<span className="rpMuted">{tr("Independent from the stage")}</span>}>
                  {switchRow("doctorIdentity", perms.doctorIdentityVisible, completed ? tr("Completed cases are archived.") : null)}
                  {switchRow("hospitalIdentity", perms.hospitalIdentityVisible, completed ? tr("Completed cases are archived.") : null)}
                  {switchRow(
                    "communication",
                    perms.communicationEnabled,
                    completed ? tr("Completed cases are archived.") : !(perms.doctorIdentityVisible && perms.hospitalIdentityVisible) && !perms.communicationEnabled ? tr("Reveal both identities first.") : null,
                  )}
                </Section>
              )}

              {/* Offer */}
              {h && (
                <Section title={tr("Employment offer")}>
                  {offer ? (
                    <dl className="appFields rpSummary">
                      <Row k={tr("Status")} v={<StatusPill value={offer} label={offerLabel(offer)} tone={offerTone(offer)} />} />
                      <Row k={tr("Made on")} v={h.offer.offeredAt ? formatDateTime(h.offer.offeredAt) : null} />
                      <Row k={tr("Offer details")} v={h.offer.note} />
                      <Row k={tr("Candidate's answer")} v={h.offer.respondedAt ? `${offerLabel(offer)} · ${formatDateTime(h.offer.respondedAt)}` : null} />
                      <Row k={tr("Candidate's note")} v={h.offer.responseNote} />
                    </dl>
                  ) : (
                    <p className="rpMuted">{tr("No offer yet. The hospital can make one once both identities are revealed.")}</p>
                  )}
                  <p className="appHint">{tr("Only the candidate can accept or decline, from their own account.")}</p>
                </Section>
              )}

              {/* Communication */}
              {h && (
                <Section title={tr("Communication")}>
                  <p className="rpMuted">
                    {perms?.communicationEnabled ? tr("Communication is enabled inside Health Arabia.") : h.disclosure?.conversationId ? tr("Communication is paused. Earlier messages are kept.") : tr("Communication is not enabled.")}
                  </p>
                  {h.disclosure?.conversationId && (
                    <Button onClick={() => setChatId(h.disclosure!.conversationId!)}>{tr("Open conversation")}</Button>
                  )}
                </Section>
              )}

              {/* Documents */}
              <Section title={tr("Documents")} aside={<span className="rpMuted">{tr("Shared with the hospital only while the doctor is revealed")}</span>}>
                {c.documents.length === 0 && c.licenses.length === 0 ? (
                  <p className="rpMuted">{tr("No documents uploaded.")}</p>
                ) : (
                  <div className="rpDocs">
                    {[
                      [tr("Profile CV"), docsBy(["CV"])],
                      [tr("Professional certificates"), docsBy(["CERTIFICATE"])],
                      [tr("Qualifications"), docsBy(["DATAFLOW"])],
                      [tr("Application documents (admin only)"), docsBy(["APPLICATION"])],
                    ].map(([label, list]) =>
                      (list as AdminCandidateDetail["documents"]).length ? (
                        <div key={label as string} className="rpDocGroup">
                          <h4 className="rpDocTitle">{label as string}</h4>
                          <ul className="cpDocs">
                            {(list as AdminCandidateDetail["documents"]).map((d) => (
                              <li key={d.id}>
                                <a className="appFileLink" href={resolveApiUrl(d.url) ?? "#"} target="_blank" rel="noreferrer">{d.label}</a>
                                <span className="rpMuted"> · {d.name}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null,
                    )}
                    {c.licenses.length > 0 && (
                      <div className="rpDocGroup">
                        <h4 className="rpDocTitle">{tr("Medical licenses")}</h4>
                        <ul className="cpDocs">
                          {c.licenses.map((l, i) => (
                            <li key={i}>
                              {l.licenseType ?? "—"}
                              <span className="rpMuted"> · {[l.issuingAuthority, l.registrationNumber, l.expiryDate ? tr("expires {date}", { date: formatDate(l.expiryDate) }) : null].filter(Boolean).join(" · ")}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </Section>

              {/* Timeline */}
              <Section title={tr("Activity")}>
                <Timeline items={timeline} />
              </Section>

              {/* Final outcome */}
              <Section title={tr("Final outcome")}>
                {completed ? (
                  <p className="rpMuted">{outcomeLabel(c.outcome)}{c.decisionNote ? ` · “${c.decisionNote}”` : ""}</p>
                ) : (
                  <div className="cpNextActions">
                    <Button variant={c.nextAction === "RECORD_HIRE" ? "primary" : "secondary"} disabled={!can("RECORD_HIRE")} onClick={() => open({ kind: "hire" })} title={can("RECORD_HIRE") ? undefined : tr("Available after the candidate accepts an offer")}>
                      {tr("Record hire")}
                    </Button>
                    <Button variant="danger" disabled={!can("CLOSE_CASE")} onClick={() => open({ kind: "close" })}>{tr("Close recruitment")}</Button>
                  </div>
                )}
              </Section>
            </div>
          )}
        </aside>
      </div>

      {dialog && dialogCopy && c && (
        <ConfirmDialog
          title={dialogCopy.title}
          message={<>{dialogCopy.text}<br /><strong>{c.doctor.fullName} · {c.job.title}</strong></>}
          confirmLabel={dialogCopy.confirm}
          danger={dialogCopy.danger}
          busy={busy}
          error={dialogError}
          reasonLabel={dialogCopy.label}
          reasonRequired={dialogCopy.required}
          reason={note}
          onReason={setNote}
          onConfirm={run}
          onCancel={() => !busy && setDialog(null)}
        />
      )}
      {chatId && <ConversationModal conversationId={chatId} onClose={() => { setChatId(null); void load(); }} />}
    </>
  );
}
