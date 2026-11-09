import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AdminApplicationDetail, AdminFileRef } from "../types";
import { completePlacement, forwardCandidates, getAdminApplicationDetail, rejectCandidate, resolveApiUrl } from "../api";
import { useRouter } from "../router";
import { Button, Card, ConfirmDialog, DetailLayout, ErrorState, LoadingState, PageHeader, StatusPill, Stepper, Timeline, type TimelineItem } from "../components/ui";
import { formatDate, formatDateTime, HISTORY_ACTION } from "../lib/format";
import { humanize, type StatusTone } from "../status";
import { APPLICATIONS_LIST_KEY } from "./ApplicationsQueuePage";

type App = AdminApplicationDetail;
type Latest = App["hireRequests"][number] | undefined;

const STEPS = [
  { id: "applied", label: "Applied" },
  { id: "review", label: "Platform review" },
  { id: "hospital", label: "With hospital" },
  { id: "selected", label: "Selected" },
  { id: "consent", label: "Doctor consent" },
  { id: "hired", label: "Hired" },
];

/** Which step the application is on (or stopped at, for Not selected / Withdrawn). */
function stepOf(app: App, latest: Latest): string {
  const consentGranted = latest?.identityRelease?.doctorConsentStatus === "GRANTED";
  switch (app.status) {
    case "PLATFORM_REVIEW": return "review";
    case "FORWARDED": return "hospital";
    case "SELECTED": return consentGranted ? "hired" : "consent";
    case "HIRED": return "hired";
    default:
      if (!app.forwardedAt) return "review";
      if (!latest) return "hospital";
      return consentGranted ? "hired" : "consent";
  }
}

const ACTION_LABEL: Record<string, { label: string; tone: StatusTone }> = {
  CANDIDATE_FORWARDED: { label: "Forwarded to the hospital", tone: "info" },
  CANDIDATE_REJECTED: { label: "Rejected by the platform", tone: "danger" },
  CANDIDATE_RECOMMENDED: { label: "Recommended by the platform", tone: "info" },
  RECOMMENDATION_FOLLOWED_BY_APPLICATION: { label: "Doctor applied after being recommended", tone: "info" },
  REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION: { label: "Reopened because the doctor applied", tone: "info" },
  JOB_CLOSED: { label: "Job closed", tone: "neutral" },
  DOCTOR_CONSENT_GRANTED: { label: HISTORY_ACTION.DOCTOR_CONSENT_GRANTED, tone: "success" },
  DOCTOR_CONSENT_DECLINED: { label: HISTORY_ACTION.DOCTOR_CONSENT_DECLINED, tone: "danger" },
  DOCTOR_CONSENT_REVOKED: { label: HISTORY_ACTION.DOCTOR_CONSENT_REVOKED, tone: "danger" },
  IDENTITY_RELEASE_APPROVED: { label: HISTORY_ACTION.IDENTITY_RELEASE_APPROVED, tone: "success" },
  IDENTITY_RELEASE_REJECTED: { label: HISTORY_ACTION.IDENTITY_RELEASE_REJECTED, tone: "danger" },
  IDENTITY_RELEASE_REVOKED: { label: HISTORY_ACTION.IDENTITY_RELEASE_REVOKED, tone: "danger" },
  PLACEMENT_COMPLETED: { label: HISTORY_ACTION.PLACEMENT_COMPLETED, tone: "success" },
};

function buildTimeline(app: App): TimelineItem[] {
  const rows: Array<TimelineItem & { at: string }> = [
    { id: "applied", at: app.submittedAt, title: "Doctor applied", time: formatDateTime(app.submittedAt), tone: "info" },
  ];
  for (const h of app.hireRequests) {
    rows.push({ id: `hr-${h.itemId}`, at: h.requestedAt, title: "Hospital asked to hire this doctor", time: formatDateTime(h.requestedAt), tone: "info" });
  }
  for (const h of app.history) {
    const known = ACTION_LABEL[h.action];
    const meta = [h.actor && h.actor !== "System" ? `by ${h.actor}` : null, h.note ? `Note: ${h.note}` : null].filter(Boolean).join(" · ");
    rows.push({ id: h.id, at: h.createdAt, title: known?.label ?? humanize(h.action), time: formatDateTime(h.createdAt), meta: meta || undefined, tone: known?.tone ?? "neutral" });
  }
  return rows.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()).map(({ at: _at, ...rest }) => rest);
}

