"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft2, Edit2 } from "iconsax-react";
import { useFacility, type CandidateRequestProgress } from "@/components/facility/FacilityData";
import { CandidateWorkspace } from "@/components/facility/CandidatesTable";
import { RequestMoreDialog } from "@/components/facility/CandidateDialogs";
import { JobStatus, Skeleton, Tabs, fmtDate } from "@/components/facility/ui";
import s from "@/components/facility/facility.module.css";

interface JobDetail {
  id: string;
  referenceNumber: string;
  title: string;
  status: string;
  reviewNote: string | null;
  canEdit: boolean;
  aboutHospital: string | null;
  description: string | null;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  positions: number | null;
  minYearsExperience: number | null;
  salaryMin: string | null;
  salaryMax: string | null;
  salaryCurrencyCode: string | null;
  isUrgent: boolean;
  candidateRequest?: CandidateRequestProgress | null;
}

const fmtRetry = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function FacilityJobPage() {
  const { id } = useParams<{ id: string }>();
  const { candidates, jobs, canManage, busy, requestMore, closeJob, moreRetryAt, quantityRequests } = useFacility();
  const [asking, setAsking] = useState(false);
  const [job, setJob] = useState<JobDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"candidates" | "details">("candidates");
  const listed = jobs.find((j) => j.id === id);
  const status = listed?.status ?? job?.status;

  useEffect(() => {
    setJob(null);
    fetch(`/api/facility/jobs/${id}`, { credentials: "include" })
      .then(async (r) => {
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.message || "Job not found.");
        setJob(json.job);
      })
      .catch((e) => setErr(e.message));
  }, [id, status, listed?.candidateRequest?.id, listed?.candidateRequest?.delivered]);

  if (err)
    return (
      <div className={`${s.banner} ${s.bannerError}`} role="alert">
        <p className={s.bannerText}>{err}</p>
      </div>
    );
  if (!job) return <Skeleton rows={3} />;

  const rows = candidates.filter((c) => c.jobId === id);
  const retryAt = moreRetryAt(job.id);
  const request = listed?.candidateRequest ?? job.candidateRequest ?? null;
  const requestOpen = !!request && !request.fulfilled;
  const isLive = job.status === "PUBLISHED";
  const salary =
    job.salaryMin || job.salaryMax
      ? `${[job.salaryMin, job.salaryMax].filter(Boolean).map((n) => Number(n).toLocaleString()).join(" – ")} ${job.salaryCurrencyCode ?? ""}`
      : "Not set";

  return (
    <>
      <div>
        <Link href="/dashboard/facility/jobs" className={s.back}>
          <ArrowLeft2 size={16} color="currentColor" />
          Jobs
        </Link>
        <div className={s.pageHead}>
          <div>
            <h2 className={s.pageTitle}>{job.title}</h2>
            <p className={s.pageSub} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <JobStatus status={job.status} />
              <span>{job.referenceNumber}</span>
              {listed && <span>· {listed.location}</span>}
              {listed?.publishedAt && <span>· Live since {fmtDate(listed.publishedAt)}</span>}
            </p>
          </div>
          <div className={s.rowActions}>
            {job.canEdit && (
              <Link href={`/dashboard/facility/jobs/${job.id}/edit`} className={s.btnPrimary}>
                <Edit2 size={18} color="currentColor" />
                Edit and resubmit
              </Link>
            )}
            {isLive && (
              <>
                <button
                  type="button"
                  className={s.btnGhost}
                  disabled={!canManage || retryAt !== null || requestOpen || busy === `more:${job.id}`}
                  title={requestOpen ? "Your current request is still in progress" : retryAt ? `You can ask again ${fmtRetry(retryAt)}` : undefined}
                  onClick={() => setAsking(true)}
                >
                  Request more candidates
                </button>
                <button
                  type="button"
                  className={s.btnDanger}
                  disabled={!canManage || busy === `close:${job.id}`}
                  onClick={() => closeJob(job.id, job.title)}
                >
                  Close job
                </button>
              </>
            )}
          </div>
        </div>
        {request && (
          <div className={s.requestBox} data-testid="request-progress">
            <span>
              {request.fulfilled ? "Request complete" : "Request in progress"}: {request.delivered} of {request.quantity} candidate
              {request.quantity === 1 ? "" : "s"} sent · asked {fmtDate(request.requestedAt)}
            </span>
            <div className={s.progressBar} aria-hidden="true">
              <span style={{ width: `${Math.round((request.delivered / request.quantity) * 100)}%` }} />
            </div>
          </div>
        )}
        {retryAt && isLive && !requestOpen && <p className={s.hint}>Next request for more candidates: {fmtRetry(retryAt)}</p>}
        {asking && (
          <RequestMoreDialog
            jobTitle={job.title}
            withQuantity={quantityRequests}
            busy={busy === `more:${job.id}`}
            onClose={() => setAsking(false)}
            onConfirm={async (qty, note) => {
              if (await requestMore(job.id, qty, note)) setAsking(false);
            }}
          />
        )}
      </div>

      {job.reviewNote && (job.status === "CHANGES_REQUESTED" || job.status === "REJECTED") && (
        <div className={`${s.banner} ${job.status === "REJECTED" ? s.bannerError : s.bannerWarn}`} role="status">
          <p className={s.bannerText}>
            <strong>{job.status === "REJECTED" ? "Why this job was rejected" : "Changes our team asked for"}</strong>
            {job.reviewNote}
          </p>
        </div>
      )}

      <section className={s.card}>
        <div className={s.toolbar}>
          <Tabs
            tabs={[
              { key: "candidates", label: "Candidates", count: rows.length },
              { key: "details", label: "Job details" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "candidates" ? (
          <CandidateWorkspace
            rows={rows}
            showJob={false}
            emptyText={
              isLive
                ? "Our team is reviewing doctors for this job. You can also ask for more candidates."
                : "Candidates arrive once the job is live."
            }
          />
        ) : (
          <div className={s.cardPad}>
            <dl className={s.detailGrid}>
              <div>
                <dt>Positions</dt>
                <dd>{job.positions ?? "—"}</dd>
              </div>
              <div>
                <dt>Min. experience</dt>
                <dd>{job.minYearsExperience != null ? `${job.minYearsExperience} years` : "—"}</dd>
              </div>
              <div>
                <dt>Salary</dt>
                <dd>{salary}</dd>
              </div>
              <div>
                <dt>Specialty</dt>
                <dd>{listed?.specialty ?? "—"}</dd>
              </div>
              <div>
                <dt>Employment</dt>
                <dd>{listed?.employmentType ?? "—"}</dd>
              </div>
              <div>
                <dt>Urgent</dt>
                <dd>{job.isUrgent ? "Yes" : "No"}</dd>
              </div>
            </dl>
            <div className={s.listBlock}>
              {job.description && (
                <>
                  <h3>Description</h3>
                  <p className={s.prose}>{job.description}</p>
                </>
              )}
              {[
                ["Responsibilities", job.responsibilities],
                ["Requirements", job.requirements],
                ["Benefits", job.benefits],
              ].map(([label, items]) =>
                (items as string[])?.length ? (
                  <div key={label as string}>
                    <h3>{label as string}</h3>
                    <ul>
                      {(items as string[]).map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ) : null
              )}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
