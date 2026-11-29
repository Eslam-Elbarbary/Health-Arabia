import { tr } from "../i18n";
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
  { id: "applied", label: tr("Applied") },
  { id: "review", label: tr("Platform review") },
  { id: "hospital", label: tr("With hospital") },
  { id: "selected", label: tr("Selected") },
  { id: "disclosed", label: tr("Identity disclosed") },
  { id: "offer", label: tr("Offer") },
  { id: "hired", label: tr("Hired") },
];

/** Which step the application is on (or stopped at, for Not selected / Withdrawn). */
function stepOf(app: App, latest: Latest): string {
  const disclosed = latest?.identityRelease?.status === "APPROVED";
  const offered = !!latest?.offerStatus && latest.offerStatus !== "WITHDRAWN";
  const inHire = disclosed ? (offered ? "offer" : "disclosed") : "selected";
  switch (app.status) {
    case "PLATFORM_REVIEW": return "review";
    case "FORWARDED": return "hospital";
    case "SELECTED": return inHire;
    case "HIRED": return "hired";
    default:
      if (!app.forwardedAt) return "review";
      if (!latest) return "hospital";
      return inHire;
  }
}

const ACTION_LABEL: Record<string, { label: string; tone: StatusTone }> = {
  CANDIDATE_FORWARDED: { label: tr("Forwarded to the hospital"), tone: "info" },
  CANDIDATE_REJECTED: { label: tr("Rejected by the platform"), tone: "danger" },
  CANDIDATE_RECOMMENDED: { label: tr("Recommended by the platform"), tone: "info" },
  RECOMMENDATION_FOLLOWED_BY_APPLICATION: { label: tr("Doctor applied after being recommended"), tone: "info" },
  REJECTED_RECOMMENDATION_REOPENED_BY_APPLICATION: { label: tr("Reopened because the doctor applied"), tone: "info" },
  JOB_CLOSED: { label: tr("Job closed"), tone: "neutral" },
  DOCTOR_CONSENT_GRANTED: { label: HISTORY_ACTION.DOCTOR_CONSENT_GRANTED, tone: "success" },
  DOCTOR_CONSENT_DECLINED: { label: HISTORY_ACTION.DOCTOR_CONSENT_DECLINED, tone: "danger" },
  DOCTOR_CONSENT_REVOKED: { label: HISTORY_ACTION.DOCTOR_CONSENT_REVOKED, tone: "danger" },
  IDENTITY_RELEASE_APPROVED: { label: HISTORY_ACTION.IDENTITY_RELEASE_APPROVED, tone: "success" },
  IDENTITY_RELEASE_REJECTED: { label: HISTORY_ACTION.IDENTITY_RELEASE_REJECTED, tone: "danger" },
  IDENTITY_RELEASE_REVOKED: { label: HISTORY_ACTION.IDENTITY_RELEASE_REVOKED, tone: "danger" },
  EMPLOYMENT_OFFER_MADE: { label: HISTORY_ACTION.EMPLOYMENT_OFFER_MADE, tone: "info" },
  EMPLOYMENT_OFFER_WITHDRAWN: { label: HISTORY_ACTION.EMPLOYMENT_OFFER_WITHDRAWN, tone: "neutral" },
  EMPLOYMENT_OFFER_ACCEPTED: { label: HISTORY_ACTION.EMPLOYMENT_OFFER_ACCEPTED, tone: "success" },
  EMPLOYMENT_OFFER_DECLINED: { label: HISTORY_ACTION.EMPLOYMENT_OFFER_DECLINED, tone: "danger" },
  HIRE_ITEM_CLOSED_WITHOUT_HIRE: { label: HISTORY_ACTION.HIRE_ITEM_CLOSED_WITHOUT_HIRE, tone: "neutral" },
  PLACEMENT_COMPLETED: { label: HISTORY_ACTION.PLACEMENT_COMPLETED, tone: "success" },
};

