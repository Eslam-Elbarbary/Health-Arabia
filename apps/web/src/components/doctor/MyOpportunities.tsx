"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Briefcase, Lock, Messages1 } from "iconsax-react";
import styles from "@/components/portal/portal.module.css";
import s from "./opportunities.module.css";

// Loaded only when a chat is opened.
const ThreePartyChatModal = dynamic(() => import("@/components/chat/ThreePartyChatModal").then((m) => m.ThreePartyChatModal), { ssr: false });

type Stage = "MATCHING" | "DISCUSSION" | "OFFER" | "COMPLETED";

/** One row of GET /api/doctor/opportunities (one per job candidacy: applications and selected matches). */
export interface Opportunity {
  candidateId: string;
  candidateCode: string;
  hireRequestItemId: string | null;
  job: { id: string; ref: string; title: string; specialty: string | null; category?: string | null; level?: string | null; employmentType: string | null; location: string };
  hospital: { identityVisible: boolean; name: string; logoUrl: string | null; type: string | null };
  since: string;
  displayStatus: "UNDER_REVIEW" | "OFFER_RECEIVED" | "HIRED" | "NOT_SELECTED" | "WITHDRAWN";
  completedAt: string | null;
  offer: {
    status: "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";
    offeredAt: string | null;
    note: string | null;
    respondedAt: string | null;
    responseNote: string | null;
    canRespond: boolean;
  } | null;
  conversationId: string | null;
  stage: Stage;
  outcome: "HIRED" | "CLOSED_WITHOUT_HIRE" | null;
  permissions: { doctorIdentityVisible: boolean; hospitalIdentityVisible: boolean; communicationEnabled: boolean };
  waitingFor: "ADMIN" | "HOSPITAL" | "DOCTOR" | null;
  nextAction: string | null;
  availableActions: string[];
}

const STAGES: Array<{ key: Stage; label: string; hint: string }> = [
  { key: "MATCHING", label: "Matching", hint: "Your applications and matches under review. Hospitals see you anonymously." },
  { key: "DISCUSSION", label: "Discussion", hint: "A hospital is interested. Health Arabia shares details and opens chat when ready." },
  { key: "OFFER", label: "Offer", hint: "Employment offers. Only you can accept or decline, and your answer is final." },
  { key: "COMPLETED", label: "Completed", hint: "Closed opportunities. Read only." },
];

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

// Labels from the API-derived stage and status (no state logic of our own).
function statusOf(o: Opportunity): { label: string; tone: string } {
  switch (o.stage) {
    case "COMPLETED":
      if (o.outcome === "HIRED") return { label: "Hired", tone: styles.badgeSuccess };
      return { label: o.displayStatus === "WITHDRAWN" ? "Withdrawn" : "Not selected", tone: styles.badgeNeutral };
    case "OFFER":
      if (o.offer?.status === "ACCEPTED") return { label: "You accepted", tone: styles.badgeSuccess };
      if (o.offer?.status === "DECLINED") return { label: "You declined", tone: styles.badgeNeutral };
      return { label: "Offer waiting for your answer", tone: styles.badgeWarning };
    case "DISCUSSION":
      return { label: o.permissions.hospitalIdentityVisible ? "In discussion" : "In progress", tone: styles.badgeInfo };
    default:
      return { label: "Under review", tone: styles.badgeNeutral };
  }
}

function nextStepOf(o: Opportunity): string {
  if (o.stage === "COMPLETED") return o.outcome === "HIRED" ? "Placement complete." : "This opportunity is closed.";
  if (o.nextAction === "ACCEPT_OFFER") return "Your answer is needed: accept or decline the offer.";
  if (o.stage === "OFFER" && o.offer?.status === "ACCEPTED") return "Health Arabia is completing your placement.";
  if (o.stage === "OFFER" && o.offer?.status === "DECLINED") return "Health Arabia will close this opportunity.";
  if (o.stage === "DISCUSSION") return o.availableActions.includes("OPEN_CHAT") ? "You can talk with the hospital and our team in the chat." : "Nothing to do now. We will update you here.";
  return "Nothing to do now. We will update you here.";
}

