import { tr } from "../i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { JobHistoryEntry, JobSubmissionDetail } from "../types";
import { approveJobSubmission, closeJob, getJobSubmissionDetail, rejectJobSubmission, requestJobChanges } from "../api";
import { useRouter } from "../router";
import { JobCandidatesTab } from "../components/JobCandidatesTab";
import { Button, Card, ConfirmDialog, DetailLayout, ErrorState, LoadingState, PageHeader, StatusPill, Tabs, Timeline, type TimelineItem } from "../components/ui";
import { WEB_URL } from "../components/contentUi";
import { formatDate, formatDateTime } from "../lib/format";
import { humanize, statusLabel, type StatusTone } from "../status";
import { askedForMoreRecently, JOBS_LIST_KEY } from "./JobQueuePage";

interface JobDetailPageProps {
  jobId: string;
  onActionComplete: (message: string) => void;
}

type TabKey = "candidates" | "details" | "history";
type Decision = "approve" | "changes" | "reject" | "close";
const HIT_FIELD: Record<string, string> = { title: "Title", description: "Description", aboutHospital: "About the hospital", responsibilities: "Responsibilities", requirements: "Requirements", benefits: "Benefits" };
const HIT_REASON: Record<string, string> = { FACILITY_NAME: "names the hospital", OFFICER_NAME: "names the hospital contact", EMAIL: "contains an email address", URL: "contains a web address", PHONE: "contains a phone number" };

function listUrl() {
  try { return sessionStorage.getItem(JOBS_LIST_KEY) || "/jobs"; } catch { return "/jobs"; }
}