function buildTimeline(app: App): TimelineItem[] {
  const rows: Array<TimelineItem & { at: string }> = [
    { id: "applied", at: app.submittedAt, title: tr("Doctor applied"), time: formatDateTime(app.submittedAt), tone: "info" },
  ];
  for (const h of app.hireRequests) {
    rows.push({ id: `hr-${h.itemId}`, at: h.requestedAt, title: tr("Hospital asked to hire this doctor"), time: formatDateTime(h.requestedAt), tone: "info" });
  }
  for (const h of app.history) {
    const known = ACTION_LABEL[h.action];
    const meta = [h.actor && h.actor !== "System" ? tr("by {name}", { name: h.actor }) : null, h.note ? tr("Note: {note}", { note: h.note }) : null].filter(Boolean).join(" · ");
    rows.push({ id: h.id, at: h.createdAt, title: known?.label ?? humanize(h.action), time: formatDateTime(h.createdAt), meta: meta || undefined, tone: known?.tone ?? "neutral" });
  }
  return rows.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()).map(({ at: _at, ...rest }) => rest);
}

const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Label/value grid. Rows with an empty value are skipped so only real answers show. */
function Fields({ rows }: { rows: Array<[string, ReactNode]> }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length));
  if (!shown.length) return <p className="uiMuted">{tr("Nothing recorded.")}</p>;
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
      if (!release || release.status === "PENDING") return "The hospital wants to hire this doctor. Decide on the hire request whether to disclose their identity.";
      if (release.status === "APPROVED") {
        if (latest?.offerStatus === "PENDING") return "The hospital made an offer. Waiting for the doctor to accept or decline it from their account.";
        if (latest?.offerStatus === "ACCEPTED") return "The doctor accepted the offer. Record the hire on the hire request.";
        if (latest?.offerStatus === "DECLINED") return "The doctor declined the offer. Record the outcome on the hire request.";
        return "Identity disclosed. Waiting for the hospital to make an offer.";
      }
      return "Disclosure was declined or revoked. No further action.";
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
    () => getAdminApplicationDetail(applicationId).then((a) => { setApp(a); setLoadError(null); }).catch((e) => setLoadError(e.message || tr("Could not load this application."))),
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
        <PageHeader title={tr("Application")} back={{ label: tr("Applications"), to: listUrl() }} />
        <ErrorState message={loadError} onRetry={load} />
      </div>
    );
  }
  if (!app) return <div className="appsPage"><LoadingState text={tr("Loading application...")} /></div>;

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
        message = tr("Sent to {hospital}. The hospital now sees the anonymous profile.", { hospital: app.facility.name });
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
      setActionError(e.message || tr("Something went wrong. Try again."));
    } finally {
      setBusy(null);
    }
  };

  const s = app.submission;
  const salary = s?.expectedSalary ? `${Number(s.expectedSalary).toLocaleString()} ${s.expectedSalaryCurrency ?? ""}`.trim() : null;
  const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? null : v ? "Yes" : "No");

  const side = (
    <>
      <Card title={tr("Actions")}>
        <div className="appActions">
          {done && (
            <div className="appSuccess" role="status">
              <p>{done}</p>
              {nextId ? (
                <Button variant="primary" className="appBlockBtn" onClick={() => navigate(`/applications/${nextId}`)}>{tr("Open next application")}</Button>
              ) : (
                <p className="appHint">{tr("No other applications are waiting for review.")}</p>
              )}
            </div>
          )}

          {inReview ? (
            <>
              <p className="appActionText">
                {tr("Check the answers and CV. Forwarding shares only the anonymous profile with")} {app.facility.name}{tr("; the doctor's name stays hidden.")}
              </p>
              {!jobPublished && <p className="appHint">{tr("This job is not published, so the application cannot be forwarded.")}</p>}
              <Button variant="primary" className="appBlockBtn" onClick={() => run("forward")} disabled={!jobPublished || busy !== null} loading={busy === "forward"}>
                {busy === "forward" ? tr("Forwarding...") : tr("Forward to hospital")}
              </Button>
              <Button variant="danger" className="appBlockBtn" onClick={() => { setActionError(null); setRejectOpen(true); }} disabled={busy !== null}>
                {tr("Reject")}
              </Button>
            </>
          ) : (
            !done && <p className="appActionText">{waitingText(app, latest)}</p>
          )}

          {app.canCompletePlacement && (
            <div className="appPlacement">
              <label htmlFor="placementNote" className="appLabel">{tr("Completion note (optional)")}</label>
              <textarea id="placementNote" className="appTextarea" rows={2} value={placementNote} onChange={(e) => setPlacementNote(e.target.value)} disabled={busy !== null} />
              <Button variant="primary" className="appBlockBtn" onClick={() => run("complete")} loading={busy === "complete"}>
                {busy === "complete" ? tr("Completing...") : tr("Complete placement")}
              </Button>
            </div>
          )}

          {latest && (
            <TextLink to={`/hire-requests/${latest.requestId}`}>{tr("Open the hire request")}</TextLink>
          )}

          {actionError && !rejectOpen && <div className="appInlineError" role="alert">{actionError}</div>}
        </div>
      </Card>

      {app.decisionNote && (
        <Card title={tr("Internal note")}>
          <p className="appNote">{app.decisionNote}</p>
          <p className="appHint">{tr("Only the platform team sees this.")}</p>
        </Card>
      )}
    </>
  );

  const main = (
    <>
      <Card title={tr("Doctor")} actions={<TextLink to={`/healthcare-database/${app.doctor.id}`}>{tr("Full profile")}</TextLink>}>
        <Fields
          rows={[
            [tr("Name"), app.doctor.fullName],
            [tr("Email"), app.doctor.email],
            [tr("Mobile"), app.doctor.mobileE164],
            [tr("Account"), <StatusPill value={app.doctor.accountStatus} kind="account" />],
            [tr("Hospital sees"), tr("{title} · {specialty} · {n} years", { title: app.anonymous.jobTitle, specialty: app.anonymous.specialty, n: app.anonymous.yearsOfExperience })],
          ]}
        />
      </Card>

      <Card title={tr("Application answers")} subtitle={tr("Submitted {date}", { date: formatDateTime(app.submittedAt) })}>
        {s ? (
          <>
            <Fields
              rows={[
                [tr("Current job title"), s.currentJobTitle],
                [tr("Professional category"), app.classification?.category ?? null],
                [tr("Rank required by the job"), app.classification?.jobLevel ?? null],
                [tr("Rank chosen by the professional"), app.classification?.professionalLevel ? `${app.classification.professionalLevel}${app.classification.levelPending ? ` (${tr("pending approval; approved rank: {r}", { r: app.classification.approvedLevel ?? tr("not set") })})` : ""}` : tr("Not set")],
                [tr("Rank match"), app.classification?.levelMatch ? app.classification.levelMatch.label : null],
                [tr("Specialty"), s.specialty],
                [tr("Years of experience"), s.yearsOfExperience != null ? String(s.yearsOfExperience) : null],
                [tr("Main qualification"), s.mainQualification ? `${s.mainQualification}${s.qualificationDate ? ` (${formatDate(s.qualificationDate)})` : ""}` : null],
                [tr("Nationality"), s.nationality],
                [tr("Current location"), s.currentLocation],
                [tr("Preferred city"), s.preferredCity],
                [tr("Also open to"), s.acceptableLocations.join(", ")],
                [tr("Employment type"), s.preferredEmploymentType],
                [tr("Notice period"), s.noticePeriod],
                [tr("Expected salary"), salary],
                [tr("Open to private sector"), yesNo(s.openToPrivateSector)],
                [tr("Date of birth"), s.dateOfBirth ? formatDate(s.dateOfBirth) : null],
                [tr("Gender"), s.gender ? humanize(s.gender) : null],
                [tr("Heard about us"), s.referralSource],
              ]}
            />
            {s.additionalNotes && (
              <div className="appBlock">
                <h3 className="appSubheading">{tr("Notes from the doctor")}</h3>
                <p className="appNote">{s.additionalNotes}</p>
              </div>
            )}
          </>
        ) : (
          <p className="uiMuted">{tr("The doctor applied with their saved profile; no separate answers were recorded.")}</p>
        )}
        <div className="appBlock">
          <h3 className="appSubheading">{tr("CV and documents")}</h3>
          {s?.cv || app.documents.length ? (
            <div className="appFiles">
              {s?.cv && <FileLink file={s.cv} label={`CV · ${s.cv.originalName}`} />}
              {app.documents.map((d) => <FileLink key={d.id} file={d} />)}
            </div>
          ) : (
            <p className="uiMuted">{tr("No CV was attached to this application.")}</p>
          )}
        </div>
      </Card>

      <Card title={tr("Job and hospital")}>
        <Fields
          rows={[
            [tr("Job"), <TextLink to={`/jobs/${app.job.id}`}>{app.job.title}</TextLink>],
            [tr("Reference"), app.job.ref],
            [tr("Job status"), <StatusPill value={app.job.status} kind="job" />],
            [tr("Hospital"), <TextLink to={`/accounts/${app.facility.accountId}`}>{app.facility.name}</TextLink>],
            [tr("Recruitment contact"), app.facility.recruitmentContact.name],
            [tr("Contact email"), app.facility.recruitmentContact.email],
            [tr("Contact phone"), app.facility.recruitmentContact.phone],
          ]}
        />
      </Card>

      <Card title={tr("Hire request and identity release")}>
        {!app.hireRequests.length ? (
          <p className="uiMuted">{tr("The hospital has not asked to hire this doctor yet.")}</p>
        ) : (
          app.hireRequests.map((h) => (
            <div key={h.itemId} className="appHire">
              <Fields
                rows={[
                  [tr("Requested"), formatDateTime(h.requestedAt)],
                  [tr("Hire request"), <StatusPill value={h.requestStatus} kind="hireRequest" />],
                  [tr("This doctor"), <StatusPill value={h.itemStatus} kind="hireRequestItem" />],
                  [tr("Identity disclosure"), h.identityRelease ? <StatusPill value={h.identityRelease.status} kind="identityRelease" /> : null],
                  [tr("Offer (candidate's answer)"), <StatusPill value={h.offerStatus ?? "NONE"} kind="offer" />],
                  [tr("Decided by"), h.identityRelease?.decidedBy ? `${h.identityRelease.decidedBy}, ${formatDateTime(h.identityRelease.decidedAt)}` : null],
                  [tr("Group chat"), h.identityRelease?.conversation ? tr("{n} messages", { n: h.identityRelease.conversation.messageCount }) : null],
                  [tr("Hospital note"), h.facilityNote],
                ]}
              />
            </div>
          ))
        )}
      </Card>

      <Card title={tr("History")}>
        <Timeline items={buildTimeline(app)} />
      </Card>
    </>
  );

  return (
    <div className="appsPage appDetailPage">
      <PageHeader
        back={{ label: tr("Applications"), to: back }}
        title={app.doctor.fullName}
        meta={<StatusPill value={app.status} kind="candidate" />}
        subtitle={
          <>
            {tr("Candidate")} {app.candidateCode} {tr("· applied to")} <TextLink to={`/jobs/${app.job.id}`}>{app.job.title}</TextLink> at {app.facility.name}
          </>
        }
        actions={
          (prevId || nextId) && (
            <div className="appQueueNav" aria-label={tr("To-review queue")}>
              <span className="appQueueLabel">{tr("Review queue")}</span>
              <Button compact disabled={!prevId} onClick={() => prevId && navigate(`/applications/${prevId}`)}>{tr("Previous")}</Button>
              <Button compact disabled={!nextId} onClick={() => nextId && navigate(`/applications/${nextId}`)}>{tr("Next")}</Button>
            </div>
          )
        }
      />

      <Card className="appStepperCard">
        <Stepper
          steps={STEPS}
          current={step}
          complete={app.status === "HIRED"}
          endState={ended ? { label: app.status === "WITHDRAWN" ? tr("Withdrawn") : tr("Not selected"), tone: "neutral" } : undefined}
        />
      </Card>

      <DetailLayout main={main} side={side} />

      {rejectOpen && (
        <ConfirmDialog
          title={tr("Reject this application?")}
          message={<>{tr("It will not be sent to")} {app.facility.name}{tr(". You can add a short internal note; the doctor and the hospital never see it.")}</>}
          confirmLabel={tr("Reject application")}
          danger
          busy={busy === "reject"}
          error={actionError}
          reasonLabel={tr("Internal note")}
          reason={rejectNote}
          onReason={setRejectNote}
          onConfirm={() => run("reject")}
          onCancel={() => { if (busy) return; setRejectOpen(false); setActionError(null); }}
        />
      )}
    </div>
  );
}