/** `unreadBy`: unread message count per conversation id (from useUnreadMessages in the page). */
export function MyOpportunities({ unreadBy = {} }: { unreadBy?: Record<string, number> }) {
  const [items, setItems] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [answering, setAnswering] = useState<{ o: Opportunity; answer: "accept" | "decline" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/doctor/opportunities", { credentials: "include" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || "Could not load your opportunities.");
    const list: Opportunity[] = json.opportunities ?? [];
    setItems(list);
    // Permissions can be revoked at any time: drop anything the fresh data no longer allows.
    setChatId((id) => (id && list.some((o) => o.stage !== "COMPLETED" && o.conversationId === id) ? id : null));
    setAnswering((a) => {
      if (!a) return a;
      const fresh = list.find((o) => o.candidateId === a.o.candidateId);
      if (fresh?.offer?.canRespond) return { ...a, o: fresh };
      setNotice("This offer changed and can no longer be answered.");
      return null;
    });
    return list;
  }, []);

  useEffect(() => {
    load()
      .then((list) => setStage((cur) => cur ?? (list.some((o) => o.nextAction === "ACCEPT_OFFER") ? "OFFER" : STAGES.find((st) => list.some((o) => o.stage === st.key))?.key ?? "MATCHING")))
      .catch((e) => setError(e.message));
    // Refresh when the tab regains focus and every minute, so revoked details disappear.
    const onFocus = () => document.visibilityState === "visible" && load().catch(() => {});
    document.addEventListener("visibilitychange", onFocus);
    const t = window.setInterval(onFocus, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(t);
    };
  }, [load]);

  if (error) return <p className={styles.emptyInline}>{error}</p>;
  if (!items || !stage) return <p className={styles.emptyInline}>Loading your opportunities…</p>;

  const toAnswer = items.filter((o) => o.nextAction === "ACCEPT_OFFER").length;
  const rows = items.filter((o) => (needsAnswer ? o.nextAction === "ACCEPT_OFFER" : o.stage === stage));

  return (
    <section aria-labelledby="opps-heading" data-testid="my-opportunities">
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle} id="opps-heading">
          My Opportunities ({items.length})
        </h2>
      </div>

      {notice && (
        <div className={`${styles.notice} ${styles.noticeInfo}`} role="status">
          <p className={`${styles.noticeBody} ${styles.noticeText}`}>{notice}</p>
          <button type="button" className={styles.noticeDismiss} onClick={() => setNotice(null)} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className={styles.emptyStateWrap}>
          <span className={styles.stateIcon} aria-hidden="true">
            <Briefcase size={26} color="currentColor" variant="Outline" />
          </span>
          <p className={styles.stateText}>No opportunities yet. Apply to a job, or wait for Health Arabia to match you.</p>
          <Link href="/jobs" className={`${styles.btnSolidTeal} ${styles.stateAction}`}>
            Explore Open Jobs
          </Link>
        </div>
      ) : (
        <>
          <div className={s.toolbar}>
            <div className={s.tabs} role="tablist" aria-label="Opportunity stage">
              {STAGES.map((st) => (
                <button
                  key={st.key}
                  type="button"
                  role="tab"
                  aria-selected={!needsAnswer && stage === st.key}
                  className={`${s.tab} ${!needsAnswer && stage === st.key ? s.tabActive : ""}`}
                  onClick={() => {
                    setNeedsAnswer(false);
                    setStage(st.key);
                  }}
                >
                  {st.label}
                  <span className={s.count}>{items.filter((o) => o.stage === st.key).length}</span>
                </button>
              ))}
            </div>
            <label className={s.filter}>
              <input type="checkbox" checked={needsAnswer} onChange={(e) => setNeedsAnswer(e.target.checked)} disabled={toAnswer === 0 && !needsAnswer} />
              Needs my answer ({toAnswer})
            </label>
          </div>
          <p className={s.hint}>{needsAnswer ? "Offers waiting for your answer." : STAGES.find((x) => x.key === stage)!.hint}</p>

          {rows.length === 0 ? (
            <p className={styles.emptyInline}>Nothing here right now.</p>
          ) : (
            <div className={s.list}>
              {rows.map((o) => {
                const st = statusOf(o);
                const done = o.stage === "COMPLETED";
                const canChat = !done && o.availableActions.includes("OPEN_CHAT") && !!o.conversationId;
                const history = !done && !canChat && !!o.conversationId;
                return (
                  <article
                    key={o.candidateId}
                    data-testid="opportunity-card"
                    data-stage={o.stage}
                    data-job={o.job.ref}
                    className={`${styles.consentCard} ${o.nextAction === "ACCEPT_OFFER" ? styles.consentCardActive : ""}`}
                  >
                    <div className={styles.consentHead}>
                      <div>
                        <div className={styles.consentTitleRow}>
                          <span className={styles.consentRef}>{o.job.ref}</span>
                          <h3 className={styles.consentTitle}>{o.job.title}</h3>
                        </div>
                        <span className={styles.consentMeta}>
                          <span className={s.hospital} data-testid="hospital">
                            {o.hospital.identityVisible ? (
                              <>
                                {o.hospital.logoUrl && <img src={o.hospital.logoUrl} alt="" className={s.logo} />}
                                {o.hospital.name}
                                {o.hospital.type ? ` · ${o.hospital.type}` : ""}
                              </>
                            ) : (
                              <>
                                <Lock size={14} color="currentColor" aria-hidden="true" />
                                {o.hospital.name}
                              </>
                            )}
                          </span>
                          {" • "}
                          {(o.job.category || o.job.level) && <>{[o.job.category, o.job.level].filter(Boolean).join(" · ")}{" • "}</>}
                          {o.job.location} • {done ? `Closed ${fmt(o.completedAt ?? o.since)}` : `Since ${fmt(o.since)}`}
                        </span>
                      </div>
                      <span className={`${styles.badge} ${st.tone}`}>{st.label}</span>
                    </div>

                    <p className={s.next}>{nextStepOf(o)}</p>

                    {o.offer && o.offer.status !== "WITHDRAWN" && (
                      <div className={s.answer}>
                        Offer sent {fmt(o.offer.offeredAt)}
                        {o.offer.note ? <>: {o.offer.note}</> : null}
                        {o.offer.respondedAt && (
                          <>
                            <br />
                            You {o.offer.status === "ACCEPTED" ? "accepted" : "declined"} on {fmt(o.offer.respondedAt)}
                            {o.offer.responseNote ? ` — “${o.offer.responseNote}”` : ""}. This answer cannot be changed.
                          </>
                        )}
                      </div>
                    )}
                    {o.offer?.status === "WITHDRAWN" && !done && <div className={s.answer}>The hospital withdrew its offer.</div>}

                    <div className={styles.consentActions}>
                      {o.offer?.canRespond && o.availableActions.includes("ACCEPT_OFFER") && (
                        <>
                          <button type="button" className={styles.btnSolidTeal} onClick={() => setAnswering({ o, answer: "accept" })}>
                            Accept offer
                          </button>
                          <button type="button" className={styles.btnQuiet} onClick={() => setAnswering({ o, answer: "decline" })}>
                            Decline offer
                          </button>
                        </>
                      )}
                      {(canChat || history) && (
                        <button type="button" className={styles.btnNavy} onClick={() => setChatId(o.conversationId)}>
                          <Messages1 size={18} color="currentColor" variant="Bold" />
                          <span>{canChat ? "Open chat" : "View chat history"}</span>
                          {(unreadBy[o.conversationId ?? ""] ?? 0) > 0 && <span role="status" aria-label={`${unreadBy[o.conversationId ?? ""]} unread messages`} style={{ marginLeft: 6, minWidth: 20, padding: "0 6px", borderRadius: 10, background: "#dc2626", color: "#fff", fontSize: 12, fontWeight: 700, lineHeight: "20px", textAlign: "center" }}>{unreadBy[o.conversationId ?? ""]}</span>}
                        </button>
                      )}
                      <Link href={`/jobs/${o.job.id}`} className={styles.btnQuiet}>
                        View job
                      </Link>
                      {done && <span className={s.readOnly}>Read only</span>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {answering && (
        <OfferAnswerDialog
          o={answering.o}
          answer={answering.answer}
          onClose={() => setAnswering(null)}
          onDone={async (msg) => {
            setAnswering(null);
            setNotice(msg);
            await load().catch(() => {});
          }}
        />
      )}
      {chatId && <ThreePartyChatModal conversationId={chatId} currentUserRole="DOCTOR" onClose={() => setChatId(null)} />}
    </section>
  );
}

/** Accept / decline dialog. The answer is final: the API only accepts it while the offer is pending. */
function OfferAnswerDialog({
  o,
  answer,
  onClose,
  onDone,
}: {
  o: Opportunity;
  answer: "accept" | "decline";
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = answer === "accept";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    box.current?.querySelector<HTMLElement>("textarea")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/doctor/offers/${o.hireRequestItemId}/${answer}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ note: note.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Could not save your answer.");
      onDone(json.message || (accept ? "You accepted the offer." : "You declined the offer."));
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={() => !busy && onClose()}>
      <div ref={box} className={styles.modalCard} role="dialog" aria-modal="true" aria-labelledby={id} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.modalTitle} id={id}>
          {accept ? "Accept this offer?" : "Decline this offer?"}
        </h2>
        <dl className={s.summary}>
          <dt>Job</dt>
          <dd>
            {o.job.title} ({o.job.ref})
          </dd>
          <dt>Hospital</dt>
          <dd>{o.hospital.name}</dd>
          {o.offer?.note && (
            <>
              <dt>Offer details</dt>
              <dd>{o.offer.note}</dd>
            </>
          )}
        </dl>
        <p className={styles.modalDesc}>
          {accept
            ? "Health Arabia will then complete your placement with the hospital."
            : "The hospital and Health Arabia will be told."}{" "}
          <strong>Your answer is final and cannot be changed.</strong>
        </p>
        <label className={styles.formLabel}>
          {accept ? "Message for Health Arabia (optional)" : "Reason (optional)"}
          <textarea className={styles.formTextarea} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {err && <p className={s.dialogError} role="alert">{err}</p>}
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={accept ? styles.btnSolidTeal : styles.btnNavy} onClick={send} disabled={busy}>
            {busy ? "Saving…" : accept ? "Accept offer" : "Decline offer"}
          </button>
        </div>
      </div>
    </div>
  );
}
