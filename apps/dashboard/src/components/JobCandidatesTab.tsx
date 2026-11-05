import { useCallback, useEffect, useState } from "react";
import type { AdminCandidate, CandidateStatus, CandidateSuggestion } from "../types";
import { forwardCandidates, getCandidateSuggestions, getJobCandidates, recommendCandidates, rejectCandidate } from "../api";
import { useRouter } from "../router";
import { HcDialog } from "./HcDialog";

export const CANDIDATE_STATUS_LABEL: Record<CandidateStatus, string> = {
  PLATFORM_REVIEW: "Platform review",
  FORWARDED: "With hospital",
  SELECTED: "Selected",
  HIRED: "Hired",
  NOT_SELECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
};

export const CANDIDATE_STATUS_BADGE: Record<CandidateStatus, string> = {
  PLATFORM_REVIEW: "badgePending",
  FORWARDED: "badgeWarning",
  SELECTED: "badgeApproved",
  HIRED: "badgeApproved",
  NOT_SELECTED: "badgeRejected",
  WITHDRAWN: "badgeDraft",
};

const MATCH_LABEL: Record<CandidateSuggestion["matchedOn"][number], string> = {
  primary: "Primary specialty",
  additional: "Additional specialty",
  experience: "Experience",
  country: "Preferred country",
};

const MORE_REQUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const HOSPITAL_STATUSES: CandidateStatus[] = ["FORWARDED", "SELECTED", "HIRED", "NOT_SELECTED"];

export function CandidateStatusPill({ status }: { status: CandidateStatus }) {
  return <span className={`statusPill ${CANDIDATE_STATUS_BADGE[status] ?? "badgeDraft"}`}>{CANDIDATE_STATUS_LABEL[status] ?? status}</span>;
}

const years = (n: number | null) => (n == null ? "—" : `${n} yrs`);
const toggle = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
};

/** Reject with an optional internal note (never shown to the professional or the hospital). */
export function RejectCandidateDialog({
  name,
  candidateId,
  onClose,
  onDone,
}: {
  name: string;
  candidateId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <HcDialog title="Reject candidate?" onClose={onClose} labelledBy="cand-reject-title">
      <p className="modalSubtitle" style={{ marginTop: 8 }}>
        {name} will not be sent to the hospital for this job.
      </p>
      {error && (
        <div className="modalErrorMessage" role="alert">
          {error}
        </div>
      )}
      <div className="formGroup">
        <label className="formLabel" htmlFor="cand-reject-note">
          Internal note (optional, admins only)
        </label>
        <textarea id="cand-reject-note" className="formInput" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="hcDialogActions">
        <button type="button" className="secondaryButton" onClick={onClose} disabled={busy} data-autofocus>
          Cancel
        </button>
        <button
          type="button"
          className="confirmRejectBtn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await rejectCandidate(candidateId, note.trim() || undefined);
              onDone();
            } catch (e: any) {
              setError(e.message || "Could not reject the candidate.");
              setBusy(false);
            }
          }}
        >
          {busy ? "Rejecting…" : "Reject candidate"}
        </button>
      </div>
    </HcDialog>
  );
}

