"use client";

import { useState } from "react";
import Link from "next/link";
import { useFacility, type FacilityCandidate, type RecruitmentStage } from "./FacilityData";
import { Badge, Empty, Tabs, candidateStage, fmtDate } from "./ui";
import { NotInterestedDialog, OfferDialog, WithdrawOfferDialog } from "./CandidateDialogs";
import s from "./facility.module.css";

export const STAGES: Array<{ key: RecruitmentStage; label: string; hint: string }> = [
  { key: "MATCHING", label: "Matching", hint: "Anonymous candidates Health Arabia sent you. Mark the ones you are interested in." },
  { key: "DISCUSSION", label: "Discussion", hint: "Health Arabia shares the profile and opens chat when ready. Make an offer once both sides are disclosed." },
  { key: "OFFER", label: "Offer", hint: "Offers waiting for the candidate's answer, or answered." },
  { key: "COMPLETED", label: "Completed", hint: "Closed cases. Read only." },
];

type DialogState =
  | { kind: "ni"; c: FacilityCandidate }
  | { kind: "offer"; c: FacilityCandidate }
  | { kind: "withdraw"; c: FacilityCandidate }
  | null;

/**
 * Hospital candidate workspace, shared by the Candidates page and every job page.
 * Stage, permissions and actions come from the API (Recruitment V2); the API re-checks every action.
 */
