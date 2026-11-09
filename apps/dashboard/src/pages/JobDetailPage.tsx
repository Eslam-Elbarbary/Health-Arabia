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
  if (!shown.length) return <p className="uiMuted">Nothing recorded.</p>;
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
      meta: [e.actorName ? `by ${e.actorName}` : null, e.note ? `“${e.note}”` : null].filter(Boolean).join(" · ") || undefined,
    };
  });
  if (job.moreCandidatesRequestedAt) {
    items.push({ id: "more", at: new Date(job.moreCandidatesRequestedAt).getTime(), title: "Hospital asked for more candidates", tone: "warning", time: formatDateTime(job.moreCandidatesRequestedAt) });
  }
  if (job.submittedAt) {
    items.push({ id: "submitted", at: new Date(job.submittedAt).getTime() - 1, title: "Submitted by the hospital", tone: "neutral", time: formatDateTime(job.submittedAt) });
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
      setLoadError(e.message || "Could not load this job.");
    }
  }, [jobId]);
  useEffect(() => { setJob(null); setDone(null); void load(); }, [load]);

  const back = listUrl();
  if (loadError && !job) {
    return (
      <div className="appsPage">
        <PageHeader title="Job" back={{ label: "Jobs", to: back }} />
        <ErrorState message={loadError} onRetry={load} />
      </div>
    );
  }
  if (!job) return <div className="appsPage"><LoadingState text="Loading job..." /></div>;

  const status = job.status;
  const isLive = status === "PUBLISHED";
  const defaultTab: TabKey = isLive || status === "CLOSED" ? "candidates" : "details";
  const rawTab = new URLSearchParams(search).get("tab");
  const tab: TabKey = rawTab === "candidates" || rawTab === "details" || rawTab === "history" ? rawTab : defaultTab;
  const setTab = (t: string) => navigate(`/jobs/${job.id}${t === defaultTab ? "" : `?tab=${t}`}`);

  const run = async () => {
    if (!decision) return;
    const text = reason.trim();
    if ((decision === "changes" || decision === "reject") && !text) {
      setActionError(decision === "changes" ? "Say what the hospital should change." : "Give the hospital a reason.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      let message = "";
      if (decision === "approve") { await approveJobSubmission(job.id); message = `“${job.title}” is live. Doctors can now see and apply to it.`; }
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
      setActionError(e.message || "Something went wrong. Try again.");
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
        <Button onClick={() => openDecision("reject")}>Reject</Button>
        <Button onClick={() => openDecision("changes")}>Request changes</Button>
        <Button variant="primary" onClick={() => openDecision("approve")}>Approve and publish</Button>
      </div>
    ) : isLive ? (
      <div className="jobHeaderActions">
        <a className="secondaryButton" href={`${WEB_URL}/jobs/${job.id}`} target="_blank" rel="noopener noreferrer">View on website</a>
        <Button onClick={() => openDecision("close")}>Close job</Button>
      </div>
    ) : status === "CHANGES_REQUESTED" ? (
      <div className="jobHeaderActions"><Button onClick={() => openDecision("reject")}>Reject</Button></div>
    ) : undefined;

  const detailsSide = (
    <>
      <Card title="Hospital" actions={<TextLink to={`/accounts/${job.facility.userId}`}>Account</TextLink>}>
        <Fields
          rows={[
            ["Name", job.facility.name],
            ["Location", [job.facility.cityName, job.facility.countryName].filter(Boolean).join(", ") || null],
            ["Account", <StatusPill value={job.facility.accountStatus} kind="account" />],
            ["Recruitment contact", officer.name],
            ["Contact email", officer.hospitalEmail || officer.loginEmail],
            ["Contact phone", officer.fullPhone || null],
          ]}
        />
      </Card>
      <Card title="Review">
        <Fields
          rows={[
            ["Submitted", job.submittedAt ? formatDateTime(job.submittedAt) : "Not submitted"],
            ["Reviewed", job.reviewedAt ? `${formatDateTime(job.reviewedAt)}${job.reviewer ? ` by ${job.reviewer.name}` : ""}` : null],
            ["Published", job.publishedAt ? formatDateTime(job.publishedAt) : null],
            ["Closed", job.closedAt ? formatDateTime(job.closedAt) : null],
          ]}
        />
        {job.reviewNote && (
          <div className="appBlock">
            <h3 className="appSubheading">{status === "REJECTED" ? "Reason given" : "Note to the hospital"}</h3>
            <p className="appNote">{job.reviewNote}</p>
          </div>
        )}
      </Card>
    </>
  );

  const detailsMain = (
    <>
      <Card title="Role and location">
        <Fields
          rows={[
            ["Job title", job.title],
            ["Specialty", job.specialty.nameEn],
            ["Positions", String(job.positions)],
            ["Minimum experience", job.minYearsExperience != null ? plural(job.minYearsExperience, "year", "years") : "Not set"],
            ["Urgent", job.isUrgent ? "Yes, marked urgent" : "No"],
            ["City", job.location.cityName],
            ["Country", job.location.countryName],
          ]}
        />
      </Card>
      <Card title="Contract and salary">
        <Fields rows={[["Employment type", job.employmentType.nameEn], ["Salary", salary ?? "Not shared"]]} />
        <div className="appBlock">
          <h3 className="appSubheading">Benefits</h3>
          <BulletList items={job.benefits ?? []} empty="No benefits listed." />
        </div>
      </Card>
      <Card title="Requirements">
        <BulletList items={job.requirements ?? []} empty="No requirements listed." />
        <div className="appBlock">
          <h3 className="appSubheading">Responsibilities</h3>
          <BulletList items={job.responsibilities ?? []} empty="No responsibilities listed." />
        </div>
      </Card>
      <Card title="Description">
        <p className="appNote">{job.description || "No description."}</p>
        {job.aboutHospital && (
          <div className="appBlock">
            <h3 className="appSubheading">About the hospital</h3>
            <p className="appNote">{job.aboutHospital}</p>
          </div>
        )}
      </Card>
    </>
  );

  const confirm: Record<Decision, { title: string; message: ReactNode; label: string; danger?: boolean; reasonLabel?: string; required?: boolean }> = {
    approve: { title: "Approve and publish this job?", message: <>“{job.title}” goes live on the website and doctors can apply. {job.facility.name} is notified.</>, label: "Approve and publish" },
    changes: { title: "Request changes?", message: <>The job stays private. {job.facility.name} sees your note, edits the job and resubmits it.</>, label: "Request changes", reasonLabel: "What should the hospital change?", required: true },
    reject: { title: "Reject this job?", message: <>The job will not be published. {job.facility.name} sees your reason.</>, label: "Reject job", danger: true, reasonLabel: "Reason for the hospital", required: true },
    close: { title: "Close this job?", message: <>It disappears from the website. Candidates still waiting are marked not selected and doctors who applied are told.</>, label: "Close job", danger: true },
  };
  const c = decision ? confirm[decision] : null;
  const candidateTotal = job.stats.candidatesCount ?? job.stats.applicationsCount;

  return (
    <div className="appsPage jobDetailPage">
      <PageHeader
        back={{ label: "Jobs", to: back }}
        title={job.title}
        meta={<StatusPill value={status} kind="job" />}
        subtitle={
          <>
            {job.referenceNumber} · <TextLink to={`/accounts/${job.facility.userId}`}>{job.facility.name}</TextLink> · {job.specialty.nameEn} · {job.location.cityName}, {job.location.countryName}
          </>
        }
        actions={headerActions}
      />

      {done && (
        <div className="appsNotice" role="status">
          <span>{done}</span>
          <button type="button" className="appsLinkButton" onClick={() => setDone(null)}>Dismiss</button>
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
          <strong>{job.facility.name} asked for more candidates</strong>
          <span>on {formatDate(job.moreCandidatesRequestedAt)}. Forward applicants or recommend professionals below.</span>
        </div>
      )}

      <div className="jobTabs">
        <Tabs
          ariaLabel="Job sections"
          active={tab}
          onChange={setTab}
          items={[
            { id: "candidates", label: "Candidates", count: candidateTotal || null },
            { id: "details", label: "Job details" },
            { id: "history", label: "History" },
          ]}
        />
      </div>

      {tab === "candidates" && (
        status === "PENDING_REVIEW" || status === "DRAFT" || status === "CHANGES_REQUESTED" || status === "REJECTED" ? (
          <Card><p className="uiMuted">Candidates appear once the job is approved and live. Status now: {statusLabel(status, "job")}.</p></Card>
        ) : (
          <JobCandidatesTab jobId={job.id} isPublished={isLive} hospitalName={job.facility.name} onChanged={load} />
        )
      )}
      {tab === "details" && <DetailLayout main={detailsMain} side={detailsSide} sideFirstOnMobile={false} />}
      {tab === "history" && (
        <Card title="History" subtitle="Reviews, status changes and candidate activity on this job.">
          <Timeline items={buildTimeline(job)} empty="Nothing has happened on this job yet." />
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