const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Label/value grid. Rows with an empty value are skipped so only real answers show. */
function Fields({ rows }: { rows: Array<[string, ReactNode]> }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length));
  if (!shown.length) return <p className="uiMuted">Nothing recorded.</p>;
  return (
    <dl className="appFields">
      {shown.map(([k, v]) => (
        <div key={k} className="appField">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileLink({ file, label }: { file: AdminFileRef; label?: string }) {
  return (
    <a className="appFileLink" href={resolveApiUrl(file.downloadUrl) ?? "#"} target="_blank" rel="noreferrer">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
      <span className="appFileName">{label ?? file.originalName}</span>
      <span className="appFileMeta">{fileSize(file.sizeBytes)}</span>
    </a>
  );
}

function TextLink({ to, children }: { to: string; children: ReactNode }) {
  const { navigate } = useRouter();
  return (
    <a className="appLink" href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}

function listUrl(): string {
  try { return sessionStorage.getItem(APPLICATIONS_LIST_KEY) || "/applications"; } catch { return "/applications"; }
}

/** Who acts next, in plain words, for states where the platform has nothing to do. */
function waitingText(app: App, latest: Latest): string {
  const release = latest?.identityRelease;
  switch (app.status) {
    case "FORWARDED": return "The hospital is reviewing the anonymous profile. Nothing to do until they ask to hire this doctor.";
    case "SELECTED":
      if (!release || release.doctorConsentStatus === "PENDING") return "The hospital wants to hire this doctor. Waiting for the doctor to agree to share their identity.";
      if (release.doctorConsentStatus === "GRANTED" && release.status === "PENDING") return "The doctor agreed. Approve or decline the identity release on the hire request.";
      if (release.status === "APPROVED") return "Identity released. The doctor and hospital are talking; complete the placement once they agree.";
      return "The doctor declined to share their identity. No further action.";
    case "HIRED": return "Placement completed. Nothing more to do.";
    case "NOT_SELECTED": return app.forwardedAt ? "The hospital did not select this doctor. No further action." : "The platform rejected this application. No further action.";
    case "WITHDRAWN": return "The doctor withdrew this application. No further action.";
    default: return app.nextAction;
  }
}

export function ApplicationDetailPage({ applicationId, onActionComplete }: { applicationId: string; onActionComplete?: (m: string) => void }) {
  const { navigate } = useRouter();
  const [app, setApp] = useState<App | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"forward" | "reject" | "complete" | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [placementNote, setPlacementNote] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(
    () => getAdminApplicationDetail(applicationId).then((a) => { setApp(a); setLoadError(null); }).catch((e) => setLoadError(e.message || "Could not load this application.")),
    [applicationId],
  );
  useEffect(() => {
    setApp(null);
    setDone(null);
    setActionError(null);
    setRejectNote("");
    setPlacementNote("");
    load();
  }, [load]);

  if (loadError && !app) {
    return (
      <div className="appsPage">
        <PageHeader title="Application" back={{ label: "Applications", to: listUrl() }} />
        <ErrorState message={loadError} onRetry={load} />
      </div>
    );
  }
  if (!app) return <div className="appsPage"><LoadingState text="Loading application..." /></div>;

  const latest: Latest = app.hireRequests[0];
  const step = stepOf(app, latest);
  const ended = app.status === "NOT_SELECTED" || app.status === "WITHDRAWN";
  const inReview = app.status === "PLATFORM_REVIEW";
  const jobPublished = app.job.status === "PUBLISHED";
  const { prevId, nextId } = app.reviewQueue;
  const back = listUrl();

  const run = async (kind: "forward" | "reject" | "complete") => {
    setBusy(kind);
    setActionError(null);
    try {
      let message = "";
      if (kind === "forward") {
        await forwardCandidates([app.candidateId]);
        message = `Sent to ${app.facility.name}. The hospital now sees the anonymous profile.`;
      } else if (kind === "reject") {
        await rejectCandidate(app.candidateId, rejectNote.trim() || undefined);
        message = "Application rejected. It will not be sent to the hospital.";
        setRejectOpen(false);
        setRejectNote("");
      } else {
        const r = await completePlacement(app.id, placementNote.trim() || undefined);
        message = r.message;
        setPlacementNote("");
      }
      setDone(message);
      onActionComplete?.(message);
      await load();
    } catch (e: any) {
      setActionError(e.message || "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const s = app.submission;
  const salary = s?.expectedSalary ? `${Number(s.expectedSalary).toLocaleString()} ${s.expectedSalaryCurrency ?? ""}`.trim() : null;
  const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? null : v ? "Yes" : "No");

  const side = (
    <>
      <Card title="Actions">
        <div className="appActions">
          {done && (
            <div className="appSuccess" role="status">
              <p>{done}</p>
              {nextId ? (
                <Button variant="primary" className="appBlockBtn" onClick={() => navigate(`/applications/${nextId}`)}>Open next application</Button>
              ) : (
                <p className="appHint">No other applications are waiting for review.</p>
              )}
            </div>
          )}

          {inReview ? (
            <>
              <p className="appActionText">
                Check the answers and CV. Forwarding shares only the anonymous profile with {app.facility.name}; the doctor's name stays hidden.
              </p>
              {!jobPublished && <p className="appHint">This job is not published, so the application cannot be forwarded.</p>}
              <Button variant="primary" className="appBlockBtn" onClick={() => run("forward")} disabled={!jobPublished || busy !== null} loading={busy === "forward"}>
                {busy === "forward" ? "Forwarding..." : "Forward to hospital"}
              </Button>
              <Button variant="danger" className="appBlockBtn" onClick={() => { setActionError(null); setRejectOpen(true); }} disabled={busy !== null}>
                Reject
              </Button>
            </>
          ) : (
            !done && <p className="appActionText">{waitingText(app, latest)}</p>
          )}

          {app.canCompletePlacement && (
            <div className="appPlacement">
              <label htmlFor="placementNote" className="appLabel">Completion note (optional)</label>
              <textarea id="placementNote" className="appTextarea" rows={2} value={placementNote} onChange={(e) => setPlacementNote(e.target.value)} disabled={busy !== null} />
              <Button variant="primary" className="appBlockBtn" onClick={() => run("complete")} loading={busy === "complete"}>
                {busy === "complete" ? "Completing..." : "Complete placement"}
              </Button>
            </div>
          )}

          {latest && (
            <TextLink to={`/hire-requests/${latest.requestId}`}>Open the hire request</TextLink>
          )}

          {actionError && !rejectOpen && <div className="appInlineError" role="alert">{actionError}</div>}
        </div>
      </Card>

      {app.decisionNote && (
        <Card title="Internal note">
          <p className="appNote">{app.decisionNote}</p>
          <p className="appHint">Only the platform team sees this.</p>
        </Card>
      )}
    </>
  );

  const main = (
    <>
      <Card title="Doctor" actions={<TextLink to={`/healthcare-database/${app.doctor.id}`}>Full profile</TextLink>}>
        <Fields
          rows={[
            ["Name", app.doctor.fullName],
            ["Email", app.doctor.email],
            ["Mobile", app.doctor.mobileE164],
            ["Account", <StatusPill value={app.doctor.accountStatus} kind="account" />],
            ["Hospital sees", `${app.anonymous.jobTitle} · ${app.anonymous.specialty} · ${app.anonymous.yearsOfExperience} years`],
          ]}
        />
      </Card>

      <Card title="Application answers" subtitle={`Submitted ${formatDateTime(app.submittedAt)}`}>
        {s ? (
          <>
            <Fields
              rows={[
                ["Current job title", s.currentJobTitle],
                ["Specialty", s.specialty],
                ["Years of experience", s.yearsOfExperience != null ? String(s.yearsOfExperience) : null],
                ["Main qualification", s.mainQualification ? `${s.mainQualification}${s.qualificationDate ? ` (${formatDate(s.qualificationDate)})` : ""}` : null],
                ["Nationality", s.nationality],
                ["Current location", s.currentLocation],
                ["Preferred city", s.preferredCity],
                ["Also open to", s.acceptableLocations.join(", ")],
                ["Employment type", s.preferredEmploymentType],
                ["Notice period", s.noticePeriod],
                ["Expected salary", salary],
                ["Open to private sector", yesNo(s.openToPrivateSector)],
                ["Date of birth", s.dateOfBirth ? formatDate(s.dateOfBirth) : null],
                ["Gender", s.gender ? humanize(s.gender) : null],
                ["Heard about us", s.referralSource],
              ]}
            />
            {s.additionalNotes && (
              <div className="appBlock">
                <h3 className="appSubheading">Notes from the doctor</h3>
                <p className="appNote">{s.additionalNotes}</p>
              </div>
            )}
          </>
        ) : (
          <p className="uiMuted">The doctor applied with their saved profile; no separate answers were recorded.</p>
        )}
        <div className="appBlock">
          <h3 className="appSubheading">CV and documents</h3>
          {s?.cv || app.documents.length ? (
            <div className="appFiles">
              {s?.cv && <FileLink file={s.cv} label={`CV · ${s.cv.originalName}`} />}
              {app.documents.map((d) => <FileLink key={d.id} file={d} />)}
            </div>
          ) : (
            <p className="uiMuted">No CV was attached to this application.</p>
          )}
        </div>
      </Card>

      <Card title="Job and hospital">
        <Fields
          rows={[
            ["Job", <TextLink to={`/jobs/${app.job.id}`}>{app.job.title}</TextLink>],
            ["Reference", app.job.ref],
            ["Job status", <StatusPill value={app.job.status} kind="job" />],
            ["Hospital", <TextLink to={`/accounts/${app.facility.accountId}`}>{app.facility.name}</TextLink>],
            ["Recruitment contact", app.facility.recruitmentContact.name],
            ["Contact email", app.facility.recruitmentContact.email],
            ["Contact phone", app.facility.recruitmentContact.phone],
          ]}
        />
      </Card>

      <Card title="Hire request and identity release">
        {!app.hireRequests.length ? (
          <p className="uiMuted">The hospital has not asked to hire this doctor yet.</p>
        ) : (
          app.hireRequests.map((h) => (
            <div key={h.itemId} className="appHire">
              <Fields
                rows={[
                  ["Requested", formatDateTime(h.requestedAt)],
                  ["Hire request", <StatusPill value={h.requestStatus} kind="hireRequest" />],
                  ["This doctor", <StatusPill value={h.itemStatus} kind="hireRequestItem" />],
                  ["Doctor consent", h.identityRelease ? <StatusPill value={h.identityRelease.doctorConsentStatus} kind="consent" /> : "Not asked yet"],
                  ["Identity release", h.identityRelease ? <StatusPill value={h.identityRelease.status} kind="identityRelease" /> : null],
                  ["Decided by", h.identityRelease?.decidedBy ? `${h.identityRelease.decidedBy}, ${formatDateTime(h.identityRelease.decidedAt)}` : null],
                  ["Group chat", h.identityRelease?.conversation ? `${h.identityRelease.conversation.messageCount} messages` : null],
                  ["Hospital note", h.facilityNote],
                ]}
              />
            </div>
          ))
        )}
      </Card>

      <Card title="History">
        <Timeline items={buildTimeline(app)} />
      </Card>
    </>
  );

  return (
    <div className="appsPage appDetailPage">
      <PageHeader
        back={{ label: "Applications", to: back }}
        title={app.doctor.fullName}
        meta={<StatusPill value={app.status} kind="candidate" />}
        subtitle={
          <>
            Candidate {app.candidateCode} · applied to <TextLink to={`/jobs/${app.job.id}`}>{app.job.title}</TextLink> at {app.facility.name}
          </>
        }
        actions={
          (prevId || nextId) && (
            <div className="appQueueNav" aria-label="To-review queue">
              <span className="appQueueLabel">Review queue</span>
              <Button compact disabled={!prevId} onClick={() => prevId && navigate(`/applications/${prevId}`)}>Previous</Button>
              <Button compact disabled={!nextId} onClick={() => nextId && navigate(`/applications/${nextId}`)}>Next</Button>
            </div>
          )
        }
      />

      <Card className="appStepperCard">
        <Stepper
          steps={STEPS}
          current={step}
          complete={app.status === "HIRED"}
          endState={ended ? { label: app.status === "WITHDRAWN" ? "Withdrawn" : "Not selected", tone: "neutral" } : undefined}
        />
      </Card>

      <DetailLayout main={main} side={side} />

      {rejectOpen && (
        <ConfirmDialog
          title="Reject this application?"
          message={<>It will not be sent to {app.facility.name}. You can add a short internal note; the doctor and the hospital never see it.</>}
          confirmLabel="Reject application"
          danger
          busy={busy === "reject"}
          error={actionError}
          reasonLabel="Internal note"
          reason={rejectNote}
          onReason={setRejectNote}
          onConfirm={() => run("reject")}
          onCancel={() => { if (busy) return; setRejectOpen(false); setActionError(null); }}
        />
      )}
    </div>
  );
}