export function CandidateWorkspace({
  rows,
  showJob = true,
  initialStage,
  emptyText,
}: {
  rows: FacilityCandidate[];
  showJob?: boolean;
  initialStage?: RecruitmentStage;
  emptyText?: string;
}) {
  const { canManage, busy, requestHire, markNotInterested, makeOffer, withdrawOffer, openProfile, openChat } = useFacility();
  const firstWithRows = STAGES.find((st) => rows.some((c) => c.stage === st.key))?.key ?? "MATCHING";
  const [stage, setStage] = useState<RecruitmentStage>(initialStage ?? firstWithRows);
  const [picked, setPicked] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState>(null);

  const inStage = rows.filter((c) => c.stage === stage);
  const can = (c: FacilityCandidate, a: string) => canManage && c.availableActions.includes(a);
  const pickable = inStage.filter((c) => can(c, "MARK_INTERESTED")).map((c) => c.candidateId);
  const pickedHere = picked.filter((id) => pickable.includes(id));
  const allPicked = pickable.length > 0 && pickedHere.length === pickable.length;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const interested = async (ids: string[]) => {
    if (await requestHire(ids)) setPicked((p) => p.filter((x) => !ids.includes(x)));
  };
  const completed = stage === "COMPLETED";
  const showPick = stage === "MATCHING";
  const hint = STAGES.find((x) => x.key === stage)!.hint;

  return (
    <>
      <div className={s.toolbar}>
        <Tabs
          tabs={STAGES.map((st) => ({ key: st.key, label: st.label, count: rows.filter((c) => c.stage === st.key).length }))}
          value={stage}
          onChange={setStage}
        />
      </div>
      <p className={s.stageHint}>{hint}</p>

      {inStage.length === 0 ? (
        <Empty title={rows.length === 0 ? "No candidates yet" : `No candidates in ${STAGES.find((x) => x.key === stage)!.label}`} text={rows.length === 0 ? emptyText : undefined} />
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table} data-testid="candidates-table" data-stage={stage}>
            <thead>
              <tr>
                {showPick && (
                  <th style={{ width: 44 }}>
                    <input
                      type="checkbox"
                      className={s.checkbox}
                      aria-label="Select all new candidates"
                      checked={allPicked}
                      disabled={pickable.length === 0}
                      onChange={() => setPicked(allPicked ? picked.filter((x) => !pickable.includes(x)) : [...new Set([...picked, ...pickable])])}
                    />
                  </th>
                )}
                <th>Candidate</th>
                {showJob && <th>Job</th>}
                <th>Experience</th>
                <th>Status</th>
                <th>{completed ? "Closed" : "Received"}</th>
                <th style={{ textAlign: "right" }}>{completed ? "" : "Action"}</th>
              </tr>
            </thead>
            <tbody>
              {inStage.map((c) => {
                const st = candidateStage(c);
                const isPicked = pickedHere.includes(c.candidateId);
                const item = c.hireRequestItemId;
                const canView = c.availableActions.includes("VIEW_PROFILE") || (c.outcome === "HIRED" && c.permissions.doctorIdentityVisible);
                const canChat = !completed && c.availableActions.includes("OPEN_CHAT") && !!c.conversationId;
                return (
                  <tr key={c.candidateId} className={isPicked ? s.rowSelected : undefined} data-testid="candidate-row" data-candidate={c.candidateCode}>
                    {showPick && (
                      <td>
                        <input
                          type="checkbox"
                          className={s.checkbox}
                          aria-label={`Select ${c.candidateCode}`}
                          checked={isPicked}
                          disabled={!can(c, "MARK_INTERESTED")}
                          onChange={() => toggle(c.candidateId)}
                        />
                      </td>
                    )}
                    <td>
                      <div className={s.cellMain}>{c.title}</div>
                      <div className={s.cellSub}>
                        {c.candidateCode} · {c.specialty}
                      </div>
                      {c.level && (
                        <div className={s.cellSub}>
                          Level: {c.level}
                          {c.levelMatchesJob === true ? " · matches the job's level" : c.levelMatchesJob === false ? " · different from the job's level" : ""}
                        </div>
                      )}
                    </td>
                    {showJob && (
                      <td>
                        <Link href={`/dashboard/facility/jobs/${c.jobId}`} className={s.cellMain}>
                          {c.jobTitle}
                        </Link>
                        <div className={s.cellSub}>{c.jobRef}</div>
                      </td>
                    )}
                    <td className={s.num}>{c.yearsOfExperience} yrs</td>
                    <td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                    <td>{fmtDate(completed ? c.completedAt ?? c.receivedAt : c.receivedAt)}</td>
                    <td>
                      <div className={s.rowActions}>
                        {can(c, "MARK_INTERESTED") && (
                          <button type="button" className={`${s.btnPrimary} ${s.btnSm}`} disabled={busy === "hire"} onClick={() => interested([c.candidateId])}>
                            Interested
                          </button>
                        )}
                        {can(c, "MARK_NOT_INTERESTED") && (
                          <button type="button" className={`${s.btnGhost} ${s.btnSm}`} onClick={() => setDialog({ kind: "ni", c })}>
                            Not interested
                          </button>
                        )}
                        {canView && (
                          <button
                            type="button"
                            className={`${completed ? s.btnGhost : s.btnPrimary} ${s.btnSm}`}
                            disabled={busy === `profile:${c.candidateId}`}
                            onClick={() => openProfile(c.candidateId)}
                          >
                            View profile
                          </button>
                        )}
                        {item && can(c, "MAKE_OFFER") && (
                          <button type="button" className={`${s.btnPrimary} ${s.btnSm}`} onClick={() => setDialog({ kind: "offer", c })}>
                            Make offer
                          </button>
                        )}
                        {item && can(c, "WITHDRAW_OFFER") && (
                          <button type="button" className={`${s.btnGhost} ${s.btnSm}`} onClick={() => setDialog({ kind: "withdraw", c })}>
                            Withdraw offer
                          </button>
                        )}
                        {canChat && (
                          <button type="button" className={`${s.btnGhost} ${s.btnSm}`} onClick={() => openChat(c.conversationId!)}>
                            Chat
                          </button>
                        )}
                        {completed && !canView && <span className={s.readOnly}>Read only</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showPick && pickedHere.length > 0 && (
        <div className={s.selectBar} role="region" aria-label="Selection">
          <span>{pickedHere.length} selected. Health Arabia reviews your interest, then shares the full profile with you.</span>
          <button type="button" className={`${s.btnGhost} ${s.btnSm}`} onClick={() => setPicked([])}>
            Clear
          </button>
          <button type="button" className={`${s.btnPrimary} ${s.btnSm}`} disabled={busy === "hire"} onClick={() => interested(pickedHere)}>
            {busy === "hire" ? "Sending…" : `Interested (${pickedHere.length})`}
          </button>
        </div>
      )}

      {dialog?.kind === "ni" && (
        <NotInterestedDialog
          code={dialog.c.candidateCode}
          busy={busy === `ni:${dialog.c.candidateId}`}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            if (await markNotInterested(dialog.c.candidateId, reason)) setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "offer" && dialog.c.hireRequestItemId && (
        <OfferDialog
          code={dialog.c.candidateCode}
          busy={busy === `offer:${dialog.c.hireRequestItemId}`}
          onClose={() => setDialog(null)}
          onConfirm={async (note) => {
            if (await makeOffer(dialog.c.hireRequestItemId!, note)) setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "withdraw" && dialog.c.hireRequestItemId && (
        <WithdrawOfferDialog
          code={dialog.c.candidateCode}
          busy={busy === `offer:${dialog.c.hireRequestItemId}`}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            if (await withdrawOffer(dialog.c.hireRequestItemId!)) setDialog(null);
          }}
        />
      )}
    </>
  );
}
