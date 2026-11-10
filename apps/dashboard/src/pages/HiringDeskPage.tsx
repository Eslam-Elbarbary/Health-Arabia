import { tr } from "../i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getHiringDesk, getJobSubmissions } from "../api";
import type { HiringDesk, JobSubmissionItem } from "../types";
import { useRouter } from "../router";
import { JobCandidatesTab } from "../components/JobCandidatesTab";
import { ErrorState, PageHeader } from "../components/ui";

// Hiring workspace: live jobs on the left; the chosen job's details and its candidates on the right
// (applicants, people who match from the Talent pool, and what was already sent). Everything is decided here.

type Flag = { label: string; tone: "red" | "amber" | "gray" | "teal" };
function flagsOf(j: JobSubmissionItem): Flag[] {
  const f: Flag[] = [];
  if (j.moreCandidatesRequestedAt) f.push({ label: tr("Asked for more"), tone: "red" });
  if (j.candidateCounts.toReview) f.push({ label: tr("{n} to review", { n: j.candidateCounts.toReview }), tone: "amber" });
  if (j.candidateCounts.withHospital) f.push({ label: tr("{n} sent", { n: j.candidateCounts.withHospital }), tone: "teal" });
  if (!j.candidateCounts.withHospital && !j.candidateCounts.toReview) f.push({ label: tr("No candidates yet"), tone: "gray" });
  return f;
}
// Jobs that need people first
const urgency = (j: JobSubmissionItem) =>
  (j.moreCandidatesRequestedAt ? 1000 : 0) + (j.candidateCounts.withHospital === 0 ? 500 : 0) + j.candidateCounts.toReview * 10 + (j.isUrgent ? 5 : 0);

export function HiringDeskPage() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const jobParam = params.get("job");
  const [jobs, setJobs] = useState<JobSubmissionItem[] | null>(null);
  const [desk, setDesk] = useState<HiringDesk | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    getJobSubmissions({ status: "PUBLISHED", limit: 100 })
      .then((r) => setJobs(r.jobs))
      .catch((e) => setError(e.message || tr("Could not load the live jobs.")));
    getHiringDesk().then(setDesk).catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const sorted = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (jobs ?? [])
      .filter((j) => !term || `${j.title} ${j.facility.name} ${j.specialty} ${j.location} ${j.referenceNumber}`.toLowerCase().includes(term))
      .sort((a, b) => urgency(b) - urgency(a));
  }, [jobs, q]);

  const job = (jobs ?? []).find((j) => j.id === jobParam) ?? sorted[0] ?? null;
  const pick = (id: string) => navigate(`/hiring?job=${id}`, { replace: true });

  // Other tasks that are not about choosing people: approving new jobs and finishing hires
  const approveJobs = desk?.sections.jobsToApprove.count ?? 0;
  const finish = (desk?.sections.releaseDecisions.count ?? 0) + (desk?.sections.readyToComplete.count ?? 0);

  return (
    <div className="appsPage wsPage">
      <PageHeader title={tr("Hiring")} subtitle={tr("Choose a live job, review its applicants and the people who match it, and send the best to the hospital.")} />

      {(approveJobs > 0 || finish > 0) && (
        <div className="wsTasks" role="status">
          {approveJobs > 0 && (
            <button type="button" className="wsTask" onClick={() => navigate("/jobs")}>
              {tr("{n} new jobs to approve →", { n: approveJobs })}
            </button>
          )}
          {finish > 0 && (
            <button type="button" className="wsTask" onClick={() => navigate("/hire-requests")}>
              {tr("{n} hires need your approval →", { n: finish })}
            </button>
          )}
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <div className="wsLayout">
          <aside className="wsJobs" aria-label={tr("Live jobs")}>
            <div className="wsJobsHead">
              <span className="wsJobsTitle">{tr("Live jobs")} {jobs ? `(${jobs.length})` : ""}</span>
              <input type="search" className="cmsInput wsSearch" placeholder={tr("Search job, hospital, specialty")} aria-label={tr("Search live jobs")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <ul className="wsJobList">
              {!jobs && <li className="wsMuted">{tr("Loading...")}</li>}
              {jobs && sorted.length === 0 && <li className="wsMuted">{q ? tr("No live jobs match.") : tr("No live jobs.")}</li>}
              {sorted.map((j) => (
                <li key={j.id}>
                  <button type="button" className={`wsJob ${job?.id === j.id ? "wsJobOn" : ""}`} onClick={() => pick(j.id)} aria-current={job?.id === j.id || undefined}>
                    <span className="wsJobTitle">{j.isUrgent && <span className="wsUrgent">{tr("Urgent")}</span>}{j.title}</span>
                    <span className="wsJobSub">{j.facility.name}</span>
                    <span className="wsJobSub">{j.specialty} · {j.location}</span>
                    <span className="wsFlags">
                      {flagsOf(j).map((f) => <span key={f.label} className={`wsFlag wsFlag-${f.tone}`}>{f.label}</span>)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="wsMain" aria-label={tr("Selected job")}>
            {!job ? (
              <div className="wsEmpty">{jobs ? tr("Choose a live job on the left.") : tr("Loading...")}</div>
            ) : (
              <>
                <header className="wsJobCard">
                  <div className="wsJobCardTop">
                    <div>
                      <h2 className="wsJobName">{job.title}</h2>
                      <p className="wsJobHosp">{job.facility.name} · {job.referenceNumber}</p>
                    </div>
                    <button type="button" className="appsLinkButton" onClick={() => navigate(`/jobs/${job.id}`)}>{tr("Full job page →")}</button>
                  </div>
                  <dl className="wsFacts">
                    <div><dt>{tr("Specialty")}</dt><dd>{job.specialty}</dd></div>
                    <div><dt>{tr("Location")}</dt><dd>{job.location}</dd></div>
                    <div><dt>{tr("Experience")}</dt><dd>{job.minYearsExperience != null ? tr("{n}+ years", { n: job.minYearsExperience }) : tr("Any")}</dd></div>
                    <div><dt>{tr("Contract")}</dt><dd>{job.employmentType}</dd></div>
                    <div><dt>{tr("Positions")}</dt><dd>{job.positions}</dd></div>
                    {job.salary && <div><dt>{tr("Salary")}</dt><dd>{job.salary}</dd></div>}
                  </dl>
                  {job.moreCandidatesRequestedAt && <p className="wsAsk">{tr("The hospital asked for more candidates. Send more people from “Find people”.")}</p>}
                </header>
                <JobCandidatesTab key={job.id} jobId={job.id} isPublished hospitalName={job.facility.name} onChanged={load} variant="workspace" />
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