function TextLink({ to, children }: { to: string; children: ReactNode }) {
  const { navigate } = useRouter();
  return (
    <a className="appLink" href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}

function Fields({ rows }: { rows: Array<[string, ReactNode]> }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!shown.length) return <p className="uiMuted">{tr("Nothing recorded.")}</p>;
  return (
    <dl className="appFields">
      {shown.map(([k, v]) => (
        <div key={k} className="appField"><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

function BulletList({ items, empty }: { items: string[]; empty: string }) {
  const clean = items.map((s) => s.trim()).filter(Boolean);
  if (!clean.length) return <p className="uiMuted">{empty}</p>;
  return <ul className="jobBullets">{clean.map((s, i) => <li key={i}>{s}</li>)}</ul>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const HISTORY: Record<string, { title: (e: JobHistoryEntry) => string; tone: StatusTone }> = {
  JOB_PUBLISHED: { title: () => "Approved and published", tone: "success" },
  JOB_CHANGES_REQUESTED: { title: () => "Changes requested from the hospital", tone: "warning" },
  JOB_RESUBMITTED: { title: () => "Hospital resubmitted the job", tone: "info" },
  JOB_REJECTED: { title: () => "Job rejected", tone: "danger" },
  JOB_CLOSED: { title: () => "Job closed", tone: "neutral" },
  CANDIDATE_RECOMMENDED: { title: (e) => `${plural(e.count, "professional", "professionals")} recommended to the hospital`, tone: "info" },
  CANDIDATE_FORWARDED: { title: (e) => `${plural(e.count, "candidate", "candidates")} forwarded to the hospital`, tone: "info" },
  CANDIDATE_REJECTED: { title: (e) => `${plural(e.count, "candidate", "candidates")} rejected`, tone: "neutral" },
};

function buildTimeline(job: JobSubmissionDetail): TimelineItem[] {
  const items: Array<TimelineItem & { at: number }> = (job.history ?? []).map((e, i) => {
    const h = HISTORY[e.action];
    return {
      id: `h${i}`,
      at: new Date(e.at).getTime(),
      title: h ? h.title(e) : humanize(e.action),
      tone: h?.tone ?? "neutral",
      time: formatDateTime(e.at),
      meta: [e.actorName ? tr("by {name}", { name: e.actorName }) : null, e.note ? `“${e.note}”` : null].filter(Boolean).join(" · ") || undefined,
    };
  });
  if (job.moreCandidatesRequestedAt) {
    items.push({ id: "more", at: new Date(job.moreCandidatesRequestedAt).getTime(), title: tr("Hospital asked for more candidates"), tone: "warning", time: formatDateTime(job.moreCandidatesRequestedAt) });
  }
  if (job.submittedAt) {
    items.push({ id: "submitted", at: new Date(job.submittedAt).getTime() - 1, title: tr("Submitted by the hospital"), tone: "neutral", time: formatDateTime(job.submittedAt) });
  }
  return items.sort((a, b) => b.at - a.at);
}

const STATUS_NOTE: Record<string, string> = {
  CHANGES_REQUESTED: "Waiting for the hospital to make the requested changes and resubmit. You can still reject it.",
  REJECTED: "This job was rejected. The hospital can see the reason.",
  CLOSED: "This job is closed. Candidates still waiting were marked not selected.",
  DRAFT: "The hospital has not submitted this job yet.",
};

export function JobDetailPage({ jobId, onActionComplete }: JobDetailPageProps) {
  const { navigate, search } = useRouter();
  const [job, setJob] = useState<JobSubmissionDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setJob(await getJobSubmissionDetail(jobId));
    } catch (e: any) {
      setLoadError(e.message || tr("Could not load this job."));
    }
  }, [jobId]);
  useEffect(() => { setJob(null); setDone(null); void load(); }, [load]);

  const back = listUrl();
  if (loadError && !job) {
    return (
      <div className="appsPage">
        <PageHeader title={tr("Job")} back={{ label: tr("Jobs"), to: back }} />
        <ErrorState message={loadError} onRetry={load} />
      </div>
    );
  }
  if (!job) return <div className="appsPage"><LoadingState text={tr("Loading job...")} /></div>;

  const status = job.status;
  const isLive = status === "PUBLISHED";
  const defaultTab: TabKey = isLive || status === "CLOSED" ? "candidates" : "details";
  const rawTab = new URLSearchParams(search).get("tab");
  const tab: TabKey = rawTab === "candidates" || rawTab === "details" || rawTab === "history" ? rawTab : defaultTab;
  const setTab = (t: string) => navigate(`/jobs/${job.id}${t === defaultTab ? "" : `?tab=${t}`}`);

  const run = async () => {
    if (!decision) return;
    const text = reason.trim();
    if (decision === "approve" && hits.length > 0 && text.length < 3) {
      setActionError(tr("Write a short note that records your identity review (at least 3 characters)."));
      return;
    }
    if ((decision === "changes" || decision === "reject") && !text) {
      setActionError(decision === "changes" ? "Say what the hospital should change." : "Give the hospital a reason.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      let message = "";
      if (decision === "approve") { await approveJobSubmission(job.id, hits.length > 0 ? { note: text } : undefined); message = tr("“{title}” is live. Doctors can now see and apply to it.", { title: job.title }); }
      if (decision === "changes") { await requestJobChanges(job.id, text); message = "Changes requested. The hospital has been told what to fix."; }
      if (decision === "reject") { await rejectJobSubmission(job.id, text); message = "Job rejected. The hospital has been told why."; }
      if (decision === "close") { await closeJob(job.id); message = "Job closed. Candidates still waiting were marked not selected."; }
      setDecision(null);
      setReason("");
      setDone(message);
      onActionComplete(message);
      if (decision === "approve" || decision === "close") navigate(`/jobs/${job.id}`);
      await load();
    } catch (e: any) {
      setActionError(e.message || tr("Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const openDecision = (d: Decision) => { setActionError(null); setReason(""); setDecision(d); };

  const salary = job.salaryMin && job.salaryMax
    ? `${job.salaryCurrencyCode ?? ""} ${Number(job.salaryMin).toLocaleString()} – ${Number(job.salaryMax).toLocaleString()} per ${job.salaryPeriodName.toLowerCase()}`.trim()
    : job.salaryMin ? `From ${job.salaryCurrencyCode ?? ""} ${Number(job.salaryMin).toLocaleString()} per ${job.salaryPeriodName.toLowerCase()}`.trim()
    : null;
  const officer = job.facility.recruitmentOfficer;

  const headerActions =
    status === "PENDING_REVIEW" ? (
      <div className="jobHeaderActions">
        <Button onClick={() => openDecision("reject")}>{tr("Reject")}</Button>
        <Button onClick={() => openDecision("changes")}>{tr("Request changes")}</Button>
        <Button variant="primary" onClick={() => openDecision("approve")}>{tr("Approve and publish")}</Button>
      </div>
    ) : isLive ? (
      <div className="jobHeaderActions">
        <a className="secondaryButton" href={`${WEB_URL}/jobs/${job.id}`} target="_blank" rel="noopener noreferrer">{tr("View on website")}</a>
        <Button onClick={() => openDecision("close")}>{tr("Close job")}</Button>
      </div>
    ) : status === "CHANGES_REQUESTED" ? (
      <div className="jobHeaderActions"><Button onClick={() => openDecision("reject")}>{tr("Reject")}</Button></div>
    ) : undefined;

  const detailsSide = (
    <>
      <Card title={tr("Hospital")} actions={<TextLink to={`/accounts/${job.facility.userId}`}>{tr("Account")}</TextLink>}>
        <Fields
          rows={[
            [tr("Name"), job.facility.name],
            [tr("Location"), [job.facility.cityName, job.facility.countryName].filter(Boolean).join(", ") || null],
            [tr("Account"), <StatusPill value={job.facility.accountStatus} kind="account" />],
            [tr("Recruitment contact"), officer.name],
            [tr("Contact email"), officer.hospitalEmail || officer.loginEmail],
            [tr("Contact phone"), officer.fullPhone || null],
          ]}
        />
      </Card>
      <Card title={tr("Review")}>
        <Fields
          rows={[
            [tr("Submitted"), job.submittedAt ? formatDateTime(job.submittedAt) : "Not submitted"],
            [tr("Reviewed"), job.reviewedAt ? `${formatDateTime(job.reviewedAt)}${job.reviewer ? ` by ${job.reviewer.name}` : ""}` : null],
            [tr("Published"), job.publishedAt ? formatDateTime(job.publishedAt) : null],
            [tr("Closed"), job.closedAt ? formatDateTime(job.closedAt) : null],
          ]}
        />
        {job.reviewNote && (
          <div className="appBlock">
            <h3 className="appSubheading">{status === "REJECTED" ? tr("Reason given") : tr("Note to the hospital")}</h3>
            <p className="appNote">{job.reviewNote}</p>
          </div>
        )}
      </Card>
    </>
  );

  const detailsMain = (
    <>
      <Card title={tr("Role and location")}>
        <Fields
          rows={[
            [tr("Job title"), job.title],
            [tr("Specialty"), job.specialty.nameEn],
            [tr("Positions"), String(job.positions)],
            [tr("Minimum experience"), job.minYearsExperience != null ? plural(job.minYearsExperience, "year", "years") : "Not set"],
            [tr("Urgent"), job.isUrgent ? "Yes, marked urgent" : "No"],
            [tr("City"), job.location.cityName],
            [tr("Country"), job.location.countryName],
          ]}
        />
      </Card>
      <Card title={tr("Contract and salary")}>
        <Fields rows={[[tr("Employment type"), job.employmentType.nameEn], [tr("Salary"), salary ?? "Not shared"]]} />
        <div className="appBlock">
          <h3 className="appSubheading">{tr("Benefits")}</h3>
          <BulletList items={job.benefits ?? []} empty={tr("No benefits listed.")} />
        </div>
      </Card>
      <Card title={tr("Requirements")}>
        <BulletList items={job.requirements ?? []} empty={tr("No requirements listed.")} />
        <div className="appBlock">
          <h3 className="appSubheading">{tr("Responsibilities")}</h3>
          <BulletList items={job.responsibilities ?? []} empty={tr("No responsibilities listed.")} />
        </div>
      </Card>
      <Card title={tr("Description")}>
        <p className="appNote">{job.description || tr("No description.")}</p>
        {job.aboutHospital && (
          <div className="appBlock">
            <h3 className="appSubheading">{tr("About the hospital")}</h3>
            <p className="appNote">{job.aboutHospital}</p>
          </div>
        )}
      </Card>
    </>
  );

  const hits = job.identityHits ?? [];
  const confirm: Record<Decision, { title: string; message: ReactNode; label: string; danger?: boolean; reasonLabel?: string; required?: boolean }> = {
    approve: {
      title: tr("Approve and publish this job?"),
      message: (
        <>
          “{job.title}{tr("” goes live on the website and doctors can apply.")} {job.facility.name} {tr("is notified.")}
          {hits.length > 0 && (
            <div className="modalErrorMessage" role="alert" style={{ marginTop: 10 }}>
              <strong>{tr("The latest saved text may identify the hospital or give contact details.")}</strong>
              <ul style={{ margin: "6px 0 0", paddingInlineStart: 18 }}>
                {hits.map((h, i) => <li key={i}>{tr(HIT_FIELD[h.field] ?? h.field)}: {tr(HIT_REASON[h.reason] ?? h.reason)}</li>)}
              </ul>
              <span>{tr("Ask the hospital to correct it (Request changes), or record that you reviewed it and publish anyway.")}</span>
            </div>
          )}
        </>
      ),
      label: tr("Approve and publish"),
      ...(hits.length > 0 ? { reasonLabel: tr("Identity review note"), required: true } : {}),
    },
    changes: { title: tr("Request changes?"), message: <>{tr("The job stays private.")} {job.facility.name} {tr("sees your note, edits the job and resubmits it.")}</>, label: tr("Request changes"), reasonLabel: tr("What should the hospital change?"), required: true },
    reject: { title: tr("Reject this job?"), message: <>{tr("The job will not be published.")} {job.facility.name} {tr("sees your reason.")}</>, label: tr("Reject job"), danger: true, reasonLabel: tr("Reason for the hospital"), required: true },
    close: { title: tr("Close this job?"), message: <>{tr("It disappears from the website. Candidates still waiting are marked not selected and doctors who applied are told.")}</>, label: tr("Close job"), danger: true },
  };
  const c = decision ? confirm[decision] : null;
  const candidateTotal = job.stats.candidatesCount ?? job.stats.applicationsCount;

  return (
    <div className="appsPage jobDetailPage">
      <PageHeader
        back={{ label: tr("Jobs"), to: back }}
        title={job.title}
        meta={<StatusPill value={status} kind="job" />}
        subtitle={
          <>
            {job.referenceNumber} · <TextLink to={`/accounts/${job.facility.userId}`}>{job.facility.name}</TextLink> · {job.category?.nameEn ? `${job.category.nameEn}${job.level ? ` / ${job.level.nameEn}` : ""} · ` : ""}{job.specialty.nameEn} · {job.location.cityName}, {job.location.countryName}
          </>
        }
        actions={headerActions}
      />

      {done && (
        <div className="appsNotice" role="status">
          <span>{done}</span>
          <button type="button" className="appsLinkButton" onClick={() => setDone(null)}>{tr("Dismiss")}</button>
        </div>
      )}
      {STATUS_NOTE[status] && (
        <div className="jobStatusNote">
          <span>{STATUS_NOTE[status]}</span>
          {job.reviewNote && status !== "CLOSED" && <span className="jobStatusNoteQuote">“{job.reviewNote}”</span>}
        </div>
      )}
      {isLive && askedForMoreRecently(job.moreCandidatesRequestedAt) && (
        <div className="jobBanner" role="status">
          <strong>{job.facility.name} {tr("asked for more candidates")}</strong>
          <span>on {formatDate(job.moreCandidatesRequestedAt)}{tr(". Forward applicants or recommend professionals below.")}</span>
        </div>
      )}

      <div className="jobTabs">
        <Tabs
          ariaLabel={tr("Job sections")}
          active={tab}
          onChange={setTab}
          items={[
            { id: "candidates", label: tr("Candidates"), count: candidateTotal || null },
            { id: "details", label: tr("Job details") },
            { id: "history", label: tr("History") },
          ]}
        />
      </div>

      {tab === "candidates" && (
        status === "PENDING_REVIEW" || status === "DRAFT" || status === "CHANGES_REQUESTED" || status === "REJECTED" ? (
          <Card><p className="uiMuted">{tr("Candidates appear once the job is approved and live. Status now:")} {statusLabel(status, "job")}.</p></Card>
        ) : (
          <JobCandidatesTab jobId={job.id} isPublished={isLive} hospitalName={job.facility.name} onChanged={load} />
        )
      )}
      {tab === "details" && <DetailLayout main={detailsMain} side={detailsSide} sideFirstOnMobile={false} />}
      {tab === "history" && (
        <Card title={tr("History")} subtitle={tr("Reviews, status changes and candidate activity on this job.")}>
          <Timeline items={buildTimeline(job)} empty={tr("Nothing has happened on this job yet.")} />
        </Card>
      )}

      {c && (
        <ConfirmDialog
          title={c.title}
          message={c.message}
          confirmLabel={c.label}
          danger={c.danger}
          busy={busy}
          error={actionError}
          reasonLabel={c.reasonLabel}
          reasonRequired={c.required}
          reason={reason}
          onReason={c.reasonLabel ? setReason : undefined}
          onConfirm={run}
          onCancel={() => { if (!busy) { setDecision(null); setActionError(null); } }}
        />
      )}
    </div>
  );
}