function SectionHead({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) {
  return (
    <div className="sectionCardHeader" style={{ padding: "16px 16px 0" }}>
      <div>
        <h2 className="cardTitle">{title}</h2>
        <p className="hcMuted" style={{ margin: "4px 0 0" }}>
          {hint}
        </p>
      </div>
      {children && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{children}</div>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="tableEmptyState" style={{ padding: "24px 16px" }}>
      <p className="emptyStateSubtitle">{text}</p>
    </div>
  );
}

export function JobCandidatesTab({ jobId, isPublished }: { jobId: string; isPublished: boolean }) {
  const { navigate } = useRouter();
  const [candidates, setCandidates] = useState<AdminCandidate[] | null>(null);
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<{ items: CandidateSuggestion[]; page: number; hasMore: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pickedApplicants, setPickedApplicants] = useState<Set<string>>(new Set());
  const [pickedSuggestions, setPickedSuggestions] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<AdminCandidate | null>(null);

  const loadCandidates = useCallback(async () => {
    const res = await getJobCandidates(jobId);
    setCandidates(res.items);
    setMoreAt(res.moreCandidatesRequestedAt);
  }, [jobId]);

  const loadSuggestions = useCallback(
    async (page: number) => {
      setSuggestions(await getCandidateSuggestions(jobId, page));
    },
    [jobId],
  );

  useEffect(() => {
    setError(null);
    Promise.all([loadCandidates(), loadSuggestions(1)]).catch((e) => setError(e.message || "Could not load the candidates."));
  }, [loadCandidates, loadSuggestions]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (e: any) {
      setActionError(e.message || "The action failed.");
    } finally {
      setBusy(false);
    }
  };

  const forward = (ids: string[]) =>
    run(async () => {
      const { forwarded } = await forwardCandidates(ids);
      setPickedApplicants(new Set());
      await loadCandidates();
      return `${forwarded} ${forwarded === 1 ? "candidate" : "candidates"} sent to the hospital.`;
    });

  const recommend = (ids: string[]) =>
    run(async () => {
      const { created } = await recommendCandidates(jobId, ids);
      setPickedSuggestions(new Set());
      await Promise.all([loadCandidates(), loadSuggestions(suggestions?.page ?? 1)]);
      return `${created} ${created === 1 ? "professional" : "professionals"} recommended and sent to the hospital.`;
    });

  if (error) {
    return (
      <div className="alertBox" role="alert">
        {error}
      </div>
    );
  }
  if (!candidates || !suggestions) {
    return (
      <div className="tableLoadingState">
        <div className="tableSpinner" />
        <p>Loading candidates...</p>
      </div>
    );
  }

  const applicants = candidates.filter((c) => c.status === "PLATFORM_REVIEW");
  const withHospital = candidates.filter((c) => HOSPITAL_STATUSES.includes(c.status));
  const moreRequested = moreAt != null && Date.now() - new Date(moreAt).getTime() < MORE_REQUEST_WINDOW_MS;
  const allApplicantsPicked = applicants.length > 0 && applicants.every((c) => pickedApplicants.has(c.id));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
      {moreRequested && (
        <div className="noticeBanner pendingBanner" role="status">
          <strong>Hospital asked for more candidates</strong> on {new Date(moreAt!).toLocaleDateString(undefined, { dateStyle: "medium" })}.
        </div>
      )}
      {notice && (
        <div className="hcNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="hcLinkButton" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {actionError && (
        <div className="alertBox" role="alert">
          {actionError}
        </div>
      )}

      <section className="queueTableCard" data-testid="candidates-applicants" aria-label="Applicants">
        <SectionHead title={`Applicants (${applicants.length})`} hint="Applied and waiting for platform review. The hospital does not see them yet.">
          <button
            type="button"
            className="confirmApproveBtn btnCompact"
            disabled={busy || pickedApplicants.size === 0 || !isPublished}
            onClick={() => forward([...pickedApplicants])}
          >
            Forward selected ({pickedApplicants.size})
          </button>
        </SectionHead>
        {applicants.length === 0 ? (
          <Empty text="No applicants waiting for review." />
        ) : (
          <div className="tableResponsiveWrap">
            <table className="queueTable">
              <thead>
                <tr>
                  <th className="hcCheckCell">
                    <input
                      type="checkbox"
                      className="hcCheck"
                      aria-label="Select all applicants"
                      checked={allApplicantsPicked}
                      onChange={() => setPickedApplicants(allApplicantsPicked ? new Set() : new Set(applicants.map((c) => c.id)))}
                    />
                  </th>
                  <th>Professional</th>
                  <th>Specialty</th>
                  <th>Applied</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {applicants.map((c) => (
                  <tr key={c.id}>
                    <td className="hcCheckCell">
                      <input
                        type="checkbox"
                        className="hcCheck"
                        aria-label={`Select ${c.doctor.fullName}`}
                        checked={pickedApplicants.has(c.id)}
                        onChange={() => setPickedApplicants((s) => toggle(s, c.id))}
                      />
                    </td>
                    <td>
                      <div className="facilityNameCell">
                        <strong>{c.doctor.fullName}</strong>
                        <span className="subRefId">{c.candidateCode}</span>
                      </div>
                    </td>
                    <td>
                      {c.doctor.specialty} · {years(c.doctor.yearsOfExperience)}
                    </td>
                    <td>{new Date(c.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button type="button" className="btnReviewAction" disabled={busy || !isPublished} onClick={() => forward([c.id])}>
                          Forward
                        </button>
                        <button type="button" className="btnReviewAction" disabled={busy} onClick={() => setRejecting(c)}>
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="queueTableCard" data-testid="candidates-suggestions" aria-label="Suggestions">
        <SectionHead title="Suggestions" hint="Approved, available professionals matching this job, best match first. Recommending sends them to the hospital right away.">
          <button
            type="button"
            className="confirmApproveBtn btnCompact"
            disabled={busy || pickedSuggestions.size === 0 || !isPublished}
            onClick={() => recommend([...pickedSuggestions])}
          >
            Recommend and send ({pickedSuggestions.size})
          </button>
        </SectionHead>
        {!isPublished && <p className="hcMuted" style={{ padding: "8px 16px 0" }}>Only published jobs can receive candidates.</p>}
        {suggestions.items.length === 0 ? (
          <Empty text="No matching professionals right now." />
        ) : (
          <div className="tableResponsiveWrap">
            <table className="queueTable">
              <thead>
                <tr>
                  <th className="hcCheckCell" aria-label="Select" />
                  <th>Professional</th>
                  <th>Specialty</th>
                  <th>Matched on</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {suggestions.items.map((s) => (
                  <tr key={s.doctorId}>
                    <td className="hcCheckCell">
                      <input
                        type="checkbox"
                        className="hcCheck"
                        aria-label={`Select ${s.fullName}`}
                        checked={pickedSuggestions.has(s.doctorId)}
                        onChange={() => setPickedSuggestions((p) => toggle(p, s.doctorId))}
                      />
                    </td>
                    <td>
                      <strong>{s.fullName}</strong>
                    </td>
                    <td>
                      {s.specialty ?? "—"} · {years(s.yearsOfExperience)}
                    </td>
                    <td>
                      <div className="hcBadges">
                        {s.matchedOn.map((m) => (
                          <span key={m} className="hcListBadge">
                            {MATCH_LABEL[m]}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <button type="button" className="btnReviewAction" onClick={() => navigate(`/healthcare-database/${s.doctorId}?back=/jobs/${jobId}`)}>
                        Profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(suggestions.page > 1 || suggestions.hasMore) && (
          <div className="tablePaginationFooter">
            <span>Page {suggestions.page}</span>
            <div className="paginationBtnGroup">
              <button type="button" className="paginationBtn" disabled={busy || suggestions.page <= 1} onClick={() => loadSuggestions(suggestions.page - 1).catch((e) => setActionError(e.message))}>
                Previous
              </button>
              <button type="button" className="paginationBtn" disabled={busy || !suggestions.hasMore} onClick={() => loadSuggestions(suggestions.page + 1).catch((e) => setActionError(e.message))}>
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="queueTableCard" data-testid="candidates-hospital" aria-label="With hospital">
        <SectionHead title={`With hospital (${withHospital.length})`} hint="Candidates the hospital can see, with their current status." />
        {withHospital.length === 0 ? (
          <Empty text="No candidates sent to the hospital yet." />
        ) : (
          <div className="tableResponsiveWrap">
            <table className="queueTable">
              <thead>
                <tr>
                  <th>Professional</th>
                  <th>Source</th>
                  <th>Sent</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {withHospital.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="facilityNameCell">
                        <strong>{c.doctor.fullName}</strong>
                        <span className="subRefId">
                          {c.candidateCode} · {c.doctor.specialty} · {years(c.doctor.yearsOfExperience)}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="hcListBadge">{c.source === "RECOMMENDED" ? "Recommended" : "Applied"}</span>
                    </td>
                    <td>{c.forwardedAt ? new Date(c.forwardedAt).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—"}</td>
                    <td>
                      <CandidateStatusPill status={c.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {rejecting && (
        <RejectCandidateDialog
          name={rejecting.doctor.fullName}
          candidateId={rejecting.id}
          onClose={() => setRejecting(null)}
          onDone={() => {
            const name = rejecting.doctor.fullName;
            setRejecting(null);
            setPickedApplicants((s) => {
              const n = new Set(s);
              n.delete(rejecting.id);
              return n;
            });
            setNotice(`${name} was not sent to the hospital.`);
            loadCandidates().catch((e) => setActionError(e.message));
          }}
        />
      )}
    </div>
  );
}
